import React, { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { useAppText } from '@/lib/appText';
import './credit.css';

// Who made the streets. The licences of OpenStreetMap (the streets) and OpenMapTiles (the layers they come in) ask for
// their names on the map. OpenStreetMap's guideline lets the names go after five seconds, or as soon as the map is
// touched, if they can be found again (osmfoundation.org/wiki/Attribution). So they fold into a small "i" (Alvin,
// 1 Jan 2027: he wants them off the map). Leaving them out altogether is something nobody can be allowed: "An individual
// waiver or alternative licence is not possible" (the Foundation's Licence and Legal FAQ, 1.11).
const SHOWN = 5500; // ms
const seen = new Set(); // the maps whose names have had their time since Sellio was opened
const away = { target: '_blank', rel: 'noreferrer' };

/** on: the map can be seen (their time starts then). once: a name for this map, whose credit stays folded on the next visit. */
export default function MapCredit({ className = '', on = true, once = null, style = undefined }) {
  const { t } = useAppText('explore');
  const [open, setOpen] = useState(() => !seen.has(once));
  const root = useRef(null);
  useEffect(() => {
    if (!open || !on) return undefined;
    const fold = () => { if (once) seen.add(once); setOpen(false); };
    const touched = (event) => { if (event.target.closest?.('.maplibregl-canvas-container')) fold(); };
    const id = setTimeout(fold, SHOWN);
    window.addEventListener('pointerdown', touched, true);
    return () => { clearTimeout(id); window.removeEventListener('pointerdown', touched, true); };
  }, [open, on, once]);
  return (
    <span ref={root} className={`map-credit ${className}`} style={style} data-testid="map-credit">
      {open
        ? <><a href="https://www.openmaptiles.org/" {...away}>© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" {...away}>© OpenStreetMap</a></>
        : <button type="button" onClick={() => setOpen(true)} aria-label={t('About this map')}><Info size={14} strokeWidth={2.2} aria-hidden="true" /></button>}
    </span>
  );
}
