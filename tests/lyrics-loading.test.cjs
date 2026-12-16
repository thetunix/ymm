const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

function fixture(api, curlRaw) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/yandex/lyrics'), 'utf8'), {
    module, URLSearchParams, process: { env: {} },
    require(name) {
      if (name === 'crypto') return require('node:crypto');
      assert.equal(name, './client');
      return { api, curlRaw, LYRICS_SIGN_KEY: 'test-key', LRCMUX: 'https://mux.example',
        LRCLIB: 'https://lib.example', LRCLIB_UA: 'test' };
    }
  });
  return module.exports;
}

test('synced Yandex lyrics return without looking up external sources', async () => {
  const lyrics = fixture(async (_, path, options) => {
    assert.equal(path, '/tracks/12/lyrics');
    assert.equal(options.timeout, 4000);
    assert.equal(options.retry, false);
    return { downloadUrl: 'https://yandex.example/lyrics' };
  }, async (args, deadline) => {
    assert.equal(args.at(-1), 'https://yandex.example/lyrics');
    assert(deadline < 5000);
    return '[00:01.00]First line\nYMMSTATUS:200';
  });
  const result = await lyrics.getLyrics('fixture', '12', { artist: 'Artist', title: 'Track' });
  assert.equal(result.source, 'yandex');
  assert.equal(result.synced[0].text, 'First line');
});

test('LRCLIB starts before lrcmux finishes, with a bounded request per lookup', async () => {
  let finishMux, libStarted = false;
  const lyrics = fixture(async () => null, (args, deadline) => {
    assert.equal(args[args.indexOf('--max-time') + 1], '4');
    assert(deadline < 5000);
    if (args.at(-1).startsWith('https://mux.example/')) return new Promise(resolve => { finishMux = resolve; });
    assert(args.at(-1).startsWith('https://lib.example/'));
    libStarted = true;
    return Promise.resolve('{"trackName":"Track","artistName":"Artist","syncedLyrics":"[00:02.00]Second line"}\nYMMSTATUS:200');
  });
  const pending = lyrics.getLyrics('fixture', '12', { artist: 'Artist', title: 'Track' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(libStarted, true);
  finishMux('\nYMMSTATUS:404');
  assert.equal((await pending).source, 'lrclib');
});

test('auto skips the Yandex Plus notice and uses an available lyric', async () => {
  const lyrics = fixture(async () => ({ downloadUrl: 'https://yandex.example/lyrics' }), async args => {
    const url = args.at(-1);
    if (url.startsWith('https://yandex.example/')) {
      return '[00:01.00]Подключите подписку на Плюс,\nчтобы видеть тексты песен\nYMMSTATUS:200';
    }
    if (url.startsWith('https://lib.example/')) {
      return '{"trackName":"Track","artistName":"Artist","syncedLyrics":"[00:02.00]Actual lyric"}\nYMMSTATUS:200';
    }
    return '\nYMMSTATUS:404';
  });
  const result = await lyrics.getLyrics('fixture', '12', { artist: 'Artist', title: 'Track' });
  assert.equal(result.source, 'lrclib');
  assert.equal(result.synced[0].text, 'Actual lyric');
  assert.equal((await lyrics.getLyrics('fixture', '12', {}, 'yandex')).source, 'yandex');
});

test('library wins in auto, missing library falls back to Yandex even for plain lyrics', async () => {
  let calls = 0;
  const lyrics = fixture(async () => {
    calls++;
    return { downloadUrl: 'https://yandex.example/lyrics' };
  }, async args => {
    const url = args.at(-1);
    if (url === 'https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/main/lyrics/42.lrc')
      return '[00:02.30]Библиотека\nYMMSTATUS:200';
    if (url.startsWith('https://yandex.example/')) return 'Без таймкодов\nYMMSTATUS:200';
    return '\nYMMSTATUS:404';
  });
  assert.equal((await lyrics.getLyrics('fixture', '42')).source, 'library');
  assert.equal(await lyrics.getLyrics('fixture', '43', {}, 'library'), null);
  assert.equal(calls, 0);
  assert.equal((await lyrics.getLyrics('fixture', '43')).source, 'yandex');
  assert.equal(calls, 1);
});
