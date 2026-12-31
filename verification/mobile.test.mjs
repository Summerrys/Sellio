// Run from the app root after installing jsdom into a temporary directory:
// npm install --prefix /tmp/sellio-verification --no-save --ignore-scripts jsdom@26.1.0
// node verification/mobile.test.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { build } from 'esbuild';

const app = process.cwd();
const require = createRequire(path.join(process.argv[2] || app, 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://sellio.example.invalid', pretendToBeVisual: true });
for (const key of ['window', 'document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'DocumentFragment', 'CustomEvent', 'Node', 'Event', 'MouseEvent', 'MutationObserver', 'sessionStorage', 'localStorage', 'getComputedStyle', 'navigator', 'NodeFilter', 'HTMLButtonElement']) {
  Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
const React = await import('react');
const act = React.act || (await import('react-dom/test-utils')).act;
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const temporary = await mkdtemp(path.join(app, '.mobile-verification-'));
const mock = {
  name: 'isolated-client',
  setup(builder) {
    builder.onResolve({ filter: /supabaseClient$/ }, () => ({ path: 'client', namespace: 'mock' }));
    builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: 'export const getSupabase = async () => globalThis.__sellioTestClient;', loader: 'js' }));
  },
};
async function loadComponent(relative, plugins = [mock]) {
  const outfile = path.join(temporary, relative.replace(/[^a-z0-9]/gi, '_') + '.mjs');
  await build({ entryPoints: [path.join(app, relative)], outfile, bundle: true, packages: 'external', format: 'esm', platform: 'node', alias: { '@': path.join(app, 'src') }, plugins, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}
const next = () => new Promise(resolve => setTimeout(resolve, 0));
const click = element => { assert.ok(element, 'Control must exist'); element.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
let passes = 0;
const passed = name => { passes++; console.log('PASS ' + name); };
const queryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const roots = [];
function mount(Component, props = {}, client = queryClient()) {
  const container = document.createElement('div'); document.body.appendChild(container);
  const root = createRoot(container); roots.push({ root, container, client });
  return { container, root, client, render: async values => act(async () => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Component, values || props)))) };
}
try {
  // Picker activation belongs to the real file input, never an asynchronous
  // or synthetic click relay. These fixtures exercise only web behaviour.
  const { default: PhotoPickerControl } = await loadComponent('src/components/ui-custom/PhotoPickerControl.jsx');
  const selectedPhotos = [];
  const picker = mount(PhotoPickerControl, { label: 'Choose photo', onFile: file => selectedPhotos.push(file), children: 'Upload Photo' });
  await picker.render();
  const photoInput = () => picker.container.querySelector('input[type="file"]');
  const selectPhoto = async (input, file) => act(async () => {
    Object.defineProperty(input, 'files', { configurable: true, value: file ? [file] : [] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await next();
  });
  const fixturePhoto = new window.File(['photo-fixture'], 'menu.jpg', { type: 'image/jpeg' });
  await selectPhoto(photoInput(), null);
  assert.equal(selectedPhotos.length, 0, 'Cancelling must not change the current image');
  await selectPhoto(photoInput(), fixturePhoto);
  await selectPhoto(photoInput(), fixturePhoto);
  assert.deepEqual(selectedPhotos, [fixturePhoto, fixturePhoto], 'The same photo can be selected again');
  assert.equal(photoInput().value, '');
  assert.equal(photoInput().style.display, '', 'The picker must remain a rendered input');
  assert.equal(photoInput().style.width, '100%', 'The input covers the full visible control');
  assert.equal(photoInput().getAttribute('aria-label'), 'Choose photo');
  assert.ok(photoInput().closest('[data-pull-refresh-block]'), 'Photo taps must not become refresh gestures');
  await picker.render({ label: 'Take photo', capture: 'environment', disabled: true, onFile: file => selectedPhotos.push(file), children: 'Take Photo' });
  assert.equal(photoInput().disabled, true);
  assert.equal(photoInput().getAttribute('capture'), 'environment');
  passed('Photo picker cancellation, same-file retry, camera mode and accessible direct-input activation');

  // Verify both Add-product entry points route selected files to their intended
  // handlers and recover after a read or upload failure.
  const Reader = globalThis.FileReader;
  const originalFetch = globalThis.fetch;
  const uploadCalls = []; const analysisCalls = []; const allowanceCalls = []; const appliedPhotos = [];
  let readFails = false; let uploadFails = false;
  globalThis.FileReader = class {
    readAsDataURL() {
      queueMicrotask(() => {
        if (readFails) this.onerror?.();
        else { this.result = 'data:image/jpeg;base64,cGhvdG8='; this.onload?.({ target: this }); }
      });
    }
  };
  globalThis.__sellioTestClient = {
    storage: { from: bucket => ({
      upload: async (storagePath, file) => { uploadCalls.push({ bucket, storagePath, file }); return { error: uploadFails ? { message: 'Upload unavailable' } : null }; },
      getPublicUrl: storagePath => ({ data: { publicUrl: 'https://images.example.invalid/' + storagePath } }),
    }) },
    // The monthly AI allowance of the shop (here a business plan: no monthly limit).
    rpc: async (name, args) => {
      allowanceCalls.push({ name, args });
      return { data: { ai_analysis: { limit: null, used: 0 }, photo_search: { limit: null, used: 0 } }, error: null };
    },
    // AI photo analysis runs on the server (the analyzeProductImage function).
    functions: { invoke: async (name, options) => {
      analysisCalls.push({ name, body: options.body });
      return { data: { confidence: 0.9, name: 'Test drink', description: 'Fixture', price: 4, category: 'Drinks' }, error: null };
    } },
  };
  // Nothing in this check may reach the network.
  globalThis.fetch = async url => { throw new Error('Unexpected network request: ' + url); };
  // jsdom opens no images, and imageShrink.js takes a JPEG it can't open as one that didn't come
  // through whole (UnreadablePhotoError). As on a phone, the fixture photo opens here (with no
  // size, so it's uploaded as it is) and the upload path runs.
  URL.createObjectURL = () => 'blob:photo-fixture';
  URL.revokeObjectURL = () => {};
  globalThis.Image = class { set src(value) { this.url = value; queueMicrotask(() => this.onload?.()); } get src() { return this.url; } };
  const { default: AIProductAssistant } = await loadComponent('src/components/products/AIProductAssistant.jsx');
  const assistantProps = { tenantId: 'photo-fixture', currency: 'SGD', categories: [], onApply: () => {}, onImageChange: value => appliedPhotos.push(value) };
  const plain = mount(AIProductAssistant, assistantProps);
  await plain.render();
  const plainInput = plain.container.querySelector('input[aria-label="Upload product photo"]');
  assert.ok(plainInput);
  await selectPhoto(plainInput, null);
  assert.equal(uploadCalls.length, 0);
  await selectPhoto(plainInput, fixturePhoto);
  assert.equal(uploadCalls.length, 1);
  assert.equal(uploadCalls[0].file, fixturePhoto);
  assert.match(uploadCalls[0].storagePath, /^photo-fixture\/products\//);
  assert.equal(appliedPhotos.length, 1);
  assert.equal(analysisCalls.length, 0, 'Plain upload must not start AI analysis');
  const ai = mount(AIProductAssistant, assistantProps);
  await ai.render();
  await selectPhoto(ai.container.querySelector('input[aria-label="Choose photo for AI analysis"]'), fixturePhoto);
  assert.equal(analysisCalls.length, 1);
  assert.equal(analysisCalls[0].name, 'analyzeProductImage');
  assert.deepEqual(analysisCalls[0].body, { tenantId: 'photo-fixture', imageBase64: 'data:image/jpeg;base64,cGhvdG8=' });
  assert.ok(allowanceCalls.some(call => call.name === 'my_ai_allowance' && call.args?.p_tenant_id === 'photo-fixture'), 'Reads the monthly AI allowance of this shop');
  assert.match(ai.container.textContent, /AI suggestions ready/);
  const unreadable = mount(AIProductAssistant, assistantProps);
  await unreadable.render(); readFails = true;
  await selectPhoto(unreadable.container.querySelector('input[aria-label="Choose photo for AI analysis"]'), fixturePhoto);
  assert.match(unreadable.container.textContent, /Could not read this photo/);
  assert.equal(analysisCalls.length, 1, 'Unreadable photos must not reach AI');
  assert.equal(uploadCalls.length, 2, 'Unreadable photos must not upload');
  readFails = false; uploadFails = true;
  const retry = mount(AIProductAssistant, assistantProps);
  await retry.render();
  await selectPhoto(retry.container.querySelector('input[aria-label="Upload product photo"]'), fixturePhoto);
  assert.ok(retry.container.querySelector('input[aria-label="Upload product photo"]'), 'Failed upload returns to a usable picker');
  globalThis.FileReader = Reader; globalThis.fetch = originalFetch;
  passed('Product AI and plain-photo selection stay separate; cancellation and read/upload failures recover');

  const mediaDevices = navigator.mediaDevices;
  const play = window.HTMLMediaElement.prototype.play;
  const canvasContext = window.HTMLCanvasElement.prototype.getContext;
  const canvasBlob = window.HTMLCanvasElement.prototype.toBlob;
  const fileConstructor = globalThis.File;
  globalThis.File = window.File;
  window.HTMLMediaElement.prototype.play = async () => {};
  const cameraRequests = []; let cameraStops = 0; let resolveCamera; let denyCamera = false;
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    getUserMedia: constraints => {
      cameraRequests.push(constraints);
      if (denyCamera) return Promise.reject(Object.assign(new Error('Denied'), { name: 'NotAllowedError' }));
      return new Promise(resolve => { resolveCamera = resolve; });
    },
  } });
  const media = () => ({ getTracks: () => [{ stop: () => cameraStops++ }] });
  const { default: CameraPhotoControl } = await loadComponent('src/components/ui-custom/CameraPhotoControl.jsx');
  const cameraFiles = [];
  const camera = mount(CameraPhotoControl, { label: 'Take menu photo', onFile: file => cameraFiles.push(file), children: 'Take Photo' });
  await camera.render();
  assert.equal(cameraRequests.length, 0, 'Mounting a page must not ask for camera access');
  const cameraDialog = () => document.body.querySelector('[role="dialog"]');
  const openCamera = () => click(camera.container.querySelector('button'));
  const closeCamera = () => click(cameraDialog().querySelector('button[aria-label="Close camera"]'));
  await act(async () => { openCamera(); await next(); });
  assert.equal(cameraRequests[0].audio, false, 'Photo capture must not request microphone access');
  assert.equal(cameraRequests[0].video.facingMode.ideal, 'environment');
  await act(async () => { closeCamera(); resolveCamera(media()); await next(); });
  assert.equal(cameraStops, 1, 'A grant arriving after cancellation must immediately release the camera');
  assert.equal(cameraDialog(), null);
  await act(async () => { openCamera(); resolveCamera(media()); await next(); });
  const video = cameraDialog().querySelector('video');
  Object.defineProperties(video, { videoWidth: { value: 2400 }, videoHeight: { value: 1600 } });
  await act(async () => video.dispatchEvent(new Event('loadedmetadata', { bubbles: true })));
  let capturedDimensions;
  window.HTMLCanvasElement.prototype.getContext = function () { capturedDimensions = [this.width, this.height]; return { drawImage() {} }; };
  window.HTMLCanvasElement.prototype.toBlob = callback => callback(new window.Blob(['captured-fixture'], { type: 'image/jpeg' }));
  await act(async () => { click([...cameraDialog().querySelectorAll('button')].find(button => button.textContent === 'Take Photo')); await next(); });
  assert.deepEqual(capturedDimensions, [1920, 1280]);
  assert.equal(cameraFiles.length, 1);
  assert.equal(cameraFiles[0].type, 'image/jpeg');
  assert.equal(cameraStops, 2, 'Capturing must release the camera');
  assert.equal(cameraDialog(), null);
  denyCamera = true;
  await act(async () => { openCamera(); await next(); });
  assert.match(cameraDialog().textContent, /Allow Camera in your phone’s Sellio permissions/);
  await act(async () => { closeCamera(); await next(); });
  denyCamera = false;
  await act(async () => { openCamera(); resolveCamera(media()); await next(); camera.root.unmount(); await next(); });
  assert.equal(cameraStops, 3, 'Leaving the page must release the camera');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: mediaDevices });
  window.HTMLMediaElement.prototype.play = play;
  window.HTMLCanvasElement.prototype.getContext = canvasContext;
  window.HTMLCanvasElement.prototype.toBlob = canvasBlob;
  globalThis.File = fileConstructor;
  passed('Camera permission starts on tap, excludes microphone, captures JPEG and releases streams on capture/cancel/unmount');

  // Sellio's Android app: capture must release the permission stream before launching the
  // external camera. These fixtures verify web/native handoff, not a phone.
  const agentDescriptor = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
  const originalDevices = navigator.mediaDevices;
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Android Sellio fixture' });
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
  // Once allowed, the app goes straight to the camera; these checks ask each time.
  const askAgain = () => window.localStorage.removeItem('sellio.cameraAllowed');
  askAgain();
  const permissionHelp = [];
  const onPermissionHelp = event => permissionHelp.push(event.detail.kind);
  window.addEventListener('sellio:permission-help', onPermissionHelp);
  const { default: NativeCameraScanControl } = await loadComponent('src/components/ui-custom/NativeCameraScanControl.jsx');
  const nativeErrors = []; const nativeFiles = []; const nativeRequests = [];
  let grant; let rejectGrant; let released = 0; let launches = 0;
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    getUserMedia: constraints => { nativeRequests.push(constraints); return new Promise((resolve, reject) => { grant = resolve; rejectGrant = reject; }); },
  } });
  const nativeProps = { label: 'Scan menu with camera', onFile: file => nativeFiles.push(file), onError: error => nativeErrors.push(error), children: 'Scan' };
  const nativeScan = mount(NativeCameraScanControl, nativeProps);
  await nativeScan.render();
  const captureInput = () => nativeScan.container.querySelector('input[type="file"]');
  assert.equal(captureInput().getAttribute('capture'), 'environment');
  assert.equal(nativeRequests.length, 0, 'Mounting must not request camera permission');
  captureInput().showPicker = () => { assert.ok(released > launches, 'Release the permission stream before external capture'); launches++; };
  await act(async () => { click(captureInput()); grant({ getTracks: () => [{ stop: () => released++ }] }); await next(); });
  assert.equal(launches, 1);
  assert.equal(nativeRequests[0].audio, false);
  assert.equal(nativeScan.container.querySelector('video'), null, 'Scan uses no Sellio camera preview');
  await selectPhoto(captureInput(), null);
  assert.equal(nativeFiles.length, 0, 'Camera cancellation must not start extraction');
  await selectPhoto(captureInput(), fixturePhoto);
  assert.equal(nativeFiles[0], fixturePhoto);
  captureInput().showPicker = () => { throw new DOMException('Gesture expired', 'NotAllowedError'); };
  askAgain();
  await act(async () => { click(captureInput()); grant({ getTracks: () => [{ stop: () => released++ }] }); await next(); });
  assert.match(nativeErrors.at(-1), /Tap Scan again/);
  const requestsBeforeRetry = nativeRequests.length;
  await act(async () => {
    const retryTap = new MouseEvent('click', { bubbles: true, cancelable: true });
    captureInput().dispatchEvent(retryTap);
    assert.equal(retryTap.defaultPrevented, false, 'A new real tap can launch native capture after a slow permission prompt');
  });
  assert.equal(nativeRequests.length, requestsBeforeRetry);
  askAgain();
  const errorsBeforeDenial = nativeErrors.length;
  await act(async () => { click(captureInput()); rejectGrant(new DOMException('Denied', 'NotAllowedError')); await next(); });
  assert.deepEqual(permissionHelp, ['camera'], 'A refusal shows why Sellio needs the camera, with Open Settings');
  assert.equal(nativeErrors.length, errorsBeforeDenial, 'and no error line besides');
  const blocked = mount(NativeCameraScanControl, { ...nativeProps, onBeforeOpen: () => false });
  await blocked.render();
  await act(async () => {
    const tap = new MouseEvent('click', { bubbles: true, cancelable: true });
    blocked.container.querySelector('input').dispatchEvent(tap);
    assert.equal(tap.defaultPrevented, true);
  });
  assert.equal(nativeRequests.length, requestsBeforeRetry + 1, 'A quota block must not request camera permission');
  const late = mount(NativeCameraScanControl, nativeProps);
  await late.render();
  await act(async () => { click(late.container.querySelector('input')); late.root.unmount(); grant({ getTracks: () => [{ stop: () => released++ }] }); await next(); });
  assert.equal(released, 3, 'Permission granted after navigation must release the camera');
  if (agentDescriptor) Object.defineProperty(navigator, 'userAgent', agentDescriptor);
  else delete navigator.userAgent;
  delete window.Capacitor;
  askAgain();
  window.removeEventListener('sellio:permission-help', onPermissionHelp);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: originalDevices });
  passed('Native camera capture handles permission, gesture expiry, cancellation, denial, quota blocks and late grants');

  // The photo is prepared on a canvas (src/lib/menuScan.js), which jsdom can't draw: these
  // stand in for preparing it and cutting pictures; the rest of menuScan.js is the real one.
  const scanPhotoStandIn = { name: 'scan-photo', setup(builder) {
    builder.onResolve({ filter: /lib\/menuScan(\.js)?$/ }, args => (args.namespace === 'scan-photo' ? undefined : { path: 'menuScan', namespace: 'scan-photo' }));
    builder.onLoad({ filter: /.*/, namespace: 'scan-photo' }, () => ({ resolveDir: path.join(app, 'src/lib'), loader: 'js', contents: [
      "export * from './menuScan.js';",
      'export const prepareMenuPhoto = (file) => globalThis.__scanPhoto(file);',
      'export const cutPicture = (img, rect) => globalThis.__cutPicture(img, rect);',
    ].join('\n') }));
  } };
  const { ScanMenuDialog } = await loadComponent('src/pages/Products.jsx', [mock, scanPhotoStandIn]);
  let scanReadFails = false;
  globalThis.__scanPhoto = async () => {
    await next();
    if (scanReadFails) throw new Error('unreadable');
    return { base64: 'cGhvdG8=', mediaType: 'image/jpeg', width: 2236, height: 1677, full: null };
  };
  globalThis.__cutPicture = async () => null;
  globalThis.FileReader = class {
    readAsDataURL() {
      this.readyState = 1;
      queueMicrotask(() => {
        if (this.readyState !== 1) return;
        this.readyState = 2;
        if (scanReadFails) this.onerror?.();
        else { this.result = 'data:image/jpeg;base64,cGhvdG8='; this.onload?.({ target: this }); }
      });
    }
    abort() { this.readyState = 2; this.onabort?.(); }
  };
  const catalogWrites = [];
  globalThis.__sellioTestClient = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'scan-test-fixture' } } }) },
    from: table => ({
      insert: rows => {
        catalogWrites.push({ table, rows });
        if (table === 'products') return { select: async () => ({ data: rows.map((row, i) => ({ ...row, id: 'fixture-product-' + i })), error: null }) };
        return Promise.resolve({ error: null });
      },
      // The save reads the shop's highest item number first (none yet): items keep the menu's
      // order (scan-review.dom.mjs).
      select: () => { const chain = { eq: () => chain, order: () => chain, limit: async () => ({ data: [], error: null }) }; return chain; },
    }),
  };
  const scanRequests = [];
  let scanFails = true;
  // describeMenuItems (the review's AI descriptions: scan-review.dom.mjs) never answers here.
  const noAnswer = () => new Promise(() => {});
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith('/describeMenuItems')) return noAnswer();
    scanRequests.push({ url, options });
    const answer = scanFails ? ({ error: 'Try a clearer menu photo.' }) : ({
      items: [{ name: 'Fixture Latte', price: 4, category: 'Drinks' }, { name: 'Fixture Tea', price: 3, category: 'Drinks' }],
    });
    // scanMenu v21 starts its reply at once: spaces, then the answer.
    return { ok: !scanFails, text: async () => '  ' + JSON.stringify(answer) };
  };
  const closeCalls = [];
  const scanProps = { open: false, photo: fixturePhoto, onPhoto() {}, tenantId: 'scan-fixture', categories: [{ id: 'fixture-drinks', name: 'Drinks' }], maxProducts: 2, currentProductCount: 1, onOpenChange: value => closeCalls.push(value) };
  const scan = mount(ScanMenuDialog, scanProps);
  await scan.render();
  assert.equal(scanRequests.length, 0, 'An unopened scan must not send images');
  await scan.render({ ...scanProps, open: true });
  await act(async () => next());
  assert.equal(scanRequests.length, 1, 'Accepted camera output starts extraction automatically');
  assert.equal(scan.container.querySelector('input[aria-label="Upload menu photo"]'), null, 'No upload/take-photo choice sheet');
  assert.equal(scanRequests[0].options.headers.Authorization, 'Bearer scan-test-fixture');
  assert.equal(JSON.parse(scanRequests[0].options.body).tenantId, 'scan-fixture');
  assert.deepEqual((({ imageBase64, mediaType, imageWidth, imageHeight, version }) => ({ imageBase64, mediaType, imageWidth, imageHeight, version }))(JSON.parse(scanRequests[0].options.body)),
    { imageBase64: 'cGhvdG8=', mediaType: 'image/jpeg', imageWidth: 2236, imageHeight: 1677, version: 2 }, 'The photo goes at the size the AI reads it, with its size');
  assert.match(scan.container.textContent, /Try a clearer menu photo/);
  scanFails = false;
  await act(async () => { click([...scan.container.querySelectorAll('button')].find(button => button.textContent === 'Try Again')); await next(); });
  assert.equal(scanRequests.length, 2);
  assert.deepEqual([...scan.container.querySelectorAll('[data-testid="scan-item-name"]')].map(n => n.textContent), ['Fixture Latte', 'Fixture Tea'], 'Extracted items are shown for review (each opens its editor)');
  assert.equal(catalogWrites.length, 0, 'Extraction must never save products without review');
  const importButton = () => [...scan.container.querySelectorAll('button')].find(button => /^Add \d+ products?$/.test(button.textContent));
  await act(async () => { click(importButton()); await next(); });
  assert.match(scan.container.textContent, /Your plan allows up to 2 products/);
  assert.equal(catalogWrites.length, 0, 'The subscription limit still blocks batch creation');
  await act(async () => click(scan.container.querySelector('input[type="checkbox"]')));
  await act(async () => { click(importButton()); await next(); });
  assert.equal(catalogWrites[0].table, 'products');
  assert.equal(catalogWrites[0].rows.length, 1);
  assert.equal(catalogWrites[0].rows[0].tenant_id, 'scan-fixture');
  assert.equal(catalogWrites[0].rows[0].sort_order, 1, 'the first of the menu in a shop with no items');
  assert.equal(catalogWrites[1].table, 'inventory_items');
  assert.match(scan.container.textContent, /1 product added/);
  passed('Accepted capture auto-extracts; authenticated review, retries, quotas and explicit import remain intact');

  // Closing or retaking invalidates an old OCR response, even if the network
  // finishes after AbortController aborts the request.
  const responses = [];
  globalThis.fetch = (url, options) => (String(url).endsWith('/describeMenuItems') ? noAnswer() : new Promise(resolve => responses.push({ options, resolve })));
  const stale = mount(ScanMenuDialog, { ...scanProps, open: true, maxProducts: null });
  await stale.render(); await act(async () => next());
  assert.equal(responses.length, 1);
  await stale.render({ ...scanProps, open: false });
  assert.equal(responses[0].options.signal.aborted, true);
  await stale.render({ ...scanProps, open: true, photo: new window.File(['new'], 'retake.jpg', { type: 'image/jpeg' }) });
  await act(async () => next());
  await act(async () => {
    responses[0].resolve({ ok: true, text: async () => JSON.stringify({ items: [{ name: 'Stale capture', price: 1 }] }) });
    await next();
  });
  assert.equal(stale.container.querySelector('[data-testid="scan-item-name"]'), null);
  await act(async () => {
    responses[1].resolve({ ok: true, text: async () => JSON.stringify({ items: [{ name: 'Fresh capture', price: 2 }] }) });
    await next();
  });
  assert.equal(stale.container.querySelector('[data-testid="scan-item-name"]').textContent, 'Fresh capture');
  const callCount = responses.length;
  scanReadFails = true;
  const badPhoto = mount(ScanMenuDialog, { ...scanProps, open: true });
  await badPhoto.render(); await act(async () => next());
  assert.match(badPhoto.container.textContent, /Could not read this photo/);
  assert.equal(responses.length, callCount, 'Unreadable images must not reach the extraction service');
  assert.equal(badPhoto.container.querySelector('input[aria-label="Retake menu photo"]').getAttribute('capture'), 'environment');
  globalThis.FileReader = Reader; globalThis.fetch = originalFetch;
  passed('Scan cancellation aborts requests, late responses cannot replace retakes, and photo-read failures recover');

  const { completeAuthNavigation } = await import(pathToFileURL(path.join(app, 'src/lib/authNavigation.js')).href);
  const browserHistory = (userAgent, bridge = {}) => {
    const entries = ['/Auth']; let index = 0;
    const browser = {
      navigator: { userAgent }, ...bridge,
      location: {
        assign: destination => { entries.splice(index + 1); entries.push(destination); index++; },
        replace: destination => { entries[index] = destination; },
      },
    };
    return { browser, entries, back: () => { if (index > 0) index--; return entries[index]; } };
  };
  const sellioApp = (platform) => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => platform } });
  for (const bridge of [sellioApp('android')]) {
    const native = browserHistory('Android', bridge);
    completeAuthNavigation('/Dashboard', native.browser);
    assert.deepEqual(native.entries, ['/Dashboard'], 'Completed Auth must not remain behind the Android home page');
    native.browser.location.assign('/Products');
    assert.equal(native.back(), '/Dashboard', 'Normal page Back must still return home');
    assert.equal(native.back(), '/Dashboard', 'Back must not re-enter Auth and start a redirect loop');
    const invite = browserHistory('Android', bridge);
    completeAuthNavigation('/Onboarding?token=test-only', invite.browser);
    assert.deepEqual(invite.entries, ['/Onboarding?token=test-only'], 'Keep destination parameters');
  }
  for (const [agent, bridge] of [['Android', {}], ['iPhone', {}], ['iPhone', sellioApp('ios')], ['Macintosh', {}]]) {
    const ordinary = browserHistory(agent, bridge);
    completeAuthNavigation('/Dashboard', ordinary.browser);
    assert.deepEqual(ordinary.entries, ['/Dashboard'], `${agent}: completed sign-in must not stay behind the next page (Back to it bounces forward)`);
  }
  passed('Completed sign-in never stays in Back history (app, iPhone, browsers); page Back and destination parameters stay intact');

  // A lost response must keep the same checkout request key; changed carts are blocked.
  const checkout = await import(pathToFileURL(path.join(app, 'src/lib/mobileCheckout.js')).href);
  const params = { p_tenant_id: 'test-store', p_items: [{ product_id: 'p', quantity: 2 }], p_type: 'takeaway' };
  const calls = [];
  let fail = true;
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return fail ? { data: null, error: { message: 'Network failure' } } : { data: { id: 'server-order', order_number: 'ORD1', total_amount: 5 }, error: null }; } };
  await assert.rejects(checkout.submitCheckout(client, params, 'test-cart'), error => error.checkoutUnconfirmed === true);
  const requestKey = calls[0].args.p_request_id;
  assert.equal(checkout.getPendingCheckouts()[0].state, 'unconfirmed');
  await assert.rejects(checkout.submitCheckout(client, { ...params, p_notes: 'changed' }, 'test-cart'), /earlier submission is unconfirmed/);
  assert.equal(calls.length, 1);
  fail = false;
  assert.equal((await checkout.submitCheckout(client, params, 'test-cart')).id, 'server-order');
  assert.equal(calls[1].args.p_request_id, requestKey);
  assert.equal(checkout.getPendingCheckouts().length, 0);
  assert.equal(sessionStorage.getItem('sellio_checkout_attempt:test-cart'), null);
  passed('lost checkout response, same-key retry and changed-cart protection');

  const denied = { rpc: async () => ({ error: { code: '22023', message: 'Cart invalid' } }) };
  await assert.rejects(checkout.submitCheckout(denied, params, 'invalid-cart'));
  assert.equal(sessionStorage.getItem('sellio_checkout_attempt:invalid-cart'), null);
  assert.equal(checkout.getPendingCheckouts().length, 0);
  passed('definite checkout rejection clears the pending attempt');

  const { default: PullToRefresh, isRefreshAtTop, getRefreshScrollTarget } = await loadComponent('src/components/ui-custom/PullToRefresh.jsx');
  let refreshCalls = 0; let finishRefresh; let refreshCommits = 0;
  const frames = new Map(); let frameId = 0;
  const originalFrame = globalThis.requestAnimationFrame;
  const originalCancelFrame = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  const ProfiledPull = props => React.createElement(React.Profiler, { id: 'refresh', onRender: () => { refreshCommits++; } }, React.createElement(PullToRefresh, props));
  // Blocking (non-passive) move listeners per element, counted from before the pull mounts.
  const blockingMoves = new Map();
  const realAdd = HTMLElement.prototype.addEventListener;
  const realRemove = HTMLElement.prototype.removeEventListener;
  HTMLElement.prototype.addEventListener = function (type, listener, options) {
    if (type === 'touchmove' && options?.passive === false) {
      if (!blockingMoves.has(this)) blockingMoves.set(this, new Set());
      blockingMoves.get(this).add(listener);
    }
    return realAdd.call(this, type, listener, options);
  };
  HTMLElement.prototype.removeEventListener = function (type, listener, options) {
    if (type === 'touchmove') blockingMoves.get(this)?.delete(listener);
    return realRemove.call(this, type, listener, options);
  };
  const blocking = element => blockingMoves.get(element)?.size || 0;
  const scrollPage = top => { document.documentElement.scrollTop = top; window.dispatchEvent(new Event('scroll')); };
  const view = mount(ProfiledPull, { onRefresh: () => { refreshCalls++; return new Promise(resolve => { finishRefresh = resolve; }); }, children: React.createElement('p', { id: 'feed-text' }, 'Feed') });
  await view.render();
  const root = view.container.firstElementChild; const target = view.container.querySelector('p');
  Object.defineProperty(document, 'scrollingElement', { value: document.documentElement, configurable: true });
  document.documentElement.scrollTop = 40;
  assert.equal(isRefreshAtTop(target, root), false);
  document.documentElement.scrollTop = 0;
  assert.equal(isRefreshAtTop(target, root), true);
  function touch(type, x = 0, y = 0, targetElement = target, count = 1, cancelable = true) {
    const event = new Event(type, { bubbles: true, cancelable });
    Object.defineProperty(event, 'touches', { value: Array.from({ length: count }, () => ({ clientX: x, clientY: y })) });
    targetElement.dispatchEvent(event);
    return event;
  }
  const indicator = root.querySelector('.sellio-pull-refresh-indicator');
  const initialCommits = refreshCommits;
  // Chrome and Android's web view decide when a finger lands whether its moves can be held:
  // at the top the blocking listener must already be there, not be added by the touch.
  assert.equal(blocking(root), 1, 'At the top a pull can be followed from the first touch');
  await act(async () => {
    touch('touchstart');
    assert.equal(blocking(root), 1);
    assert.equal(touch('touchmove', 0, 12).defaultPrevented, true);
    for (const callback of frames.values()) callback(); frames.clear();
  });
  assert.ok(Number(indicator.style.opacity) > 0, 'Feedback should be visible from the first small drag');
  assert.doesNotMatch(indicator.style.transform, /translate3d\(0, -/, 'Feedback must appear below the header');
  await act(async () => {
    for (const distance of [18, 24, 32, 42]) assert.equal(touch('touchmove', 0, distance).defaultPrevented, true);
    assert.equal(frames.size, 1, 'Touch bursts should share one visual frame');
    for (const callback of frames.values()) callback(); frames.clear();
  });
  assert.equal(refreshCommits, initialCommits, 'Dragging should not rerender the page');
  const dragPosition = indicator.style.transform;
  assert.equal(indicator.style.transition, 'none', 'Tracking must not chase the finger with a transition');
  await act(async () => touch('touchend'));
  assert.equal(refreshCalls, 0, 'A short pull should settle without loading');
  assert.equal(blocking(root), 1, 'Still at the top: ready for the next pull');
  scrollPage(120);
  assert.equal(blocking(root), 0, 'Scrolled down, normal scrolling has no blocking listener');
  scrollPage(0);
  assert.equal(blocking(root), 1, 'Back at the top, a pull can start again');
  assert.notEqual(indicator.style.transform, dragPosition);
  assert.match(indicator.style.transition, /transform/, 'Release should animate back');
  passed('drag frames are coalesced without React commits; short pulls animate back');
  await act(async () => { touch('touchstart'); touch('touchmove', 0, 180); touch('touchcancel'); touch('touchend'); });
  assert.equal(refreshCalls, 0);
  await act(async () => { touch('touchstart'); touch('touchmove', 200, 30); touch('touchend'); });
  assert.equal(refreshCalls, 0);
  document.documentElement.scrollTop = 50;
  await act(async () => { touch('touchstart'); touch('touchmove', 0, 180); touch('touchend'); });
  assert.equal(refreshCalls, 0);
  document.documentElement.scrollTop = 0;
  await act(async () => { touch('touchstart'); touch('touchmove', 0, 60); touch('touchend'); });
  assert.equal(refreshCalls, 1, 'An ordinary short deliberate pull should refresh');
  assert.equal(frames.size, 0, 'A release before the visual frame must cancel that stale frame');
  await act(async () => { touch('touchstart'); touch('touchmove', 0, 180); touch('touchend'); click(root.querySelector('button')); });
  assert.equal(refreshCalls, 1);
  await act(async () => { finishRefresh(); await next(); });
  assert.equal(root.getAttribute('aria-busy'), 'false');
  passed('pull cancellation, horizontal gestures, page scroll and duplicate refresh lock');
  await act(async () => { touch('touchstart'); touch('touchmove', 0, 180, target, 2); touch('touchend'); });
  await act(async () => { touch('touchstart'); touch('touchmove', 0, 180, target, 1, false); touch('touchend'); });
  const editable = document.createElement('input'); root.appendChild(editable);
  await act(async () => { touch('touchstart', 0, 0, editable); assert.equal(touch('touchmove', 0, 180, editable).defaultPrevented, false); touch('touchend', 0, 0, editable); });
  editable.remove();
  assert.equal(refreshCalls, 1, 'Multi-touch, native scrolling and input editing must not refresh');
  assert.equal(blocking(root), 1, 'Only the one move listener, kept while at the top');
  passed('multi-touch, uncancelable scroll and inputs do not trigger refresh');
  const nested = document.createElement('div'); nested.style.overflowY = 'auto'; root.appendChild(nested); nested.appendChild(target);
  Object.defineProperty(nested, 'scrollHeight', { value: 300 }); Object.defineProperty(nested, 'clientHeight', { value: 100 });
  assert.equal(getRefreshScrollTarget(target, root), nested);
  nested.scrollTop = 20;
  assert.equal(isRefreshAtTop(target, root), false);
  nested.scrollTop = 0; document.documentElement.scrollTop = 30;
  assert.equal(isRefreshAtTop(target, root), false);
  document.documentElement.scrollTop = 0;
  await act(async () => { touch('touchstart'); nested.scrollTop = 20; touch('touchmove', 0, 180); touch('touchend'); });
  assert.equal(refreshCalls, 1, 'A nested scroller moving after touchstart must cancel the pull');
  nested.scrollTop = 0;
  passed('nested scroll container and scrolled parent do not trigger refresh');
  root.appendChild(target); nested.remove();
  const action = document.createElement('button'); action.innerHTML = '<span>Open detail</span>'; root.appendChild(action);
  const actionLabel = action.firstElementChild; let actionClicks = 0;
  action.addEventListener('click', () => { actionClicks++; });
  await act(async () => { touch('touchstart', 0, 0, actionLabel); touch('touchmove', 0, 5, actionLabel); touch('touchend', 0, 0, actionLabel); action.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
  assert.equal(actionClicks, 1, 'A normal tap should still activate its button');
  await act(async () => { touch('touchstart', 0, 0, actionLabel); touch('touchmove', 0, 60, actionLabel); touch('touchend', 0, 0, actionLabel); action.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
  assert.equal(refreshCalls, 2, 'Pulls beginning on buttons should also refresh');
  assert.equal(actionClicks, 1, 'A drag must not also activate the underlying button');
  await act(async () => { click(action); finishRefresh(); await next(); });
  assert.equal(actionClicks, 2, 'Keyboard activation remains available');
  action.remove();
  passed('button taps work; button drags refresh without accidental navigation');
  await view.render({ disabled: true, onRefresh: () => { refreshCalls++; }, children: React.createElement('p', { id: 'feed-text' }, 'Feed') });
  await act(async () => { touch('touchstart'); touch('touchmove', 0, 180); touch('touchend'); click(root.querySelector('button')); });
  assert.equal(refreshCalls, 2, 'Disabled refresh must ignore both touch and keyboard control');
  passed('disabled refresh ignores gestures and the accessible button');
  await view.render({ onRefresh: async () => { throw new Error('Test refresh rejection'); }, children: React.createElement('p', null, 'Feed') });
  await act(async () => { click(view.container.querySelector('button')); await next(); });
  assert.equal(view.container.firstElementChild.getAttribute('aria-busy'), 'false');
  passed('failed refresh releases the spinner');
  const finalTarget = view.container.querySelector('p');
  await act(async () => { touch('touchstart', 0, 0, finalTarget); touch('touchmove', 0, 80, finalTarget); });
  assert.equal(frames.size, 1);
  await act(async () => view.root.unmount());
  assert.equal(frames.size, 0, 'Unmount must cancel pending drag frames');
  assert.equal(blocking(root), 0, 'Unmount must detach blocking gesture listeners');
  HTMLElement.prototype.addEventListener = realAdd;
  HTMLElement.prototype.removeEventListener = realRemove;
  globalThis.requestAnimationFrame = originalFrame;
  globalThis.cancelAnimationFrame = originalCancelFrame;
  passed('unmount cancels pending visual work');

  const { default: useSettingsDraft } = await loadComponent('src/hooks/useSettingsDraft.js');
  let draft;
  function DraftFixture({ tenantId }) {
    draft = useSettingsDraft(tenantId, { name: '', count: 1 });
    return React.createElement('p', null, draft[0].name);
  }
  const settingsDraft = mount(DraftFixture, { tenantId: 'store-a' });
  await settingsDraft.render();
  await act(async () => draft[2]({ name: 'Saved', count: 1 }));
  await act(async () => draft[1](prev => ({ ...prev, count: '1' })));
  await act(async () => assert.equal(draft[2]({ name: 'Updated remotely', count: 1 }), true));
  assert.equal(draft[0].name, 'Updated remotely');
  await act(async () => draft[1](prev => ({ ...prev, name: 'Unsaved local edit' })));
  await act(async () => assert.equal(draft[2]({ name: 'Remote response', count: 1 }), false));
  assert.equal(draft[0].name, 'Unsaved local edit');
  const submitted = draft[0];
  await act(async () => draft[1](prev => ({ ...prev, name: 'Typed while saving' })));
  await act(async () => { draft[3](submitted); assert.equal(draft[2](submitted), false); });
  assert.equal(draft[0].name, 'Typed while saving');
  await act(async () => { draft[3](draft[0]); assert.equal(draft[2]({ name: 'Fresh after save', count: 1 }), true); });
  assert.equal(draft[0].name, 'Fresh after save');
  await settingsDraft.render({ tenantId: 'store-b' });
  await act(async () => draft[2]({ name: 'Other business', count: 2 }));
  assert.equal(draft[0].name, 'Other business');
  passed('Settings refresh updates clean fields, preserves edits during refresh/save and isolates tenant drafts');

  const settingsMocks = {
    name: 'settings-ui-fixture',
    setup(builder) {
      const patterns = [
        [/TenantContext$/, 'tenant'],
        [/(RequirePermission|PermissionGate)$/, 'gate'],
        [/useProductTour$/, 'tour'],
        [/(ThemeSelector|TourGuide|PricingModal|PrinterSettings|MapPlaceSetting|UserManagement)$/, 'empty'],
      ];
      for (const [filter, name] of patterns) builder.onResolve({ filter }, () => ({ path: name, namespace: 'settings-fixture' }));
      builder.onResolve({ filter: /^@tanstack\/react-query$/, namespace: 'settings-fixture' }, args => ({ path: args.path, external: true }));
      builder.onLoad({ filter: /.*/, namespace: 'settings-fixture' }, ({ path: name }) => {
        const contents = {
          tenant: "import { useQuery } from '@tanstack/react-query'; export function useTenant() { const { data } = useQuery({ queryKey: ['currentTenant', 'settings-fixture'], initialData: [globalThis.__settingsFixtureTenant], queryFn: async () => (await globalThis.__sellioTestClient.from('tenants').select('*').eq('id', 'settings-fixture').limit(1)).data }); return { tenantId: 'settings-fixture', tenant: data[0], subscription: null, hasPermission: () => true }; }",
          gate: 'export default function Gate({ children }) { return children; }',
          tour: 'export const useProductTour = () => ({ isOwner: false, eligible: false });',
          empty: 'export default function Empty() { return null; }',
        }[name];
        return { contents, loader: 'js' };
      });
    },
  };
  let tenantReads = 0;
  globalThis.__settingsFixtureTenant = { id: 'settings-fixture', name: 'Before refresh', currency: 'SGD', industry: 'retail', settings: {} };
  globalThis.__sellioTestClient = {
    from(table) {
      const result = {
        select() { return this; }, eq() { return this; }, limit() { return this; },
        then(resolve, reject) {
          if (table === 'tenants') tenantReads++;
          return Promise.resolve({ data: table === 'tenants' ? [globalThis.__settingsFixtureTenant] : [], error: null }).then(resolve, reject);
        },
      };
      return result;
    },
  };
  const settingsBundle = path.join(temporary, 'settings-with-app-refresh.mjs');
  await build({
    stdin: {
      // (Settings reads its address: ?set=place opens "Where do you sell from?")
      contents: "import React from 'react'; import { MemoryRouter } from 'react-router-dom'; import Settings from './src/pages/TenantSettings.jsx'; import AppRefreshProvider from './src/components/ui-custom/AppRefreshProvider.jsx'; export default function Fixture(){return React.createElement(MemoryRouter,null,React.createElement(AppRefreshProvider,null,React.createElement(Settings)));}",
      resolveDir: app, sourcefile: 'settings-refresh-fixture.jsx', loader: 'jsx',
    },
    outfile: settingsBundle, bundle: true, packages: 'external', format: 'esm', platform: 'node',
    alias: { '@': path.join(app, 'src') }, plugins: [mock, settingsMocks], logLevel: 'silent',
  });
  const { default: TenantSettings } = await import(pathToFileURL(settingsBundle).href);
  const settingsClient = queryClient();
  const settingsView = mount(TenantSettings, {}, settingsClient);
  await settingsView.render();
  await act(async () => { await next(); await next(); });
  const refreshSettings = () => click([...settingsView.container.querySelectorAll('button')].find(button => button.textContent.trim() === 'Refresh view'));
  const businessName = () => [...settingsView.container.querySelectorAll('input')].find(input => input.value.includes('refresh') || input.value === 'Local draft');
  assert.equal(businessName().value, 'Before refresh');
  const initialTenantReads = tenantReads;
  globalThis.__settingsFixtureTenant = { ...globalThis.__settingsFixtureTenant, name: 'After refresh' };
  await act(async () => { refreshSettings(); await next(); await next(); });
  assert.equal(tenantReads, initialTenantReads + 1);
  assert.equal(businessName().value, 'After refresh');
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(businessName(), 'Local draft');
    businessName().dispatchEvent(new Event('input', { bubbles: true }));
  });
  globalThis.__settingsFixtureTenant = { ...globalThis.__settingsFixtureTenant, name: 'Remote refresh' };
  await act(async () => { refreshSettings(); await next(); await next(); });
  assert.equal(tenantReads, initialTenantReads + 2);
  assert.equal(businessName().value, 'Local draft');
  assert.equal(settingsClient.getQueryData(['currentTenant', 'settings-fixture'])[0].name, 'Remote refresh');
  assert.equal(settingsView.container.querySelector('.sellio-pull-refresh').getAttribute('aria-busy'), 'false');
  passed('Settings page refresh reads tenant data, updates clean controls and keeps a typed business-name draft');

  // Sellio is light-only: the theme ignores the device appearance setting.
  let listener;
  window.matchMedia = () => ({ matches: true, addEventListener: (_event, callback) => { listener = callback; }, removeEventListener: () => {} });
  const { ThemeProvider } = await loadComponent('src/components/theme/ThemeProvider.jsx');
  const theme = mount(ThemeProvider, { children: React.createElement('p', null, 'Brand') });
  await theme.render();
  assert.equal(document.documentElement.classList.contains('dark'), false, 'Device dark mode must not switch Sellio to dark');
  assert.notEqual(document.documentElement.style.colorScheme, 'dark');
  assert.equal(listener, undefined, 'Nothing follows the device appearance setting');
  await act(async () => theme.root.unmount());
  passed('Sellio stays light whatever the device appearance setting');

  let respond;
  globalThis.__sellioTestClient = { rpc: () => new Promise(resolve => { respond = resolve; }) };
  const { default: StockAdjustmentPanel } = await loadComponent('src/components/inventory/StockAdjustmentPanel.jsx');
  const stockClient = queryClient();
  stockClient.setQueryData(['products', 'test-store'], [{ id: 'p', stock_quantity: 10, low_stock_threshold: 5 }, { id: 'other', stock_quantity: 8 }]);
  const stock = mount(StockAdjustmentPanel, { open: true, product: { id: 'p', name: 'Test', current_stock: 10, low_stock_threshold: 5 }, tenantId: 'test-store', onOpenChange: () => {} }, stockClient);
  await stock.render();
  await act(async () => click([...stock.container.querySelectorAll('button')].find(button => button.textContent.trim() === '+')));
  await act(async () => { click([...stock.container.querySelectorAll('button')].find(button => button.textContent.includes('Save —'))); await next(); });
  assert.equal(stockClient.getQueryData(['products', 'test-store'])[0].stock_quantity, 11);
  stockClient.setQueryData(['products', 'test-store'], rows => rows.map(row => row.id === 'other' ? { ...row, stock_quantity: 99 } : row));
  await act(async () => { respond({ data: null, error: { code: '42501', message: 'Permission denied' } }); await next(); });
  assert.equal(stockClient.getQueryData(['products', 'test-store'])[0].stock_quantity, 10);
  assert.equal(stockClient.getQueryData(['products', 'test-store'])[1].stock_quantity, 99);
  passed('stock updates immediately and rejection restores only its own item');

  const { default: DeletionForm } = await loadComponent('src/components/profile/AccountDeletionForm.jsx');
  let deletionCalls = 0;
  const verified = { id: 'auth-fixture', email: 'fixture@example.invalid' };
  globalThis.__sellioTestClient = {
    auth: { getUser: async () => ({ data: { user: verified } }), signOut: async () => ({ error: null }) },
    functions: { invoke: async () => { deletionCalls++; return { data: null, error: { context: { json: async () => ({ code: 'REAUTH_REQUIRED', error: 'Sign in again to verify your identity.' }) } } }; } },
  };
  const deletion = mount(DeletionForm, { expectedEmail: verified.email });
  await deletion.render(); await act(async () => { await next(); });
  const submitButton = deletion.container.querySelector('button[type="submit"]');
  assert.equal(submitButton.disabled, true);
  const input = deletion.container.querySelector('input');
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'DELETE');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.equal(deletion.container.querySelector('button[type="submit"]').disabled, false);
  await act(async () => { deletion.container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await next(); });
  assert.equal(deletionCalls, 1);
  assert.match(deletion.container.textContent, /Sign in again to verify/);
  assert.doesNotMatch(deletion.container.textContent, /account has been deleted/);
  passed('deletion requires typed confirmation and preserves reauthentication failure');

  // The delete-account server function (v5, 5 Nov 2026: deletion on request, in the app and
  // at sellio.sg/delete-account) and its form: verification/account-deletion.test.mjs.
  console.log(passes + ' interaction and failure checks passed.');
} finally {
  for (const item of roots) {
    try { await act(async () => item.root.unmount()); } catch { /* Already unmounted. */ }
    item.client.clear(); item.container.remove();
  }
  dom.window.close();
  await rm(temporary, { recursive: true, force: true });
}
// Sonner keeps notification timers alive after these isolated assertions.
process.exit(0);
