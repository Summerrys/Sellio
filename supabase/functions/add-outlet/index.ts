// add-outlet: another outlet for a business (Alvin, 11 Dec 2026). The main outlet's Stripe
// subscription gets one more "Extra outlet" (stripe-webhook/_shared/outlets.ts), charged to the
// card on the plan straight away for the rest of the billing period; then the outlet is made
// (public.create_outlet: its own menu, stock, tables, staff and orders).
//   { tenantId, preview: true } → what it costs: today, and the bill from the next renewal.
//   { tenantId, name, address?, copyMenuFrom?, requestId } → charged, then made. A declined card
//     changes nothing (error_if_incomplete). If making the outlet fails, the charge is undone: the
//     item goes back and the payment is refunded. In a free trial nothing is charged now; the
//     outlet is billed with the plan when the trial ends.
//   Before it's made, the outlet gets its own copies of the pictures it will show (12 Dec 2026:
//     public.outlet_picture_plan, copied into its folder through the Storage API; create_outlet
//     then links to them). A picture that can't be copied keeps its original link, and Sellio's
//     admins are told.
// tenantId may be the main or any of its outlets. The main's owner (or a Sellio admin) only.
// Deploy with the paths from supabase/functions/: add-outlet/index.ts,
// reconcile-billing/_shared/auth.ts, stripe-webhook/_shared/billing.ts and
// stripe-webhook/_shared/outlets.ts; entrypoint add-outlet/index.ts; verify_jwt on.
import { authorizeTenantOwner } from "../reconcile-billing/_shared/auth.ts";
import {
  getStripeClient,
  resolvePlan,
  retrieveSubscription,
  saveExtraOutlets,
  toIso,
} from "../stripe-webhook/_shared/billing.ts";
import {
  extraOutletItem,
  extraOutletPriceId,
  isExtraOutletItem,
  planItem,
  planRegion,
} from "../stripe-webhook/_shared/outlets.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

// The app words every refusal itself (by its code); messages here are for the logs.
function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

const idOf = (value: any): string | null => typeof value === "string" ? value : value?.id ?? null;
const money = (minor: unknown) => typeof minor === "number" ? minor / 100 : null;
const tidy = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max + 1) : "";

async function outletInfo(admin: any, tenantId: string) {
  const { data, error } = await admin.rpc("outlet_info", { p_tenant_id: tenantId });
  if (error) throw new Error("Outlet lookup failed: " + error.message);
  return data;
}

// The business's outlet names (the main's branch name counts), for a clash before charging.
async function outletNames(admin: any, mainId: string) {
  const [main, outlets] = await Promise.all([
    admin.from("tenants").select("outlet_name, settings").eq("id", mainId),
    admin.from("tenants").select("outlet_name, settings, outlet_closed_at").eq("main_tenant_id", mainId),
  ]);
  if (main.error || outlets.error) throw new Error("Outlet names lookup failed");
  return [...(main.data ?? []), ...(outlets.data ?? []).filter((row: any) => !row.outlet_closed_at)]
    .map((row: any) => String(row.outlet_name ?? row.settings?.branch_name ?? "").trim().toLowerCase())
    .filter(Boolean);
}

async function alertAdmins(admin: any, title: string, message: string, data: Record<string, unknown>, type = "billing_outlets") {
  const { error } = await admin.rpc("alert_sellio_admins", {
    p_type: type,
    p_title: title,
    p_message: message,
    p_data: data,
  });
  if (error) console.error("Admin alert failed:", error.message);
}

// The new outlet's own copies of the pictures it will show, made before it is (so its rows only
// ever link to files that are there). "Already exists" is a copy made by an earlier try of the
// same request. Copies that fail leave the original links in place; the admins are told.
const PICTURE_BATCH = 8;
export async function copyOutletPictures(admin: any, mainId: string, copyMenuFrom: string | null, requestId: string) {
  const { data: plan, error } = await admin.rpc("outlet_picture_plan", {
    p_main: mainId,
    p_copy_menu_from: copyMenuFrom,
    p_request_id: requestId,
  });
  if (error) {
    console.warn("add-outlet: no picture plan (the outlet links to the originals):", error.message);
    return { copied: 0, failed: 0 };
  }
  const pictures: { from: string; to: string }[] = Array.isArray(plan?.pictures) ? plan.pictures : [];
  const failed: { from: string; to: string; error: string }[] = [];
  let copied = 0;
  for (let i = 0; i < pictures.length; i += PICTURE_BATCH) {
    await Promise.all(pictures.slice(i, i + PICTURE_BATCH).map(async ({ from, to }) => {
      const { error: copyError } = await admin.storage.from("product-images").copy(from, to);
      if (!copyError || /already exists|duplicate/i.test(String(copyError.message ?? ""))) copied += 1;
      else failed.push({ from, to, error: String(copyError.message ?? copyError).slice(0, 200) });
    }));
  }
  if (failed.length) {
    await alertAdmins(admin, "Outlet pictures not copied",
      `${failed.length} of ${pictures.length} pictures couldn't be copied to a new outlet of ${mainId}. ` +
        "It shows the originals instead (a description photo is left out).",
      { main_id: mainId, request_id: requestId, failed: failed.slice(0, 20) }, "outlet_pictures");
  }
  return { copied, failed: failed.length };
}

// The charge for an outlet that couldn't be made, taken back: the item as it was (no proration)
// and the payment refunded.
async function undoCharge(options: {
  stripe: any;
  admin: any;
  subscriptionId: string;
  before: any | null;
  updated: any;
  mainId: string;
  requestId: string;
}) {
  const { stripe, admin, subscriptionId, before, updated, mainId, requestId } = options;
  const added = extraOutletItem(updated);
  const back = before
    ? [{ id: before.id, quantity: before.quantity }]
    : added ? [{ id: added.id, deleted: true }] : [];
  let invoice: any = updated?.latest_invoice ?? null;
  try {
    if (back.length) {
      await stripe.subscriptions.update(
        subscriptionId,
        { items: back, proration_behavior: "none", metadata: { sellio_outlet_request: "" } },
        { idempotencyKey: `sellio-add-outlet-undo-${requestId}` },
      );
    }
    if (invoice && typeof invoice === "string") {
      invoice = await stripe.invoices.retrieve(invoice, { expand: ["payments.data.payment.payment_intent"] });
    }
    const paid = typeof invoice?.amount_paid === "number" ? invoice.amount_paid : 0;
    const paymentIntent = idOf(invoice?.payments?.data?.[0]?.payment?.payment_intent);
    if (paid > 0 && paymentIntent) {
      await stripe.refunds.create(
        { payment_intent: paymentIntent, reason: "requested_by_customer", metadata: { sellio_outlet_request: requestId } },
        { idempotencyKey: `sellio-add-outlet-refund-${requestId}` },
      );
    }
    return { undone: true, refunded: money(paid) };
  } catch (error) {
    const message = (error as Error)?.message ?? String(error);
    console.error("add-outlet: undoing the charge failed:", message);
    await alertAdmins(admin, "Outlet charge not undone",
      `An outlet was paid for but couldn't be made, and undoing the charge failed (${message}). ` +
        `Subscription ${subscriptionId}, invoice ${idOf(invoice) ?? "unknown"}: check the Extra outlet quantity and refund by hand.`,
      { tenant_id: mainId, subscription_id: subscriptionId, invoice_id: idOf(invoice), request_id: requestId });
    return { undone: false, refunded: null };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const body = await req.json().catch(() => null);
    const shopId = typeof body?.tenantId === "string" ? body.tenantId : "";
    if (!shopId) return json({ error: "tenant_required" }, 400);

    const { admin, email } = await authorizeTenantOwner(req, shopId);
    const info = await outletInfo(admin, shopId);
    if (!info?.found) return json({ error: "shop_not_found" }, 404);
    const mainId: string = info.main;
    if (mainId !== shopId) await authorizeTenantOwner(req, mainId);

    const preview = body?.preview === true;
    const name = tidy(body?.name, 60);
    const address = tidy(body?.address, 300);
    const requestId = typeof body?.requestId === "string" ? body.requestId.trim() : "";
    const copyMenuFrom = typeof body?.copyMenuFrom === "string" && body.copyMenuFrom ? body.copyMenuFrom : null;
    if (!preview) {
      if (!name || name.length > 60) return json({ error: "outlet_name" }, 400);
      if (address.length > 300) return json({ error: "outlet_address" }, 400);
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId)) return json({ error: "request_id" }, 400);
      // A retry of a request that made its outlet already: that outlet, not charged again.
      const { data: done, error: doneError } = await admin
        .from("tenants")
        .select("id, slug, outlet_name")
        .eq("main_tenant_id", mainId)
        .eq("settings->>outlet_request_id", requestId);
      if (doneError) throw new Error("Outlet request lookup failed: " + doneError.message);
      if (done?.length) {
        return json({
          outlet: { id: done[0].id, slug: done[0].slug, outletName: done[0].outlet_name, created: false },
          charged: 0,
          extraOutlets: Number(info.extraOutlets) || 0,
        });
      }
    }

    if (!info.gate) return json({ error: "not_available" }, 403);
    if (!["growth", "pro"].includes(info.plan)) return json({ error: "plan" }, 409);
    const count = 1 + (Number(info.open) || 0);
    if (info.max != null && count >= Number(info.max)) return json({ error: "outlet_limit", max: info.max }, 409);
    if (!info.stripeSubscriptionId) return json({ error: "no_subscription" }, 409);

    const stripe = getStripeClient();
    const subscription = await retrieveSubscription(stripe, info.stripeSubscriptionId);
    if (!["active", "trialing"].includes(subscription?.status)) return json({ error: "plan_not_running" }, 409);
    if (subscription.cancel_at_period_end === true || typeof subscription.cancel_at === "number") {
      return json({ error: "plan_ending" }, 409);
    }
    const plan = await resolvePlan(stripe, subscription);
    const priceId = extraOutletPriceId(plan.tier, plan.billingCycle, planRegion(subscription));
    if (!priceId) return json({ error: "plan" }, 409);
    const before = extraOutletItem(subscription);
    // An Extra outlet item on another price (the plan changed since): Sellio sorts it out.
    if (before && idOf(before.price ?? before.plan) !== priceId) return json({ error: "billing_mismatch" }, 409);
    const quantity = (Number(before?.quantity) || 0) + 1;
    const items = before ? [{ id: before.id, quantity }] : [{ price: priceId, quantity: 1 }];
    const trial = subscription.status === "trialing";
    const renewsAt = toIso(planItem(subscription)?.current_period_end ?? (subscription as any).current_period_end ?? subscription.trial_end);
    const customer = idOf(subscription.customer) ?? undefined;

    if (preview) {
      const [today, next, price] = await Promise.all([
        stripe.invoices.createPreview({
          customer,
          subscription: subscription.id,
          subscription_details: { items, proration_behavior: "always_invoice" },
        }),
        stripe.invoices.createPreview({
          customer,
          subscription: subscription.id,
          subscription_details: { items, proration_behavior: "none" },
        }),
        stripe.prices.retrieve(priceId),
      ]);
      return json({
        preview: true,
        today: trial ? 0 : money(today?.amount_due) ?? 0,
        nextBill: money(next?.amount_due ?? next?.total),
        renewsAt,
        trial,
        currency: String(price?.currency ?? subscription.currency ?? "sgd").toUpperCase(),
        extraPrice: money(price?.unit_amount),
        cycle: plan.billingCycle,
        tier: plan.tier,
        planPrice: plan.amount,
        extraOutlets: quantity,
        count,
        max: info.max,
      });
    }

    if ((await outletNames(admin, mainId)).includes(name.toLowerCase())) {
      return json({ error: "outlet_name_taken" }, 409);
    }

    // Charged already by this request (a retry after the charge): not charged again.
    const chargedBefore = subscription.metadata?.sellio_outlet_request === requestId;
    let updated: any = subscription;
    if (!chargedBefore) {
      try {
        updated = await stripe.subscriptions.update(
          subscription.id,
          {
            items,
            proration_behavior: "always_invoice",
            payment_behavior: "error_if_incomplete",
            metadata: { sellio_outlet_request: requestId },
            expand: ["latest_invoice.payments.data.payment.payment_intent"],
          },
          { idempotencyKey: `sellio-add-outlet-${requestId}` },
        );
      } catch (error: any) {
        const declined = error?.type === "StripeCardError" || error?.code === "card_declined" ||
          error?.raw?.code === "card_declined" || error?.statusCode === 402;
        console.warn("add-outlet: the charge failed:", error?.message);
        return json({
          error: declined ? "payment_failed" : "billing_failed",
          message: declined ? error?.message ?? null : null,
        }, declined ? 402 : 502);
      }
    }

    const pictures = await copyOutletPictures(admin, mainId, copyMenuFrom, requestId);
    const { data: made, error: makeError } = await admin.rpc("create_outlet", {
      p_main: mainId,
      p_outlet_name: name,
      p_address: address || null,
      p_copy_menu_from: copyMenuFrom,
      p_actor_email: email,
      p_request_id: requestId,
    });
    if (makeError || !made?.id) {
      console.error("add-outlet: making the outlet failed:", makeError?.message, makeError?.hint);
      const undo = chargedBefore
        ? { undone: false, refunded: null }
        : await undoCharge({ stripe, admin, subscriptionId: subscription.id, before, updated, mainId, requestId });
      return json({ error: makeError?.hint || "not_created", undone: undo.undone, refunded: undo.refunded }, 409);
    }

    const extraOutlets = updated?.items?.data
      ? updated.items.data.filter(isExtraOutletItem).reduce((n: number, item: any) => n + (Number(item.quantity) || 0), 0)
      : quantity;
    await saveExtraOutlets(admin, mainId, extraOutlets).catch((error: Error) =>
      console.warn("add-outlet: extra outlets not saved (the webhook will):", error.message)
    );
    const invoice = typeof updated?.latest_invoice === "object" ? updated.latest_invoice : null;
    return json({
      outlet: made,
      charged: chargedBefore || trial ? 0 : money(invoice?.amount_paid) ?? 0,
      trial,
      extraOutlets,
      pictures,
    });
  } catch (error: any) {
    if (error instanceof Response) {
      return new Response(await error.text(), { status: error.status, headers: corsHeaders });
    }
    console.error("add-outlet failed:", error?.message);
    return json({ error: "failed" }, 500);
  }
});
