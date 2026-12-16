import { getSupabase } from '@/lib/supabaseClient';

// The pictures a form puts in storage while it's open (Alvin, 17 Dec 2026: "whichever images that
// are not being used will not be saved. Otherwise we will have lots of cleanups to do"). A photo
// is uploaded as soon as it's picked (so it shows, and the AI can read it), so a form that's
// changed its mind, or never saved, leaves files behind. With a session:
//   - add(url): each picture the form uploads (its photos, the AI's, sample photos, the
//     description's);
//   - settle(saved): once the item is saved, every upload it doesn't use goes;
//   - discard(): the form closed without saving (however it closed), so they all go. One that
//     finishes uploading after that goes as soon as it's in.
// Only this shop's own folder, and the database refuses to remove a picture a shop still shows
// (storage policy "Shop files: not while a shop still shows them"), so a slip here can't take a
// photo off a saved item. A photo the item had before isn't the session's: the form's own tidy-up
// after a save handles those, and the nightly clean-up (account-purge, 10:41 am) whatever is
// left when the app is closed mid-edit.
const BUCKET = 'product-images';
const MARK = `/object/public/${BUCKET}/`;

// A picture's place in product-images from its public address ('' for anything else).
export function picturePath(value) {
  const text = String(value || '').trim();
  const at = text.indexOf(MARK);
  if (at === -1) return '';
  let path = text.slice(at + MARK.length).split(/[?#]/)[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    return '';
  }
  return path && !path.includes('..') && !path.startsWith('/') ? path : '';
}

async function removePictures(paths) {
  if (!paths.length) return;
  try {
    const supabase = await getSupabase();
    const { error } = await supabase.storage.from(BUCKET).remove(paths);
    if (error) console.warn('Sellio photos: not removed', error.message);
  } catch (err) {
    console.warn('Sellio photos: not removed', err?.message || err);
  }
}

// A picture uploaded for something that then couldn't be saved (a new logo, a payment QR): it
// goes at once. One that was saved and later replaced is left to the nightly clean-up, which
// first checks that no order, chat or other shop still shows it.
export function dropUpload(tenantId, url, options) {
  const session = uploadSession(tenantId, options);
  session.add(url);
  return session.discard();
}

export function uploadSession(tenantId, { remove = removePictures } = {}) {
  const folder = `${tenantId}/`;
  const paths = new Set();
  let closed = false;
  const own = (url) => {
    const path = picturePath(url);
    return tenantId && path.startsWith(folder) ? path : '';
  };
  return {
    add(url) {
      const path = own(url);
      if (!path) return;
      if (closed) remove([path]);
      else paths.add(path);
    },
    settle(saved = []) {
      const kept = new Set(saved.map(own).filter(Boolean));
      const drop = [...paths].filter((path) => !kept.has(path));
      paths.clear();
      return remove(drop);
    },
    discard() {
      closed = true;
      const drop = [...paths];
      paths.clear();
      return remove(drop);
    },
    get size() {
      return paths.size;
    },
  };
}
