// Foundry playtest harness: the on-screen controls. One stick, one Jump button, the keyboard; the camera drag, pitch and pinch zoom
// belong to OrbitControls on the canvas (harness.js). This file carries the four phone failures Wendell's iPhone found in Bare Mountain
// (bars #1128), so no experiment meets them again:
//   1. A click never arrives while another finger is down, so Jump acts on pointerdown, not click.
//   2. A stick that lost its pointer (blur, cancelled touch, a lost capture) must not stay claimed: a new touch always takes it over.
//   3. iOS Safari selects text and opens the callout on a long press: every control is user-select none, touch-callout none, and
//      swallows contextmenu, selectstart, dragstart and gesturestart.
//   4. Stick and Jump must work at once: each owns its own pointer id, and neither reads the other's.
// input = { keys:Set, stick:null|{x,y} (x right, y forward, -1..1), jump:boolean (the walker clears it) }
export const STICK_R = 46, STICK_DEAD = 0.18;

export function attachControls(input, { base, knob, jump, extras = [] }) {
  const cleanups = [], on = (el, t, f, o) => { el.addEventListener(t, f, o); cleanups.push(() => el.removeEventListener(t, f, o)); };
  let id = null, cx = 0, cy = 0;
  const log = { stickDown: 0, stickCancel: 0, stickTakeover: 0, jumpDown: 0 };
  const release = () => { id = null; input.stick = null; knob.style.transform = ''; };
  const set = e => {
    let dx = e.clientX - cx, dy = e.clientY - cy; const L = Math.hypot(dx, dy); if (L > STICK_R) { dx *= STICK_R / L; dy *= STICK_R / L; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`; const k = Math.min(1, Math.hypot(dx, dy) / STICK_R);
    input.stick = k < STICK_DEAD ? { x: 0, y: 0 } : { x: dx / STICK_R, y: -dy / STICK_R };
  };
  // a control that owns touches: no scroll, no zoom, no selection, no callout
  for (const el of [base, jump, ...extras]) {
    Object.assign(el.style, { touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none', webkitTapHighlightColor: 'transparent' });
    for (const t of ['contextmenu', 'selectstart', 'dragstart']) on(el, t, e => e.preventDefault());
    on(el, 'touchstart', e => e.preventDefault(), { passive: false }); // keeps iOS from starting a long-press selection or a ghost click
  }
  on(document, 'gesturestart', e => e.preventDefault());
  on(base, 'pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); if (id !== null) log.stickTakeover++; id = e.pointerId; log.stickDown++;
    try { base.setPointerCapture(id); } catch (_) { /* a synthetic pointer has no capture */ }
    const b = base.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2; set(e);
  });
  on(base, 'pointermove', e => { if (e.pointerId === id) set(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) on(base, t, e => { if (e.pointerId === id) { if (t !== 'pointerup') log.stickCancel++; release(); } });
  on(jump, 'pointerdown', e => { e.preventDefault(); e.stopPropagation(); input.jump = true; log.jumpDown++; });
  on(jump, 'click', e => { if (e.detail === 0) input.jump = true; }); // a keyboard or switch press has no pointer
  const forget = () => { release(); input.keys.clear(); };
  on(window, 'blur', forget); on(document, 'visibilitychange', () => { if (document.hidden) forget(); });
  on(window, 'keydown', e => { const k = e.key.toLowerCase(); input.keys.add(k); if (k === ' ') { input.jump = true; e.preventDefault(); } if (k.startsWith('arrow')) e.preventDefault(); });
  on(window, 'keyup', e => input.keys.delete(e.key.toLowerCase()));
  return { log, forget, dispose: () => cleanups.forEach(f => f()) };
}
