// Every build of the apps has its own version (Alvin, 23 Dec 2026: "the version should not always be
// 2.0"): package.json's first two numbers, then the build's number (2.1.318). Runs the workflows'
// own Version steps, and checks that the builds use what they set. The default in build.gradle is
// only for builds made by hand.
// Run: node verification/app-version.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const read = (file) => readFile(path.join(process.cwd(), file), 'utf8');
let passes = 0;
const passed = (name) => { passes += 1; console.log('PASS ' + name); };

const { version } = JSON.parse(await read('package.json'));
assert.match(version, /^\d+\.\d+\.\d+$/, 'package.json has three numbers');
assert.notEqual(version, '0.0.0');
const lock = JSON.parse(await read('package-lock.json'));
assert.deepEqual([lock.version, lock.packages[''].version], [version, version], 'the lock file agrees');
const base = version.split('.').slice(0, 2).join('.');

// What a workflow's Version step sets, for a given run.
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-version-'));
async function versionStep(file, run) {
  const step = /- name: Version\n\s+run: \|\n((?: {10}.*\n)+)/.exec(await read(file))?.[1];
  assert.ok(step, `${file} has a Version step`);
  const env = path.join(tmp, 'env');
  await writeFile(env, '');
  execFileSync('bash', ['-e', '-c', step.replace(/^ {10}/gm, '')], { env: { ...process.env, GITHUB_RUN_NUMBER: String(run), GITHUB_ENV: env }, stdio: 'pipe' });
  return Object.fromEntries((await readFile(env, 'utf8')).trim().split('\n').map((line) => line.split('=')));
}
try {
  for (const file of ['.github/workflows/android.yml', '.github/workflows/ios.yml']) {
    assert.deepEqual(await versionStep(file, 219), { SELLIO_VERSION_CODE: '318', SELLIO_VERSION_NAME: `${base}.318` }, file);
    const next = await versionStep(file, 220);
    assert.equal(next.SELLIO_VERSION_NAME, `${base}.319`, `${file}: the next build has the next version`);
  }
  passed(`each build has its own version: ${base}.318, then ${base}.319`);
} finally {
  await rm(tmp, { recursive: true, force: true });
}

const gradle = await read('android/app/build.gradle');
assert.match(gradle, /def sellioVersionName = System\.getenv\('SELLIO_VERSION_NAME'\) \?: '/);
assert.match(gradle, /versionName sellioVersionName\n/);
const check = await read('.github/scripts/android-check-apk.sh');
assert.match(check, /versionCode='\$\{SELLIO_VERSION_CODE\}' versionName='\$\{SELLIO_VERSION_NAME\}'/, 'the finished app is checked for it');
const ios = await read('.github/workflows/ios.yml');
assert.match(ios, /MARKETING_VERSION="\$SELLIO_VERSION_NAME" CURRENT_PROJECT_VERSION="\$SELLIO_VERSION_CODE"/);
const plist = await read('ios/App/App/Info.plist');
assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>\$\(MARKETING_VERSION\)<\/string>/);
assert.match(plist, /<key>CFBundleVersion<\/key>\s*<string>\$\(CURRENT_PROJECT_VERSION\)<\/string>/);
passed('the Android and iPhone builds use it, and the Android app is checked for it');

console.log(`${passes} app version checks passed`);
