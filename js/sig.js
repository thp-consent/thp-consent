/* THP Consent web app – signature pads.
 * Strokes are kept in the coordinate box of the surface they were drawn on ({w,h} CSS px) and drawn
 * "contain"-fitted onto any canvas, so a full-screen signature shows correctly inline (same as v1).
 * New in v2: Undo, a pad that opens full screen WITH the existing signature, and full-screen buttons
 * that work on the first tap (they sit outside the drawing surface, so a finger lifted off the pad
 * onto a button is never swallowed). */
(() => {
  'use strict';
  const T = window.T;
  const { $ } = T;

  class SigPad {
    constructor(host, opts = {}) {
      this.host = host;
      this.box = null;
      this.strokes = [];
      this.fitInk = false;
      this.onChange = opts.onChange || (() => {});
      host.classList.add('sig');
      host.innerHTML = '<canvas aria-label="Signature area. Sign with your finger."></canvas><div class="baseline"></div><span class="x" aria-hidden="true">✕</span>' +
        '<div class="placeholder">Sign here</div>' +
        (opts.inline !== false
          ? `<div class="sig-tools"><button type="button" class="tbtn sm" data-a="undo" aria-label="Undo last stroke">${T.icon('undo')}</button>` +
            `<button type="button" class="tbtn sm" data-a="clear">Clear</button>` +
            `<button type="button" class="tbtn sm tonal" data-a="full">${T.icon('expand')}Full screen</button></div>`
          : '');
      this.canvas = $('canvas', host);
      this.ctx = this.canvas.getContext('2d');
      host.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]'); if (!b) return;
        if (b.dataset.a === 'undo') this.undo();
        if (b.dataset.a === 'clear') this.clear();
        if (b.dataset.a === 'full') T.openFullSig(this, opts.title);
      });
      let cur = null;
      const pt = (e) => {
        const r = this.canvas.getBoundingClientRect();
        const f = this.fit(r.width, r.height);
        return [(e.clientX - r.left - f.ox) / f.s, (e.clientY - r.top - f.oy) / f.s];
      };
      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button > 0) return;
        e.preventDefault();
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        const r0 = this.canvas.getBoundingClientRect();
        if (!r0.width || !r0.height) return;
        if (this.isEmpty()) { this.box = { w: r0.width, h: r0.height }; this.fitInk = false; }
        else if (this.fitInk || this.box.w !== r0.width || this.box.h !== r0.height) this.freeze(r0.width, r0.height);
        cur = [pt(e)]; this.strokes.push(cur); this.redraw(); this.changed(false);
      });
      this.canvas.addEventListener('pointermove', (e) => {
        if (!cur) return; e.preventDefault();
        const co = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        (co.length ? co : [e]).forEach((ev) => cur.push(pt(ev)));
        this.redraw();
      });
      const end = () => { if (cur) { cur = null; this.changed(true); } };
      this.canvas.addEventListener('pointerup', end);
      this.canvas.addEventListener('pointercancel', end);
      this.canvas.addEventListener('lostpointercapture', end);
    }
    /** Re-express the strokes in this surface's own box, so new strokes line up with the old ones. */
    freeze(W, H) {
      const f = this.fit(W, H);
      this.strokes = this.strokes.map((st) => st.map((p) => [f.ox + p[0] * f.s, f.oy + p[1] * f.s]));
      this.box = { w: W, h: H }; this.fitInk = false;
    }
    inkBounds() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      this.strokes.forEach((st) => st.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }));
      const pad = Math.max(12, 0.1 * Math.max(x1 - x0, y1 - y0));
      return { x: x0 - pad, y: y0 - pad, w: Math.max(1, x1 - x0 + pad * 2), h: Math.max(1, y1 - y0 + pad * 2) };
    }
    fit(W, H, ink = this.fitInk) {
      const b = this.box && this.box.w > 0 && this.box.h > 0 ? this.box : { w: W || 1, h: H || 1 };
      const base = Math.min(W / b.w, H / b.h) || 1;
      if (ink && !this.isEmpty()) {
        const k = this.inkBounds();
        const s = Math.min(W / k.w, H / k.h, 3 * Math.max(W / b.w, H / b.h));
        return { s, ox: (W - k.w * s) / 2 - k.x * s, oy: (H - k.h * s) / 2 - k.y * s };
      }
      return { s: base, ox: (W - b.w * base) / 2, oy: (H - b.h * base) / 2 };
    }
    resize() {
      const r = this.canvas.getBoundingClientRect();
      if (!r.width) return;
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.round(r.width * dpr);
      this.canvas.height = Math.round(r.height * dpr);
      this.redraw();
    }
    drawOn(ctx, W, H, lw, bg, ink = this.fitInk, color) {
      ctx.clearRect(0, 0, W, H);
      if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); }
      const { s, ox, oy } = this.fit(W, H, ink);
      const X = (p) => ox + p[0] * s, Y = (p) => oy + p[1] * s;
      const c = color || '#141a4d';
      ctx.strokeStyle = c; ctx.fillStyle = c;
      ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const st of this.strokes) {
        if (st.length === 1) { ctx.beginPath(); ctx.arc(X(st[0]), Y(st[0]), lw / 2, 0, 7); ctx.fill(); continue; }
        ctx.beginPath(); ctx.moveTo(X(st[0]), Y(st[0]));
        for (let i = 1; i < st.length - 1; i++) {
          const m = [(st[i][0] + st[i + 1][0]) / 2, (st[i][1] + st[i + 1][1]) / 2];
          ctx.quadraticCurveTo(X(st[i]), Y(st[i]), X(m), Y(m));
        }
        const l = st[st.length - 1]; ctx.lineTo(X(l), Y(l)); ctx.stroke();
      }
    }
    redraw() { this.drawOn(this.ctx, this.canvas.width, this.canvas.height, 2.6 * (window.devicePixelRatio || 1)); }
    isEmpty() { return this.strokes.length === 0; }
    undo() { if (this.isEmpty()) return; this.strokes.pop(); if (this.isEmpty()) { this.box = null; this.fitInk = false; } this.redraw(); this.changed(true); }
    clear() { this.strokes = []; this.box = null; this.fitInk = false; this.redraw(); this.changed(true); }
    getData() { return { box: this.box, strokes: this.strokes, ink: this.fitInk }; }
    setData(d) {
      d = d || {};
      let strokes = d.strokes || [], box = d.box || null;
      if (strokes.length && strokes[0][0] && typeof strokes[0][0] === 'object' && 'x' in strokes[0][0]) { // v1.0 format
        box = { w: 600, h: 210 };
        strokes = strokes.map((st) => st.map((p) => [p.x * 600, p.y * 210]));
      }
      this.strokes = JSON.parse(JSON.stringify(strokes));
      this.box = this.strokes.length ? (box || { w: 600, h: 210 }) : null;
      this.fitInk = !!d.ink && this.strokes.length > 0;
      this.redraw(); this.changed(true);
    }
    changed(final) {
      this.host.classList.toggle('signed', !this.isEmpty());
      if (!this.isEmpty()) T.clearErr(this.host);
      if (final) this.onChange(this);
    }
    /** PNG cropped to the ink on solid white (Google's PDF maker handles transparency poorly). */
    toDataURL() {
      if (this.isEmpty()) return '';
      const k = this.inkBounds();
      const w = 800, h = Math.max(200, Math.min(500, Math.round(800 * (k.h / k.w))));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const scale = Math.min(w / k.w, h / k.h);
      this.drawOn(c.getContext('2d'), w, h, Math.max(3, Math.min(9, 2.6 * scale)), '#ffffff', true);
      return c.toDataURL('image/png');
    }
  }
  T.SigPad = SigPad;
  T.hasSig = (d) => !!(d && d.strokes && d.strokes.length && d.box && d.box.w > 0);
  let renderPad = null;
  T.sigURL = (d) => {
    if (!T.hasSig(d)) return '';
    renderPad = renderPad || new SigPad(document.createElement('div'), { inline: false });
    renderPad.setData(d); return renderPad.toDataURL();
  };

  /* ---------------- full-screen signing ---------------- */
  let fullPad = null, target = null;
  T.openFullSig = async (pad, title) => {
    const el = $('#sigFull');
    if (!fullPad) fullPad = new SigPad($('#sigFullPad'), { inline: false, onChange: paintFull });
    target = pad;
    $('#sigFullTitle').textContent = (title || pad.host.closest('.field')?.querySelector('.label')?.textContent || 'Signature').replace(/\s*\(optional\)\s*/i, '');
    el.hidden = false;
    document.body.classList.add('noscroll');
    $('#main').inert = true; $('#tabs').inert = true;
    const load = () => { fullPad.resize(); if (!pad.isEmpty()) fullPad.setData(pad.getData()); else fullPad.clear(); paintFull(); };
    requestAnimationFrame(load);
    // full screen + landscape are extras: never wait for them (some phones never answer the rotation request)
    (async () => {
      try {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
      } catch (_) { /* not supported (iPhone, desktop): the hint asks to turn the phone */ }
    })();
    [250, 600, 1000].forEach((ms) => setTimeout(() => { if (!el.hidden && fullPad) fullPad.resize(); }, ms));
    T.pushBack('sig');
  };
  function paintFull() { $('#sigFullDone').disabled = !fullPad || fullPad.isEmpty(); $('#sigFullUndo').disabled = !fullPad || fullPad.isEmpty(); }
  T.closeFullSig = async (apply) => {
    const el = $('#sigFull');
    if (el.hidden) return;
    if (apply && target) {
      if (fullPad.isEmpty()) target.clear();
      else target.setData({ ...fullPad.getData(), ink: true });
    }
    el.hidden = true;
    document.body.classList.remove('noscroll');
    $('#main').inert = false; $('#tabs').inert = false;
    try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (_) {}
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (_) {}
    const t = target; target = null;
    setTimeout(() => { T.resizePads(); t && t.redraw(); }, 320);
    T.haptic();
  };
  document.addEventListener('DOMContentLoaded', () => {
    // click (not pointerup) on buttons that are siblings of the pad: a stroke ending on them can't cancel the tap
    $('#sigFullDone').addEventListener('click', () => T.closeFullSig(true));
    $('#sigFullCancel').addEventListener('click', () => T.closeFullSig(false));
    $('#sigFullUndo').addEventListener('click', () => fullPad && fullPad.undo());
    $('#sigFullClear').addEventListener('click', () => fullPad && fullPad.clear());
    // leaving browser full screen with the system gesture keeps the pad open and usable
    document.addEventListener('fullscreenchange', () => { if (!$('#sigFull').hidden) setTimeout(() => fullPad.resize(), 200); });
  });

  T.pads = [];
  T.resizePads = () => {
    T.pads.forEach((p) => p.resize());
    if (fullPad && !$('#sigFull').hidden) fullPad.resize();
  };
  window.addEventListener('resize', () => T.resizePads());
})();
