// remove-outlet: an extra outlet comes off the bill and closes (Alvin, 11 Dec 2026).
//   { outletId } → the main outlet's subscription has one Extra outlet less, the unused part of
//   this billing period credited to the next bill (create_prorations); then the outlet closes
//   (public.close_outlet: it stops selling, leaves its store page and the outlet list, its logins
//   stop; nothing is deleted). The main outlet can't be removed.
// The main's owner (or a Sellio admin) only. Deploy with the paths from supabase/functions/:
// remove-outlet/index.ts, reconcile-billing/_shared/auth.ts, stripe-webhook/_shared/billing.ts and
// stripe-webhook/_shared/outlets.ts; entrypoint remove-outlet/index.ts; verify_jwt on.
import { authorizeTenantOwner } from "../reconcile-billing/_shared/auth.ts";
import { getStripeClient, retrieveSubscription, saveExtraOutlets } from "../stripe-webhook/_shared/billing.ts";
import { extraOutletItem } from "../stripe-webhook/_shared/outlets.ts";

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
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const body = await req.json().catch(() => null);
    const outletId = typeof body?.outletId === "string" ? body.outletId : "";
    if (!outletId) return json({ error: "outlet_required" }, 400);

    const { admin, email } = await authorizeTenantOwner(req, outletId);
    const { data: info, error: infoError } = await admin.rpc("outlet_info", { p_tenant_id: outletId });
    if (infoError) throw new Error("Outlet lookup failed: " + infoError.message);
    if (!info?.found) return json({ error: "outlet_not_found" }, 404);
    if (!info.isOutlet) return json({ error: "main_outlet" }, 409);
    await authorizeTenantOwner(req, info.main);
    if (info.closed) return json({ closed: true, already: true });

    // Off the bill: one Extra outlet less (none left: the item goes). A retry after this step
    // (the subscription is marked with this outlet) doesn't take another one off.
    let extraOutlets: number | null = null;
    let billingChanged = false;
    let stripe: any = null;
    let subscriptionId: string | null = info.stripeSubscriptionId ?? null;
    let item: any = null;
    if (subscriptionId) {
      stripe = getStripeClient();
      const subscription = await retrieveSubscription(stripe, subscriptionId);
      item = extraOutletItem(subscription);
      const quantity = Number(item?.quantity) || 0;
      const alreadyOff = subscription?.metadata?.sellio_outlet_removed === outletId;
      if (item && quantity > 0 && !alreadyOff && !["canceled", "incomplete_expired"].includes(subscription.status)) {
        const left = quantity - 1;
        await stripe.subscriptions.update(
          subscriptionId,
          {
            items: left > 0 ? [{ id: item.id, quantity: left }] : [{ id: item.id, deleted: true }],
            proration_behavior: "create_prorations",
            metadata: { sellio_outlet_removed: outletId },
          },
          { idempotencyKey: `sellio-remove-outlet-${outletId}` },
        );
        extraOutlets = left;
        billingChanged = true;
      } else {
        extraOutlets = quantity;
      }
    }

    const { data: closed, error: closeError } = await admin.rpc("close_outlet", { p_outlet: outletId, p_actor_email: email });
    if (closeError) {
      console.error("remove-outlet: closing failed:", closeError.message);
      // Back on the bill as it was (the credit and this charge cancel out on the next bill).
      if (billingChanged && stripe && subscriptionId && item) {
        try {
          await stripe.subscriptions.update(
            subscriptionId,
            {
              items: [item.quantity > 1 ? { id: item.id, quantity: item.quantity } : { price: item.price?.id ?? item.price, quantity: 1 }],
              proration_behavior: "create_prorations",
              metadata: { sellio_outlet_removed: "" },
            },
            { idempotencyKey: `sellio-remove-outlet-undo-${outletId}` },
          );
        } catch (error) {
          console.error("remove-outlet: putting the outlet back on the bill failed:", (error as Error).message);
          await admin.rpc("alert_sellio_admins", {
            p_type: "billing_outlets",
            p_title: "Outlet removal half done",
            p_message: `An outlet was taken off the bill but couldn't be closed (${closeError.message}), and putting it back on ` +
              `the bill failed. Subscription ${subscriptionId}: check the Extra outlet quantity.`,
            p_data: { tenant_id: info.main, outlet_id: outletId, subscription_id: subscriptionId },
          });
        }
      }
      return json({ error: closeError.hint || "not_closed" }, 409);
    }

    if (extraOutlets !== null) {
      await saveExtraOutlets(admin, info.main, extraOutlets).catch((error: Error) =>
        console.warn("remove-outlet: extra outlets not saved (the webhook will):", error.message)
      );
    }
    return json({ closed: true, already: Boolean(closed?.already), extraOutlets, billingChanged });
  } catch (error: any) {
    if (error instanceof Response) {
      return new Response(await error.text(), { status: error.status, headers: corsHeaders });
    }
    console.error("remove-outlet failed:", error?.message);
    return json({ error: "failed" }, 500);
  }
});
