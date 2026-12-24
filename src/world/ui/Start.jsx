import React from 'react';
import { Footprints } from 'lucide-react';

// A place's name (or a hello) across the top of the screen.
export function AreaTitle({ title, sub, show, hello = false }) {
  return (
    <div className={`pw-area${hello ? ' hello' : ''}${show ? ' show' : ''}`} aria-live="polite">
      {title && <><strong>{title}</strong>{sub && <small>{sub}</small>}</>}
    </div>
  );
}

// The whole island from above, opened from the map: a name tag on every
// district (drawn by the world) and the way back to where the hero stands.
export function IslandView({ onBack }) {
  return (
    <div className="pw-island">
      <p role="status"><strong>The whole island</strong><small>Tap a place to go there. Drag to turn it.</small></p>
      <button type="button" className="pw-primary" onClick={onBack} autoFocus><Footprints size={19} aria-hidden="true" />Back to the game</button>
    </div>
  );
}

// While the street loads: Sellio's own loader (the logo over three dots), under
// the app's launch splash if that is still up. Never a page to get past.
export const LOGO = '/branding/sellio-logo.webp';
export function Loading({ error = null, onRetry, onBrowse = null, logo = (typeof window !== 'undefined' && window.__sellioLogo) || LOGO }) {
  return (
    <div className="pw-loading" role="status" aria-label={error ? undefined : 'Loading Sellio'}>
      <img src={logo} alt="Sellio" width="80" height="80" />
      {error ? (
        <><strong>The street didn't load</strong><p>{error}</p><button type="button" className="pw-primary sm" onClick={onRetry}>Try again</button>
          {onBrowse && <button type="button" className="pw-ghost sm" onClick={onBrowse}>Browse the list instead</button>}</>
      ) : <span className="pw-loading-dots" aria-hidden="true"><i /><i /><i /></span>}
    </div>
  );
}
