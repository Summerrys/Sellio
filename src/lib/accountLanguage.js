// The account's language (app_users.language): the language this person sees Sellio in
// (lib/appText.js), kept on their account so that what Sellio emails them is in it too: the
// welcome email (supabase/functions/welcome-email) once they have picked what they're here for.
// Saved whenever the account's differs, from any phone or computer (the last one used wins), at
// most once a visit for each language. Never for staff logins (their @sellio.app address gets no
// email). Nothing is shown to the person if it can't be saved: the next visit tries again.
import { getSupabase } from '@/lib/supabaseClient';

const LANGUAGES = ['en', 'zh', 'ms', 'id'];
const saved = new Map(); // account email -> the language saved on it this visit

// email: the account's; language: the one it sees now; onAccount: app_users.language as last read
// (undefined: not known). client: a Supabase client (by default the app's).
export async function saveAccountLanguage(email, language, onAccount, client) {
  const key = String(email || '').trim().toLowerCase();
  if (!key || key.endsWith('@sellio.app') || !LANGUAGES.includes(language)) return false;
  if (onAccount === language || saved.get(key) === language) return false;
  saved.set(key, language);
  try {
    const supabase = client || await getSupabase();
    const { error } = await supabase.from('app_users').update({ language }).eq('email', key);
    if (error) throw error;
    return true;
  } catch (error) {
    if (saved.get(key) === language) saved.delete(key);
    console.warn('Sellio: the account language was not saved:', error?.message || error);
    return false;
  }
}

// Tests start from a clean slate.
export function resetAccountLanguageForTests() {
  saved.clear();
}
