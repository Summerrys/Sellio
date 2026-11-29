// The referral coins a shop's owner has already seen arrive, on this device (Refer & earn; Alvin,
// 29 Nov 2026: "when the coin is being deposited into my account, make it animate", option C:
// the celebration sheet). Kept per shop as referral_overview's coin count. The first time a device
// sees a shop, what it has counts as seen, so old coins aren't celebrated again on a new phone.

const key = (tenantId) => `sellio:coins-seen:${tenantId}`;
const whole = (value) => Math.max(0, Math.floor(Number(value) || 0));

function storage(browser) {
  try { return browser?.localStorage ?? null; } catch { return null; }
}

export function markCoinsSeen(tenantId, coins, browser = globalThis.window) {
  if (!tenantId) return;
  try { storage(browser)?.setItem(key(tenantId), String(whole(coins))); } catch { /* private mode */ }
}

// { from, to, coins, kind } when coins arrived since this device last looked, else null. kind:
// 'seller' or 'business' when the new coins are exactly one home seller's or one business's
// amount (referral_overview's coins.free / coins.merchant), else null.
export function coinsArrived(tenantId, earned, amounts = {}, browser = globalThis.window) {
  if (!tenantId) return null;
  const to = whole(earned);
  let seen = null;
  try { seen = storage(browser)?.getItem(key(tenantId)) ?? null; } catch { seen = null; }
  if (seen === null || !/^\d+$/.test(seen)) {
    markCoinsSeen(tenantId, to, browser);
    return null;
  }
  const from = whole(seen);
  if (to <= from) {
    if (to < from) markCoinsSeen(tenantId, to, browser);
    return null;
  }
  const coins = to - from;
  const kind = coins === whole(amounts.free) && coins !== whole(amounts.merchant) ? 'seller'
    : coins === whole(amounts.merchant) && coins !== whole(amounts.free) ? 'business' : null;
  return { from, to, coins, kind };
}
