const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/js/album-scroll-preview.js'), 'utf8');

test('desktop album preview appears only when the next cover is below the scrollport', () => {
  const panelBounds = { top: 0, bottom: 500, left: 200, right: 1000 };
  const makeCover = (name, left, top) => ({
    getBoundingClientRect: () => ({ top, bottom: top + 150, left, right: left + 150, width: 150, height: 150 }),
    closest: () => null,
    querySelector: () => ({ currentSrc: name }),
  });
  const element = () => ({
    attrs: new Map(),
    style: { setProperty() {} },
    setAttribute(key, value) { this.attrs.set(key, value); },
    getAttribute(key) { return this.attrs.get(key); },
    removeAttribute(key) { this.attrs.delete(key); },
    appendChild(child) { this.child = child; },
  });
  const panel = { ...element(), clientLeft: 1, getBoundingClientRect: () => panelBounds };
  const scroller = {
    covers: [],
    scrollHeight: 950,
    clientHeight: 500,
    scrollTop: 0,
    getBoundingClientRect: () => panelBounds,
    querySelectorAll() { return this.covers; },
    addEventListener() {},
  };
  const desktop = { matches: true, addEventListener(_, schedule) { this.schedule = schedule; } };
  let refresh, contentChanged, frame = 0;
  vm.runInNewContext(source, {
    document: { createElement: element, getElementById: id => id === 'main' ? panel : scroller },
    window: { matchMedia: () => desktop, addEventListener() {} },
    requestAnimationFrame: fn => { refresh = fn; return ++frame; },
    MutationObserver: class { constructor(cb) { contentChanged = cb; } observe() {} },
  });
  refresh();
  assert.equal(panel.child.hidden, true, 'extra scroll padding alone does not show a preview');

  scroller.covers = [makeCover('off-right', 1010, 501), makeCover('next', 220, 520)];
  contentChanged();
  refresh();
  assert.equal(panel.child.hidden, false);
  assert.equal(panel.child.child.getAttribute('src'), 'next');

  scroller.covers.unshift(makeCover('already visible', 220, 490));
  contentChanged();
  refresh();
  assert.equal(panel.child.hidden, true, 'do not duplicate artwork that already peeks into view');

  scroller.covers.shift();
  scroller.scrollTop = 450;
  contentChanged();
  refresh();
  assert.equal(panel.child.hidden, true);

  scroller.scrollTop = 0;
  desktop.matches = false;
  desktop.schedule();
  assert.equal(panel.child.hidden, true);
});
