import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Ban, Bell, Building2, CalendarClock, Check, ChevronRight, Clock, Compass, Eye, Link2, Loader2, Lock, Mail,
  Megaphone, PencilLine, RefreshCw, Send, ShieldCheck, ShoppingBag, Smartphone, Store, Users, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppUser } from '@/lib/AppUserContext';
import { useSellioAdminPage } from '@/lib/myRoles';
import {
  AUDIENCES, COUNTRIES, LINKS, MESSAGE_MAX, TITLE_MAX, announcementCancel, announcementList, announcementReach, announcementSend,
  announcementTest, audienceLine, formatWhen, fromSgInput, inQuietHours, linkLabel, notThereYet, reachOf, sellioPath, sgInputValue, tidy,
} from '@/lib/announcements';
import { Switch } from '@/components/ui/switch';
import BottomSheet from '@/components/explore/BottomSheet';
import ExploreTabBar, { TAB_BAR_SPACE } from '@/components/explore/ExploreTabBar';

// /admin/announcements — Admin → Announcements (Alvin, 17 Dec 2026: "a page as admin to self post
// some promotional push notification to users ... make sure it looks good and premium"; built from
// the mockups he approved). Write once: it goes into the app's notifications for everyone it's for
// who has Offers & news on, as a phone alert to those with alerts on (their own Android channel,
// so muting offers never mutes order alerts), and by email if asked, with an unsubscribe link.
// At most one per person every 3 days, nothing between 10 pm and 9 am Singapore time, never to
// shop staff logins: the database keeps to all of it (lib/announcements.js). English only: it's
// for Sellio's own team.

const SELLIO = 'linear-gradient(135deg, #f97316 0%, #ec4899 52%, #8b5cf6 100%)';
const ICON = '/icons/sellio-pwa-192.png';
const AUDIENCE_ICONS = { everyone: Users, buyers: ShoppingBag, home: Store, business: Building2 };
const DAY = 86400000;

const blank = () => ({
  title: '', message: '', link: 'explore', customLink: '', audience: 'everyone', countries: ['SG', 'MY'],
  push: true, email: false, when: 'now', later: '', editing: null,
});

const Card = ({ title, aside, children, className = '', testId }) => (
  <section className={`bg-white rounded-[20px] border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`} data-testid={testId}>
    {title && (
      <div className="px-4 pt-3.5 pb-1 flex items-baseline justify-between gap-3">
        <h2 className="m-0 text-[15px] font-bold text-slate-900">{title}</h2>
        {aside}
      </div>
    )}
    {children}
  </section>
);

const Counter = ({ value, max }) => (
  <span className={`text-[11px] tabular-nums font-medium ${value > max ? 'text-red-600' : 'text-slate-400'}`}>{value}/{max}</span>
);

const Count = ({ value }) => (value == null ? <span className="inline-block h-3 w-5 rounded bg-current opacity-15 align-middle" aria-label="Loading" /> : value);

// The notification as Android shows it, on a lock screen in Sellio's colours.
function PhonePreview({ title, message }) {
  const now = new Date();
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(now).replace(/^(\w+) /, '$1, ');
  return (
    <section
      className="relative overflow-hidden rounded-[26px] px-4 pt-3.5 pb-4 text-white shadow-[0_22px_44px_-24px_rgba(30,27,75,0.75)]"
      style={{
        background: 'radial-gradient(110% 85% at 100% 0%, rgba(236,72,153,0.55), transparent 58%), radial-gradient(95% 90% at 0% 100%, rgba(249,115,22,0.5), transparent 62%), linear-gradient(160deg, #241a52 0%, #111827 58%, #0b1020 100%)',
      }}
      data-testid="announce-phone-preview"
    >
      <div aria-hidden="true" className="absolute -top-16 -left-10 h-40 w-40 rounded-full" style={{ background: 'radial-gradient(circle, rgba(255,255,255,0.14), transparent 70%)' }} />
      <div className="relative flex items-center justify-between">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/65">Preview</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.12] px-2 py-0.5 text-[11px] font-semibold text-white/85 ring-1 ring-white/15">
          <Smartphone className="w-3 h-3" aria-hidden="true" /> Phone alert
        </span>
      </div>
      <div className="relative mt-2 text-center">
        <p className="m-0 text-[46px] leading-none font-extralight tracking-tight">9:41</p>
        <p className="m-0 mt-1 text-[12px] text-white/70">{day}</p>
      </div>
      <div className="relative mt-3.5 rounded-[18px] bg-white/[0.93] px-3 py-2.5 text-slate-900 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <img src={ICON} alt="" className="h-4 w-4 rounded-[5px]" />
          <span className="font-semibold text-slate-700">Sellio</span>
          <span aria-hidden="true">·</span>
          <span>Offers &amp; news</span>
          <span aria-hidden="true">·</span>
          <span>now</span>
        </div>
        <p className={`m-0 mt-1 text-[14px] leading-5 font-semibold [overflow-wrap:anywhere] ${title ? '' : 'text-slate-400'}`}>{title || 'Your title'}</p>
        <p className={`m-0 text-[13px] leading-[18px] [overflow-wrap:anywhere] ${message ? 'text-slate-600' : 'text-slate-400'}`}>{message || 'Your message'}</p>
      </div>
      <div aria-hidden="true" className="relative mx-3 h-2.5 rounded-b-[14px] bg-white/35" />
      <div aria-hidden="true" className="relative mx-6 h-2 rounded-b-[12px] bg-white/15" />
    </section>
  );
}

// The same notification in the app's list (Notifications), unread.
function InAppPreview({ title, message }) {
  return (
    <div className="flex gap-2.5 rounded-xl border px-3 py-3 text-left" style={{ borderColor: 'rgb(236 72 153 / 0.28)', background: 'rgb(236 72 153 / 0.04)' }}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white shadow-sm" style={{ background: SELLIO }}>
        <Megaphone className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-2">
          <span className="min-w-0 flex-1 text-sm font-semibold leading-snug text-slate-900 [overflow-wrap:anywhere]">{title}</span>
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-pink-500" aria-hidden="true" />
        </span>
        <span className="mt-1 block text-sm leading-relaxed text-slate-500 [overflow-wrap:anywhere]">{message}</span>
        <span className="mt-1.5 block text-xs text-slate-400">Just now</span>
      </span>
    </div>
  );
}

function ChannelRow({ icon: Icon, tint, label, detail, children }) {
  return (
    <div className="px-4 py-3 flex items-center gap-3">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tint}`}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-5 font-semibold text-slate-900">{label}</span>
        <span className="block text-[12.5px] leading-[17px] text-slate-500">{detail}</span>
      </span>
      {children}
    </div>
  );
}

const BADGES = {
  scheduled: { icon: CalendarClock, label: 'Scheduled', className: 'bg-violet-50 text-violet-700 ring-violet-100' },
  sent: { icon: Check, label: 'Sent', className: 'bg-emerald-50 text-emerald-700 ring-emerald-100' },
  cancelled: { icon: Ban, label: 'Cancelled', className: 'bg-slate-100 text-slate-600 ring-slate-200' },
  failed: { icon: AlertTriangle, label: 'Not sent', className: 'bg-rose-50 text-rose-700 ring-rose-100' },
};

function SentCard({ item, onEdit, onCancel, busy }) {
  const badge = BADGES[item.status] || BADGES.sent;
  const BadgeIcon = badge.icon;
  const scheduled = item.status === 'scheduled';
  const sent = item.status === 'sent';
  const when = scheduled ? item.send_at : sent ? item.sent_at : item.cancelled_at || item.send_at;
  const read = sent && item.people ? Math.round((Number(item.read || 0) / item.people) * 100) : null;
  const emails = item.emails || {};
  return (
    <article className="bg-white rounded-[20px] border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]" data-testid={`announce-sent-${item.id}`}>
      <div className="flex items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${badge.className}`}>
          <BadgeIcon className="h-3 w-3" aria-hidden="true" /> {badge.label}
        </span>
        <span className="text-[12px] text-slate-500">{formatWhen(when)}</span>
      </div>
      <p className="m-0 mt-2 text-[15px] leading-5 font-bold text-slate-900 [overflow-wrap:anywhere]">{item.title}</p>
      <p className="m-0 mt-0.5 text-[13px] leading-[18px] text-slate-600 [overflow-wrap:anywhere]">{item.message}</p>
      <p className="m-0 mt-1.5 text-[12.5px] text-slate-500">
        {audienceLine(item.audience, item.countries)}
        {sent && <> · {item.people} {item.people === 1 ? 'person' : 'people'}</>}
        {' · '}Opens {linkLabel(item.link)}
      </p>
      {sent && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { icon: Bell, label: 'In the app', value: item.people },
            { icon: Smartphone, label: 'Phone', value: item.push ? item.phone : '—' },
            { icon: Mail, label: 'Email', value: item.email ? item.inbox : '—' },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className="rounded-xl bg-slate-50 px-2.5 py-2">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500"><Icon className="h-3 w-3" aria-hidden="true" />{label}</span>
              <span className="block mt-0.5 text-[17px] font-bold tabular-nums text-slate-900">{value}</span>
            </div>
          ))}
        </div>
      )}
      {read != null && (
        <div className="mt-3" data-testid="announce-read">
          <div className="flex items-center justify-between text-[12px]">
            <span className="inline-flex items-center gap-1 font-medium text-slate-600"><Eye className="h-3.5 w-3.5" aria-hidden="true" /> Read by {item.read}</span>
            <span className="font-bold tabular-nums text-slate-900">{read}%</span>
          </div>
          <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${read}%`, background: SELLIO }} />
          </div>
        </div>
      )}
      {sent && (item.skipped > 0 || (item.email && (emails.waiting > 0 || emails.failed > 0))) && (
        <ul className="m-0 mt-3 p-0 list-none space-y-1 text-[12px] leading-[17px] text-slate-500">
          {item.skipped > 0 && <li>{item.skipped} left out: they’d had one in the 3 days before.</li>}
          {item.email && emails.waiting > 0 && <li>Emails: {emails.sent} sent, {emails.waiting} still going out.</li>}
          {item.email && emails.failed > 0 && <li className="text-rose-600">Emails: {emails.failed} couldn’t be delivered.</li>}
        </ul>
      )}
      {item.status === 'failed' && item.error && <p className="m-0 mt-2 text-[12px] text-rose-600">{item.error}</p>}
      {scheduled && (
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy} onClick={() => onEdit(item)} className="h-9 px-4 rounded-full border border-slate-200 text-[13px] font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50" data-testid="announce-edit">
            <PencilLine className="h-3.5 w-3.5" aria-hidden="true" /> Edit
          </button>
          <button type="button" disabled={busy} onClick={() => onCancel(item)} className="h-9 px-4 rounded-full text-[13px] font-semibold text-rose-600 disabled:opacity-50" data-testid="announce-cancel">Cancel it</button>
        </div>
      )}
    </article>
  );
}

// Why it can't go yet, in a few words (null: it can).
function problemWith(draft, link, reach, { sending }) {
  const title = tidy(draft.title);
  const message = tidy(draft.message);
  if (!title) return 'Write a title';
  if (title.length > TITLE_MAX) return `The title can be ${TITLE_MAX} characters at most`;
  if (!message) return 'Write a message';
  if (message.length > MESSAGE_MAX) return `The message can be ${MESSAGE_MAX} characters at most`;
  if (link === null) return 'Paste a link to a page on sellio.sg';
  if (!sending) return null;
  if (!draft.countries.length) return 'Choose at least one country';
  if (draft.when === 'later') {
    const at = fromSgInput(draft.later);
    if (!at) return 'Choose a date and time';
    if (at.getTime() < Date.now() + 60000) return 'Choose a time from now on';
    if (at.getTime() > Date.now() + 60 * DAY) return 'Schedule it within the next 60 days';
  }
  if (reach && reach.people === 0) return 'No one to send it to';
  return null;
}

export default function AnnouncementsAdmin() {
  const { appUser } = useAppUser() || {};
  const admin = useSellioAdminPage(appUser);
  const [tab, setTab] = useState(() => (new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search).get('tab') === 'sent' ? 'sent' : 'new'));
  const [draft, setDraft] = useState(blank);
  const [data, setData] = useState({ state: 'loading', groups: null, list: [], myPhone: false, sendNowAt: null });
  const [reviewing, setReviewing] = useState(false);
  const [linkSheet, setLinkSheet] = useState(false);
  const [busy, setBusy] = useState(null); // 'test' | 'send' | 'cancel'
  const [cancelling, setCancelling] = useState(null);

  useEffect(() => {
    const previous = document.title;
    document.title = 'Announcements · Sellio';
    return () => { document.title = previous; };
  }, []);

  const load = useCallback(async () => {
    try {
      const [reach, list] = await Promise.all([announcementReach(), announcementList()]);
      setData({ state: 'ready', groups: reach?.groups || [], list: Array.isArray(list) ? list : [], myPhone: !!reach?.my_phone, sendNowAt: reach?.send_now_at || null });
    } catch (error) {
      setData((now) => ({ ...now, state: notThereYet(error) ? 'not-set-up' : 'error' }));
    }
  }, []);

  useEffect(() => {
    if (admin === true) load();
  }, [admin, load]);

  const set = (patch) => setDraft((now) => ({ ...now, ...patch }));
  const link = draft.link === 'custom' ? sellioPath(draft.customLink) : LINKS.find((l) => l.key === draft.link)?.path || '/explore';
  const reach = useMemo(() => (data.groups ? reachOf(data.groups, draft.audience, draft.countries) : null), [data.groups, draft.audience, draft.countries]);
  const countOf = (audience, countries) => (data.groups ? reachOf(data.groups, audience, countries).people : null);
  const toggleCountry = (key) => set({ countries: draft.countries.includes(key) ? draft.countries.filter((c) => c !== key) : [...draft.countries, key] });
  const testProblem = problemWith(draft, link, reach, { sending: false });
  const sendProblem = problemWith(draft, link, reach, { sending: true });
  const laterAt = draft.when === 'later' ? fromSgInput(draft.later) : null;
  const quietNow = draft.when === 'now' && inQuietHours(new Date());
  const quietLater = laterAt && inQuietHours(laterAt);
  const title = tidy(draft.title);
  const message = tidy(draft.message);

  const testToMe = async () => {
    if (testProblem || busy) return;
    setBusy('test');
    try {
      const r = await announcementTest({ title, message, link, push: draft.push, email: draft.email });
      const ways = ['in your notifications'];
      if (r?.phone) ways.push('as a phone alert');
      if (r?.email) ways.push(`by email to ${r.to}`);
      const list = ways.length > 1 ? `${ways.slice(0, -1).join(', ')} and ${ways.at(-1)}` : ways[0];
      toast.success(`Sent to you ${list}.${draft.push && !r?.phone ? ' Your account has no phone with alerts on.' : ''}`);
    } catch (error) {
      toast.error(error?.message || 'Couldn’t send the test. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const send = async () => {
    if (sendProblem || busy) return;
    setBusy('send');
    try {
      const r = await announcementSend({
        title, message, link, audience: draft.audience, countries: draft.countries, push: draft.push, email: draft.email,
        sendAt: draft.when === 'later' ? laterAt : null, id: draft.editing?.id || null,
      });
      setReviewing(false);
      if (r?.status === 'sent') toast.success(`Sent to ${r.people} ${r.people === 1 ? 'person' : 'people'}.`);
      else toast.success(`Scheduled for ${formatWhen(r?.send_at)}.`);
      setDraft(blank());
      setTab('sent');
      await load();
    } catch (error) {
      toast.error(error?.message || 'Couldn’t send it. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const edit = (item) => {
    const known = LINKS.find((l) => l.path === item.link);
    setDraft({
      title: item.title, message: item.message, link: known ? known.key : 'custom', customLink: known ? '' : `sellio.sg${item.link || ''}`,
      audience: item.audience, countries: item.countries?.length ? item.countries : ['SG'], push: !!item.push, email: !!item.email,
      when: 'later', later: sgInputValue(item.send_at), editing: { id: item.id, sendAt: item.send_at },
    });
    setTab('new');
    window.scrollTo?.({ top: 0 });
  };

  const cancel = async () => {
    const item = cancelling;
    if (!item || busy) return;
    setBusy('cancel');
    try {
      await announcementCancel(item.id);
      setCancelling(null);
      if (draft.editing?.id === item.id) setDraft(blank());
      toast.success('Cancelled. It won’t go out.');
      await load();
    } catch (error) {
      toast.error(error?.message || 'Couldn’t cancel it. Check your connection and try again.');
      await load();
    } finally {
      setBusy(null);
    }
  };

  if (admin === false) {
    return (
      <div className="min-h-screen bg-slate-50 grid place-items-center px-6" data-testid="announcements-denied">
        <p className="m-0 text-sm font-semibold text-slate-900">This page is for Sellio’s admins.</p>
        <ExploreTabBar active="me" />
      </div>
    );
  }

  const linkName = link === null ? 'A link to paste' : linkLabel(link);
  const whenLine = draft.when === 'now'
    ? (quietNow ? 'at 9:00 am (quiet hours now)' : 'now')
    : laterAt ? `${formatWhen(laterAt)}${quietLater ? ', moved to 9:00 am (quiet hours)' : ''}` : 'at the time you set';

  return (
    <div className="min-h-screen bg-slate-50" data-testid="announcements-admin">
      <header className="relative overflow-hidden" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-44" style={{ background: 'radial-gradient(70% 120% at 100% 0%, rgba(236,72,153,0.10), transparent 70%), radial-gradient(60% 120% at 0% 0%, rgba(249,115,22,0.10), transparent 70%)' }} />
        <div className="relative max-w-xl mx-auto px-5 pt-4">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-2xl text-white shadow-[0_10px_20px_-10px_rgba(236,72,153,0.8)]" style={{ background: SELLIO }}>
              <Megaphone className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="m-0 text-[28px] leading-[34px] font-extrabold text-slate-900">Announcements</h1>
              <p className="m-0 text-sm text-slate-600">Offers and news to Sellio’s people</p>
            </div>
          </div>
          <div className="mt-4 inline-flex rounded-full bg-slate-200/70 p-1" role="tablist" aria-label="Announcements">
            {[['new', draft.editing ? 'Edit' : 'New'], ['sent', `Sent · ${data.list.length}`]].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} data-testid={`announce-tab-${key}`}
                className={`h-8 px-4 rounded-full text-[13px] font-semibold transition-colors ${tab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="relative max-w-xl mx-auto px-5 pt-3 space-y-3" style={{ paddingBottom: `calc(${TAB_BAR_SPACE} + ${tab === 'new' ? 104 : 16}px)` }}>
        {data.state === 'not-set-up' && (
          <Card testId="announce-not-set-up">
            <div className="p-4 flex gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600"><Clock className="h-[18px] w-[18px]" aria-hidden="true" /></span>
              <p className="m-0 text-[13.5px] leading-5 text-slate-700">
                <strong className="block text-slate-900">Not switched on yet</strong>
                Announcements needs its part in Sellio’s database, which is waiting to be added. Until then nothing can be sent from here.
              </p>
            </div>
          </Card>
        )}
        {data.state === 'error' && (
          <Card testId="announce-error">
            <div className="p-4 flex items-center gap-3">
              <p className="m-0 flex-1 text-[13.5px] text-slate-700">Couldn’t load the numbers. Check your connection.</p>
              <button type="button" onClick={() => { setData((now) => ({ ...now, state: 'loading' })); load(); }} className="h-9 px-3.5 rounded-full border border-slate-200 text-[13px] font-semibold text-slate-700 inline-flex items-center gap-1.5">
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Try again
              </button>
            </div>
          </Card>
        )}

        {tab === 'new' ? (
          <>
            {draft.editing && (
              <div className="rounded-2xl bg-violet-50 ring-1 ring-violet-100 px-3.5 py-2.5 flex items-center gap-2.5" data-testid="announce-editing">
                <PencilLine className="h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" />
                <p className="m-0 flex-1 text-[13px] leading-[18px] text-violet-900">Changing the one scheduled for {formatWhen(draft.editing.sendAt)}</p>
                <button type="button" onClick={() => setDraft(blank())} className="h-8 px-3 rounded-full text-[12.5px] font-semibold text-violet-700">Stop editing</button>
              </div>
            )}

            <PhonePreview title={title} message={message} />

            <Card title="Message" testId="announce-message">
              <div className="px-4 pb-4 pt-1 space-y-3">
                <label className="block">
                  <span className="flex items-center justify-between"><span className="text-[13px] font-semibold text-slate-700">Title</span><Counter value={tidy(draft.title).length} max={TITLE_MAX} /></span>
                  <input value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="Weekend treats near you" data-testid="announce-title"
                    className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/60 text-[15px] font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-pink-200" />
                </label>
                <label className="block">
                  <span className="flex items-center justify-between"><span className="text-[13px] font-semibold text-slate-700">Message</span><Counter value={tidy(draft.message).length} max={MESSAGE_MAX} /></span>
                  <textarea value={draft.message} onChange={(e) => set({ message: e.target.value })} rows={3} placeholder="Fresh bakes from home bakers across Singapore. Pre-order by Friday, 6 pm." data-testid="announce-text"
                    className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/60 text-[15px] leading-[22px] text-slate-900 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-pink-200" />
                </label>
                <button type="button" onClick={() => setLinkSheet(true)} className="w-full flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-left" data-testid="announce-opens">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-600"><Compass className="h-4 w-4" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">Opens</span>
                    <span className={`block text-[14px] font-semibold truncate ${link === null ? 'text-rose-600' : 'text-slate-900'}`}>{linkName}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-300" aria-hidden="true" />
                </button>
              </div>
            </Card>

            <Card title="Who gets it" aside={<span className="text-[12px] font-semibold text-slate-500 tabular-nums" data-testid="announce-people"><Count value={reach?.people} /> people</span>} testId="announce-audience">
              <div className="px-4 pb-4 pt-2">
                <div className="grid grid-cols-2 gap-2">
                  {AUDIENCES.map(({ key, label }) => {
                    const on = draft.audience === key;
                    const Icon = AUDIENCE_ICONS[key];
                    return (
                      <button key={key} type="button" aria-pressed={on} onClick={() => set({ audience: key })} data-testid={`announce-audience-${key}`}
                        className={`relative rounded-2xl px-3 py-2.5 text-left transition-colors ${on ? 'bg-slate-900 text-white shadow-[0_10px_22px_-14px_rgba(15,23,42,0.9)]' : 'bg-white text-slate-900 border border-slate-200'}`}>
                        <Icon className={`h-4 w-4 ${on ? 'text-white/80' : 'text-slate-400'}`} aria-hidden="true" />
                        <span className="block mt-1.5 text-[14px] font-semibold leading-5">{label}</span>
                        <span className={`block text-[12px] tabular-nums ${on ? 'text-white/65' : 'text-slate-500'}`}><Count value={countOf(key, draft.countries)} /> people</span>
                        {on && <span className="absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full" style={{ background: SELLIO }}><Check className="h-3 w-3 text-white" strokeWidth={3} aria-hidden="true" /></span>}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {COUNTRIES.map(({ key, label }) => {
                    const on = draft.countries.includes(key);
                    return (
                      <button key={key} type="button" aria-pressed={on} onClick={() => toggleCountry(key)} data-testid={`announce-country-${key}`}
                        className={`relative rounded-xl px-2.5 py-2 text-left ring-1 transition-colors ${on ? 'bg-pink-50 ring-pink-200' : 'bg-white ring-slate-200'}`}>
                        <span className={`block text-[13px] font-semibold leading-[18px] ${on ? 'text-pink-700' : 'text-slate-500'}`}>{label}</span>
                        <span className={`block text-[12px] tabular-nums ${on ? 'text-pink-500' : 'text-slate-400'}`}><Count value={countOf(draft.audience, [key])} /> people</span>
                        <span className={`absolute right-2 top-2 grid h-4 w-4 place-items-center rounded-full ${on ? 'bg-pink-500' : 'bg-slate-200'}`}>{on && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} aria-hidden="true" />}</span>
                      </button>
                    );
                  })}
                </div>
                {reach && (reach.waiting > 0 || reach.off > 0) && (
                  <p className="m-0 mt-3 text-[12px] leading-[17px] text-slate-500" data-testid="announce-left-out">
                    {[reach.waiting > 0 && `${reach.waiting} had one in the last 3 days`, reach.off > 0 && `${reach.off} turned off Offers & news`].filter(Boolean).join(' · ')}: not counted.
                  </p>
                )}
              </div>
            </Card>

            <Card title="How it reaches them" testId="announce-channels">
              <div className="divide-y divide-slate-100">
                <ChannelRow icon={Bell} tint="bg-amber-50 text-amber-600" label="In the app" detail={<>For all <Count value={reach?.people} />, in Notifications</>}>
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-500"><Lock className="h-3 w-3" aria-hidden="true" /> Always</span>
                </ChannelRow>
                <ChannelRow icon={Smartphone} tint="bg-pink-50 text-pink-600" label="Phone alert" detail={<><Count value={reach?.phone} /> of them have alerts on</>}>
                  <Switch checked={draft.push} onCheckedChange={(on) => set({ push: on })} aria-label="Phone alert" data-testid="announce-push" />
                </ChannelRow>
                <ChannelRow icon={Mail} tint="bg-violet-50 text-violet-600" label="Email" detail={<><Count value={reach?.inbox} /> inboxes, from noreply@sellio.sg</>}>
                  <Switch checked={draft.email} onCheckedChange={(on) => set({ email: on })} aria-label="Email" data-testid="announce-email" />
                </ChannelRow>
              </div>
            </Card>

            <Card title="When" testId="announce-when">
              <div className="px-4 pb-4 pt-2">
                <div className="grid grid-cols-2 rounded-full bg-slate-100 p-1">
                  {[['now', 'Send now'], ['later', 'Schedule']].map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={draft.when === key} data-testid={`announce-when-${key}`}
                      onClick={() => set({ when: key, later: key === 'later' && !draft.later ? sgInputValue(Date.now() + DAY).replace(/T\d\d:\d\d$/, 'T10:00') : draft.later })}
                      className={`h-9 rounded-full text-[13px] font-semibold ${draft.when === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{label}</button>
                  ))}
                </div>
                {draft.when === 'later' && (
                  <label className="block mt-3">
                    <span className="text-[13px] font-semibold text-slate-700">Date and time <span className="font-normal text-slate-400">(Singapore)</span></span>
                    <input type="datetime-local" value={draft.later} onChange={(e) => set({ later: e.target.value })} data-testid="announce-later"
                      min={sgInputValue(Date.now())} max={sgInputValue(Date.now() + 60 * DAY)}
                      className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/60 text-[15px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-200" />
                  </label>
                )}
                <p className="m-0 mt-3 flex gap-2 text-[12.5px] leading-[18px] text-slate-500" data-testid="announce-quiet">
                  <Clock className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                  {quietNow ? 'It’s between 10 pm and 9 am in Singapore, so it goes out at 9 am.'
                    : quietLater ? 'That’s between 10 pm and 9 am, so it goes out at 9 am.'
                      : 'Nothing goes out between 10 pm and 9 am: it waits until 9 am.'}
                </p>
              </div>
            </Card>

            <p className="m-0 px-1 flex gap-2 text-[12px] leading-[18px] text-slate-500">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
              At most one announcement per person every 3 days. Shop staff logins never get them, and anyone can turn off Offers &amp; news.
            </p>
          </>
        ) : data.list.length ? (
          data.list.map((item) => <SentCard key={item.id} item={item} busy={!!busy} onEdit={edit} onCancel={setCancelling} />)
        ) : data.state === 'loading' ? (
          <div className="grid place-items-center py-16"><Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-label="Loading" /></div>
        ) : (
          <Card testId="announce-none">
            <div className="px-6 py-10 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl text-white shadow-[0_12px_22px_-12px_rgba(236,72,153,0.9)]" style={{ background: SELLIO }}>
                <Megaphone className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="m-0 mt-3 text-[15px] font-bold text-slate-900">Nothing sent yet</p>
              <p className="m-0 mt-1 text-[13px] text-slate-500">What you send shows here, with how many read it.</p>
            </div>
          </Card>
        )}
      </main>

      {tab === 'new' && (
        <div className="fixed inset-x-0 z-20 px-5" style={{ bottom: `calc(${TAB_BAR_SPACE} + 8px)` }}>
          <div className="max-w-xl mx-auto rounded-[22px] border border-slate-200 bg-white/95 p-2 shadow-[0_14px_34px_-16px_rgba(15,23,42,0.45)] backdrop-blur">
            {sendProblem && data.state === 'ready' && (draft.title || draft.message) && (
              <p className="m-0 px-2 pt-0.5 pb-1.5 text-[12px] text-slate-500" data-testid="announce-problem">{sendProblem}.</p>
            )}
            <div className="flex items-center gap-2">
              <button type="button" onClick={testToMe} disabled={!!testProblem || !!busy || data.state !== 'ready'} data-testid="announce-test"
                className="h-11 px-4 rounded-full border border-slate-200 text-[13px] font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-45">
                {busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Smartphone className="h-4 w-4" aria-hidden="true" />} Test to me
              </button>
              <button type="button" onClick={() => setReviewing(true)} disabled={!!sendProblem || data.state !== 'ready'} data-testid="announce-review"
                className="flex-1 h-11 rounded-full text-white text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-[0_10px_20px_-10px_rgba(236,72,153,0.9)] disabled:opacity-45 disabled:shadow-none" style={{ background: SELLIO }}>
                {draft.when === 'later' ? 'Review & schedule' : 'Review & send'} <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomSheet
        open={reviewing}
        onClose={() => setReviewing(false)}
        labelledBy="announce-review-title"
        zIndex={1000}
        footer={(
          <div className="space-y-1">
            <button type="button" onClick={send} disabled={!!busy || !!sendProblem} className="w-full h-12 rounded-full text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 shadow-[0_12px_24px_-12px_rgba(236,72,153,0.9)] disabled:opacity-60" style={{ background: SELLIO }} data-testid="announce-send">
              {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
              {draft.editing ? 'Save changes' : draft.when === 'later' || quietNow ? `Schedule for ${reach?.people ?? 0} people` : `Send to ${reach?.people ?? 0} people`}
            </button>
            <button type="button" onClick={() => setReviewing(false)} className="w-full h-11 rounded-full text-[14px] font-semibold text-slate-600">Back to edit</button>
          </div>
        )}
      >
        <div className="pt-3 pb-1 text-center" data-testid="announce-review-sheet">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl text-white shadow-[0_12px_22px_-12px_rgba(236,72,153,0.9)]" style={{ background: SELLIO }}>
            {draft.when === 'later' || quietNow ? <CalendarClock className="h-5 w-5" aria-hidden="true" /> : <Send className="h-5 w-5" aria-hidden="true" />}
          </span>
          <h2 id="announce-review-title" className="m-0 mt-3 text-[22px] leading-7 font-extrabold text-slate-900">
            {draft.when === 'later' || quietNow ? `Schedule for ${reach?.people ?? 0} people?` : `Send to ${reach?.people ?? 0} people?`}
          </h2>
          <p className="m-0 mt-1 text-[13px] text-slate-500">{audienceLine(draft.audience, draft.countries)} · {whenLine}</p>
        </div>
        <p className="m-0 mt-4 mb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-400">In their notifications</p>
        <InAppPreview title={title} message={message} />
        <dl className="m-0 mt-4 rounded-2xl border border-slate-200 divide-y divide-slate-100 text-[14px]">
          {[
            { icon: Bell, label: 'In the app', value: `${reach?.people ?? 0} people` },
            { icon: Smartphone, label: 'Phone alert', value: draft.push ? `${reach?.phone ?? 0} people` : 'Off' },
            { icon: Mail, label: 'Email', value: draft.email ? `${reach?.inbox ?? 0} inboxes` : 'Off' },
            { icon: Link2, label: 'Opens', value: linkName },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className="px-3.5 py-2.5 flex items-center gap-2.5">
              <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <dt className="flex-1 text-slate-600">{label}</dt>
              <dd className="m-0 font-semibold text-slate-900 tabular-nums truncate max-w-[60%]">{value}</dd>
            </div>
          ))}
        </dl>
        {(draft.when === 'later' || quietNow) && (
          <p className="m-0 mt-3 text-[12.5px] leading-[18px] text-slate-500">Who gets it is worked out when it goes out: someone who has had one by then, or turned Offers &amp; news off, is left out.</p>
        )}
        <p className="m-0 mt-3 mb-1 rounded-xl bg-amber-50 px-3 py-2.5 text-[12.5px] leading-[18px] text-amber-800">
          Once it’s sent, it can’t be taken back from phones or inboxes.
        </p>
      </BottomSheet>

      <BottomSheet open={linkSheet} onClose={() => setLinkSheet(false)} labelledBy="announce-link-title" zIndex={1000}
        footer={<button type="button" onClick={() => setLinkSheet(false)} disabled={link === null} className="w-full h-12 rounded-full bg-slate-900 text-white text-[15px] font-semibold disabled:opacity-50" data-testid="announce-link-done">Done</button>}>
        <h2 id="announce-link-title" className="m-0 pt-3 text-[20px] font-extrabold text-slate-900">What it opens</h2>
        <p className="m-0 mt-1 text-[13px] text-slate-500">Where a tap on the alert, the notification or the email’s button goes.</p>
        <div className="mt-4 space-y-2">
          {[...LINKS, { key: 'custom', label: 'A page on Sellio', detail: 'A shop, an item, or any sellio.sg link' }].map((option) => {
            const on = draft.link === option.key;
            return (
              <button key={option.key} type="button" onClick={() => set({ link: option.key })} aria-pressed={on} data-testid={`announce-link-${option.key}`}
                className={`w-full flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left ring-1 ${on ? 'bg-pink-50 ring-pink-200' : 'bg-white ring-slate-200'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-semibold text-slate-900">{option.label}</span>
                  <span className="block text-[12.5px] text-slate-500">{option.detail}</span>
                </span>
                <span className={`grid h-5 w-5 place-items-center rounded-full ${on ? 'bg-pink-500' : 'ring-1 ring-slate-300'}`}>{on && <Check className="h-3 w-3 text-white" strokeWidth={3} aria-hidden="true" />}</span>
              </button>
            );
          })}
        </div>
        {draft.link === 'custom' && (
          <label className="block mt-3 mb-1">
            <span className="text-[13px] font-semibold text-slate-700">Link</span>
            <input value={draft.customLink} onChange={(e) => set({ customLink: e.target.value })} placeholder="sellio.sg/store/your-shop" inputMode="url" autoCapitalize="none" data-testid="announce-link-input"
              className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-200 bg-slate-50/60 text-[15px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-pink-200" />
            {draft.customLink && link === null && <span className="block mt-1 text-[12px] text-rose-600">That isn’t a page on sellio.sg.</span>}
          </label>
        )}
      </BottomSheet>

      <BottomSheet open={!!cancelling} onClose={() => setCancelling(null)} labelledBy="announce-cancel-title" zIndex={1000}
        footer={(
          <div className="space-y-1">
            <button type="button" onClick={cancel} disabled={!!busy} className="w-full h-12 rounded-full bg-rose-600 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60" data-testid="announce-cancel-confirm">
              {busy === 'cancel' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <X className="h-4 w-4" aria-hidden="true" />} Cancel it
            </button>
            <button type="button" onClick={() => setCancelling(null)} className="w-full h-11 rounded-full text-[14px] font-semibold text-slate-600">Keep it</button>
          </div>
        )}>
        <div className="pt-3 text-center">
          <h2 id="announce-cancel-title" className="m-0 text-[20px] font-extrabold text-slate-900">Cancel this announcement?</h2>
          <p className="m-0 mt-1 text-[13px] text-slate-500">“{cancelling?.title}”, scheduled for {cancelling ? formatWhen(cancelling.send_at) : ''}, won’t go out.</p>
        </div>
      </BottomSheet>

      <ExploreTabBar active="me" />
    </div>
  );
}
