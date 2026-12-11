// deno test supabase/functions/stripe-webhook/_shared/billing.test.ts
// (from the app root: DENO_NO_PACKAGE_JSON=1 deno test -A --no-config --node-modules-dir=none …)
import { deepStrictEqual as assertEquals } from "node:assert/strict";
import { computeGracePeriod, hasBeenPaid } from "./billing.ts";

const FAILED_AT = Date.UTC(2026, 10, 15, 19, 31, 0);
const DAY_MS = 86_400_000;

Deno.test("computeGracePeriod: never paid → none", () => {
  assertEquals(computeGracePeriod({ status: "past_due", anchorMs: FAILED_AT, existingGrace: null, everPaid: false }), null);
  // An end the old rule gave isn't carried on (the database keeps what it has when given null).
  assertEquals(computeGracePeriod({ status: "past_due", anchorMs: FAILED_AT, existingGrace: "2026-11-21T18:31:30+00:00", everPaid: false }), null);
});

Deno.test("computeGracePeriod: paid before → 3 days from the first failure, never moved", () => {
  assertEquals(
    computeGracePeriod({ status: "past_due", anchorMs: FAILED_AT, existingGrace: null, everPaid: true }),
    new Date(FAILED_AT + 3 * DAY_MS).toISOString(),
  );
  assertEquals(
    computeGracePeriod({ status: "past_due", anchorMs: FAILED_AT + 2 * DAY_MS, existingGrace: "2026-11-18T19:31:00Z", everPaid: true }),
    "2026-11-18T19:31:00.000Z",
  );
});

Deno.test("computeGracePeriod: not past due → none", () => {
  for (const status of ["trial", "active", "suspended", "cancelled"]) {
    assertEquals(computeGracePeriod({ status, anchorMs: FAILED_AT, existingGrace: "2026-11-18T19:31:00Z", everPaid: true }), null);
  }
});

function fakeStripe(pages: { amount_paid: number }[][]) {
  const asked: Record<string, unknown>[] = [];
  let page = 0;
  return {
    asked,
    invoices: {
      list: (params: Record<string, unknown>) => {
        asked.push(params);
        const data = (pages[page] ?? []).map((invoice, i) => ({ id: `in_${page}_${i}`, ...invoice }));
        page++;
        return Promise.resolve({ object: "list", data, has_more: page < pages.length });
      },
    },
  };
}

Deno.test("hasBeenPaid: only a paid invoice above zero counts", async () => {
  assertEquals(await hasBeenPaid(fakeStripe([[]]), "sub_1"), false);
  assertEquals(await hasBeenPaid(fakeStripe([[{ amount_paid: 0 }]]), "sub_1"), false);
  assertEquals(await hasBeenPaid(fakeStripe([[{ amount_paid: 0 }, { amount_paid: 3900 }]]), "sub_1"), true);
  assertEquals(await hasBeenPaid(fakeStripe([[{ amount_paid: 3900 }]]), null), false);

  const stripe = fakeStripe([[{ amount_paid: 0 }], [{ amount_paid: 1800 }]]);
  assertEquals(await hasBeenPaid(stripe, "sub_1"), true);
  assertEquals(stripe.asked, [
    { subscription: "sub_1", status: "paid", limit: 100 },
    { subscription: "sub_1", status: "paid", limit: 100, starting_after: "in_0_0" },
  ]);
});

// Outlets (11 Dec 2026): a subscription with an "Extra outlet" item.
import { resolvePlan } from "./billing.ts";
import { EXTRA_OUTLET_PRICES, extraOutletPriceId, planRegion } from "./outlets.ts";

const planPrice = (id: string, amount: number, metadata: Record<string, string>) => ({
  id, unit_amount: amount, currency: "sgd", recurring: { interval: "month" }, metadata, product: { id: "prod_plan", metadata: {} },
});
const outletPrice = { id: EXTRA_OUTLET_PRICES["pro:monthly:SG"], unit_amount: 8900, currency: "sgd", recurring: { interval: "month" },
  metadata: { kind: "extra_outlet", for_plan: "pro" }, product: "prod_Vn6pPLcjjE91zF" };

Deno.test("resolvePlan: the plan item, wherever it is, and the extra outlets", async () => {
  const subscription = { items: { data: [
    { price: outletPrice, quantity: 2, current_period_start: 1, current_period_end: 2 },
    { price: planPrice("price_1UQssiRF2IZPNHjuRjRWx7sP", 11900, { plan: "pro", plan_key: "pro_monthly" }), quantity: 1 },
  ] } };
  const plan = await resolvePlan({} as any, subscription);
  assertEquals([plan.tier, plan.amount, plan.priceId, plan.billingCycle, plan.extraOutlets],
    ["pro", 119, "price_1UQssiRF2IZPNHjuRjRWx7sP", "monthly", 2]);
});

Deno.test("resolvePlan: no extra outlets → 0", async () => {
  const subscription = { items: { data: [
    { price: planPrice("price_1UQssiRF2IZPNHjuRjRWx7sP", 11900, { plan: "pro" }), quantity: 1 },
  ] } };
  assertEquals((await resolvePlan({} as any, subscription)).extraOutlets, 0);
});

Deno.test("extra outlet prices: by plan, cycle and region", () => {
  const indonesia = { items: { data: [{ price: planPrice("price_1Uaup5RF2IZPNHju2ZsBv8yg", 5600, { plan: "pro", region: "ID" }) }] } };
  const singapore = { items: { data: [{ price: planPrice("price_1UQssiRF2IZPNHjuRjRWx7sP", 11900, { plan: "pro" }) }] } };
  assertEquals(planRegion(indonesia), "ID");
  assertEquals(planRegion(singapore), "SG");
  assertEquals(extraOutletPriceId("pro", "monthly", "ID"), "price_1UlWc4RF2IZPNHju1RxGvDnD");
  assertEquals(extraOutletPriceId("growth", "yearly", "SG"), "price_1UlWc2RF2IZPNHjuLVaEconI");
  assertEquals(extraOutletPriceId("starter", "monthly", "SG"), null);
  assertEquals(extraOutletPriceId(null, "monthly", "SG"), null);
});
