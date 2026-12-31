// The shops' own pictures, for their pins on the map (Alvin, 31 Dec 2026: "the icon that's used on the shops should be
// their shop images instead of just icons"). A picture is fetched when its pin first comes into view, not before; until it
// is here, and where it can't be had, the pin has the icon of what the shop sells (pins.js). Drawing on a canvas needs the
// picture's host to allow it (CORS), which Sellio's own storage does.
const AGAIN_MS = 60000; // one that failed is asked for again after this, when it is next needed
const list = [], numbers = new Map(); // (a pin's name on the map has its picture's number)

/** The number a shop's picture goes by; null for a shop without one. */
export function photoNumber(url) {
  if (typeof url !== 'string' || !/^https?:/i.test(url)) return null;
  if (!numbers.has(url)) { numbers.set(url, list.length); list.push({ url, image: null, coming: null, failed: 0 }); }
  return numbers.get(url);
}

/** The picture with this number, if it is here. */
export const photoNow = (number) => list[number]?.image || null;

/** The picture with this number once it has come: an <img> to draw, or null when it can't be had. */
export function loadPhoto(number) {
  const one = list[number];
  if (!one || one.image || (!one.coming && Date.now() - one.failed < AGAIN_MS)) return Promise.resolve(one?.image || null);
  if (!one.coming) {
    const image = new Image();
    image.crossOrigin = 'anonymous'; image.decoding = 'async'; image.fetchPriority = 'low'; // (the streets come first)
    one.coming = new Promise((resolve) => {
      image.onload = () => resolve(image.naturalWidth > 0); image.onerror = () => resolve(false); image.src = one.url;
    }).then((came) => { one.coming = null; if (came) one.image = image; else one.failed = Date.now(); return one.image; });
  }
  return one.coming;
}
