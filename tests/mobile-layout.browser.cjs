const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('C:/Users/Tunix/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'public/css/app.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.html'), 'utf8');
const dockStart = app.indexOf('<div id="mobile-dock"');
const dock = app.slice(dockStart, app.indexOf('</nav>', dockStart) + 6) + '</div>';
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    await page.setViewportSize({ width: 375, height: 812 });
    await page.setContent('<style>' + css + '</style>' + dock + '<button class="fmob-wave">Моя волна по треку</button>');
    await page.evaluate(() => {
      document.getElementById('bt').textContent = 'Эмо хардкор';
      document.getElementById('bexplicit').classList.add('show');
      document.getElementById('bexplicit').innerHTML = '<svg viewBox="0 0 18 18"><circle cx="7.5" cy="9" r="6"/></svg>';
    });
    const inspect = () => page.evaluate(() => {
      const text = document.getElementById('bt').getBoundingClientRect();
      const badge = document.getElementById('bexplicit').getBoundingClientRect();
      const wave = document.querySelector('.fmob-wave');
      const dock = document.getElementById('mobile-dock').getBoundingClientRect();
      return { gap: badge.left - text.right, badgeRight: badge.right, dockLeft: dock.left, dockWidth: dock.width, clip: getComputedStyle(wave).clipPath };
    });
    let result = await inspect();
    assert(result.gap >= 0 && result.gap <= 6, 'short title badge stays beside text');
    assert.equal(result.dockLeft, 0);
    assert.equal(result.dockWidth, 375);
    assert.match(result.clip, /inset/);
    await page.evaluate(() => { document.getElementById('bt').textContent = 'Очень длинное название трека, которое не должно перекрывать кнопки плеера'; });
    result = await inspect();
    assert(result.gap >= 0 && result.gap <= 6, 'long title badge stays beside ellipsis');
    assert(result.badgeRight < 290, 'badge stays out of playback controls');
    await page.screenshot({ path: path.join(root, 'out/mobile-layout-check.png') });
    console.log('Mobile layout: short/long title badge, full-width dock, clipped wave PASS (Edge, not real iOS)');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
