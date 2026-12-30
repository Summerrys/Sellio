// The game's settings, kept on this phone or computer, and whether it can show the game at all.
export const remembered = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
export const remember = (key, value) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* storage unavailable */ } };

const START_KEY = 'sellio-world-start';
/** "Open Sellio in": 'map' (Home, on the streets round you) or 'game' (straight into Sellio World). */
export const opensIn = () => (remembered(START_KEY) === 'game' ? 'game' : 'map');
export const setOpensIn = (where) => remember(START_KEY, where === 'game' ? 'game' : null);

// The game needs WebGL 2, as every phone browser of the last years has. Asked once: the answer
// can't change while Sellio is open, except that starting the game may still fail (noted here).
let can = null;
export function canShow3d() {
  if (can === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      can = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { can = false; }
  }
  return can;
}
export const noteNo3d = () => { can = false; };
