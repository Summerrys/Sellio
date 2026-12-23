import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { useAppUser } from '@/lib/AppUserContext';
import { rememberReturnPath } from '@/lib/authNavigation';
import { isStaffAccount } from '@/lib/staffAccess';
import { useTenant } from '@/components/tenant/TenantContext';
import { useChatUnread } from '@/lib/chat';
import { useChatShop } from '@/lib/chatShop';
import { useWideScreen } from '@/lib/useWideScreen';
import ChatInbox from '@/components/chat/ChatInbox';
import ChatThread from '@/components/chat/ChatThread';
import ExploreTabBar, { TAB_BAR_SPACE } from './ExploreTabBar';
import ShopBell from './ShopBell';
import { BRAND_COLOR, BRAND_GRADIENT, ExploreTabHeader, chatUrl, goBack } from './shared';
import { useAppText, N_ } from '@/lib/appText';

// Explore → Chat: chats as a buyer and about your own listings; a shop owner's one Chat (the
// bottom bar's and the menu's). On a computer-wide screen the list and the open chat sit side by
// side (?c=<chat>), as a shop's Chats page did (Alvin, 20 Dec 2026); on a phone a chat opens full
// screen.

const BOXES = [
  { key: 'all', label: N_('All') },
  { key: 'buying', label: N_('Buying') },
  { key: 'selling', label: N_('Selling') },
];
const EMPTY = {
  all: N_('No chats yet. Tap Chat on any listing to ask the seller a question.'),
  buying: N_('Chats you start about listings show up here.'),
  selling: N_('When buyers message you about your listings, the chats show up here.'),
};
const BOX_KEY = 'sellio_chat_box';
export const ARCHIVED_CHATS_URL = '/explore/chats/archived';

function savedBox() {
  try {
    const box = sessionStorage.getItem(BOX_KEY);
    return BOXES.some((b) => b.key === box) ? box : 'all';
  } catch {
    return 'all';
  }
}

function LogInToChat() {
  const { t } = useAppText('explore');
  return (
    <div className="m-4 bg-white rounded-2xl border border-slate-100 p-6 text-center">
      <span className="mx-auto w-12 h-12 rounded-full flex items-center justify-center text-white" style={{ background: BRAND_GRADIENT }}>
        <MessageCircle className="w-6 h-6" />
      </span>
      <p className="mt-3 text-base font-bold text-slate-900">{t('Chat with sellers')}</p>
      <p className="mt-1 text-sm text-slate-500">{t('Log in to ask about listings and see your chats.')}</p>
      <Link
        to="/Auth"
        onClick={() => rememberReturnPath(`${window.location.pathname}${window.location.search}`)}
        className="mt-4 h-10 px-5 rounded-full text-sm font-semibold text-white inline-flex items-center"
        style={{ background: BRAND_GRADIENT }}
      >
        {t('Log in')}
      </Link>
    </div>
  );
}

function ChatSplit({ list, selected }) {
  const { t } = useAppText('explore');
  return (
    <div className="grid grid-cols-[360px_1fr] bg-white rounded-2xl border border-slate-100 overflow-hidden" style={{ height: 'calc(100vh - 10.5rem)', minHeight: 480 }} data-testid="chat-split">
      <div className="border-r border-slate-100 overflow-y-auto">{list}</div>
      <div className="min-h-0">
        {selected ? (
          <ChatThread key={selected} conversationId={selected} variant="pane" />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 text-slate-500">
            <MessageCircle className="w-10 h-10 text-slate-300" />
            <p className="mt-3 text-sm">{t('Choose a chat to read and reply.')}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// The open chat (?c=) and where a chat in the list goes: beside the list on a wide screen, full
// screen on a phone.
function useOpenChat(base) {
  const wide = useWideScreen();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const asked = params.get('c');
  return {
    wide,
    selected: wide ? asked : null,
    phoneOpen: !wide && asked ? chatUrl(asked) : null,
    hrefFor: (chat) => (wide ? `${base}?c=${encodeURIComponent(chat.id)}` : chatUrl(chat.id)),
    // A chat deleted while it's open beside the list: the list alone again.
    onRemoved: (id) => { if (wide && id === asked) navigate(base, { replace: true }); },
  };
}

export default function ExploreChats() {
  const { t, textKey } = useAppText('explore');
  const { appUser } = useAppUser() || {};
  const unread = useChatUnread(!!appUser);
  const [box, setBox] = useState(savedBox);
  const open = useOpenChat('/explore/chats');
  const { shopOf } = useChatShop();

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('Chats')} · Sellio`;
    return () => { document.title = previous; };
  }, [textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (key) => {
    setBox(key);
    try { sessionStorage.setItem(BOX_KEY, key); } catch { /* storage unavailable */ }
  };

  if (open.phoneOpen) return <Navigate to={open.phoneOpen} replace />;
  const inbox = (
    <ChatInbox box={box} hrefFor={open.hrefFor} selectedId={open.selected} onRemoved={open.onRemoved} shopOf={shopOf} emptyText={t(EMPTY[box])} archivedHref={ARCHIVED_CHATS_URL} />
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <ExploreTabHeader title={t('Chats')} shopMenu right={<ShopBell />}>
        {appUser && (
          <div className="max-w-6xl mx-auto px-4 pb-2 flex gap-2" role="tablist" aria-label={t('Chats')}>
            {BOXES.map(({ key, label }) => {
              const active = box === key;
              const count = key === 'buying' ? unread.buying : key === 'selling' ? unread.selling : 0;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => choose(key)}
                  className={`h-8 px-3.5 rounded-full text-sm font-semibold border inline-flex items-center gap-1.5 ${active ? 'text-white border-transparent' : 'bg-white text-slate-700 border-slate-200'}`}
                  style={active ? { background: BRAND_GRADIENT } : undefined}
                >
                  {t(label)}
                  {Number(count) > 0 && (
                    <span className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold leading-[18px] ${active ? 'bg-white/90' : 'bg-rose-500 text-white'}`} style={active ? { color: BRAND_COLOR } : undefined}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </ExploreTabHeader>
      <main className={appUser && open.wide ? 'max-w-6xl mx-auto px-4 pt-4' : 'max-w-3xl mx-auto'} style={{ paddingBottom: TAB_BAR_SPACE }}>
        {!appUser ? <LogInToChat /> : open.wide ? <ChatSplit list={inbox} selected={open.selected} /> : (
          <div className="bg-white md:mt-4 md:rounded-2xl md:border md:border-slate-100 overflow-hidden">{inbox}</div>
        )}
      </main>
      <ExploreTabBar active="chats" />
    </div>
  );
}

// /explore/chats/archived: the chats this person archived, for the list chosen in Chats (All,
// Buying or Selling). The phone's Back returns to Chats.
export function ExploreArchivedChats() {
  const { t, textKey } = useAppText('explore');
  const { appUser } = useAppUser() || {};
  const [box] = useState(savedBox);
  const open = useOpenChat(ARCHIVED_CHATS_URL);
  const { shopOf } = useChatShop();

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('Archived chats')} · Sellio`;
    return () => { document.title = previous; };
  }, [textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (open.phoneOpen) return <Navigate to={open.phoneOpen} replace />;
  const inbox = (
    <ChatInbox box={box} archived hrefFor={open.hrefFor} selectedId={open.selected} onRemoved={open.onRemoved} shopOf={shopOf} emptyText={t('No archived chats. Chats you archive show up here.')} />
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <ExploreTabHeader title={t('Archived chats')} right={<ShopBell />} />
      <main className={appUser && open.wide ? 'max-w-6xl mx-auto px-4 pt-4' : 'max-w-3xl mx-auto'} style={{ paddingBottom: TAB_BAR_SPACE }}>
        {!appUser ? <LogInToChat /> : open.wide ? <ChatSplit list={inbox} selected={open.selected} /> : (
          <div className="bg-white md:mt-4 md:rounded-2xl md:border md:border-slate-100 overflow-hidden">{inbox}</div>
        )}
      </main>
      <ExploreTabBar active="chats" />
    </div>
  );
}

// /explore/chats/:conversationId, or /explore/chats/new?listing=<id> for a first message. On a
// phone a staff login's chats open here too, from the shop's Chats page and back to it.
export function ExploreChatThread() {
  const { t, textKey } = useAppText('explore');
  const { conversationId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const isNew = conversationId === 'new';
  const productId = isNew ? params.get('listing') : null;
  const wide = useWideScreen();
  const { appUser } = useAppUser() || {};
  const { tenantUser } = useTenant() || {};
  const list = isStaffAccount(appUser, tenantUser) ? '/Chats' : '/explore/chats';

  useEffect(() => {
    const previous = document.title;
    document.title = `${t('Chat')} · Sellio`;
    return () => { document.title = previous; };
  }, [textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (wide && !isNew && conversationId) return <Navigate to={`${list}?c=${encodeURIComponent(conversationId)}`} replace />;
  return (
    <ChatThread
      key={isNew ? `new-${productId}` : conversationId}
      conversationId={isNew ? null : conversationId}
      productId={productId}
      variant="page"
      onBack={() => goBack(navigate, list)}
      onCreated={(id) => navigate(chatUrl(id), { replace: true })}
    />
  );
}
