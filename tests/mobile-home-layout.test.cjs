'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {enabled, choose, active} = require('../public/js/mobile-home-layout.js');
function device() {
  const values = new Map();
  return {getItem:k => values.get(k) ?? null, setItem:(k,v) => values.set(k,v), removeItem:k => values.delete(k)};
}
const phone = {route:'home',mobile:true,desktopShell:false};
test('existing home by default; only the chosen profile on the chosen device changes', () => {
  const a = device(), b = device();
  assert.equal(active(a,12,phone),false);
  assert.equal(choose(a,12,true),true);
  assert.equal(active(a,'12',phone),true);
  assert.equal(active(a,84,phone),false);
  assert.equal(active(b,12,phone),false);
  for (const scope of [{...phone,route:'library'},{...phone,mobile:false},{...phone,desktopShell:true}]) {
    assert.equal(active(a,12,scope),false);
  }
  assert.equal(choose(a,'12',false),true);
  assert.equal(active(a,12,phone),false);
});
test('unavailable storage, missing profile and unrecognised values leave the original page intact', () => {
  const bad = {getItem(){throw Error()},setItem(){throw Error()},removeItem(){throw Error()}};
  assert.equal(choose(bad,12,true),false);
  assert.equal(active(bad,12,phone),false);
  assert.equal(choose(device(),undefined,true),false);
  assert.equal(choose(device(),12,2),false);
  assert.equal(enabled({getItem:()=> 'other'},12),false);
});
