// The icon buttons at the top right of a header (Chats and Notifications, on Explore and in the
// shop's workspace): one size of icon and close together, as Shopee and Taobao have them
// (Alvin, 29 Nov 2026). 40 wide and 44 tall each, side by side with no gap; the icon 22px (also
// inside the shared Button, whose own rule makes icons 16px).
export const HEADER_ICON_BUTTON = 'relative inline-flex items-center justify-center w-10 h-11 rounded-full text-slate-700 hover:bg-slate-100 [&_svg]:size-[22px]';
// Their count of unread: a red pill on the icon's top right.
export const HEADER_ICON_BADGE = 'absolute top-1 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold leading-[18px] text-center pointer-events-none';
// Where they sit together.
export const HEADER_ICON_GROUP = 'flex items-center';
