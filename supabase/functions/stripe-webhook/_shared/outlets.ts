// Extra outlets on a main outlet's Stripe subscription (Alvin, 11 Dec 2026). The subscription
// has its plan item and, once the shop has extra outlets, one "Extra outlet" item whose quantity
// is how many. The price follows the plan, its billing cycle and its region (Indonesia's plans
// have their own prices). All in SGD, like the plans, so they can share a subscription.
// Used by the webhook (billing.ts), add-outlet and remove-outlet.
export const EXTRA_OUTLET_PRODUCT = "prod_Vn6pPLcjjE91zF";

export const EXTRA_OUTLET_PRICES: Record<string, string> = {
  "growth:monthly:SG": "price_1UlWc1RF2IZPNHjuQIfxQzSs", // S$59 a month
  "growth:yearly:SG": "price_1UlWc2RF2IZPNHjuLVaEconI", // S$590 a year
  "pro:monthly:SG": "price_1UlWc2RF2IZPNHjuIhCP4pC0", // S$89 a month
  "pro:yearly:SG": "price_1UlWc3RF2IZPNHjufh3T2G9b", // S$890 a year
  "growth:monthly:ID": "price_1UlWc3RF2IZPNHjuybzgOGZ9", // S$26 a month
  "growth:yearly:ID": "price_1UlWc4RF2IZPNHjulHIQyq0T", // S$260 a year
  "pro:monthly:ID": "price_1UlWc4RF2IZPNHju1RxGvDnD", // S$42 a month
  "pro:yearly:ID": "price_1UlWc5RF2IZPNHjuCB7ACmj0", // S$420 a year
};

const EXTRA_OUTLET_PRICE_IDS = new Set(Object.values(EXTRA_OUTLET_PRICES));

function idOf(value: any): string | null {
  return typeof value === "string" ? value : value?.id ?? null;
}

function priceOf(item: any) {
  return item?.price ?? item?.plan ?? null;
}

export function isExtraOutletItem(item: any) {
  const price = priceOf(item);
  const priceId = idOf(price);
  if (priceId && EXTRA_OUTLET_PRICE_IDS.has(priceId)) return true;
  if (price?.metadata?.kind === "extra_outlet") return true;
  return idOf(price?.product) === EXTRA_OUTLET_PRODUCT;
}

function itemsOf(subscription: any): any[] {
  return subscription?.items?.data ?? [];
}

// The plan's item (never an extra outlet's).
export function planItem(subscription: any) {
  const items = itemsOf(subscription);
  return items.find((item) => !isExtraOutletItem(item)) ?? items[0] ?? null;
}

export function extraOutletItem(subscription: any) {
  return itemsOf(subscription).find(isExtraOutletItem) ?? null;
}

export function extraOutletCount(subscription: any) {
  return itemsOf(subscription)
    .filter(isExtraOutletItem)
    .reduce((sum, item) => sum + (Number(item?.quantity) || 0), 0);
}

// The region of a plan price: Indonesia's prices are marked region ID; every other one is SG
// (Malaysia's shops pay the Singapore prices).
export function planRegion(subscription: any) {
  return priceOf(planItem(subscription))?.metadata?.region === "ID" ? "ID" : "SG";
}

export function extraOutletPriceId(tier: string | null, cycle: string | null, region: string) {
  if (!tier || !cycle) return null;
  return EXTRA_OUTLET_PRICES[`${tier}:${cycle}:${region === "ID" ? "ID" : "SG"}`] ?? null;
}
