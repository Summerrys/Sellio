// Free shops (tenants.seller_type = 'individual'): how they sell, and the words their
// orders use. Business stores never use anything in this file.
//
// Selling settings come from the database (get_shop_selling for buyers,
// my_shop_selling for the owner; step 15). The server checks everything again:
// nothing here is trusted for prices, fees or dates.

import { formatMoney } from './money';
import { N_, localeFor } from './appText';

export const isShopTenant = (tenant) => tenant?.seller_type === 'individual';

// ── Order steps for a free shop ──────────────────────────────────────────────────
// The same order statuses as every store (pending → confirmed → preparing → ready →
// completed, or cancelled), with words that fit a home seller. A home seller can sell
// anything, so an order being made or packed is "Preparing" for all of them (the
// `food` argument is no longer used for words).
export function shopMethod(order) {
  const method = order?.fulfilment?.method;
  if (method === 'delivery' || method === 'collection') return method;
  return order?.type === 'delivery' ? 'delivery' : 'collection';
}

export function shopStatusLabel(status, method, food) {
  switch (status) {
    case 'pending': return N_('New');
    case 'confirmed': return N_('Accepted');
    case 'preparing': return N_('Preparing');
    case 'ready':
    case 'served': return method === 'delivery' ? N_('Out for delivery') : N_('Ready for collection');
    case 'completed': return method === 'delivery' ? N_('Delivered') : N_('Collected');
    case 'cancelled': return N_('Cancelled');
    default: return status || '';
  }
}

// The button that moves an order to its next step.
export function shopNextAction(status, method, food) {
  switch (status) {
    case 'pending': return { label: N_('Accept'), next: 'confirmed' };
    case 'confirmed': return { label: N_('Start preparing'), next: 'preparing' };
    case 'preparing': return { label: method === 'delivery' ? N_('Out for delivery') : N_('Ready for collection'), next: 'ready' };
    case 'ready':
    case 'served': return { label: method === 'delivery' ? N_('Mark delivered') : N_('Mark collected'), next: 'completed' };
    default: return null;
  }
}

// Tabs and counters on the Orders page.
export function shopStatusTabs(food) {
  return [
    { value: 'all', label: N_('All') },
    { value: 'pending', label: N_('New') },
    { value: 'confirmed', label: N_('Accepted') },
    { value: 'preparing', label: N_('Preparing') },
    { value: 'ready', label: N_('Ready / Out') },
    { value: 'completed', label: N_('Done') },
  ];
}

// ── Dates (a shop's day as YYYY-MM-DD, shown as it is: no time zone involved) ─────────
// locale: the owner app's (id-ID for Bahasa Indonesia), or the store page's language (localeFor).
export function formatShopDate(ymd, locale = 'en-SG') {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

// When an order was placed, in Your orders on the store page, as its language writes it:
// "1 Jan, 08:14 pm", 1月1日 下午8:14, 1 Jan, 8:14 PTG, 1 Jan, 20.14.
export function orderTime(iso, lang = 'en') {
  return new Date(iso).toLocaleDateString(localeFor(lang),
    { day: 'numeric', month: 'short', hour: lang === 'zh' || lang === 'ms' ? 'numeric' : '2-digit', minute: '2-digit' });
}

// ── Phone numbers (same rules as the server, place_shop_order) ───────────────────────
// Singapore, Malaysia and Indonesia (12 Nov 2026: 08…, 628… or +628…) mobiles.
export function normaliseBuyerPhone(raw) {
  let v = String(raw || '').replace(/[\s()-]/g, '');
  if (/^[89]\d{7}$/.test(v)) v = '+65' + v;
  else if (/^65[89]\d{7}$/.test(v)) v = '+' + v;
  else if (/^01\d{8,9}$/.test(v)) v = '+6' + v;
  else if (/^601\d{8,9}$/.test(v)) v = '+' + v;
  else if (/^08[1-9]\d{7,10}$/.test(v)) v = '+62' + v.slice(1);
  else if (/^628[1-9]\d{7,10}$/.test(v)) v = '+' + v;
  return /^\+65[89]\d{7}$/.test(v) || /^\+601\d{8,9}$/.test(v) || /^\+628[1-9]\d{7,10}$/.test(v) ? v : null;
}

// wa.me needs the number without "+".
export const whatsappLink = (phone, text) =>
  `https://wa.me/${String(phone || '').replace(/[^\d]/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

// ── Delivery charge shown to the buyer (the server works it out again) ─────────────
export function deliveryChargeFor(selling, subtotal) {
  const d = selling?.delivery;
  if (!d?.enabled || d.fee_mode !== 'extra') return 0;
  const fee = Number(d.fee) || 0;
  const freeAbove = d.free_above == null ? null : Number(d.free_above);
  if (freeAbove != null && Number(subtotal) >= freeAbove) return 0;
  return fee;
}

// Methods the buyer can choose, in a fixed order.
export function availableMethods(selling) {
  const out = [];
  if (selling?.collection?.enabled) out.push('collection');
  if (selling?.delivery?.enabled) out.push('delivery');
  return out.length ? out : ['collection'];
}

// ── A listing's own ways and delivery charge (Alvin, 1 Jan 2027) ────────────────────
// Every listing starts as its shop sells (Settings → Selling) and can have its own:
//   products.deal_methods    the ways it's offered ('collection', 'delivery'); null: as the shop.
//                            It only narrows what the shop offers.
//   products.delivery_charge its own delivery charge, for each one bought and never free; null:
//                            the shop's usual charge.
// The database refuses and prices an order by the same rules (place_shop_order).
export const WAYS = ['collection', 'delivery'];

// The ways the shop offers now.
export const shopWays = (selling) => WAYS.filter((way) => !!selling?.[way]?.enabled);

// The ways one listing is offered.
export function itemWays(item, selling) {
  const ways = shopWays(selling);
  return Array.isArray(item?.deal_methods) ? ways.filter((way) => item.deal_methods.includes(way)) : ways;
}

export const sameWays = (a, b) => a.length === b.length && a.every((way) => b.includes(way));

// The listing's own delivery charge, or null (the shop's usual one).
export function ownCharge(item) {
  const charge = Number(item?.delivery_charge);
  return item?.delivery_charge != null && charge > 0 ? charge : null;
}

// How one listing is sold: its shop's settings with the listing's own ways and charge, as explore_item
// gives an Explore page.
export function itemSelling(item, selling) {
  if (!selling) return null;
  const ways = itemWays(item, selling);
  const own = ownCharge(item);
  return {
    ...selling,
    collection: { ...selling.collection, enabled: ways.includes('collection') },
    delivery: { ...selling.delivery, enabled: ways.includes('delivery'), ...(own === null ? {} : { fee_mode: 'extra', fee: own, free_above: null }) },
  };
}

// How buyers get one listing, as its Explore page and its screen on the store page both say it
// (Alvin, 2 Jan 2027). `selling` is the listing's own (itemSelling).
//   [{ way: 'collection', only, area }, { way: 'delivery', only, fee, freeFrom, free }]
//   only      the other way isn't offered
//   fee       the delivery charge; 0 when it's in the price
//   freeFrom  what an order has to come to for free delivery, or null
//   free      this one's price already comes to that, so the page says it's free, not the charge
export function itemDeals(item, selling) {
  const collects = !!selling?.collection?.enabled;
  const delivers = !!selling?.delivery?.enabled;
  const deals = [];
  if (collects) deals.push({ way: 'collection', only: !delivers, area: selling.collection.area || null });
  if (delivers) {
    const d = selling.delivery;
    const fee = d.fee_mode === 'extra' ? Number(d.fee) || 0 : 0;
    const freeFrom = fee > 0 && Number(d.free_above) > 0 ? Number(d.free_above) : null;
    deals.push({ way: 'delivery', only: !collects, fee, freeFrom, free: freeFrom !== null && Number(item?.price) >= freeFrom });
  }
  return deals;
}

// The most a delivery charge can be, as save_shop_selling has it: S$500, RM500, Rp5.000.000.
export const maxDeliveryCharge = (currency) => 500 * (currency === 'IDR' ? 10000 : 1);

// An order goes one way, so it can go only the ways all its items are offered.
// lines: [{ item, name, quantity, amount }], where item is the listing as the shop has it now (one
// it no longer has is left to the database, which says so).
//   ways   what the buyer can choose from
//   why    null when that's all the shop offers; else who narrows it:
//          { kind: 'off', items }                 these can't be ordered now (their way is turned off)
//          { kind: 'split', collect, deliver }    nothing in common: one of each
//          { kind: 'collection' | 'delivery', items, others }   the whole order goes this way because
//                                                 of `items`; `others`: whether anything else is in it
export function orderWays(lines, selling) {
  const offered = availableMethods(selling);
  const items = (lines || []).filter((line) => line.item).map((line) => ({ ...line, ways: itemWays(line.item, selling) }));
  const off = items.filter((line) => !line.ways.length);
  if (off.length) return { ways: [], why: { kind: 'off', items: off } };
  const ways = offered.filter((way) => items.every((line) => line.ways.includes(way)));
  if (!ways.length) {
    return { ways, why: { kind: 'split', collect: items.find((line) => !line.ways.includes('delivery')), deliver: items.find((line) => !line.ways.includes('collection')) } };
  }
  const missing = offered.find((way) => !ways.includes(way));
  if (!missing) return { ways, why: null };
  const narrow = items.filter((line) => !line.ways.includes(missing));
  return { ways, why: { kind: ways[0], items: narrow, others: items.some((line) => line.ways.includes(missing)) } };
}

// What delivering the order costs: the shop's usual charge once for the items on it (their total is
// what counts for free delivery), plus each other item's own charge, times how many.
//   fee      all of it
//   usual    the usual charge's part, or null when every item has its own
//   own      [{ id, name, charge, quantity }]
export function orderDelivery(lines, selling) {
  let usualTotal = null;
  const own = [];
  for (const { item, name, quantity, amount } of lines || []) {
    const charge = ownCharge(item);
    if (charge === null) { usualTotal = (usualTotal || 0) + Number(amount || 0); continue; }
    const known = own.find((o) => o.id === item.id);
    if (known) known.quantity += quantity;
    else own.push({ id: item.id, name, charge, quantity });
  }
  const usual = usualTotal === null ? null : deliveryChargeFor(selling, Math.round(usualTotal * 100) / 100);
  const fee = own.reduce((sum, o) => sum + o.charge * o.quantity, usual || 0);
  return { fee: Math.round(fee * 100) / 100, usual, own };
}

// ── Settings form defaults ─────────────────────────────────────────────────────────
export function emptySellingForm() {
  return {
    collection: { enabled: true, area: '', address: '', notes: '' },
    delivery: { enabled: false, fee_mode: 'included', fee: '', free_above: '', areas: '', notes: '' },
    preorder: { enabled: false, min_days: 1 },
  };
}

export function sellingFormFrom(settings) {
  const f = emptySellingForm();
  if (!settings) return f;
  const c = settings.collection || {};
  const d = settings.delivery || {};
  const p = settings.preorder || {};
  return {
    collection: { enabled: !!c.enabled, area: c.area || '', address: c.address || '', notes: c.notes || '' },
    delivery: {
      enabled: !!d.enabled,
      fee_mode: d.fee_mode === 'extra' ? 'extra' : 'included',
      fee: d.fee_mode === 'extra' && Number(d.fee) > 0 ? String(Number(d.fee)) : '',
      free_above: d.free_above != null ? String(Number(d.free_above)) : '',
      areas: d.areas || '',
      notes: d.notes || '',
    },
    preorder: { enabled: !!p.enabled, min_days: Number.isInteger(p.min_days) ? p.min_days : 1 },
  };
}

// What save_shop_selling receives.
export function sellingPayload(form) {
  const amount = (v) => {
    const s = String(v ?? '').trim();
    return s === '' ? null : s;
  };
  return {
    collection: {
      enabled: !!form.collection.enabled,
      area: form.collection.area,
      address: form.collection.address,
      notes: form.collection.notes,
    },
    delivery: {
      enabled: !!form.delivery.enabled,
      fee_mode: form.delivery.fee_mode,
      fee: form.delivery.fee_mode === 'extra' ? amount(form.delivery.fee) : null,
      free_above: form.delivery.fee_mode === 'extra' ? amount(form.delivery.free_above) : null,
      areas: form.delivery.areas,
      notes: form.delivery.notes,
    },
    preorder: { enabled: !!form.preorder.enabled, min_days: Number(form.preorder.min_days) || 0 },
  };
}

// One line describing how a shop sells, e.g. for the Dashboard card or Settings.
export function sellingSummary(settings, currency = 'SGD') {
  if (!settings) return '';
  const parts = [];
  if (settings.collection?.enabled) parts.push(`Self-collection${settings.collection.area ? ` (${settings.collection.area})` : ''}`);
  if (settings.delivery?.enabled) {
    const d = settings.delivery;
    parts.push(d.fee_mode === 'extra' && Number(d.fee) > 0
      ? `Delivery ${formatMoney(Number(d.fee), currency)}${d.free_above ? `, free above ${formatMoney(Number(d.free_above), currency)}` : ''}`
      : 'Delivery (postage & courier included)');
  }
  if (settings.preorder?.enabled) parts.push(`Pre-orders, ${settings.preorder.min_days} day${settings.preorder.min_days === 1 ? '' : 's'} notice`);
  return parts.join(' · ');
}

// ── Words on the store page (English, Chinese, Malay, Indonesian) ───────────────────
const SHOP_TEXT = {
  en: {
    howToGet: 'How would you like to get your order?',
    collection: 'Self-collect',
    delivery: 'Delivery',
    collectionAt: 'Collect at',
    addressAfterAccept: 'The seller shares the exact address once they accept your order.',
    deliveryIncluded: 'Postage & courier included',
    deliveryFee: 'Delivery (postage & courier)',
    freeAbove: 'Free delivery for orders from',
    deliversTo: 'Delivers to',
    yourName: 'Your name',
    yourMobile: 'Mobile number',
    mobileHint: 'The seller will contact you on this number.',
    deliveryAddress: 'Delivery address',
    pickDate: 'Date',
    pickDateHint: 'Pre-order: choose a date from',
    notes: 'Notes (optional)',
    itemNote: 'Note: {note}',
    yourNote: 'Your note',
    notesPlaceholder: 'Anything the seller should know?',
    subtotal: 'Subtotal',
    free: 'Free',
    included: 'Included',
    total: 'Total',
    nameNeeded: 'Please enter your name.',
    phoneNeeded: 'Please enter a valid mobile number.',
    addressNeeded: 'Please enter the delivery address.',
    dateNeeded: 'Please choose a date.',
    yourOrder: 'Your order',
    contactSeller: 'Message the seller on WhatsApp',
    openMap: 'open in Maps',
    payLater: 'The seller will contact you about payment.',
    statusNew: 'Waiting for the seller to accept',
    orderHistory: 'Your orders',
    noOrders: 'No orders yet',
    showQr: 'Show payment QR',
    paymentQr: 'Payment QR',
    paid: 'Paid',
    notPaid: 'Not paid yet',
    for: 'For',
    collectionQr: 'Collection QR',
    deliveryQr: 'Delivery QR',
    collectionQrHint: 'Show this when you collect your order. The seller scans it to confirm you’ve got it.',
    deliveryQrHint: 'Show this when your order is delivered. The seller or their courier scans it to confirm you’ve got it.',
    qrCode: 'Or read out this code',
    showCollectionQr: 'Show collection QR',
    showDeliveryQr: 'Show delivery QR',
    qrCollected: 'Collected',
    qrDelivered: 'Delivered',
    qrVerifiedScan: 'Verified by QR scan',
    qrVerifiedCode: 'Verified with your code',
    allCollect: '{item} is collection only, so this whole order is too. Want the rest delivered? Order it separately.',
    allCollectSome: 'Some of these are collection only, so this whole order is too. Want the rest delivered? Order it separately.',
    allDeliver: '{item} is delivery only, so this whole order is too. Want to collect the rest? Order it separately.',
    allDeliverSome: 'Some of these are delivery only, so this whole order is too. Want to collect the rest? Order it separately.',
    noOneWay: '{item} is collection only and {other} is delivery only, so they can’t go in one order. Take one out and order it separately.',
    cantOrder: '{item} can’t be ordered right now. Chat with the seller.',
    onlyCollect: '{item} can only be collected.',
    onlyDeliver: '{item} is delivery only.',
    otherItems: 'Other items',
    freeFrom: 'free from {amount}',
    dealCollection: 'Collection',
    dealCollectionOnly: 'Collection only',
    dealArrange: 'Arrange with the seller',
    dealDeliveryOnly: 'Delivery only',
    dealIncluded: 'Delivery included',
    dealFee: '{fee} delivery fee',
    dealFeeFreeFrom: '{fee} delivery fee · free from {amount}',
    dealFree: 'Free for orders from {amount}',
  },
  zh: {
    howToGet: '您想如何取得订单？',
    collection: '自取',
    delivery: '送货',
    collectionAt: '自取地点',
    addressAfterAccept: '卖家接受订单后会告诉您确切地址。',
    deliveryIncluded: '已含邮费和快递费',
    deliveryFee: '送货费（邮费和快递）',
    freeAbove: '订单满此金额免运费：',
    deliversTo: '送货范围',
    yourName: '您的名字',
    yourMobile: '手机号码',
    mobileHint: '卖家会通过此号码联系您。',
    deliveryAddress: '送货地址',
    pickDate: '日期',
    pickDateHint: '预购：请选择日期，从',
    notes: '备注（可选）',
    itemNote: '备注：{note}',
    yourNote: '您的备注',
    notesPlaceholder: '有什么需要告诉卖家吗？',
    subtotal: '小计',
    free: '免费',
    included: '已包含',
    total: '总计',
    nameNeeded: '请输入您的名字。',
    phoneNeeded: '请输入有效的手机号码。',
    addressNeeded: '请输入送货地址。',
    dateNeeded: '请选择日期。',
    yourOrder: '您的订单',
    contactSeller: '通过 WhatsApp 联系卖家',
    openMap: '在地图中打开',
    payLater: '卖家会联系您安排付款。',
    statusNew: '等待卖家接受',
    orderHistory: '我的订单',
    noOrders: '还没有订单',
    showQr: '显示付款二维码',
    paymentQr: '付款二维码',
    paid: '已付款',
    notPaid: '未付款',
    for: '日期',
    collectionQr: '自取二维码',
    deliveryQr: '送货二维码',
    collectionQrHint: '自取时出示此二维码，卖家扫描后即确认您已取货。',
    deliveryQrHint: '收货时出示此二维码，卖家或其快递员扫描后即确认您已收到。',
    qrCode: '或报出此号码',
    showCollectionQr: '显示自取二维码',
    showDeliveryQr: '显示送货二维码',
    qrCollected: '已自取',
    qrDelivered: '已送达',
    qrVerifiedScan: '已扫码确认',
    qrVerifiedCode: '已用您的号码确认',
    allCollect: '{item}只能自取，所以整个订单都要自取。想让其他商品送货？请分开下单。',
    allCollectSome: '部分商品只能自取，所以整个订单都要自取。想让其他商品送货？请分开下单。',
    allDeliver: '{item}只能送货，所以整个订单都要送货。想自取其他商品？请分开下单。',
    allDeliverSome: '部分商品只能送货，所以整个订单都要送货。想自取其他商品？请分开下单。',
    noOneWay: '{item}只能自取，{other}只能送货，不能放在同一个订单里。请拿掉其中一件，分开下单。',
    cantOrder: '{item}目前无法下单，请和卖家聊聊。',
    onlyCollect: '{item}只能自取。',
    onlyDeliver: '{item}只能送货。',
    otherItems: '其他商品',
    freeFrom: '满 {amount} 免运费',
    dealCollection: '自取',
    dealCollectionOnly: '仅限自取',
    dealArrange: '与卖家商量',
    dealDeliveryOnly: '仅限送货',
    dealIncluded: '含运费',
    dealFee: '运费 {fee}',
    dealFeeFreeFrom: '运费 {fee} · 满 {amount} 免运费',
    dealFree: '订单满 {amount} 免运费',
  },
  ms: {
    howToGet: 'Bagaimana anda mahu terima pesanan anda?',
    collection: 'Ambil sendiri',
    delivery: 'Penghantaran',
    collectionAt: 'Ambil di',
    addressAfterAccept: 'Penjual akan beri alamat tepat selepas menerima pesanan anda.',
    deliveryIncluded: 'Termasuk pos & kurier',
    deliveryFee: 'Penghantaran (pos & kurier)',
    freeAbove: 'Penghantaran percuma untuk pesanan dari',
    deliversTo: 'Hantar ke',
    yourName: 'Nama anda',
    yourMobile: 'Nombor telefon bimbit',
    mobileHint: 'Penjual akan menghubungi anda melalui nombor ini.',
    deliveryAddress: 'Alamat penghantaran',
    pickDate: 'Tarikh',
    pickDateHint: 'Pra-pesanan: pilih tarikh dari',
    notes: 'Nota (pilihan)',
    itemNote: 'Nota: {note}',
    yourNote: 'Nota anda',
    notesPlaceholder: 'Apa-apa yang penjual perlu tahu?',
    subtotal: 'Jumlah kecil',
    free: 'Percuma',
    included: 'Termasuk',
    total: 'Jumlah',
    nameNeeded: 'Sila masukkan nama anda.',
    phoneNeeded: 'Sila masukkan nombor telefon bimbit yang sah.',
    addressNeeded: 'Sila masukkan alamat penghantaran.',
    dateNeeded: 'Sila pilih tarikh.',
    yourOrder: 'Pesanan anda',
    contactSeller: 'Mesej penjual di WhatsApp',
    openMap: 'buka dalam Peta',
    payLater: 'Penjual akan menghubungi anda tentang bayaran.',
    statusNew: 'Menunggu penjual menerima',
    orderHistory: 'Pesanan anda',
    noOrders: 'Belum ada pesanan',
    showQr: 'Tunjuk QR bayaran',
    paymentQr: 'QR bayaran',
    paid: 'Sudah dibayar',
    notPaid: 'Belum dibayar',
    for: 'Untuk',
    collectionQr: 'QR ambil sendiri',
    deliveryQr: 'QR penghantaran',
    collectionQrHint: 'Tunjukkan ini semasa mengambil pesanan anda. Penjual akan mengimbasnya untuk mengesahkan anda sudah menerimanya.',
    deliveryQrHint: 'Tunjukkan ini semasa pesanan anda dihantar. Penjual atau kurier mereka akan mengimbasnya untuk mengesahkan anda sudah menerimanya.',
    qrCode: 'Atau sebut kod ini',
    showCollectionQr: 'Tunjuk QR ambil sendiri',
    showDeliveryQr: 'Tunjuk QR penghantaran',
    qrCollected: 'Telah diambil',
    qrDelivered: 'Telah dihantar',
    qrVerifiedScan: 'Disahkan dengan imbasan QR',
    qrVerifiedCode: 'Disahkan dengan kod anda',
    allCollect: '{item} hanya boleh diambil sendiri, jadi seluruh pesanan ini juga begitu. Mahu yang lain dihantar? Pesan secara berasingan.',
    allCollectSome: 'Sebahagian item ini hanya boleh diambil sendiri, jadi seluruh pesanan ini juga begitu. Mahu yang lain dihantar? Pesan secara berasingan.',
    allDeliver: '{item} hanya melalui penghantaran, jadi seluruh pesanan ini juga begitu. Mahu ambil yang lain sendiri? Pesan secara berasingan.',
    allDeliverSome: 'Sebahagian item ini hanya melalui penghantaran, jadi seluruh pesanan ini juga begitu. Mahu ambil yang lain sendiri? Pesan secara berasingan.',
    noOneWay: '{item} hanya boleh diambil sendiri dan {other} hanya melalui penghantaran, jadi kedua-duanya tidak boleh dalam satu pesanan. Keluarkan satu dan pesan secara berasingan.',
    cantOrder: '{item} tidak boleh dipesan sekarang. Sembang dengan penjual.',
    onlyCollect: '{item} hanya boleh diambil sendiri.',
    onlyDeliver: '{item} hanya melalui penghantaran.',
    otherItems: 'Item lain',
    freeFrom: 'percuma dari {amount}',
    dealCollection: 'Ambil sendiri',
    dealCollectionOnly: 'Ambil sendiri sahaja',
    dealArrange: 'Atur dengan penjual',
    dealDeliveryOnly: 'Penghantaran sahaja',
    dealIncluded: 'Termasuk penghantaran',
    dealFee: 'Caj penghantaran {fee}',
    dealFeeFreeFrom: 'Caj penghantaran {fee} · percuma dari {amount}',
    dealFree: 'Percuma untuk pesanan dari {amount}',
  },
  id: {
    howToGet: 'Bagaimana Anda ingin menerima pesanan?',
    collection: 'Ambil sendiri',
    delivery: 'Pengiriman',
    collectionAt: 'Ambil di',
    addressAfterAccept: 'Penjual akan memberi tahu alamat lengkapnya setelah menerima pesanan Anda.',
    deliveryIncluded: 'Sudah termasuk ongkos kirim',
    deliveryFee: 'Ongkos kirim',
    freeAbove: 'Gratis ongkir untuk pesanan mulai',
    deliversTo: 'Mengirim ke',
    yourName: 'Nama Anda',
    yourMobile: 'Nomor ponsel',
    mobileHint: 'Penjual akan menghubungi Anda di nomor ini.',
    deliveryAddress: 'Alamat pengiriman',
    pickDate: 'Tanggal',
    pickDateHint: 'Pre-order: pilih tanggal mulai',
    notes: 'Catatan (opsional)',
    itemNote: 'Catatan: {note}',
    yourNote: 'Catatan Anda',
    notesPlaceholder: 'Ada yang perlu penjual ketahui?',
    subtotal: 'Subtotal',
    free: 'Gratis',
    included: 'Termasuk',
    total: 'Total',
    nameNeeded: 'Silakan masukkan nama Anda.',
    phoneNeeded: 'Silakan masukkan nomor ponsel yang valid.',
    addressNeeded: 'Silakan masukkan alamat pengiriman.',
    dateNeeded: 'Silakan pilih tanggal.',
    yourOrder: 'Pesanan Anda',
    contactSeller: 'Kirim pesan ke penjual lewat WhatsApp',
    openMap: 'buka di Maps',
    payLater: 'Penjual akan menghubungi Anda soal pembayaran.',
    statusNew: 'Menunggu penjual menerima pesanan',
    orderHistory: 'Pesanan Anda',
    noOrders: 'Belum ada pesanan',
    showQr: 'Tampilkan QR pembayaran',
    paymentQr: 'QR pembayaran',
    paid: 'Sudah dibayar',
    notPaid: 'Belum dibayar',
    for: 'Untuk',
    collectionQr: 'QR ambil sendiri',
    deliveryQr: 'QR pengiriman',
    collectionQrHint: 'Tunjukkan ini saat mengambil pesanan Anda. Penjual akan memindainya untuk memastikan pesanan sudah Anda terima.',
    deliveryQrHint: 'Tunjukkan ini saat pesanan Anda diantar. Penjual atau kurirnya akan memindainya untuk memastikan pesanan sudah Anda terima.',
    qrCode: 'Atau sebutkan kode ini',
    showCollectionQr: 'Tampilkan QR ambil sendiri',
    showDeliveryQr: 'Tampilkan QR pengiriman',
    qrCollected: 'Sudah diambil',
    qrDelivered: 'Sudah diantar',
    qrVerifiedScan: 'Dikonfirmasi lewat pindai QR',
    qrVerifiedCode: 'Dikonfirmasi dengan kode Anda',
    allCollect: '{item} hanya bisa diambil sendiri, jadi seluruh pesanan ini juga. Mau yang lain dikirim? Pesan secara terpisah.',
    allCollectSome: 'Sebagian item ini hanya bisa diambil sendiri, jadi seluruh pesanan ini juga. Mau yang lain dikirim? Pesan secara terpisah.',
    allDeliver: '{item} hanya bisa dikirim, jadi seluruh pesanan ini juga. Mau ambil yang lain sendiri? Pesan secara terpisah.',
    allDeliverSome: 'Sebagian item ini hanya bisa dikirim, jadi seluruh pesanan ini juga. Mau ambil yang lain sendiri? Pesan secara terpisah.',
    noOneWay: '{item} hanya bisa diambil sendiri dan {other} hanya bisa dikirim, jadi keduanya tidak bisa dalam satu pesanan. Keluarkan salah satu dan pesan secara terpisah.',
    cantOrder: '{item} sedang tidak bisa dipesan. Chat dengan penjual.',
    onlyCollect: '{item} hanya bisa diambil sendiri.',
    onlyDeliver: '{item} hanya bisa dikirim.',
    otherItems: 'Item lain',
    freeFrom: 'gratis mulai {amount}',
    dealCollection: 'Ambil sendiri',
    dealCollectionOnly: 'Hanya ambil sendiri',
    dealArrange: 'Atur dengan penjual',
    dealDeliveryOnly: 'Hanya pengiriman',
    dealIncluded: 'Termasuk ongkir',
    dealFee: 'Ongkir {fee}',
    dealFeeFreeFrom: 'Ongkir {fee} · gratis mulai {amount}',
    dealFree: 'Gratis ongkir untuk pesanan mulai {amount}',
  },
};

export function shopT(lang, key) {
  return (SHOP_TEXT[lang] && SHOP_TEXT[lang][key]) || SHOP_TEXT.en[key] || key;
}

// One of itemDeals in the store page's language: { title, detail }. Explore says the same in the
// app's own words (components/explore/ListingPage.jsx, dealOptions).
export function itemDealText(deal, lang, currency) {
  const say = (key, values = {}) => shopT(lang, key).replace(/\{(\w+)\}/g, (blank, name) => values[name] ?? blank);
  if (deal.way === 'collection') {
    return { title: say(deal.only ? 'dealCollectionOnly' : 'dealCollection'), detail: deal.area || say('dealArrange') };
  }
  const values = { fee: formatMoney(deal.fee, currency), amount: formatMoney(deal.freeFrom, currency) };
  return {
    title: say(deal.only ? 'dealDeliveryOnly' : 'delivery'),
    detail: say(deal.free ? 'dealFree' : deal.freeFrom ? 'dealFeeFreeFrom' : deal.fee ? 'dealFee' : 'dealIncluded', values),
  };
}

// place_shop_order's refusal of an item that isn't offered the way the buyer chose (hint
// item_method_unavailable, detail {product_id, name, offers}): the seller changed the listing while
// the buyer was choosing. In the page's language, like outOfStockReason.
export function itemWayReason(error, lang) {
  let detail = null;
  try { detail = typeof error?.details === 'string' ? JSON.parse(error.details) : error?.details || null; } catch { detail = null; }
  const name = String(detail?.name || '').trim();
  if (!name) return null;
  const key = detail.offers === 'collection' ? 'onlyCollect' : detail.offers === 'delivery' ? 'onlyDeliver' : 'cantOrder';
  return shopT(lang, key).replace('{item}', () => name);
}

// Status words the buyer sees.
const BUYER_STATUS = {
  en: { pending: 'Waiting for the seller', confirmed: 'Accepted', preparing_food: 'Preparing', preparing: 'Packing', ready_collection: 'Ready for collection', ready_delivery: 'Out for delivery', completed_collection: 'Collected', completed_delivery: 'Delivered', cancelled: 'Cancelled' },
  zh: { pending: '等待卖家接受', confirmed: '已接受', preparing_food: '准备中', preparing: '包装中', ready_collection: '可以自取', ready_delivery: '送货中', completed_collection: '已自取', completed_delivery: '已送达', cancelled: '已取消' },
  ms: { pending: 'Menunggu penjual', confirmed: 'Diterima', preparing_food: 'Sedang disediakan', preparing: 'Sedang dibungkus', ready_collection: 'Sedia untuk diambil', ready_delivery: 'Dalam penghantaran', completed_collection: 'Telah diambil', completed_delivery: 'Telah dihantar', cancelled: 'Dibatalkan' },
  id: { pending: 'Menunggu penjual', confirmed: 'Diterima', preparing_food: 'Sedang disiapkan', preparing: 'Sedang dikemas', ready_collection: 'Siap diambil', ready_delivery: 'Sedang diantar', completed_collection: 'Sudah diambil', completed_delivery: 'Sudah diantar', cancelled: 'Dibatalkan' },
};

export function buyerStatusLabel(lang, status, method, food) {
  const words = BUYER_STATUS[lang] || BUYER_STATUS.en;
  let key = status;
  if (status === 'preparing') key = 'preparing_food';
  else if (status === 'ready' || status === 'served') key = method === 'delivery' ? 'ready_delivery' : 'ready_collection';
  else if (status === 'completed') key = method === 'delivery' ? 'completed_delivery' : 'completed_collection';
  return words[key] || BUYER_STATUS.en[key] || status;
}
