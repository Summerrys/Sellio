import { addressPlaces, addressWords, landOf } from '@/home/address';
import { SELLIO_SITE } from '@/lib/accountFlow';
import { isNativeApp } from '@/lib/nativeApp';

// Where an address, a postal code or a named place is, for a seller putting their shop on the map (src/home/
// PlacePicker.jsx; Alvin, 30 Dec 2026: "the feature for users to key in address that their shop is"). Sellio's own site
// asks Photon, an open search over OpenStreetMap, and remembers its answers (/api/address, public/_worker.js). Many
// websites ask Photon from the same place, so it may turn ours away or keep it waiting (it did, on 31 Dec 2026, for
// somebody in America): then this phone asks it itself, and goes on doing so for a while.
const PHOTON = 'https://photon.komoot.io/api/', HURRY_MS = 1500, WHILE_MS = 10 * 60 * 1000;
let alone = 0; // until when it asks Photon itself
async function ask(address, waitMs) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), waitMs);
  try {
    const answer = await fetch(address, { signal: stop.signal }), body = answer.ok ? await answer.json() : null;
    if (!Array.isArray(body?.features)) throw new Error(`The address search answered ${answer.status}`);
    return body.features;
  } finally { clearTimeout(timer); }
}
async function search(words, country, near) {
  // (where the map is only sorts places of the same name: a tenth of a degree is enough, and answers can be shared)
  const said = new URLSearchParams({ q: words, bbox: landOf(country)[1].join(','), ...(near ? { lat: near[1].toFixed(1), lon: near[0].toFixed(1) } : {}) });
  const site = () => ask(`${isNativeApp() ? SELLIO_SITE : ''}/api/address?${said}`, 9000), itself = () => ask(`${PHOTON}?${said}&limit=12&lang=default`, 7000);
  if (Date.now() < alone) return itself().catch(site);
  let answered = false, hurry = null;
  const late = new Promise((go) => { hurry = go; setTimeout(go, HURRY_MS); }), first = site();
  first.then(() => { answered = true; }, (error) => { console.info('Address search: asking Photon itself.', error?.message || error); alone = Date.now() + WHILE_MS; hurry(); });
  // whoever answers first (when the site has, the other is never asked)
  return Promise.any([first, late.then(() => (answered ? first : itself()))]).catch((e) => { throw e.errors?.[0] || e; });
}

/** [{ name, line, at: [lng, lat], kind: 'door' | 'street' | 'area' }], best first; empty when there is none. Throws when nobody answers. */
export async function findAddress(typed, { country = 'Singapore', near = null } = {}) {
  const { words, code } = addressWords(typed, country);
  if (code) {
    const found = addressPlaces(await search(code, country, null), country).filter((p) => p.name === code || p.line.includes(code));
    if (found.length) return found;
  } // (a code the map doesn't know gives way to the rest)
  return [...words].length < 3 ? [] : addressPlaces(await search(words, country, near), country);
}
export const _forgetAddresses = () => { alone = 0; };
