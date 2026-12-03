// What a QR read by Sellio's own scanner opens (components/explore/ScanSheet.jsx). A Sellio
// address (sellio.sg, www.sellio.sg, or the old sellio.apptelier.sg that printed table QRs may
// still carry) becomes the same page inside Sellio: its path, query and #part, e.g. an invite
// (/r/CODE), a shop (/store/slug), a table (/order/slug/table) or an item (/listing/id). Anything
// else gives null and is never opened: a QR can say anything, and a scanner that follows any link
// would send people wherever a sticker on a wall wants.
const HOSTS = new Set(['sellio.sg', 'www.sellio.sg', 'sellio.apptelier.sg']);

export function sellioPath(text) {
  const raw = String(text ?? '').trim();
  if (!raw || /\s/.test(raw)) return null;
  let url;
  try {
    // "sellio.sg/r/CODE", printed without https://, is still Sellio's.
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (!HOSTS.has(url.hostname.toLowerCase())) return null;
  return `${url.pathname || '/'}${url.search}${url.hash}`;
}
