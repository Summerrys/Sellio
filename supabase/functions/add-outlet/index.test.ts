// add-outlet and remove-outlet end to end, with Supabase and Stripe answered by the webhook's test
// harness.
//   DENO_NO_PACKAGE_JSON=1 deno test -A --no-config --node-modules-dir=none supabase/functions/add-outlet/index.test.ts
import { deepStrictEqual as assertEquals, ok as assert } from "node:assert/strict";
import { DAY, install, loadHandler, NOW, type Row, world, type World } from "../stripe-webhook/_test/harness.ts";
import { EXTRA_OUTLET_PRICES } from "../stripe-webhook/_shared/outlets.ts";

const addHandler = await loadHandler(() => import("./index.ts"));
const removeHandler = await loadHandler(() => import("../remove-outlet/index.ts"));

const PRO_MONTHLY = "price_1UQssiRF2IZPNHjuRjRWx7sP";
const EXTRA = EXTRA_OUTLET_PRICES["pro:monthly:SG"];
const planPrice = {
  id: PRO_MONTHLY, object: "price", unit_amount: 11900, currency: "sgd", recurring: { interval: "month" },
  metadata: { plan: "pro", plan_key: "pro_monthly" }, product: { id: "prod_UYE8znfq2HUTki", metadata: { plan: "pro" } },
};
const extraPrice = {
  id: EXTRA, object: "price", unit_amount: 8900, currency: "sgd", recurring: { interval: "month" },
  metadata: { kind: "extra_outlet", for_plan: "pro" }, product: "prod_Vn6pPLcjjE91zF",
};

function sub(options: { status?: string; extra?: number; metadata?: Row } = {}) {
  const items: Row[] = [{ id: "si_plan", quantity: 1, price: planPrice, current_period_end: NOW + 20 * DAY }];
  if (options.extra) items.push({ id: "si_extra", quantity: options.extra, price: extraPrice, current_period_end: NOW + 20 * DAY });
  return {
    id: "sub_1", object: "subscription", status: options.status ?? "active", customer: "cus_1", currency: "sgd",
    metadata: options.metadata ?? {}, cancel_at_period_end: false, cancel_at: null, latest_invoice: null,
    items: { object: "list", data: items },
  };
}

function info(overrides: Row = {}) {
  return {
    found: true, id: "main_1", isOutlet: false, closed: false, outletName: "Bugis", main: "main_1", mainName: "Kopi Corner",
    country: "Singapore", plan: "pro", tier: "pro", cycle: "monthly", status: "active", stripeSubscriptionId: "sub_1",
    extraOutlets: 1, open: 1, max: 10, gate: true, ...overrides,
  };
}

function shop(options: {
  email?: string;
  info?: Row;
  subscription?: Row;
  createOutlet?: Row | Error;
  closeOutlet?: Row | Error;
  stripeAnswer?: World["stripeAnswer"];
  storageAnswer?: World["storageAnswer"];
  pictures?: { from: string; to: string }[] | Error;
  tenants?: Row[];
} = {}) {
  const outletInfo = info(options.info);
  return world({
    authEmail: options.email ?? "owner@example.com",
    tables: {
      tenant_users: ["main_1", "outlet_1", "outlet_closed"].map((tenant) => ({
        id: `tu_${tenant}`, tenant_id: tenant, user_email: "Owner@Example.com", status: "active", is_owner: true,
      })),
      super_admins: [],
      subscriptions: [{ tenant_id: "main_1", billed_by_tenant_id: null, extra_outlets: 1 }],
      tenants: options.tenants ?? [
        { id: "main_1", outlet_name: null, settings: { branch_name: "Bugis" } },
        { id: "outlet_1", main_tenant_id: "main_1", outlet_name: "Tampines", settings: { branch_name: "Tampines", outlet_request_id: "req-earlier-1" }, outlet_closed_at: null },
      ],
    },
    rpcAnswer: (fn, args) => {
      if (fn === "outlet_info") {
        if (args.p_tenant_id === "outlet_1") return { ...outletInfo, id: "outlet_1", isOutlet: true, outletName: "Tampines" };
        if (args.p_tenant_id === "outlet_closed") return { ...outletInfo, id: "outlet_closed", isOutlet: true, closed: true };
        return outletInfo;
      }
      if (fn === "create_outlet") return options.createOutlet ?? { id: "outlet_new", slug: "kopi-corner-jurong-east", outletName: args.p_outlet_name, items: 3, created: true };
      if (fn === "close_outlet") return options.closeOutlet ?? { closed: true, already: false };
      if (fn === "outlet_picture_plan") {
        if (options.pictures instanceof Error) return options.pictures;
        return { outletId: "outlet_new", pictures: options.pictures ?? [] };
      }
      if (fn === "alert_sellio_admins") return 2;
      return undefined;
    },
    stripe: {
      subscriptions: { sub_1: options.subscription ?? sub({ extra: 1 }) },
      prices: { [EXTRA]: extraPrice },
    },
    storageAnswer: options.storageAnswer,
    stripeAnswer: options.stripeAnswer ?? ((path, form) => {
      if (path === "/v1/invoices/create_preview") {
        return form.get("subscription_details[proration_behavior]") === "always_invoice"
          ? { object: "invoice", amount_due: 5933 }
          : { object: "invoice", amount_due: 29700, total: 29700 };
      }
      if (path === "/v1/subscriptions/sub_1") {
        const quantity = Number(form.get("items[0][quantity]") ?? 0);
        return {
          ...sub({ extra: form.get("items[0][deleted]") ? 0 : quantity }),
          latest_invoice: { id: "in_p", amount_paid: 5933, payments: { data: [{ payment: { type: "payment_intent", payment_intent: { id: "pi_1" } } }] } },
        };
      }
      if (path === "/v1/refunds") return { id: "re_1", object: "refund" };
      return undefined;
    }),
  });
}

async function call(handler: (req: Request) => Promise<Response>, w: World, body: Row) {
  install(w);
  const res = await handler(new Request("http://outlets.test/", {
    method: "POST",
    headers: { Authorization: "Bearer owner-session", "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json() };
}

const add = (w: World, body: Row) => call(addHandler, w, body);
const remove = (w: World, body: Row) => call(removeHandler, w, body);
const posts = (w: World, path: string) => w.stripePosts.filter((p) => p.path === path);
const rpc = (w: World, fn: string) => w.rpcs.filter((r) => r.fn === fn);

Deno.test("add-outlet preview: today's amount and the next bill from Stripe, with the outlet's price", async () => {
  const w = shop();
  const result = await add(w, { tenantId: "main_1", preview: true });
  assertEquals(result.status, 200);
  assertEquals([result.body.today, result.body.nextBill, result.body.extraPrice, result.body.count, result.body.max, result.body.extraOutlets],
    [59.33, 297, 89, 2, 10, 2]);
  const previews = posts(w, "/v1/invoices/create_preview");
  assertEquals(previews.map((p) => p.form.get("subscription_details[proration_behavior]")).sort(), ["always_invoice", "none"]);
  assertEquals(previews[0].form.get("subscription_details[items][0][id]"), "si_extra");
  assertEquals(previews[0].form.get("subscription_details[items][0][quantity]"), "2");
  assertEquals(posts(w, "/v1/subscriptions/sub_1").length, 0, "nothing charged");
});

Deno.test("add-outlet: the first extra outlet adds the item, charged now, then the outlet is made", async () => {
  const w = shop({ subscription: sub(), info: { open: 0, extraOutlets: 0 } });
  const result = await add(w, { tenantId: "main_1", name: "  Jurong   East ", address: "JEM, #B1-12", copyMenuFrom: "main_1", requestId: "req-abcdef12" });
  assertEquals(result.status, 200, JSON.stringify(result.body));
  const [update] = posts(w, "/v1/subscriptions/sub_1");
  assertEquals(update.form.get("items[0][price]"), EXTRA);
  assertEquals(update.form.get("items[0][quantity]"), "1");
  assertEquals(update.form.get("proration_behavior"), "always_invoice");
  assertEquals(update.form.get("payment_behavior"), "error_if_incomplete");
  assertEquals(update.form.get("metadata[sellio_outlet_request]"), "req-abcdef12");
  assertEquals(update.idempotencyKey, "sellio-add-outlet-req-abcdef12");
  const [made] = rpc(w, "create_outlet");
  assertEquals(made.args, {
    p_main: "main_1", p_outlet_name: "Jurong East", p_address: "JEM, #B1-12", p_copy_menu_from: "main_1",
    p_actor_email: "owner@example.com", p_request_id: "req-abcdef12",
  });
  assertEquals([result.body.outlet.id, result.body.charged, result.body.extraOutlets], ["outlet_new", 59.33, 1]);
  assertEquals(w.tables.subscriptions[0].extra_outlets, 1);
});

Deno.test("add-outlet from an outlet: one more on the main's existing item", async () => {
  const w = shop();
  const result = await add(w, { tenantId: "outlet_1", name: "Jurong East", requestId: "req-abcdef13" });
  assertEquals(result.status, 200, JSON.stringify(result.body));
  const [update] = posts(w, "/v1/subscriptions/sub_1");
  assertEquals([update.form.get("items[0][id]"), update.form.get("items[0][quantity]")], ["si_extra", "2"]);
  assertEquals(rpc(w, "create_outlet")[0].args.p_main, "main_1");
});

Deno.test("add-outlet: a declined card changes nothing", async () => {
  const w = shop({
    stripeAnswer: (path) => path === "/v1/subscriptions/sub_1"
      ? { error: { type: "card_error", code: "card_declined", message: "Your card was declined." }, status: 402 }
      : undefined,
  });
  const result = await add(w, { tenantId: "main_1", name: "Jurong East", requestId: "req-abcdef14" });
  assertEquals(result.status, 402);
  assertEquals(result.body, { error: "payment_failed", message: "Your card was declined." });
  assertEquals(rpc(w, "create_outlet").length, 0);
});

Deno.test("add-outlet: the outlet can't be made → the item back and the payment refunded", async () => {
  const w = shop({ subscription: sub(), info: { open: 0 }, createOutlet: new Error("boom") });
  const result = await add(w, { tenantId: "main_1", name: "Jurong East", requestId: "req-abcdef15" });
  assertEquals(result.status, 409);
  assertEquals([result.body.undone, result.body.refunded], [true, 59.33]);
  const updates = posts(w, "/v1/subscriptions/sub_1");
  assertEquals(updates.length, 2);
  assertEquals([updates[1].form.get("items[0][id]"), updates[1].form.get("items[0][deleted]"), updates[1].form.get("proration_behavior")],
    ["si_extra", "true", "none"]);
  const [refund] = posts(w, "/v1/refunds");
  assertEquals([refund.form.get("payment_intent"), refund.idempotencyKey], ["pi_1", "sellio-add-outlet-refund-req-abcdef15"]);
});

Deno.test("add-outlet: refusals before any charge", async () => {
  const cases: [string, Parameters<typeof shop>[0], Row, number, string][] = [
    ["not the owner", { email: "someone@else.com" }, {}, 403, ""],
    ["not on the test list yet", { info: { gate: false } }, {}, 403, "not_available"],
    ["Starter", { info: { plan: "starter" } }, {}, 409, "plan"],
    ["the plan's outlets all used", { info: { open: 9 } }, {}, 409, "outlet_limit"],
    ["a name the business has", {}, { name: "tampines" }, 409, "outlet_name_taken"],
    ["the main's own branch name", {}, { name: "BUGIS" }, 409, "outlet_name_taken"],
    ["no name", {}, { name: "  " }, 400, "outlet_name"],
    ["a plan that's ending", { subscription: { ...sub({ extra: 1 }), cancel_at: NOW + DAY } }, {}, 409, "plan_ending"],
    ["a plan that isn't running", { subscription: sub({ status: "past_due", extra: 1 }) }, {}, 409, "plan_not_running"],
  ];
  for (const [label, options, body, status, error] of cases) {
    const w = shop(options);
    const result = await add(w, { tenantId: "main_1", name: "Jurong East", requestId: "req-abcdef16", ...body });
    assertEquals(result.status, status, label + ": " + JSON.stringify(result.body));
    if (error) assertEquals(result.body.error, error, label);
    assertEquals(posts(w, "/v1/subscriptions/sub_1").length, 0, label + ": nothing charged");
    assertEquals(rpc(w, "create_outlet").length, 0, label + ": nothing made");
  }
});

Deno.test("add-outlet: a retry of a request that made its outlet → that outlet, not charged again", async () => {
  const w = shop();
  const result = await add(w, { tenantId: "main_1", name: "Tampines", requestId: "req-earlier-1" });
  assertEquals(result.status, 200);
  assertEquals([result.body.outlet.id, result.body.outlet.created, result.body.charged], ["outlet_1", false, 0]);
  assertEquals(w.stripePosts.length, 0);
});

Deno.test("add-outlet: a retry after the charge but before the outlet → made, not charged again", async () => {
  const w = shop({ subscription: sub({ extra: 2, metadata: { sellio_outlet_request: "req-abcdef17" } }) });
  const result = await add(w, { tenantId: "main_1", name: "Jurong East", requestId: "req-abcdef17" });
  assertEquals(result.status, 200, JSON.stringify(result.body));
  assertEquals(posts(w, "/v1/subscriptions/sub_1").length, 0);
  assertEquals(rpc(w, "create_outlet").length, 1);
  assertEquals(result.body.charged, 0);
});

Deno.test("add-outlet in a free trial: nothing charged today", async () => {
  const w = shop({ subscription: sub({ status: "trialing", extra: 1 }), info: { status: "trial" } });
  const preview = await add(w, { tenantId: "main_1", preview: true });
  assertEquals([preview.body.today, preview.body.trial], [0, true]);
  const result = await add(w, { tenantId: "main_1", name: "Jurong East", requestId: "req-abcdef18" });
  assertEquals([result.status, result.body.charged, result.body.trial], [200, 0, true]);
});

Deno.test("remove-outlet: one extra outlet less, credited to the next bill, then closed", async () => {
  const w = shop({ subscription: sub({ extra: 2 }), info: { open: 2 } });
  const result = await remove(w, { outletId: "outlet_1" });
  assertEquals(result.status, 200, JSON.stringify(result.body));
  const [update] = posts(w, "/v1/subscriptions/sub_1");
  assertEquals([update.form.get("items[0][id]"), update.form.get("items[0][quantity]"), update.form.get("proration_behavior")],
    ["si_extra", "1", "create_prorations"]);
  assertEquals(update.form.get("metadata[sellio_outlet_removed]"), "outlet_1");
  assertEquals(rpc(w, "close_outlet")[0].args, { p_outlet: "outlet_1", p_actor_email: "owner@example.com" });
  assertEquals([result.body.closed, result.body.extraOutlets], [true, 1]);
  assertEquals(w.tables.subscriptions[0].extra_outlets, 1);
});

Deno.test("remove-outlet: the last extra outlet takes the item off", async () => {
  const w = shop({ subscription: sub({ extra: 1 }) });
  const result = await remove(w, { outletId: "outlet_1" });
  assertEquals(result.status, 200);
  const [update] = posts(w, "/v1/subscriptions/sub_1");
  assertEquals([update.form.get("items[0][id]"), update.form.get("items[0][deleted]")], ["si_extra", "true"]);
  assertEquals(result.body.extraOutlets, 0);
});

Deno.test("remove-outlet: the main, a closed outlet, a retry, a stranger", async () => {
  let w = shop();
  assertEquals((await remove(w, { outletId: "main_1" })).body.error, "main_outlet");
  w = shop();
  const closed = await remove(w, { outletId: "outlet_closed" });
  assertEquals(closed.body, { closed: true, already: true });
  assertEquals(w.stripePosts.length, 0);
  w = shop({ subscription: sub({ extra: 1, metadata: { sellio_outlet_removed: "outlet_1" } }) });
  const retry = await remove(w, { outletId: "outlet_1" });
  assertEquals(retry.status, 200);
  assertEquals(posts(w, "/v1/subscriptions/sub_1").length, 0, "not taken off twice");
  assertEquals(rpc(w, "close_outlet").length, 1);
  w = shop({ email: "someone@else.com" });
  assertEquals((await remove(w, { outletId: "outlet_1" })).status, 403);
  assert(w.stripePosts.length === 0);
});

const PICTURES = [
  { from: "main_1/logo/1.webp", to: "outlet_new/logo/1.webp" },
  { from: "main_1/products/a.jpg", to: "outlet_new/products/a.jpg" },
  { from: "main_1/descriptions/d.webp", to: "outlet_new/descriptions/d.webp" },
];
const copies = (w: World) => w.storageCalls.filter((c) => c.method === "POST" && c.path === "/object/copy");

Deno.test("add-outlet copies the pictures the new outlet will show into its own folder, after the charge and before it's made", async () => {
  const w = shop({ pictures: PICTURES });
  const result = await add(w, { tenantId: "main_1", name: "Jurong East", copyMenuFrom: "main_1", requestId: "outlet-req-pictures-1" });
  assertEquals(result.status, 200);
  assertEquals(result.body.pictures, { copied: 3, failed: 0 });
  assertEquals(rpc(w, "outlet_picture_plan").map((r) => r.args), [{ p_main: "main_1", p_copy_menu_from: "main_1", p_request_id: "outlet-req-pictures-1" }]);
  assertEquals(copies(w).map((c) => c.body), PICTURES.map(({ from, to }) => ({ bucketId: "product-images", sourceKey: from, destinationKey: to })));
  // In order: charged, pictures planned and copied, then made.
  const order = w.rpcs.map((r) => r.fn).filter((fn) => ["outlet_picture_plan", "create_outlet"].includes(fn));
  assertEquals(order, ["outlet_picture_plan", "create_outlet"]);
  assertEquals(posts(w, "/v1/subscriptions/sub_1").length, 1);
  assertEquals(rpc(w, "alert_sellio_admins").length, 0);
});

Deno.test("add-outlet: a picture copied by an earlier try counts as copied; one that fails keeps its original and the admins are told", async () => {
  const w = shop({
    pictures: PICTURES,
    storageAnswer: (call) => {
      if (call.body?.sourceKey === "main_1/logo/1.webp") return { status: 400, body: { statusCode: "409", error: "Duplicate", message: "The resource already exists" } };
      if (call.body?.sourceKey === "main_1/products/a.jpg") return { status: 500, body: { statusCode: "500", error: "internal", message: "storage is down" } };
      return undefined;
    },
  });
  const result = await add(w, { tenantId: "main_1", name: "Jurong East", copyMenuFrom: "main_1", requestId: "outlet-req-pictures-2" });
  assertEquals(result.status, 200, "the outlet is still made");
  assertEquals(result.body.pictures, { copied: 2, failed: 1 });
  assertEquals(rpc(w, "create_outlet").length, 1);
  const alerts = rpc(w, "alert_sellio_admins");
  assertEquals(alerts.length, 1);
  assertEquals(alerts[0].args.p_type, "outlet_pictures");
  assertEquals(alerts[0].args.p_title, "Outlet pictures not copied");
  assertEquals(alerts[0].args.p_data.failed.map((f: Row) => f.from), ["main_1/products/a.jpg"]);
});

Deno.test("add-outlet: no picture plan (the database refused): the outlet is made with the original links", async () => {
  const w = shop({ pictures: new Error("boom") });
  const result = await add(w, { tenantId: "main_1", name: "Jurong East", requestId: "outlet-req-pictures-3" });
  assertEquals(result.status, 200);
  assertEquals(result.body.pictures, { copied: 0, failed: 0 });
  assertEquals(copies(w), []);
  assertEquals(rpc(w, "create_outlet").length, 1);
});

Deno.test("add-outlet: a preview, a declined card or a retry of a made outlet copies nothing", async () => {
  let w = shop({ pictures: PICTURES });
  await add(w, { tenantId: "main_1", preview: true });
  assertEquals([rpc(w, "outlet_picture_plan").length, copies(w).length], [0, 0]);

  w = shop({
    pictures: PICTURES,
    stripeAnswer: (path) => path === "/v1/subscriptions/sub_1"
      ? { error: { type: "card_error", code: "card_declined", message: "Your card was declined." }, status: 402 }
      : undefined,
  });
  const declined = await add(w, { tenantId: "main_1", name: "Jurong East", requestId: "outlet-req-pictures-4" });
  assertEquals(declined.status, 402);
  assertEquals([rpc(w, "outlet_picture_plan").length, copies(w).length], [0, 0]);

  w = shop({ pictures: PICTURES });
  const again = await add(w, { tenantId: "main_1", name: "Tampines", requestId: "req-earlier-1" });
  assertEquals(again.body.outlet.created, false);
  assertEquals([rpc(w, "outlet_picture_plan").length, copies(w).length], [0, 0]);
});
