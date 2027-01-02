/* YMM DOM adapter for the MIT Liquid Glass UI Switch renderer.
 * Original draw/step specification from Switch.tsx @64e81488d06060c6e5d3a4625a25d8fcf31afc0b.
 * The original WebGL runtime, shader, drawing and spring modules are vendored unchanged.
 * Only the state source and mounting lifecycle are adapted to YMM's existing controls.
 */
import { getGlassRuntime, type GlassViewHandle, type GlassViewSpec } from './upstream/controls/glass/runtime'
import { drawTrack, scaleOptics } from './upstream/controls/glass/draw'
import { PRESS, pressedLens, saturate, sliderOptics, stepSpring, type Spring } from './upstream/controls/glass/physics'

const TRACK = { w: 137, h: 60 }
const KNOB = { w: 81, h: 51 }
const PAD = (TRACK.h - KNOB.h) / 2
const MARGIN = { x: 60, top: 50, bottom: 130 }
const travel = TRACK.w - KNOB.w - PAD * 2
const lensScale = 1.55, refraction = 26, knobBounce = 0.3
const selector = 'input.setting-toggle,.eq-switch>input[type=checkbox],#sheet button.sit-toggle'
const value = (action: HTMLElement) => action instanceof HTMLInputElement ? action.checked : action.getAttribute('aria-pressed') === 'true'
const disabled = (action: HTMLElement) => action.matches(':disabled,[aria-disabled="true"]')
function trackOf(action: HTMLElement): HTMLElement | null {
  return action.matches('.setting-toggle') ? action : action instanceof HTMLInputElement ? action.nextElementSibling as HTMLElement | null : action.querySelector('.sheet-switch')
}
function embedding(action: HTMLElement, track: HTMLElement) {
  if (track === action) {
    if (!track.parentElement?.classList.contains('ymm-upstream-switch-host')) {
      const wrapper = document.createElement('span')
      wrapper.className = 'ymm-upstream-switch-host'
      track.before(wrapper)
      wrapper.append(track)
    }
    return { host: track.parentElement!, height: 28, top: 0, surface: '#141416' }
  }
  if (action instanceof HTMLInputElement) return { host: track.parentElement!, height: 28, top: 10, surface: '#202024' }
  return { host: track, height: 22, top: 0, surface: '#1b1b20' }
}
export function installYmmUpstreamSwitches() {
  if (!document.documentElement.classList.contains('ymm-mobile-cover-gestures')) return
  const controls = new Map<HTMLElement, Entry>()
  const targets = new WeakMap<Element, Entry>()
  type Entry = { action: HTMLElement; track: HTMLElement; canvas?: HTMLCanvasElement; handle?: GlassViewHandle;
    observe?: MutationObserver; near: boolean; generation: number; timer?: number; mounted: boolean; gone: boolean }
  let unavailable = false, scanFrame = 0
  const getAccent = (track: HTMLElement) => getComputedStyle(track).getPropertyValue('--acc').trim() || '#ffdd60'
  function dispose(entry: Entry) {
    entry.generation++; entry.mounted = false
    entry.observe?.disconnect(); entry.observe = undefined
    entry.handle?.dispose(); entry.handle = undefined
    entry.track.classList.remove('ymm-upstream-ready')
    entry.canvas?.remove(); entry.canvas = undefined
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = undefined
  }
  async function mount(entry: Entry) {
    if (unavailable || entry.mounted || !entry.action.isConnected) return
    entry.mounted = true; entry.gone = false
    const generation = ++entry.generation, action = entry.action, track = entry.track
    const { host, height, top, surface } = embedding(action, track)
    const unit = height / TRACK.h, w = TRACK.w * unit, h = TRACK.h * unit
    const canvas = document.createElement('canvas')
    canvas.className = 'ymm-upstream-switch-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    canvas.dataset.theme = 'dark'
    canvas.style.cssText = `left:${-MARGIN.x * unit}px;top:${top - MARGIN.top * unit}px;width:${(TRACK.w + MARGIN.x * 2) * unit}px;height:${(TRACK.h + MARGIN.top + MARGIN.bottom) * unit}px;--glass-surface:${surface};visibility:hidden`
    host.append(canvas); entry.canvas = canvas
    let accent = getAccent(track), direction = getComputedStyle(track).direction === 'rtl' ? -1 : 1
    let currentDisabled = disabled(action)
    canvas.style.opacity = currentDisabled ? '0.46' : '1'
    const sim = { pos: { x: value(action) ? 1 : 0, v: 0 } as Spring, press: { x: 0, v: 0 } as Spring }
    // Exact visual step/draw specification from upstream Switch.tsx. Read the
    // validated native DOM switch's state instead of the React refs; no other
    // optical/geometry/spring constants have changed.
    const spec: GlassViewSpec = {
      width: (TRACK.w + MARGIN.x * 2) * unit,
      height: (TRACK.h + MARGIN.top + MARGIN.bottom) * unit,
      unit,
      cursorLight: true,
      step(dt, reduced) {
        const s = sim
        const drag = track.classList.contains('switch-dragging')
        const dragPos = drag ? parseFloat(track.style.getPropertyValue('--switch-drag-fill')) / 100 : null
        const pressed = track.classList.contains('switch-held') && !currentDisabled
        const target = dragPos !== null && Number.isFinite(dragPos) ? dragPos : (value(action) ? 1 : 0)
        if (reduced) {
          s.pos = { x: target, v: 0 }
          s.press = { x: pressed ? 1 : 0, v: 0 }
          return false
        }
        const travelling = dragPos === null && Math.abs(s.pos.x - target) > 0.08
        const a = dragPos !== null ? stepSpring(s.pos, target, 40, 1, dt) : stepSpring(s.pos, target, 15, 1 - knobBounce, dt)
        const b = stepSpring(s.press, pressed || travelling ? 1 : 0, PRESS.omega, PRESS.zeta, dt)
        return a || b
      },
      draw(bg, _fg, tokens, _theme, paint = (painter, values) => void painter(bg, values)) {
        const s = sim
        paint(drawTrack, {
          x: MARGIN.x * unit,
          y: (MARGIN.top + TRACK.h / 2) * unit,
          length: w,
          height: h,
          fillEnd: (MARGIN.x + TRACK.w) * unit,
          track: tokens.track,
          accent: accent || tokens.accent,
          fillOpacity: saturate(s.pos.x),
        })
        const k = (KNOB.h * lensScale) / 120
        const o = { ...scaleOptics(sliderOptics, k), refraction, cornerRadius: 999 }
        const lens = pressedLens(s.press.x, KNOB, { w: KNOB.w * lensScale, h: KNOB.h * lensScale }, 1, o)
        return {
          ...lens,
          x: MARGIN.x + PAD + KNOB.w / 2 + (direction === 1 ? s.pos.x : 1 - s.pos.x) * travel,
          y: MARGIN.top + TRACK.h / 2,
          stretchX: 1,
          stretchY: 1,
          shiftX: 0,
          frostCenter: '#ffffff',
          frostEdge: '#e9ebef',
        }
      },
    }
    const valid = () => generation === entry.generation && canvas.isConnected
    // Keep the plain native-backed appearance until the actual canvas has
    // painted. One pixel check per mount/restoration, never for dragging.
    const reveal = (started = performance.now()) => requestAnimationFrame(() => {
      if (!valid() || entry.gone) return
      try {
        const ctx = canvas.getContext('2d')
        const px = Math.min(canvas.width - 1, Math.round((MARGIN.x + TRACK.w / 2) / (TRACK.w + MARGIN.x * 2) * canvas.width))
        const py = Math.min(canvas.height - 1, Math.round((MARGIN.top + TRACK.h / 2) / (TRACK.h + MARGIN.top + MARGIN.bottom) * canvas.height))
        if (ctx && canvas.width > 2 && ctx.getImageData(px, py, 1, 1).data[3] > 0) {
          canvas.style.visibility = 'visible'; track.classList.add('ymm-upstream-ready'); return
        }
      } catch (_) {}
      if (performance.now() - started < 2000 && entry.near) window.setTimeout(() => reveal(started), 50)
    })
    try {
      const runtime = await getGlassRuntime(spec)
      if (!valid()) return
      const handle = await runtime.createView(canvas, () => spec, gone => {
        if (!valid()) return
        entry.gone = gone
        if (gone) { canvas.style.visibility = 'hidden'; track.classList.remove('ymm-upstream-ready') }
        else reveal()
      })
      if (!valid()) { handle.dispose(); return }
      entry.handle = handle
      // Native checked/disabled, menu aria state and transient gesture classes
      // are kept authoritative; the canvas only reads/paints their values.
      entry.observe = new MutationObserver(records => {
        if (!valid()) return
        currentDisabled = disabled(action)
        const opacity = currentDisabled ? '0.46' : '1'
        if (canvas.style.opacity !== opacity) canvas.style.opacity = opacity
        direction = track.closest('[dir]')?.getAttribute('dir') === 'rtl' ? -1 : 1
        // Upstream's window pointermove already wakes the spring loop. No
        // redundant dirty/full refresh for every tiny drag style sample.
        if(records.every(r=>r.target===track&&r.attributeName==='style'&&track.classList.contains('switch-dragging')))return
        handle.invalidate()
      })
      entry.observe.observe(track, { attributes: true, attributeFilter: ['class','style','checked','disabled','dir'] })
      if (action !== track) entry.observe.observe(action, { attributes: true, attributeFilter: ['class','checked','disabled','aria-pressed','aria-disabled','dir'] })
      reveal()
    } catch (error) {
      // A rejected shared WebGL2 runtime cannot draw any control this session.
      if (valid()) { unavailable = true; dispose(entry); console.warn('Liquid Glass Switch renderer unavailable; retaining the original plain control', error) }
    }
  }
  const io = new IntersectionObserver(records => {
    for (const record of records) {
      const entry = targets.get(record.target)
      if (!entry) continue
      entry.near = record.isIntersecting
      if (entry.timer) { clearTimeout(entry.timer); entry.timer = undefined }
      if (entry.near) void mount(entry)
      else if (entry.mounted) entry.timer = window.setTimeout(() => { if (!entry.near) dispose(entry) }, 300)
    }
  }, { rootMargin: '0px' })
  function reconcile() {
    scanFrame = 0
    for (const [action, entry] of controls) {
      if (!action.isConnected || trackOf(action) !== entry.track) {
        io.unobserve(entry.track); dispose(entry); controls.delete(action)
      }
    }
    for (const action of document.querySelectorAll<HTMLElement>(selector)) {
      if (controls.has(action)) continue
      const track = trackOf(action)
      if (!track) continue
      const entry = { action, track, near: false, generation: 0, mounted: false, gone: false } as Entry
      controls.set(action, entry); targets.set(track, entry); io.observe(track)
    }
  }
  function schedule() { if (!scanFrame) scanFrame = requestAnimationFrame(reconcile) }
  const app = document.getElementById('app') || document.body
  const observer = new MutationObserver(schedule)
  observer.observe(app, { subtree: true, childList: true })
  const sheet = document.getElementById('sheet')
  if (sheet && !app.contains(sheet)) observer.observe(sheet, { subtree: true, childList: true })
  document.addEventListener('change', event => { const entry = controls.get(event.target as HTMLElement); entry?.handle?.invalidate() }, true)
  // Programmatic EQ/settings state and dynamic accent updates also repaint.
  for (const event of ['ymm-settings-changed','ymm-equalizer-changed']) window.addEventListener(event, () => { for (const entry of controls.values()) entry.handle?.invalidate() })
  reconcile()
}
