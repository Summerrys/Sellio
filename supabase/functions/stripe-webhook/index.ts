import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import {
  buildSyncArgs,
  computeGracePeriod,
  findTenantId,
  getFailureDetails,
  getInvoiceSubscriptionId,
  getStripeClient,
  hasBeenPaid,
  mapStripeStatus,
  resolvePlan,
  saveExtraOutlets,
  retrieveInvoice,
  retrieveSubscription,
  syncBillingState,
} from "./_shared/billing.ts";
import {
  noteReferralCheckout,
  recordChargeReversal,
  recordInvoicePayment,
  referralReference,
} from "./_shared/referrals.ts";
import { handleShopCheckout } from "./_shared/shop-checkout.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "stripe-signature, content-type",
  "Content-Type": "application/json",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function getAdminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) throw new Error("Supabase service configuration is missing");
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function claimEvent(supabase: any, event: any) {
  const row = {
    event_id: event.id,
    event_type: event.type,
    stripe_created_at: new Date(event.created * 1000).toISOString(),
    processing_status: "received",
    error_message: null,
  };
  const { error } = await supabase.from("stripe_webhook_events").insert(row);
  if (!error) return { process: true };
  if (error.code !== "23505") throw new Error("Could not record webhook event: " + error.message);

  const { data: existing, error: lookupError } = await supabase
    .from("stripe_webhook_events")
    .select("processing_status, attempts")
    .eq("event_id", event.id)
    .maybeSingle();
  if (lookupError) throw new Error("Could not inspect duplicate webhook: " + lookupError.message);
  if (existing?.processing_status === "processed" || existing?.processing_status === "skipped") {
    return { process: false };
  }

  const { error: retryError } = await supabase
    .from("stripe_webhook_events")
    .update({
      processing_status: "received",
      error_message: null,
      attempts: (existing?.attempts ?? 1) + 1,
    })
    .eq("event_id", event.id);
  if (retryError) throw new Error("Could not resume webhook event: " + retryError.message);
  return { process: true };
}

async function finishEvent(
  supabase: any,
  eventId: string,
  status: "processed" | "failed" | "skipped",
  details: Record<string, unknown> = {},
) {
  const { error } = await supabase
    .from("stripe_webhook_events")
    .update({
      processing_status: status,
      processed_at: status === "failed" ? null : new Date().toISOString(),
      error_message: status === "failed" ? String(details.error ?? "Unknown processing error").slice(0, 1000) : null,
      tenant_id: details.tenantId ?? null,
      stripe_customer_id: details.customerId ?? null,
      stripe_subscription_id: details.subscriptionId ?? null,
    })
    .eq("event_id", eventId);
  if (error) throw new Error("Could not finalize webhook event: " + error.message);
}

async function loadExistingGrace(supabase: any, tenantId: string) {
  const { data, error } = await supabase
    .from("subscriptions")
    .select("grace_period_ends_at")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error("Grace-period lookup failed: " + error.message);
  return data?.grace_period_ends_at ?? null;
}

async function isCurrentSubscription(
  supabase: any,
  tenantId: string,
  subscriptionId: string | null,
) {
  if (!subscriptionId) return true;
  const { data, error } = await supabase
    .from("subscriptions")
    .select("stripe_subscription_id")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error("Current subscription lookup failed: " + error.message);
  return !data?.stripe_subscription_id || data.stripe_subscription_id === subscriptionId;
}

async function syncFromSubscription(options: {
  supabase: any;
  stripe: any;
  tenantId: string;
  subscription: any;
  invoice?: any | null;
  event: any;
  resetOrders?: boolean;
}) {
  const { supabase, stripe, tenantId, event } = options;
  const subscription =
    typeof options.subscription === "string"
      ? await retrieveSubscription(stripe, options.subscription)
      : options.subscription;
  const plan = await resolvePlan(stripe, subscription);
  let invoice = options.invoice ?? null;
  if (!invoice && subscription?.latest_invoice) {
    invoice = await retrieveInvoice(stripe, subscription.latest_invoice);
  } else if (invoice) {
    invoice = await retrieveInvoice(stripe, invoice);
  }

  const status = mapStripeStatus(subscription?.status);
  const existingGrace = await loadExistingGrace(supabase, tenantId);
  let failure = null;
  if (status === "past_due" && invoice) {
    failure = await getFailureDetails(stripe, invoice);
  }
  // A failed payment: 3 days from the first failure if the subscription has been paid
  // before, none if it never has (see computeGracePeriod).
  const gracePeriodEndsAt = computeGracePeriod({
    status,
    anchorMs: event.created * 1000,
    existingGrace,
    everPaid: status === "past_due" ? await hasBeenPaid(stripe, subscription?.id) : false,
  });
  const clearFailure = ["active", "trial"].includes(status) || invoice?.status === "paid";

  const applied = await syncBillingState(
    supabase,
    buildSyncArgs({
      tenantId,
      subscription,
      plan,
      invoice,
      failure,
      gracePeriodEndsAt,
      clearFailure,
      resetOrders: options.resetOrders ?? false,
      eventCreatedAt: new Date(event.created * 1000).toISOString(),
      eventId: event.id,
    }),
  );
  if (applied) await saveExtraOutlets(supabase, tenantId, plan?.extraOutlets);

  return {
    applied,
    customerId:
      typeof subscription?.customer === "string"
        ? subscription.customer
        : subscription?.customer?.id ?? null,
    subscriptionId: subscription?.id ?? null,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const stripe = getStripeClient();
  const signature = req.headers.get("stripe-signature");
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!signature || !webhookSecret) return json({ error: "Webhook signature configuration is missing" }, 400);

  let event: any;
  try {
    const body = await req.text();
    event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
  } catch (error: any) {
    console.error("Stripe signature verification failed:", error.message);
    return json({ error: "Invalid Stripe signature" }, 400);
  }

  const supabase = getAdminClient();
  let auditDetails: Record<string, unknown> = {};

  try {
    const claim = await claimEvent(supabase, event);
    if (!claim.process) return json({ received: true, duplicate: true });

    if (event.type === "checkout.session.completed") {
      const session = event.data.object;

      // Only subscription checkouts belong to Sellio plans. A one-time payment
      // (e.g. the done-for-you setup fee) must not create a merchant invite.
      if (session.mode !== "subscription") {
        auditDetails = {
          tenantId: session.client_reference_id ?? null,
          customerId: typeof session.customer === "string" ? session.customer : session.customer?.id ?? null,
          subscriptionId: null,
        };
        await finishEvent(supabase, event.id, "skipped", auditDetails);
        return json({ received: true, skipped: true, warning: "Not a subscription checkout" });
      }

      // A sign-up from a distributor's link carries ref_CODE there, not a shop: it signs up like
      // any other, and the referral is noted below (see _shared/referrals.ts).
      const referralCode = referralReference(session.client_reference_id);
      const tenantId = referralCode ? null : session.client_reference_id ?? null;
      const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;
      const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id ?? null;
      auditDetails = { tenantId, customerId, subscriptionId };

      if (tenantId && subscriptionId) {
        // Only the shop's owner, one free trial per shop, the previous subscription ends:
        // see _shared/shop-checkout.ts.
        const outcome = await handleShopCheckout({
          supabase,
          stripe,
          sync: (subscription) => syncFromSubscription({ supabase, stripe, tenantId, subscription, event }),
        }, { session, tenantId, subscriptionId, customerId });
        if (!outcome.attached) {
          await finishEvent(supabase, event.id, "skipped", auditDetails);
          return json({ received: true, skipped: true, warning: "Checkout held: " + outcome.reason });
        }
      } else if (tenantId) {
        throw new Error("Checkout completed without a subscription ID");
      } else {
        const email = session.customer_details?.email ?? null;
        const { data: existingInvite, error: existingInviteError } = await supabase
          .from("merchant_invites")
          .select("id")
          .eq("stripe_session_id", session.id)
          .maybeSingle();
        if (existingInviteError) throw new Error("Invite lookup failed: " + existingInviteError.message);
        if (!existingInvite) {
          const expiresAt = new Date();
          expiresAt.setDate(expiresAt.getDate() + 7);
          const fallbackPlan = session.metadata?.plan ?? "starter_monthly";
          const { error: inviteError } = await supabase.from("merchant_invites").insert({
            email,
            phone: session.customer_details?.phone ?? null,
            full_name: session.customer_details?.name ?? null,
            currency: (session.currency ?? "sgd").toUpperCase(),
            stripe_session_id: session.id,
            stripe_customer_id: customerId,
            stripe_subscription_id: subscriptionId,
            plan: fallbackPlan,
            token: session.id,
            status: "pending",
            expires_at: expiresAt.toISOString(),
          });
          if (inviteError) throw new Error("Merchant invite creation failed: " + inviteError.message);
        }
        if (referralCode) {
          await noteReferralCheckout({ supabase, stripe }, { session, code: referralCode, customerId, subscriptionId });
          // Paid at checkout (no trial): Stripe may have sent invoice.paid before this event, when
          // there was no referral yet. Recording it again earns on it (safe to repeat).
          if (session.invoice) {
            const firstInvoice = await retrieveInvoice(stripe, session.invoice);
            await recordInvoicePayment({ supabase, stripe }, firstInvoice, { tenantId: null, subscriptionId, customerId });
          }
        }
      }
    } else if (
      event.type === "customer.subscription.created" ||
      event.type === "customer.subscription.updated"
    ) {
      const eventSubscription = event.data.object;
      const subscriptionId = eventSubscription.id;
      const customerId =
        typeof eventSubscription.customer === "string"
          ? eventSubscription.customer
          : eventSubscription.customer?.id ?? null;
      const tenantId = await findTenantId(supabase, customerId, subscriptionId);
      auditDetails = { tenantId, customerId, subscriptionId };
      if (!tenantId) {
        await finishEvent(supabase, event.id, "skipped", auditDetails);
        return json({ received: true, warning: "Tenant not found yet" });
      }
      if (!await isCurrentSubscription(supabase, tenantId, subscriptionId)) {
        await finishEvent(supabase, event.id, "skipped", auditDetails);
        return json({ received: true, skipped: true, warning: "Obsolete subscription event" });
      }
      await syncFromSubscription({
        supabase,
        stripe,
        tenantId,
        subscription: subscriptionId,
        event,
      });
    } else if (event.type === "customer.subscription.deleted") {
      const subscription = event.data.object;
      const subscriptionId = subscription.id;
      const customerId =
        typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer?.id ?? null;
      const tenantId = await findTenantId(supabase, customerId, subscriptionId);
      auditDetails = { tenantId, customerId, subscriptionId };
      if (!tenantId) {
        const { error } = await supabase
          .from("merchant_invites")
          .update({ status: "expired", updated_date: new Date().toISOString() })
          .eq("stripe_customer_id", customerId)
          .eq("status", "pending");
        if (error) throw new Error("Invite expiry failed: " + error.message);
        await finishEvent(supabase, event.id, "skipped", auditDetails);
        return json({ received: true, warning: "Tenant not found; pending invite expired" });
      }
      if (!await isCurrentSubscription(supabase, tenantId, subscriptionId)) {
        await finishEvent(supabase, event.id, "skipped", auditDetails);
        return json({ received: true, skipped: true, warning: "Obsolete subscription deletion" });
      }
      const plan = await resolvePlan(stripe, subscription);
      await syncBillingState(
        supabase,
        buildSyncArgs({
          tenantId,
          subscription,
          plan,
          clearFailure: false,
          eventCreatedAt: new Date(event.created * 1000).toISOString(),
          eventId: event.id,
        }),
      );
    } else if (
      event.type === "invoice.payment_failed" ||
      event.type === "invoice.payment_succeeded" ||
      event.type === "invoice.paid"
    ) {
      const eventInvoice = event.data.object;
      const invoice = await retrieveInvoice(stripe, eventInvoice);
      const subscriptionId = getInvoiceSubscriptionId(invoice);
      const customerId =
        typeof invoice?.customer === "string"
          ? invoice.customer
          : invoice?.customer?.id ?? null;
      const tenantId = await findTenantId(supabase, customerId, subscriptionId);
      auditDetails = { tenantId, customerId, subscriptionId };
      // The referral programme records every paid invoice above zero (invoice.paid; Stripe also
      // sends invoice.payment_succeeded for the same payment), including a sign-up's first
      // payment before its shop exists and an earlier subscription's invoice.
      const recordPayment = async () =>
        event.type === "invoice.paid"
          ? (await recordInvoicePayment({ supabase, stripe }, invoice, { tenantId, subscriptionId, customerId })).recorded
          : false;
      if (!tenantId || !subscriptionId) {
        const recorded = await recordPayment();
        await finishEvent(supabase, event.id, recorded ? "processed" : "skipped", auditDetails);
        return json({ received: true, warning: "Tenant or subscription not found" });
      }
      if (!await isCurrentSubscription(supabase, tenantId, subscriptionId)) {
        const recorded = await recordPayment();
        await finishEvent(supabase, event.id, recorded ? "processed" : "skipped", auditDetails);
        return json({ received: true, skipped: true, warning: "Obsolete invoice event" });
      }
      await syncFromSubscription({
        supabase,
        stripe,
        tenantId,
        subscription: subscriptionId,
        invoice,
        event,
        resetOrders: event.type === "invoice.payment_succeeded",
      });
      await recordPayment();
    } else if (
      event.type === "charge.refunded" ||
      event.type === "charge.dispute.created" ||
      event.type === "charge.dispute.closed"
    ) {
      // The referral programme takes back what was earned on a refunded or disputed payment, and
      // gives it back when Sellio wins the dispute (see _shared/referrals.ts).
      const outcome = await recordChargeReversal({ supabase, stripe }, event);
      auditDetails = { tenantId: null, customerId: outcome.customerId, subscriptionId: null };
      if (outcome.recorded === 0) {
        await finishEvent(supabase, event.id, "skipped", auditDetails);
        return json({ received: true, skipped: true, warning: outcome.reason });
      }
    } else if (event.type === "customer.subscription.trial_will_end") {
      const subscription = event.data.object;
      auditDetails = {
        customerId: typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id ?? null,
        subscriptionId: subscription.id,
      };
    } else {
      await finishEvent(supabase, event.id, "skipped", auditDetails);
      return json({ received: true, skipped: true });
    }

    await finishEvent(supabase, event.id, "processed", auditDetails);
    return json({ received: true });
  } catch (error: any) {
    console.error("Stripe webhook processing failed:", event?.id, event?.type, error.message);
    try {
      await finishEvent(supabase, event.id, "failed", { ...auditDetails, error: error.message });
    } catch (auditError: any) {
      console.error("Could not record webhook failure:", auditError.message);
    }
    return json({ error: "Webhook processing failed" }, 500);
  }
});
