// An invite's code through Google Play (lib/installReferrer.js; Alvin, 3 Dec 2026, choice 1): the
// invite page's "Get it on Google Play" passes referrer=ref%3DCODE; the app reads it on its first
// open and keeps the code as a sellio.sg/r/CODE visit does. The real module and lib/referral.js in
// jsdom, with the Install Referrer plugin and Supabase as stand-ins:
//  - a referrer with a working code keeps it (an odd spelling too), and Play isn't asked again;
//  - installed some other way (no ref): nothing kept, and not asked again;
//  - Play or Sellio couldn't be reached: asked again on the next start;
//  - a code that no longer works (paused or closed): nothing kept, not asked again.
// Run: node verification/install-referrer.dom.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';

const taskRoot = process.argv[2] || '/tmp/sellio-verification';
const require = createRequire(path.join(taskRoot, 'package.json'));
const { JSDOM } = require('jsdom');
const app = process.cwd();

const mocks = {
  supabase: `
    export const getSupabase = async () => ({
      rpc: async (name, args) => {
        window.calls.push([name, args]);
        if (window.offline) throw new Error('Failed to fetch');
        if (name !== 'referral_code_info') return { data: null, error: null };
        const found = window.working.includes(args.p_code);
        return { data: found ? { found: true, code: args.p_code, shopName: 'Pandan & Co.', firstName: 'Mei' } : { found: false }, error: null };
      },
    });
    export const SUPABASE_URL = 'https://x.invalid';`,
};
const out = await build({
  stdin: {
    resolveDir: app, loader: 'js', contents: `
      import { keepInstallReferral } from '@/lib/installReferrer';
      import { keptReferral, forgetReferral } from '@/lib/referral';
      window.app = { keepInstallReferral, keptReferral, forgetReferral };
    `,
  },
  bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': path.join(app, 'src') },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  plugins: [{ name: 'install-referrer-mocks', setup(b) {
    b.onResolve({ filter: /(^|\/)supabaseClient$/ }, () => ({ path: 'supabase', namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: mocks[args.path], resolveDir: app }));
  } }],
});
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://sellio.sg/', runScripts: 'outside-only' });
const win = dom.window;
win.eval(out.outputFiles[0].text);
const { app: lib } = win;

// The plugin as Play answers: referrer, or a failure.
const play = (answer) => {
  const plugin = { asked: 0, async getReferrer() { plugin.asked += 1; if (answer instanceof Error) throw answer; return { platform: 'android', referrer: answer }; } };
  return plugin;
};
const fresh = ({ working = ['K7PWDZ'], offline = false } = {}) => {
  win.localStorage.clear();
  lib.forgetReferral();
  win.calls = [];
  win.working = working;
  win.offline = offline;
};
// What Sellio was asked (copied out of the page's window, for comparing)
const calls = () => JSON.parse(JSON.stringify(win.calls));
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };

await check('A referrer with a working code keeps it, and Play isn’t asked again', async () => {
  fresh();
  const plugin = play('ref=K7PWDZ&utm_source=sellio-invite');
  const info = await lib.keepInstallReferral(plugin);
  assert.equal(info?.code, 'K7PWDZ');
  assert.deepEqual({ code: lib.keptReferral()?.code, shop: lib.keptReferral()?.shopName }, { code: 'K7PWDZ', shop: 'Pandan & Co.' });
  assert.deepEqual(calls(), [['referral_code_info', { p_code: 'K7PWDZ' }]]);
  assert.equal(await lib.keepInstallReferral(plugin), null);
  assert.equal(plugin.asked, 1, 'once per install');
});

await check('An odd spelling of the code is still the code', async () => {
  fresh();
  await lib.keepInstallReferral(play('utm_source=x&ref=k7-pwdz'));
  assert.equal(lib.keptReferral()?.code, 'K7PWDZ');
});

await check('Installed some other way (no ref): nothing kept, Sellio not asked, Play not asked again', async () => {
  fresh();
  const plugin = play('utm_source=google-play&utm_medium=organic');
  assert.equal(await lib.keepInstallReferral(plugin), null);
  assert.equal(lib.keptReferral(), null);
  assert.deepEqual(calls(), []);
  await lib.keepInstallReferral(plugin);
  assert.equal(plugin.asked, 1);
});

await check('Play couldn’t be reached: asked again on the next start, and then kept', async () => {
  fresh();
  assert.equal(await lib.keepInstallReferral(play(new Error('Play Store not available'))), null);
  assert.equal(lib.keptReferral(), null);
  const again = play('ref=K7PWDZ');
  await lib.keepInstallReferral(again);
  assert.equal(again.asked, 1);
  assert.equal(lib.keptReferral()?.code, 'K7PWDZ');
});

await check('Sellio couldn’t be reached (no connection): asked again on the next start', async () => {
  fresh({ offline: true });
  const plugin = play('ref=K7PWDZ');
  assert.equal(await lib.keepInstallReferral(plugin), null);
  assert.equal(lib.keptReferral(), null);
  win.offline = false;
  await lib.keepInstallReferral(plugin);
  assert.equal(plugin.asked, 2);
  assert.equal(lib.keptReferral()?.code, 'K7PWDZ');
});

await check('A code that no longer works (paused or closed): nothing kept, not asked again', async () => {
  fresh({ working: [] });
  const plugin = play('ref=K7PWDZ');
  assert.equal(await lib.keepInstallReferral(plugin), null);
  assert.equal(lib.keptReferral(), null);
  await lib.keepInstallReferral(plugin);
  assert.equal(plugin.asked, 1);
});

console.log(`\n${passed} install referrer checks passed`);
