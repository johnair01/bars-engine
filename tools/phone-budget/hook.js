// Phone budget hook: counts what a page asks of the GPU, with no change to the page.
// It wraps the WebGL draw and texture calls on the prototypes, so it works whether
// it runs before the page (gate.mjs, the meter) or after it. Results: window.__pb.
(function () {
  if (window.__pb) return;
  const pb = (window.__pb = {
    frames: [], // per frame: {ms, draws, tris}
    texBytes: 0, // bytes uploaded to textures since start (approximate GPU memory)
    texCount: 0,
    cur: { draws: 0, tris: 0 },
    last: performance.now(),
    started: performance.now(),
  });
  const triCount = (mode, count, inst) => {
    // 4 TRIANGLES, 5 TRIANGLE_STRIP, 6 TRIANGLE_FAN
    const n = mode === 4 ? count / 3 : mode === 5 || mode === 6 ? Math.max(0, count - 2) : 0;
    return n * (inst || 1);
  };
  const bpp = (fmt, type) => {
    // Rough bytes per pixel; compressed formats are handled by their byte length.
    if (type === 0x1406) return 16; // FLOAT RGBA
    if (type === 0x140b) return 8; // HALF_FLOAT
    if (fmt === 0x1909 || fmt === 0x1903) return 1; // LUMINANCE, RED
    if (fmt === 0x1907) return 3; // RGB
    return 4;
  };
  function wrap(proto) {
    if (!proto || proto.__pbWrapped) return;
    proto.__pbWrapped = true;
    const de = proto.drawElements, da = proto.drawArrays;
    proto.drawElements = function (m, c, t, o) { pb.cur.draws++; pb.cur.tris += triCount(m, c); return de.apply(this, arguments); };
    proto.drawArrays = function (m, f, c) { pb.cur.draws++; pb.cur.tris += triCount(m, c); return da.apply(this, arguments); };
    if (proto.drawElementsInstanced) {
      const dei = proto.drawElementsInstanced, dai = proto.drawArraysInstanced;
      proto.drawElementsInstanced = function (m, c, t, o, n) { pb.cur.draws++; pb.cur.tris += triCount(m, c, n); return dei.apply(this, arguments); };
      proto.drawArraysInstanced = function (m, f, c, n) { pb.cur.draws++; pb.cur.tris += triCount(m, c, n); return dai.apply(this, arguments); };
    }
    const ti = proto.texImage2D;
    proto.texImage2D = function () {
      const a = arguments;
      let w = 0, h = 0, fmt = 0, type = 0;
      if (a.length >= 8) { w = a[3]; h = a[4]; fmt = a[6]; type = a[7]; }
      else if (a.length === 6 && a[5]) { const s = a[5]; w = s.naturalWidth || s.videoWidth || s.width || 0; h = s.naturalHeight || s.videoHeight || s.height || 0; fmt = a[3]; type = a[4]; }
      if (a[1] === 0 && w && h) { pb.texBytes += w * h * bpp(fmt, type) * 1.33; pb.texCount++; }
      return ti.apply(this, a);
    };
    if (proto.texStorage2D) {
      const ts = proto.texStorage2D;
      proto.texStorage2D = function (t, levels, ifmt, w, h) { pb.texBytes += w * h * 4 * (levels > 1 ? 1.33 : 1); pb.texCount++; return ts.apply(this, arguments); };
    }
    const ct = proto.compressedTexImage2D;
    proto.compressedTexImage2D = function () { const d = arguments[arguments.length - 1]; if (d && d.byteLength) pb.texBytes += d.byteLength; if (arguments[1] === 0) pb.texCount++; return ct.apply(this, arguments); };
  }
  wrap(window.WebGLRenderingContext && WebGLRenderingContext.prototype);
  wrap(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
  function tick(now) {
    if (pb.cur.draws > 0) pb.frames.push({ ms: now - pb.last, draws: pb.cur.draws, tris: pb.cur.tris });
    if (pb.frames.length > 3000) pb.frames.shift();
    pb.cur = { draws: 0, tris: 0 };
    pb.last = now;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  pb.summary = function (skip) {
    const f = pb.frames.slice(skip == null ? 30 : skip);
    if (!f.length) return { frames: 0 };
    const ms = f.map((x) => x.ms).sort((a, b) => a - b);
    const q = (p) => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
    const max = (k) => Math.max(...f.map((x) => x[k]));
    return {
      frames: f.length,
      fps_median: +(1000 / q(0.5)).toFixed(1),
      ms_p95: +q(0.95).toFixed(1),
      slow_frames_pct: +((100 * ms.filter((m) => m > 33.4).length) / ms.length).toFixed(1),
      draws_max: max('draws'),
      tris_max: Math.round(max('tris')),
      tex_mb: +(pb.texBytes / 1048576).toFixed(1),
      textures: pb.texCount,
      heap_mb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
    };
  };
})();
