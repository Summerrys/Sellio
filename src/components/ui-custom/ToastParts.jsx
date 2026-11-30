import React from 'react';

// The pieces of Sellio's toasts (the Island: IslandToaster.jsx; their look is in index.css), kept
// apart from the toaster so a page can use them in toast.custom without loading it.

const svg = (paths) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>
);

// The tick draws itself as the toast comes in (unless the phone asks for less motion).
export const TOAST_TICK = svg(<path className="sellio-toast-tick" d="M5 12.5l4.5 4.5L19 7.5" />);
export const TOAST_MARK = svg(<><path d="M12 7v6" /><path d="M12 17.5h.01" /></>);
export const TOAST_INFO = svg(<><path d="M12 11v6" /><path d="M12 6.5h.01" /></>);

export function ToastBadge({ kind = 'success', children }) {
  return <span className={`sellio-toast-badge sellio-toast-${kind}`}>{children}</span>;
}

// For toast.custom: a picture (a badge, or someone's photo), the words, and a line under them,
// laid out as the other toasts are.
export function IslandMessage({ icon, title, note }) {
  return (
    <div className="sellio-toast-message">
      {icon}
      <span className="sellio-toast-words">
        <span className="sellio-toast-title">{title}</span>
        {note ? <span className="sellio-toast-note">{note}</span> : null}
      </span>
    </div>
  );
}
