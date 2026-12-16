// The welcome email as it goes out: the template for its kind and language (Templates: the
// website's branding/welcome/emails.json, made by scripts/email-templates.py) with the person's
// details filled in, HTML-escaped in the HTML, and the whole message in MIME form: plain text and
// HTML, both UTF-8 in base64. The message has no Bcc line: the hidden copy is only in the envelope
// (smtp.ts), so the person never sees who else got it.

export const LANGUAGES = ['en', 'zh', 'ms', 'id'];
export const KINDS = ['shop', 'business', 'buyer'] as const;
export type Kind = typeof KINDS[number];
export type Templates = Record<string, { subject: string; html: string; text: string }>;

const SITE = 'https://sellio.sg';

// What the database (public.welcome_email_claim) says goes in one.
export type Details = {
  kind: Kind;
  language: string;
  trial?: boolean | null; // a business: on its free trial (false: paying from the start)
  email: string;
  name?: string | null;
  shop?: { name?: string | null; slug?: string | null } | null;
  copy_to?: string | null;
};

// One line with no control characters: what a name or a shop's name may be in a subject (\s takes
// the other line breaks).
export function oneLine(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// An address as it may go in a header and the envelope: one plain address, nothing else.
export function plainAddress(value: unknown): string {
  const address = oneLine(value).toLowerCase();
  if (!/^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/.test(address)) {
    throw new Error('Not an email address');
  }
  return address;
}

function values(details: Details): Record<string, string> {
  const email = plainAddress(details.email);
  const out: Record<string, string> = { email, name: oneLine(details.name) || email.split('@')[0] };
  if (details.shop) {
    const slug = oneLine(details.shop.slug);
    if (slug) {
      out.shop = oneLine(details.shop.name) || slug;
      out.shop_link = `${SITE}/store/${encodeURIComponent(slug)}`;
      out.shop_link_text = `sellio.sg/store/${slug}`;
    }
  }
  return out;
}

const BLANK = /\{\{(name|email|shop|shop_link|shop_link_text)\}\}/g;
const fill = (template: string, filled: Record<string, string>, html: boolean) =>
  template.replace(BLANK, (whole, key) => (key in filled ? (html ? escapeHtml(filled[key]) : filled[key]) : whole));

// The email for these details: its subject, HTML and plain text. Throws when a detail it needs
// is missing (a shop's email without the shop): better not sent than sent with a {{blank}}.
export function render(details: Details, templates: Templates) {
  if (!KINDS.includes(details.kind)) throw new Error(`No welcome email of kind "${details.kind}"`);
  const language = LANGUAGES.includes(details.language) ? details.language : 'en';
  const paid = details.kind === 'business' && details.trial === false;
  const key = `${details.kind}-${language}${paid ? '-paid' : ''}`;
  const template = templates[key];
  if (!template) throw new Error(`No welcome email "${key}"`);
  const filled = values(details);
  const email = {
    key,
    language,
    subject: oneLine(fill(template.subject, filled, false)),
    html: fill(template.html, filled, true),
    text: fill(template.text, filled, false),
  };
  if (/\{\{\w+\}\}/.test(email.subject + email.html + email.text)) {
    throw new Error(`The ${key} email is missing details`);
  }
  return email;
}

const CRLF = '\r\n';

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
const utf8 = (text: string) => new TextEncoder().encode(text);

// A body part's text in base64, in lines of 76 characters.
const base64Lines = (text: string) => base64(utf8(text)).replace(/.{1,76}/g, (line) => line + CRLF);

// A header's words: printable ASCII as it is; anything else as UTF-8 encoded words (RFC 2047) of
// at most 39 bytes each (whole characters), one per line, so that even "Subject: " and the first
// word fit in 78 characters.
export function headerWords(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const words: string[] = [];
  let word = '';
  for (const character of value) {
    if (word && utf8(word + character).length > 39) {
      words.push(word);
      word = '';
    }
    word += character;
  }
  if (word) words.push(word);
  return words.map((w) => `=?UTF-8?B?${base64(utf8(w))}?=`).join(`${CRLF} `);
}

export type Message = {
  from: string;     // the sending mailbox (noreply@apptelier.sg)
  fromName: string; // "Sellio"
  replyTo: string;  // where replies go (hello@sellio.sg)
  to: string;       // the person: the only address in the message
  subject: string;
  html: string;
  text: string;
  date?: Date;
  id?: string;      // the Message-ID's own part (made up if not given)
  headers?: string[]; // more header lines, "Name: value" in printable ASCII (an announcement's List-Unsubscribe)
};

export function buildMessage(m: Message): string {
  const boundary = `sellio-${crypto.randomUUID()}`;
  const domain = plainAddress(m.from).split('@')[1];
  const headers = [
    `From: ${m.fromName} <${plainAddress(m.from)}>`,
    `Reply-To: ${m.fromName} <${plainAddress(m.replyTo)}>`,
    `To: ${plainAddress(m.to)}`,
    `Subject: ${headerWords(oneLine(m.subject))}`,
    `Date: ${(m.date ?? new Date()).toUTCString().replace(/GMT$/, '+0000')}`,
    `Message-ID: <${m.id ?? crypto.randomUUID()}@${domain}>`,
    ...(m.headers ?? []).map((line) => {
      if (!/^[A-Za-z][A-Za-z0-9-]*: [\x21-\x7e][\x20-\x7e]*$/.test(line)) throw new Error('Not a header line');
      return line;
    }),
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
    `Content-Type: multipart/alternative;${CRLF} boundary="${boundary}"`,
  ];
  const part = (type: string, body: string) =>
    `--${boundary}${CRLF}Content-Type: ${type}; charset=UTF-8${CRLF}Content-Transfer-Encoding: base64${CRLF}${CRLF}${base64Lines(body)}`;
  return headers.join(CRLF) + CRLF + CRLF + part('text/plain', m.text) + part('text/html', m.html) + `--${boundary}--${CRLF}`;
}
