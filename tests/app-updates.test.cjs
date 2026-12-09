const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { compareVersions, selectRelease } = require('../public/js/app-updates');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function release(version, suffix, options = {}) {
  const name = 'YMM-Music-v' + version + '-' + suffix;
  const tag = 'v' + version + (options.tagSuffix || '');
  const url = 'https://github.com/thetunix/ymm/releases/download/' + tag + '/' + name;
  return {
    tag_name: tag,
    draft: false,
    prerelease: Boolean(options.prerelease),
    assets: [{ name, state: 'uploaded', digest: 'sha256:' + '0'.repeat(64), browser_download_url: url, ...options.asset }],
  };
}

test('updates use semantic version order and official published assets', () => {
  const type = 'Rust-Windows-x64-Setup.exe';
  assert(compareVersions('0.6.10', '0.6.9') > 0);
  assert.equal(compareVersions('0.6.9', '0.6.9'), 0);
  assert.equal(compareVersions('0.6.x', '0.6.9'), null);
  const versions = [
    release('0.6.9', type),
    release('0.6.10', type),
    release('0.6.15', type, { prerelease: true }),
    release('0.6.14', type, { asset: { digest: null } }),
    release('0.6.13', type, { asset: { browser_download_url: 'https://unrelated.example/setup.exe' } }),
    release('0.6.12', type, { tagSuffix: '-ios' }),
    release('0.6.11', 'Android.apk'),
  ];
  assert.equal(selectRelease(versions, 'windows').version, '0.6.10');
  assert.equal(selectRelease(versions, 'android').version, '0.6.11');
});

test('iPhone can find IPA-only releases without selecting a native installer', () => {
  const versions = [release('0.6.9', 'iOS-arm64-unsigned.ipa'), release('0.6.10', 'iOS-arm64-unsigned.ipa', {
    tagSuffix: '-ios', asset: { digest: null },
  })];
  assert.match(selectRelease(versions, 'ios').url, /\/v0\.6\.10-ios\/YMM-Music-v0\.6\.10-iOS-arm64-unsigned\.ipa$/);
  assert.equal(selectRelease(versions, 'android'), null);
});

test('system inset overrides are installed by the Android package only', () => {
  assert.doesNotMatch(read('public/app.html'), /android-insets\.css/);
  const android = read('scripts/package-android.cjs');
  assert.match(android, /android-insets\.css/);
  assert.doesNotMatch(android, /padding-top:12px!important/);
  const activity = read('android/app/src/main/java/com/ymm/music/YmmApplication.java');
  assert.match(activity, /setNavigationBarContrastEnforced\(false\)/);
  assert.match(activity, /setNavigationBarColor\(Color.TRANSPARENT\)/);
  assert.match(read('public/css/android-insets.css'), /--mobile-safe-top:calc\(var\(--android-inset-top,24px\) \+ 6px\)/);
});

function updater({ platform = 'windows', installUpdate }) {
  const events = {};
  const button = () => ({
    addEventListener(name, callback) { this[name] = callback; },
  });
  const status = {};
  const controls = {
    '[role="status"]': status,
    '.update-check': button(),
    '.update-install': button(),
    '.update-download': button(),
  };
  const section = { dataset: {}, querySelector: key => controls[key] };
  const grid = { insertBefore() { this.mounted = section; } };
  const bridge = {
    stageUpdate() { assert.fail('Manual installation uses a single native call'); },
    installUpdate,
  };
  const suffix = { windows: 'Rust-Windows-x64-Setup.exe', android: 'Android.apk', ios: 'iOS-arm64-unsigned.ipa' };
  const window = { addEventListener() {} };
  if (platform === 'windows') window.ymmDesktop = bridge;
  if (platform === 'android') { window.ymmAndroid = {}; window.ymmPlatform = bridge; }
  if (platform === 'ios') window.ymmIOS = {};
  require('node:vm').runInNewContext(read('public/js/app-updates.js'), {
    window,
    document: {
      visibilityState: 'visible',
      addEventListener: (name, callback) => { events[name] = callback; },
      createElement: () => section,
      getElementById: name => ({ content: {}, settingsGrid: grid, settingsUpdates: grid.mounted })[name],
    },
    appVersionLabel: () => 'YMM 0.6.9',
    location: { reload() { assert.fail('Native installation must run in the current app'); } },
    MutationObserver: class { observe() {} },
    fetch: async () => ({ ok: true, json: async () => [release('0.6.10', suffix[platform])] }),
    AbortController, setTimeout: () => 1, setInterval() {}, clearTimeout() {},
  });
  return { check: controls['.update-check'], install: controls['.update-install'],
    download: controls['.update-download'], events, status };
}

test('Windows installs from one button and surfaces native errors without exposing a download link', async () => {
  let attempts = 0;
  const ui = updater({ installUpdate: async version => {
    assert.equal(version, '0.6.10');
    if (++attempts === 1) throw 'Проверка установщика не прошла';
    return { ok: true };
  } });
  assert.equal(ui.install.hidden, true);
  await ui.check.click();
  assert.equal(ui.download.hidden, true);
  assert.equal(ui.install.hidden, false);
  await ui.install.click();
  assert.match(ui.status.textContent, /Проверка установщика не прошла/);
  assert.equal(ui.install.disabled, false);
  const retry = ui.install.click();
  assert.equal(ui.install.disabled, true);
  await retry;
  assert.equal(attempts, 2);
  assert.match(ui.status.textContent, /откроется снова автоматически/);
});

test('Android guides the user through the system permission and installer from the app', async () => {
  const ui = updater({ platform: 'android', installUpdate: async () => ({ ok: true, permissionNeeded: true }) });
  await ui.check.click();
  await ui.install.click();
  assert.equal(ui.download.hidden, true);
  assert.match(ui.status.textContent, /Разрешите установку из YMM/);
  ui.events['ymm-update-permission']({ detail: true });
  assert.match(ui.status.textContent, /Подтвердите обновление/);
});

test('iOS keeps the IPA link and does not offer a native install button', async () => {
  const ui = updater({ platform: 'ios', installUpdate: () => assert.fail('iOS should only expose the IPA') });
  await ui.check.click();
  assert.equal(ui.install.hidden, true);
  assert.equal(ui.download.hidden, false);
  assert.match(ui.download.href, /\.ipa$/);
});
