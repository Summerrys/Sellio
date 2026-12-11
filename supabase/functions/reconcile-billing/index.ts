// Reads the shop's subscription from Stripe and saves it (the app calls this when an owner
// comes back from Stripe's billing page, and in a trial's last day). Owner or Sellio admin only.
// Deploy with the paths from supabase/functions/: reconcile-billing/index.ts,
// reconcile-billing/_shared/auth.ts, stripe-webhook/_shared/billing.ts and
// stripe-webhook/_shared/outlets.ts (the webhook's billing code, so both follow one grace rule),
// entrypoint reconcile-billing/index.ts, verify_jwt on. An extra outlet's call reads its main's.
import { authorizeTenantOwner } from "./_shared/auth.ts";
import {
  buildSyncArgs,
  computeGracePeriod,
  getFailureDetails,
  getStripeClient,
  hasBeenPaid,
  mapStripeStatus,
  resolvePlan,
  retrieveInvoice,
  retrieveSubscription,
  saveExtraOutlets,
  syncBillingState,
  toIso,
} from "../stripe-webhook/_shared/billing.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json();
    const shopId = body?.tenantId;
    if (typeof shopId !== "string" || !shopId) return json({ error: "tenantId is required" }, 400);

    const { admin } = await authorizeTenantOwner(req, shopId);
    const readLocal = (id: string) => admin
      .from("subscriptions")
      .select("stripe_subscription_id, grace_period_ends_at, billed_by_tenant_id")
      .eq("tenant_id", id)
      .maybeSingle();
    let { data: local, error: localError } = await readLocal(shopId);
    if (localError) throw new Error("Subscription lookup failed: " + localError.message);
    // An extra outlet's plan is its main outlet's: that subscription is the one to read (the
    // outlet's own record follows it in the database).
    const tenantId: string = local?.billed_by_tenant_id ?? shopId;
    if (tenantId !== shopId) {
      ({ data: local, error: localError } = await readLocal(tenantId));
      if (localError) throw new Error("Subscription lookup failed: " + localError.message);
    }
    if (!local?.stripe_subscription_id) {
      return json({
        status: "no_subscription",
        isActive: false,
        willAutoRenew: false,
        subscription: null,
      });
    }

    const stripe = getStripeClient();
    const subscription = await retrieveSubscription(stripe, local.stripe_subscription_id);
    const plan = await resolvePlan(stripe, subscription);
    const invoice = subscription.latest_invoice
      ? await retrieveInvoice(stripe, subscription.latest_invoice)
      : null;
    const status = mapStripeStatus(subscription.status);
    const failure = status === "past_due" && invoice
      ? await getFailureDetails(stripe, invoice)
      : null;
    // The webhook's rule (see computeGracePeriod): 3 days from the unpaid invoice if the
    // subscription has been paid before, none if it never has, and never moved later.
    const gracePeriodEndsAt = computeGracePeriod({
      status,
      anchorMs: typeof invoice?.created === "number" ? invoice.created * 1000 : Date.now(),
      existingGrace: local.grace_period_ends_at,
      everPaid: status === "past_due" ? await hasBeenPaid(stripe, subscription.id) : false,
    });

    await syncBillingState(
      admin,
      buildSyncArgs({
        tenantId,
        subscription,
        plan,
        invoice,
        failure,
        gracePeriodEndsAt,
        clearFailure: ["active", "trial"].includes(status) || invoice?.status === "paid",
        resetOrders: false,
        eventCreatedAt: null,
        eventId: null,
      }),
    );
    await saveExtraOutlets(admin, tenantId, plan.extraOutlets);

    const { data: synced, error: syncedError } = await admin
      .from("subscriptions")
      .select("tier, billing_cycle, status, amount, currency, current_period_start, current_period_end, last_invoice_id, invoice_status, invoice_amount_due_minor, invoice_currency, invoice_hosted_url, next_payment_attempt, last_payment_error_code, last_payment_error_message, grace_period_ends_at")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (syncedError) throw new Error("Synced subscription lookup failed: " + syncedError.message);

    const isActive = ["active", "trial"].includes(status);
    let customerHasPayment = Boolean(subscription.default_payment_method);
    const customerId =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer?.id ?? null;
    if (!customerHasPayment && customerId) {
      const customer: any = await stripe.customers.retrieve(customerId, {
        expand: ["invoice_settings.default_payment_method"],
      });
      customerHasPayment =
        !customer?.deleted &&
        Boolean(customer?.invoice_settings?.default_payment_method);
    }
    // Whether the plan was cancelled (it ends instead of carrying on). Stripe records that two
    // ways: an older ("classic") subscription sets cancel_at_period_end; a newer ("flexible") one,
    // which Sellio's checkouts make now, sets cancel_at to the date it ends and leaves
    // cancel_at_period_end false.
    const cancelAt = typeof subscription.cancel_at === "number" ? subscription.cancel_at : null;
    const cancelled = subscription.cancel_at_period_end === true || cancelAt !== null;
    // In a free trial: whether the plan ends with it, so it never starts. The app's "Your trial
    // ends soon" is only for that (Alvin, 22 Nov 2026; src/lib/trialReminder.js).
    const trialEnd = typeof subscription.trial_end === "number" ? subscription.trial_end : null;
    const endsWithTrial = subscription.status === "trialing" && (
      subscription.cancel_at_period_end === true ||
      (cancelAt !== null && trialEnd !== null && cancelAt <= trialEnd)
    );
    const willAutoRenew = isActive && !cancelled && customerHasPayment;

    return json({
      status: subscription.status,
      isActive,
      willAutoRenew,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      cancelAt: toIso(cancelAt),
      endsWithTrial,
      customerHasPayment,
      subscription: synced,
    });
  } catch (error: any) {
    if (error instanceof Response) {
      return new Response(await error.text(), {
        status: error.status,
        headers: corsHeaders,
      });
    }
    console.error("reconcile-billing failed:", error.message);
    return json({ error: "Could not refresh billing status" }, 500);
  }
});
