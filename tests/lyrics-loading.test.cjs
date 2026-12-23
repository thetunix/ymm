const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

function fixture(api, curlRaw) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/yandex/lyrics'), 'utf8'), {
    module, URLSearchParams, process: { env: {} },
    require(name) {
      if (name.includes('lyrics-choice')) return require('../public/js/lyrics-choice');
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

test('YouTube Music matches artist, title and duration, preserves timing and supports plain fallback',async()=>{
  const calls=[];
  let plain=false,denyBrowse=false;
  const row=(name,len,id)=>({musicResponsiveListItemRenderer:{
    playlistItemData:{videoId:id},flexColumns:[['Песня'],[name,' • ',len]].map(values=>({
      musicResponsiveListItemFlexColumnRenderer:{text:{runs:values.map(text=>({text}))}}
    }))
  }});
  const fetch=async(url,options)=>{
    const route=new URL(url).pathname.split('/').pop(),body=JSON.parse(options.body);
    assert.equal(new URL(url).hostname,'music.youtube.com');
    assert(!JSON.stringify(options).includes('secret-token'));
    calls.push(route);
    let response;
    if(route==='search')response={items:[row('Другой','3:00','11111111111'),row('Автор','4:00','22222222222'),row('Автор','3:01','33333333333')]};
    if(route==='next'){assert.equal(body.videoId,'33333333333');response={tabs:[{browseEndpoint:{browseId:'MPLYt_XY'}}]};}
    if(route==='browse'){
      if(denyBrowse)return {ok:false,status:403,text:async()=>''};
      assert.equal(body.browseId,'MPLYt_XY');
      response=plain?{musicDescriptionShelfRenderer:{description:{runs:[{text:'Текст без времени'}]}}}:
        {timedLyricsData:[{lyricLine:'Строка',cueRange:{startTimeMilliseconds:'1200',endTimeMilliseconds:'2900'}}]};
    }
    return {ok:true,text:async()=>JSON.stringify(response)};
  };
  const mod={exports:{}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/yandex/lyrics'),'utf8'),{module:mod,fetch,AbortSignal,require:name=>name.includes('lyrics-choice')?require('../public/js/lyrics-choice'):({})});
  const get=(artist='Автор')=>mod.exports.getLyrics('secret-token','1',{artist,title:'Песня',durationSec:180},'youtube');
  const value=await get();
  assert.equal(value.source,'youtube');assert.equal(value.synced[0].t,1.2);assert.equal(value.synced[0].end,2.9);
  assert.deepEqual(calls,['search','next','browse']);
  plain=true;assert.equal((await get()).plain,'Текст без времени');
  assert.equal(await get('Незнакомый'),null);
  assert.equal(calls.at(-1),'search');
  calls.length=0;denyBrowse=true;
  assert.equal(await get(),null);
  assert.deepEqual(calls,['search','next','browse'],'an access denial must not be retried under a different client');
});
