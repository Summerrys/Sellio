import React from 'react';

// The stub torn off Me's pass (components/explore/ShopPass.jsx): white, its top corners notched as
// they were on the pass, and its top edge the perforation it came off along. The shape is cut from
// the face behind the words (index.css: .sellio-ticket), so nothing on it is ever cropped.
// Refer & earn's top (ReferTicket) and the invite page's (pages/ReferralInvite.jsx).
// className: on the outer box (the shadow), e.g. sellio-ticket-land; the rest go to the section.
export default function TornTicket({ className = '', children, ...props }) {
  return (
    <div className={className ? `sellio-ticket ${className}` : 'sellio-ticket'}>
      <section className="sellio-ticket-body" {...props}>
        <span className="sellio-ticket-face" aria-hidden="true" />
        {children}
      </section>
    </div>
  );
}
