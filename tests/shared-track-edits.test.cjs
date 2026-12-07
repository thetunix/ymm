"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");

test("owner edits are applied immediately, and old requests remain inert", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ymm-shared-edits-"));
  process.env.YMM_DATA_DIR = dir;
  process.env.YMM_ADMIN_LOGIN = "";
  process.env.YMM_DEBUG = "0";

  const { db } = require("../src/store");
  const { server } = require("../src/router");
  db.meta.ownerUid = "1";
  db.sessions.owner = { uid: "1", login: "owner" };
  db.sessions.guest = { uid: "2", login: "guest" };

  const legacy = '{"previous":{"kind":"rename","trackId":"5","title":"Old request"}}';
  const legacyFile = path.join(dir, "pending.json");
  fs.writeFileSync(legacyFile, legacy);

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const request = (route, user, method, body) => fetch(origin + route, {
    method,
    headers: { Cookie: "ymm_sid=" + user },
    body,
  });

  const writes = [
    ["/api/replace/42?ext=mp3", "replacement audio"],
    ["/api/rename/42", JSON.stringify({ title: "New name" })],
    ["/api/cover/42?ext=png", "replacement image"],
    ["/api/upload?title=Uploaded", "uploaded audio"],
  ];
  for (const [route, body] of writes) {
    const guest = await request(route, "guest", "POST", body);
    assert.equal(guest.status, 403, route);
    await guest.json();
    const owner = await request(route, "owner", "POST", body);
    assert.equal(owner.status, 200, route);
    const result = await owner.json();
    assert.equal(result.ok, true);
    assert.equal("pending" in result, false);
  }
  assert.equal(db.renames["42"], "New name");
  assert.equal(db.covers["42"].file, "42.png");
  assert.equal(db.replacements["42"].file, "42.mp3");
  assert.equal(Object.values(db.uploads)[0].title, "Uploaded");
  assert.equal(db.renames["5"], undefined);
  assert.equal(fs.readFileSync(legacyFile, "utf8"), legacy);

  for (const [route, method] of [
    ["/api/admin/pending", "GET"],
    ["/api/admin/pending/previous/approve", "POST"],
    ["/api/admin/pending/previous/reject", "POST"],
  ]) {
    const response = await request(route, "owner", method);
    assert.equal(response.status, 404);
    await response.json();
  }
});
