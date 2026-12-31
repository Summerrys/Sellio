import { N_ } from '@/lib/appText';

// Home's words and pictures for a shop: how far it is, what it sells, whether it is open.

/** "240 m", "1.2 km"; a home seller's place is only their area, so "about 300 m". */
export function farWords(metres, about, t) {
  const step = about ? 100 : 10;
  const distance = metres < 950 ? `${Math.max(step, Math.round(metres / step) * step)} m` : `${metres < 9950 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000).toLocaleString('en')} km`;
  return about ? t('about {distance}', { distance }) : distance;
}

// the same words as on Explore's shop cards (pages/Explore.jsx, industryLabel)
export function tradeOf(industry) {
  const value = String(industry || '').toLowerCase();
  if (/f.?b|cafe|restaurant|food|beverage/.test(value)) return 'food';
  if (/retail|fashion|electronics/.test(value)) return 'retail';
  if (/service|beauty|wellness|health|education/.test(value)) return 'services';
  return null;
}
export const TRADES = { food: N_('Food/drinks'), retail: N_('Retail'), services: N_('Services') };

/** The picture on a shop's pin: by its trade, or what its name says. */
const BY_NAME = [[/kopi|coffee|caf[eé]|brew|espresso|latte/i, 'coffee'], [/\btea\b|matcha|teh\b|boba/i, 'leaf'], [/dumpling|noodle|\bmee\b|ramen|laksa|soup|bao\b/i, 'soup'], [/kueh|cake|cookie|pastr/i, 'cake'], [/bak(e|ing|ery)|bread|sourdough|croissant/i, 'croissant'], [/fish|crab|seafood|蟹|鱼|海/i, 'fish'], [/salad|green|vegan/i, 'salad'], [/satay|bbq|grill|sambal|spice|curry/i, 'flame']];
export function iconOf({ name, type, trade, kinds }) {
  const food = trade === 'food' || (type === 'home' && kinds.includes('food'));
  if (food) return BY_NAME.find(([word]) => word.test(name))?.[1] || 'utensils';
  if (trade === 'services') return 'sparkles';
  return type === 'home' ? 'gift' : 'bag';
}

/** "Open until 21:00", "Opens at 09:00", "Closed today"; null when the shop has set no hours. */
export function openWords({ open_now: open, opens, closes }, t) {
  if (open === true) return closes ? t('Open until {time}', { time: closes }) : t('Open now');
  if (open === false) return opens ? t('Closed now. Opens at {time}', { time: opens }) : t('Closed today');
  return null;
}
