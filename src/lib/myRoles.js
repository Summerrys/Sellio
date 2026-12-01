import { useEffect, useState } from 'react';
import { amISellioAdmin } from '@/lib/appFeedback';
import { amIModerator } from '@/lib/ratings';
import { askAgain, onceThisSession, useKept } from '@/lib/keptAnswers';

// Whether the person signed in is one of Sellio's admins (Admin → Feedback, Sellio World, Coins,
// Deletion requests) or one of its moderators (Ratings to check): the last answer at once, kept
// on the phone too (lib/keptAnswers.js), and checked with the database once each time the app
// opens (Alvin, 2 Dec 2026: Me's admin rows came in a moment after the page, every time, and
// pushed the rest of it down). The database checks again on every call those pages make.
// true or false; undefined while it isn't known yet. appUser: useAppUser()'s.
function useRole(role, ask, appUser) {
  const signedIn = !!appUser;
  const owner = appUser?.id || null;
  const [answer, keep] = useKept(owner, `role:${role}`, { phone: true });
  useEffect(() => {
    if (!signedIn) return undefined;
    const once = owner ? `role:${role}|${owner}` : null;
    if (once && !onceThisSession(once)) return undefined;
    let live = true;
    ask({ orNull: true }).then((yes) => {
      // Couldn't tell (offline): the last answer stands, and it's asked again next time.
      if (yes === null) { if (once) askAgain(once); return; }
      if (once || live) keep(yes);
    });
    return () => { live = false; };
  }, [signedIn, owner, role, ask, keep]);
  return signedIn ? answer : false;
}

export const useSellioAdmin = (appUser) => useRole('admin', amISellioAdmin, appUser);
export const useModerator = (appUser) => useRole('moderator', amIModerator, appUser);

// For a page only Sellio's admins (or moderators) open: true or false, or null while it's being
// checked. The page checks each time it opens, as before; while it does, the last answer counts,
// so the page's own list can load straight away rather than after the check. A check that can't
// be made (offline) leaves the last answer, or shuts the page (false) when there is none.
// Nobody signed in: false.
function useRolePage(role, ask, appUser) {
  const owner = appUser?.id || null;
  const who = owner || String(appUser?.email || '').trim().toLowerCase() || (appUser ? 'signed in' : '');
  const [kept, keep] = useKept(owner, `role:${role}`, { phone: true });
  const [checked, setChecked] = useState(null); // this visit's answer: true | false | 'unknown'
  useEffect(() => {
    if (!who) return undefined;
    let cancelled = false;
    setChecked(null);
    ask({ orNull: true }).then((yes) => {
      if (yes !== null) keep(yes);
      if (!cancelled) setChecked(yes === null ? 'unknown' : yes);
    });
    return () => { cancelled = true; };
  }, [who, ask, keep]);
  if (!who) return false;
  if (typeof checked === 'boolean') return checked;
  if (typeof kept === 'boolean') return kept;
  return checked === 'unknown' ? false : null;
}

export const useSellioAdminPage = (appUser) => useRolePage('admin', amISellioAdmin, appUser);
export const useModeratorPage = (appUser) => useRolePage('moderator', amIModerator, appUser);
