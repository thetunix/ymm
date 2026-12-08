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
