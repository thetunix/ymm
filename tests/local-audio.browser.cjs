const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { chromium } = require('C:/Users/Tunix/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const script = fs.readFileSync(require('node:path').join(__dirname, '../public/js/local-audio.js'));
(async () => {
  let requests = [];
  const server = http.createServer((req, res) => {
    requests.push([req.method, req.url]);
    res.setHeader('Content-Type', req.url === '/local.js' ? 'text/javascript' : 'text/html');
    res.end(req.url === '/local.js' ? script : '<script src="/local.js"></script>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    let result = await page.evaluate(async () => {
      const local = window.ymmLocalAudio;
      await local.init('user1');
      await local.put('42', new File(['local-music'], 'test.mp3', { type: 'audio/mpeg' }));
      const url = await local.resolve('42');
      return { has: local.has('42'), value: await (await fetch(url)).text(), cached: local.cached('42') === url };
    });
    assert.deepEqual(result, { has: true, value: 'local-music', cached: true });
    await page.reload();
    result = await page.evaluate(async () => {
      const local = window.ymmLocalAudio;
      await local.init('user1'); const persisted = local.has('42');
      await local.init('user2'); const isolated = !local.has('42');
      await local.init('user1');
      let invalid = false;
      try { await local.put('43', new File(['text'], 'bad.txt')); } catch (_) { invalid = true; }
      await local.resolve('42');
      await local.remove('42');
      return { persisted, isolated, invalid, removed: !local.has('42') && !local.cached('42') && await local.resolve('42') === null };
    });
    assert.deepEqual(result, { persisted: true, isolated: true, invalid: true, removed: true });
    assert(requests.every(([method]) => method === 'GET'), 'no audio upload');
    console.log('Local audio: import/read/persistence/account isolation/validation/removal/no upload PASS');
  } finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
