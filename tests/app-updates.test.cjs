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

test('Android Next is an explicit separate prerelease channel, never an old-package update', () => {
  function next(version,options={}) {
    const tag='android-next-v'+version,name='YMM-Music-v'+version+'-Android-Next.apk';
    return {tag_name:tag,draft:false,prerelease:true,assets:[{name,state:'uploaded',digest:'sha256:'+'1'.repeat(64),browser_download_url:'https://github.com/thetunix/ymm/releases/download/'+tag+'/'+name}],...options};
  }
  const old=release('0.9.27','Android.apk'),current=next('0.9.32'),future=next('0.9.33');
  const fake=next('0.9.34',{prerelease:false}),draft=next('0.9.35',{draft:true});
  assert.equal(selectRelease([current,future,fake,draft,old],'android').version,'0.9.27');
  assert.match(selectRelease([current,future,fake,draft,old],'android-next').url,/android-next-v0\.9\.33\/YMM-Music-v0\.9\.33-Android-Next\.apk$/);
  assert.equal(selectRelease([old],'android-next'),null);
  assert.equal(selectRelease([current],'windows'),null);
  assert.equal(selectRelease([current],'ios'),null);
  const build=read('android/app/build.gradle'),native=read('android/app/src/main/java/com/ymm/music/ReleaseUpdate.java'),pin=read('android/signing/next-cert.sha256').trim();
  assert.match(build,/applicationId 'com\.ymm\.music\.next2'/);
  assert.match(native,/android-next-v/);assert.match(native,/Android-Next\.apk/);
  assert.match(native,/installed.packageName.equals\(apk.packageName\)/);
  assert.match(native,/equals\(new HashSet<>\(Arrays.asList\(incoming\)\)\)/);
  assert.match(native,new RegExp(pin));assert.match(pin,/^[a-f0-9]{64}$/);
});

test('Android Next 2 accepts its exact asset in ordinary stable releases plus verified legacy channel', () => {
  function next(version, channel, options={}) {
    const tag=channel+'-v'+version,name='YMM-Music-v'+version+(channel==='android-next2'?'-Android-Next2.apk':'-Android-Next.apk');
    return {tag_name:tag,draft:false,prerelease:true,assets:[{name,state:'uploaded',digest:'sha256:'+'1'.repeat(64),browser_download_url:'https://github.com/thetunix/ymm/releases/download/'+tag+'/'+name}],...options};
  }
  const old=release('99.9.9','Android.apk'), first=next('99.9.9','android-next'), current=next('0.9.33','android-next2'), future=next('0.9.34','android-next2');
  const fake=next('0.9.35','android-next2',{draft:true}), wrong=next('0.9.36','android-next2',{prerelease:false});
  assert.equal(selectRelease([first,old],'android-next2'),null);
  assert.match(selectRelease([first,old,current,future,fake,wrong],'android-next2').url,/android-next2-v0\.9\.34\/YMM-Music-v0\.9\.34-Android-Next2\.apk$/);
  for(const channel of ['android','android-next','windows','ios'])assert.equal(selectRelease([current,future],channel),null);
  const combined=release('0.9.36','Android-Next2.apk'),both=next('0.9.36','android-next2');
  const unsafe=[
    release('0.9.90','Android-Next2.apk',{prerelease:true}),
    {...release('0.9.91','Android-Next2.apk'),draft:true},
    release('0.9.92','Android-Next2.apk',{asset:{digest:null}}),
    release('0.9.93','Android-Next2.apk',{asset:{browser_download_url:'https://evil.example/ymm.apk'}}),
    release('0.9.94','Android-Next2.apk',{tagSuffix:'-ios'}),
    release('0.9.95','Android-Next.apk'),
    release('0.9.96','Android.apk'),
  ];
  for(const order of [[combined,both],[both,combined]]) {
    assert.equal(selectRelease([...unsafe,...order],'android-next2').tag,'v0.9.36');
    assert.match(selectRelease(order,'android-next2').url,/v0\.9\.36\/YMM-Music-v0\.9\.36-Android-Next2\.apk$/);
  }
  assert.equal(selectRelease(unsafe,'android-next2'),null);
  // The actual published previous stable and the next combined stable.
  const prev37=release('0.9.37','Android-Next2.apk'),new38=release('0.9.38','Android-Next2.apk');
  assert.equal(compareVersions('0.9.38','0.9.37'),1);
  assert.equal(selectRelease([prev37,new38],'android-next2').tag,'v0.9.38');
  const new39=release('0.9.39','Android-Next2.apk');
  assert.equal(compareVersions('0.9.39','0.9.38'),1);
  assert.equal(selectRelease([new38,new39],'android-next2').tag,'v0.9.39');

  assert.equal(selectRelease([combined,next('0.9.37','android-next2')],'android-next2').tag,'android-next2-v0.9.37');
  for(const channel of ['android','android-next','windows','ios'])assert.equal(selectRelease([combined],channel),null);

  const native=read('android/app/src/main/java/com/ymm/music/ReleaseUpdate.java');
  assert.match(native,new RegExp('NEXT2_CERT = "'+read('android/signing/next2-cert.sha256').trim()+'"'));
  assert.match(native,/NEXT2_CERT.equals\(certDigest\(have\[0\]\)\)/);
  assert.match(native,/NEXT2_ID = "com\.ymm\.music\.next2"/);
  assert.match(native,/android-next2-v/);assert.match(native,/Android-Next2\.apk/);
  assert.match(native,/installed.packageName.equals\(apk.packageName\)/);
  assert.match(native,/equals\(new HashSet<>\(Arrays.asList\(incoming\)\)\)/);
  assert.match(read('android/web/android-platform.js'),/releaseChannel:'android-next2'/);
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

function updater({ platform = 'windows', releaseChannel, releases, installUpdate, stageUpdate = async () => ({ ok: true }) }) {
  const events = {}, timeouts = new Map();
  const button = () => ({
    addEventListener(name, callback) { this[name] = callback; },
  });
  const status = {};
  const controls = {
    '[role="status"]': status,
    'progress': {},
    '.update-check': button(),
    '.update-install': button(),
    '.update-download': button(),
  };
  const section = { dataset: {}, querySelector: key => controls[key] };
  const grid = { insertBefore() { this.mounted = section; } };
  const banner = { setAttribute() {}, querySelector: key => bannerControls[key] };
  const bannerControls = {
    strong: {}, small: {}, progress: {}, '.app-update-apply': button(), '.app-update-close': button()
  };
  const bridge = { stageUpdate, installUpdate, releaseChannel };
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
      createElement: tag => tag === 'aside' ? banner : section,
      body: { appendChild() {} },
      getElementById: name => ({ content: {}, settingsGrid: grid, settingsUpdates: grid.mounted })[name],
    },
    appVersionLabel: () => 'YMM 0.6.9',
    location: { reload() { assert.fail('Native installation must run in the current app'); } },
    MutationObserver: class { observe() {} },
    fetch: async () => ({ ok: true, json: async () => releases||[release('0.6.10', suffix[platform])] }),
    AbortController, setTimeout(fn, delay) { timeouts.set(delay, fn); return delay; }, setInterval() {}, clearTimeout() {},
  });
  return { check: controls['.update-check'], install: controls['.update-install'],
    download: controls['.update-download'], events, status, banner, bannerControls, timeouts };
}

test('Windows offers installation of the downloaded update and surfaces native errors', async () => {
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

test('startup checks and stages the update in the background, then offers installation', async () => {
  let complete, progress, installations = 0, stages = 0;
  const ui = updater({
    stageUpdate(version, onProgress) {
      assert.equal(version, '0.6.10');
      stages++;
      progress = onProgress;
      return new Promise(resolve => { complete = resolve; });
    },
    installUpdate: async () => { installations++; return { ok: true }; },
  });
  const checking = ui.timeouts.get(4000)();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stages, 1);
  assert.equal(ui.install.hidden, true);
  assert.equal(ui.banner.hidden, false);
  assert.equal(ui.bannerControls['.app-update-apply'].hidden, true);
  progress(45);
  progress(20);
  assert.equal(ui.bannerControls.progress.value, 45);
  assert.match(ui.bannerControls.small.textContent, /45%/);
  complete({ ok: true });
  await checking;
  assert.equal(installations, 0);
  assert.equal(ui.install.hidden, false);
  assert.equal(ui.bannerControls.progress.hidden, true);
  assert.equal(ui.bannerControls['.app-update-apply'].hidden, false);
  await ui.check.click();
  assert.equal(stages, 1);
  await ui.bannerControls['.app-update-apply'].click();
  assert.equal(installations, 1);
});

test('a failed download can be retried from settings without launching the installer', async () => {
  let attempts = 0;
  const ui = updater({
    stageUpdate: async () => ++attempts === 1 ? { ok: false, error: 'Ошибка сети' } : { ok: true },
    installUpdate: () => assert.fail('Checks must never launch the installer'),
  });
  await ui.check.click();
  assert.equal(ui.install.hidden, true);
  assert.match(ui.status.textContent, /Ошибка сети/);
  assert.equal(ui.check.disabled, false);
  await ui.check.click();
  assert.equal(ui.install.hidden, false);
});

test('Android progress messages leave the native download promise pending until completion', async () => {
  const commands = [];
  const native = { postMessage: value => commands.push(JSON.parse(value)) };
  const window = { ymmNativePlatform: native };
  require('node:vm').runInNewContext(read('android/web/android-platform.js'), {
    window, setTimeout: () => 1, clearTimeout() {},
  });
  const values = [];
  let done = false;
  const download = window.ymmPlatform.stageUpdate('0.6.10', percent => values.push(percent))
    .then(() => { done = true; });
  const { id } = commands.find(command => command.command === 'stageUpdate');
  native.onmessage({ data: JSON.stringify({ id, progress: 30 }) });
  await Promise.resolve();
  assert.deepEqual(values, [30]);
  assert.equal(done, false);
  native.onmessage({ data: JSON.stringify({ id, ok: true }) });
  await download;
  assert.equal(done, true);
});


test('Android Next 2 forwards the exact selected ordinary stable tag to native staging and installation', async () => {
  const calls=[];
  const ui=updater({platform:'android',releaseChannel:'android-next2',releases:[release('0.6.10','Android-Next2.apk')],
    stageUpdate:async(version,onProgress,tag)=>{calls.push(['stage',version,tag]);return {ok:true}},
    installUpdate:async(version,tag)=>{calls.push(['install',version,tag]);return {ok:true}}});
  await ui.check.click();assert.equal(ui.install.hidden,false);
  await ui.install.click();assert.deepEqual(calls,[['stage','0.6.10','v0.6.10'],['install','0.6.10','v0.6.10']]);
});
test('Android update bridge carries a tag only when explicitly selected', async () => {
  const commands=[];const native={postMessage:value=>commands.push(JSON.parse(value))};const window={ymmNativePlatform:native};
  require('node:vm').runInNewContext(read('android/web/android-platform.js'),{window,setTimeout:()=>1,clearTimeout(){}});
  const stage=window.ymmPlatform.stageUpdate('0.9.37',()=>{},'v0.9.37');
  const install=window.ymmPlatform.installUpdate('0.9.37','android-next2-v0.9.37');
  const a=commands.find(c=>c.command==='stageUpdate'),b=commands.find(c=>c.command==='installUpdate');
  assert.equal(a.tag,'v0.9.37');assert.equal(b.tag,'android-next2-v0.9.37');
  for(const cmd of [a,b])native.onmessage({data:JSON.stringify({id:cmd.id,ok:true})});
  await Promise.all([stage,install]);
});
