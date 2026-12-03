import React from 'react';
import en from '@/assets/badges/google-play-en.jpg';
import zh from '@/assets/badges/google-play-zh.jpg';
import ms from '@/assets/badges/google-play-ms.jpg';
import id from '@/assets/badges/google-play-id.jpg';

// Google's own "Get it on Google Play" badge, from the files Alvin sent (3 Dec 2026), used the
// way Google's badge guidelines ask: as provided (never redrawn, recoloured or stretched), in the
// page's language, at least 28 px tall (48 here, the height the button had), with clear space of
// a quarter of its height (12 px) all round, on a plain background (the white card). The files
// are 478 × 142, JPEG on white, so the badge belongs on a white background.
const BADGES = { en, zh, ms, id };
export const BADGE_HEIGHT = 48;

// Google's legal line for the badge, in Google's own words, shown wherever the badge is.
export const GOOGLE_PLAY_LEGAL = 'Google Play and the Google Play logo are trademarks of Google LLC.';

export default function GooglePlayBadge({ language = 'en', alt, className = '', ...linkProps }) {
  const badge = BADGES[language] ? language : 'en';
  return (
    <a {...linkProps} className={`inline-block rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${className}`}>
      {/* width and height: the file's own, so the width follows the height exactly (never stretched) */}
      <img src={BADGES[badge]} alt={alt} width={478} height={142} data-badge={badge} className="block max-w-none" style={{ height: BADGE_HEIGHT, width: 'auto' }} />
    </a>
  );
}
