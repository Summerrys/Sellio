import { useEffect, useMemo, useState } from 'react';
import { TINT } from './mapStyle';
import { pinPicture } from './pins';
import { loadPhoto, photoNow, photoNumber } from './shopPhotos';

/** A shop's pin as the map has it when it is chosen, as a picture for the page: { src, width, height }; null without a shop. */
export function usePinPicture(shop) {
  const { icon, type, logo } = shop || {}, number = photoNumber(logo), photo = photoNow(number);
  const [, came] = useState(0);
  useEffect(() => {
    if (number === null || photo) return undefined;
    let gone = false;
    loadPhoto(number).then((image) => { if (image && !gone) came((n) => n + 1); });
    return () => { gone = true; };
  }, [number, photo]);
  return useMemo(() => (icon ? pinPicture(icon, TINT[type], photo) : null), [icon, type, photo]);
}
