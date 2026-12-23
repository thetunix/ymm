const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { zipWrite } = require('../src/zip');

// Exercise the real deploy entry point in a sandbox, never a service or live data.
const runnable = process.platform === 'linux' && spawnSync('unzip', ['-v']).status === 0;
test('application archive cannot replace persistent data on deploy', { skip: !runnable }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ymm-deploy-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dest = path.join(dir, 'install'), data = path.join(dest, 'data');
  const bin = path.join(dir, 'bin'), staging = path.join(dir, 'staging');
  for (const p of [data, bin, staging]) fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(data, 'tracks.json'), 'locally saved');
  fs.writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'app.zip'), zipWrite([
    { name: 'data/tracks.json', data: 'bundled by mistake' },
    { name: 'data/foreign.json', data: 'unrelated' },
    { name: 'public/app.html', data: 'new app' },
    { name: '.env.example', data: 'example' },
  ]));
  execFileSync('bash', [path.resolve(__dirname, '../deploy.sh'), path.join(dir, 'app.zip'), path.join(dir, 'no-backup')], {
    env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, TMPDIR: staging, YMM_DEPLOY_DIR: dest },
  });
  assert.deepEqual(fs.readdirSync(data), ['tracks.json']);
  assert.equal(fs.readFileSync(path.join(data, 'tracks.json'), 'utf8'), 'locally saved');
  assert.equal(fs.readFileSync(path.join(dest, 'public/app.html'), 'utf8'), 'new app');
  assert.equal(fs.readFileSync(path.join(dest, '.env.example'), 'utf8'), 'example');
  assert.deepEqual(fs.readdirSync(staging), []);
});
