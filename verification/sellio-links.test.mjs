// What Sellio's own QR scanner opens (src/lib/sellioLinks.js; Alvin, 3 Dec 2026): a Sellio address
// becomes the same page inside Sellio; anything else is never opened.
// Run: node verification/sellio-links.test.mjs
import assert from 'node:assert/strict';
import { sellioPath } from '../src/lib/sellioLinks.js';

const cases = [
  // Sellio's: the page, its query and #part
  ['https://sellio.sg/r/K7PWDZ', '/r/K7PWDZ'],
  ['https://www.sellio.sg/store/pandan-co?from=qr#menu', '/store/pandan-co?from=qr#menu'],
  ['HTTPS://SELLIO.SG/listing/abc', '/listing/abc'],
  ['http://sellio.sg/order/kopi-corner/T4', '/order/kopi-corner/T4'],
  ['https://sellio.apptelier.sg/order/kopi-corner/T4', '/order/kopi-corner/T4'], // a table QR printed before the move
  ['sellio.sg/r/K7PWDZ', '/r/K7PWDZ'], // printed without https://
  ['  https://sellio.sg/  ', '/'],
  ['https://sellio.sg', '/'],
  // Not Sellio's: never opened
  ['https://sellio.sg.evil.example/r/K7PWDZ', null],
  ['https://evil.example/?next=https://sellio.sg/r/K7PWDZ', null],
  ['https://user:pass@sellio.sg/r/K7PWDZ', null],
  ['javascript:alert(1)', null],
  ['data:text/html,<p>hi</p>', null],
  ['intent://sellio.sg/r/K7PWDZ#Intent;scheme=https;end', null],
  ['WIFI:T:WPA;S:Kopi Corner;P:secret;;', null],
  ['K7PWDZ', null],
  ['sellio.sg/r/K7PWDZ and more', null],
  ['', null],
  [null, null],
];
for (const [text, want] of cases) {
  assert.equal(sellioPath(text), want, `${JSON.stringify(text)} → ${JSON.stringify(want)}`);
}
console.log(`PASS ${cases.length} QR texts: Sellio's open the same page in Sellio, the rest never open`);
