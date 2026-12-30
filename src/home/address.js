// An address as people here write it, and an answer of Photon's (OpenStreetMap) as a seller reads it. Nothing is asked
// for here: lib/addressSearch.js does that.

// each of Sellio's countries: its code, and the box it is in
export const LANDS = {
  Singapore: ['SG', [103.55, 1.13, 104.15, 1.5]], Malaysia: ['MY', [99.4, 0.7, 119.5, 7.5]], Indonesia: ['ID', [94.7, -11.2, 141.1, 6.2]], Philippines: ['PH', [116.7, 4.4, 126.8, 21.3]], Vietnam: ['VN', [102.1, 8.3, 109.6, 23.6]],
};
export const landOf = (country) => LANDS[country] || LANDS.Singapore;

const LONG = [
  ['Avenue', /\bave\b\.?/gi], ['Road', /\brd\b\.?/gi], ['Drive', /\bdr\b\.?/gi], ['Crescent', /\bcres\b\.?/gi], ['Terrace', /\bter\b\.?/gi], ['Place', /\bpl\b\.?/gi], ['Lane', /\bln\b\.?/gi], ['Central', /\bctrl\b\.?/gi],
  ['Gardens', /\bgdns?\b\.?/gi], ['Heights', /\bhts\b\.?/gi], ['Park', /\bpk\b\.?/gi], ['Upper', /\bupp\b\.?/gi], ['North', /\bnth\b\.?/gi], ['South', /\bsth\b\.?/gi], ['Jalan', /\bjln\b\.?/gi], ['Lorong', /\b(lor|lrg)\b\.?/gi], ['Taman', /\btmn\b\.?/gi],
  ['Street', /\bst\b\.?(?=\s*(\d|,|$))/gi], // (St George's Road stays as it is)
];

/** What was typed, as the search wants it: { words, code }. code: a Singapore postal code, which says it all. */
export function addressWords(typed, country = 'Singapore') {
  const here = landOf(country)[0] === 'SG', all = String(typed || '').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 120);
  const code = here ? /(?:^|\D)(\d{6})(?!\d)/.exec(all)?.[1] || null : null;
  let words = all.replace(/#\s*[a-z]?\d{1,3}\s*-\s*\d{1,5}[a-z]?(\s*\/\s*\d{1,5}[a-z]?)*/gi, ' ').replace(/\b(unit|lot no\.?|no\.?)\s+(?=\d)/gi, ' '); // (the unit: #05-123)
  if (here) words = words.replace(/(^|\D)\d{6}(?!\d)/g, '$1 ').replace(/\bsingapore\b/gi, ' ').replace(/\bS\s*\(\s*\)/g, ' ');
  for (const [long, short] of LONG) words = words.replace(short, long);
  // the block goes first: "Ang Mo Kio Avenue 1 Blk 338" is "338 Ang Mo Kio Avenue 1"
  const block = /\b(?:blk|block|blok)\b\.?\s*(\d{1,4}[a-z]?)\b/i.exec(words);
  if (block) words = `${block[1]} ${words.replace(block[0], ' ').replace(/^[\s,]+/, '')}`;
  words = words.replace(/[()]/g, ' ').replace(/\s*,[\s,]*/g, ', ').replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
  return { words, code };
}

const AREAS = new Set(['city', 'district', 'locality', 'county', 'state', 'country']);
/** { name, line, at: [lng, lat], kind }, or null when it isn't in the shop's country. kind: 'door' (a building), 'street' or 'area'. */
export function addressPlace(feature, country = 'Singapore') {
  const [land] = landOf(country), p = feature?.properties || {}, at = feature?.geometry?.coordinates;
  if (p.countrycode !== land || !Array.isArray(at) || !at.every(Number.isFinite)) return null;
  const code = p.osm_value === 'postcode', street = [p.housenumber, p.street].filter(Boolean).join(' '), name = String(p.name || street || '').trim();
  if (!name) return null;
  const kind = code || p.housenumber || (p.type === 'house' && !AREAS.has(p.osm_value)) ? 'door' : p.type === 'street' ? 'street' : 'area';
  const line = [...new Set([p.name && street !== name ? street : '', p.district, ...(land === 'SG' ? [] : [p.city, p.state]), code ? '' : p.postcode].filter((x) => x && x !== name))].slice(0, 4).join(', ');
  return { name, line, at: [Number(at[0].toFixed(6)), Number(at[1].toFixed(6))], kind };
}

/** The five best, once each. */
export function addressPlaces(features, country) {
  const places = [];
  for (const f of features || []) { const place = addressPlace(f, country); if (place && !places.some((x) => x.name === place.name && x.line === place.line)) places.push(place); if (places.length === 5) break; }
  return places;
}
