/* THP Consent web app – small shared helpers. Everything lives on window.T. */
(() => {
  'use strict';
  const T = (window.T = window.T || {});
  T.APP_VERSION = '2.1';

  T.$ = (s, r = document) => r.querySelector(s);
  T.$$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  T.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = (n) => String(n).padStart(2, '0');
  T.todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  T.dayOf = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  T.pretty = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '')
    ? new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  T.short = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '')
    ? new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  T.fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  T.norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

  /** IDs in the same format as the backend expects: THP-20261211-K4FF9, GS-…, PH-…, WD-… */
  T.newId = (prefix) => {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const rnd = new Uint8Array(5); crypto.getRandomValues(rnd);
    return `${prefix}-${T.todayISO().replace(/-/g, '')}-${Array.from(rnd, (b) => abc[b % abc.length]).join('')}`;
  };

  /* ---------- toast ---------- */
  let toastTimer;
  T.toast = (msg, ms = 2800) => {
    const t = T.$('#toast'); if (!t) return;
    t.textContent = msg; t.hidden = false; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove('show'); setTimeout(() => (t.hidden = true), 250); }, ms);
  };
  T.haptic = (ms = 18) => { try { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(ms); } catch (_) {} };


  /* ---------- field errors ---------- */
  T.fail = (el, msg) => {
    const f = el.closest('.field') || el.closest('[data-group]') || el;
    f.classList.add('invalid');
    if (!f.querySelector('.err-msg')) { const m = document.createElement('div'); m.className = 'err-msg'; m.setAttribute('role', 'alert'); m.textContent = msg; f.appendChild(m); }
    return false;
  };
  T.clearErr = (el) => { const f = el && (el.closest('.field') || el.closest('[data-group]')); if (f) { f.classList.remove('invalid'); f.querySelector('.err-msg')?.remove(); } };
  T.clearErrors = (scope) => { T.$$('.invalid', scope).forEach((e) => e.classList.remove('invalid')); T.$$('.err-msg', scope).forEach((e) => e.remove()); };

  /* ---------- dialogs (no browser confirm(): it looks foreign and can't be styled) ---------- */
  T.ask = ({ title, text = '', confirm = 'OK', cancel = 'Cancel', danger = false }) => new Promise((res) => {
    const d = T.$('#dialog');
    d.innerHTML = `<div class="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlgT">
      <h2 id="dlgT">${T.esc(title)}</h2>${text ? `<p>${T.esc(text).replace(/\n/g, '<br>')}</p>` : ''}
      <div class="dlg-btns">${cancel ? `<button type="button" class="tbtn" data-r="0">${T.esc(cancel)}</button>` : ''}
      <button type="button" class="tbtn ${danger ? 'danger' : ''}" data-r="1">${T.esc(confirm)}</button></div></div>`;
    d.hidden = false;
    const done = (v) => { d.hidden = true; d.innerHTML = ''; T._dlg = null; res(v); };
    T._dlg = () => done(false);
    d.onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1'); else if (e.target === d && cancel) done(false); };
    setTimeout(() => T.$('[data-r="1"]', d)?.focus(), 30);
  });
  T.tell = (title, text) => T.ask({ title, text, cancel: '' });

  /* ---------- files ---------- */
  T.dataUrlBlob = (d) => {
    const [head, b64] = d.split(','); const bin = atob(b64); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: (head.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream' });
  };
  T.blobDataUrl = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
  T.download = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  T.openBlob = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const w = window.open(url, '_blank');
    if (!w) T.download(blob, name);
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  };
  /** Share sheet (→ Google Drive, WhatsApp…); falls back to a download. Returns true when shared. */
  T.shareFiles = async (files, title) => {
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files, title }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    }
    files.forEach((f, i) => setTimeout(() => T.download(f, f.name), i * 700)); // spaced so Chrome allows several
    return false;
  };
  T.shareText = async (text) => {
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  };
  T.copy = async (text) => {
    try { await navigator.clipboard.writeText(text); }
    catch (_) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
  };
  T.safeName = (s) => String(s || '').replace(/[\\/:*?"<>|#%]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);

  /** Shrinks a picture to max px on the long side (JPEG). */
  T.shrinkImage = async (file, max = 1200, q = 0.75) => {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', q);
    } finally { URL.revokeObjectURL(url); }
  };

  T.b64url = (str) => btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  T.unb64url = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

  /* ---------- icons (Material Symbols paths, 24 px) ---------- */
  const P = {
    add: 'M11 13H5v-2h6V5h2v6h6v2h-6v6h-2z',
    back: 'M7.83 13l5.6 5.6L12 20l-8-8 8-8 1.43 1.4-5.6 5.6H20v2z',
    fwd: 'M16.17 13H4v-2h12.17l-5.6-5.6L12 4l8 8-8 8-1.43-1.4z',
    check: 'M9.55 18l-5.7-5.7 1.43-1.43 4.27 4.28 9.17-9.18 1.43 1.43z',
    close: 'M6.4 19L5 17.6 10.6 12 5 6.4 6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4z',
    home: 'M6 19h3v-6h6v6h3v-9l-6-4.5L6 10zm-2 2V9l8-6 8 6v12h-7v-6h-2v6z',
    homeF: 'M4 21V9l8-6 8 6v12h-6v-7h-4v7z',
    box: 'M5 21q-.83 0-1.41-.59T3 19V6.53q0-.36.11-.68t.34-.6l1.25-1.52q.28-.35.69-.54T6.25 3h11.5q.45 0 .86.19t.69.54l1.25 1.52q.23.28.34.6t.11.68V19q0 .83-.59 1.41T19 21zm.4-15h13.2l-.85-1H6.25zM5 8v11h14V8zm7 10l4-4-1.4-1.4-1.6 1.6V10h-2v4.2l-1.6-1.6L8 14z',
    gear: 'M9.25 22l-.4-3.2q-.33-.13-.61-.3t-.56-.37L4.7 19.38l-2.75-4.75 2.58-1.95q-.02-.15-.02-.29v-.58q0-.14.02-.29L1.95 9.58 4.7 4.83l2.98 1.25q.27-.2.57-.37t.6-.3l.4-3.2h5.5l.4 3.2q.33.13.61.3t.56.37l2.98-1.25 2.75 4.75-2.58 1.95q.02.15.02.29v.58q0 .14-.05.29l2.58 1.95-2.75 4.75-2.95-1.25q-.27.2-.57.37t-.6.3l-.4 3.2zm2.8-6.5q1.45 0 2.48-1.02T15.55 12t-1.02-2.48T12.05 8.5q-1.47 0-2.49 1.02T8.55 12t1.01 2.48 2.49 1.02',
    people: 'M1 20v-2.8q0-.85.44-1.56t1.16-1.09q1.55-.78 3.15-1.16T9 13t3.25.39 3.15 1.16q.73.38 1.16 1.09T17 17.2V20zm18 0v-3q0-1.1-.61-2.11T16.65 13.15q1.28.15 2.4.51t2.1.89q.9.5 1.38 1.11T23 17v3zM9 12q-1.65 0-2.82-1.17T5 8t1.18-2.82T9 4t2.83 1.18T13 8t-1.17 2.83T9 12m10-4q0 1.65-1.17 2.83T15 12q-.27 0-.7-.06t-.7-.14q.68-.8 1.04-1.77T15 8t-.36-2.03T13.6 4.2q.35-.13.7-.16T15 4q1.65 0 2.83 1.18T19 8',
    camera: 'M12 17.5q1.88 0 3.19-1.31T16.5 13t-1.31-3.19T12 8.5 8.81 9.81 7.5 13t1.31 3.19T12 17.5m0-2q-1.05 0-1.77-.72T9.5 13t.73-1.77T12 10.5t1.78.73T14.5 13t-.72 1.78T12 15.5M4 21q-.83 0-1.41-.59T2 19V7q0-.83.59-1.41T4 5h3.15L9 3h6l1.85 2H20q.83 0 1.41.59T22 7v12q0 .83-.59 1.41T20 21z',
    image: 'M5 21q-.83 0-1.41-.59T3 19V5q0-.83.59-1.41T5 3h14q.83 0 1.41.59T21 5v14q0 .83-.59 1.41T19 21zm1-4h12l-3.75-5-3 4L9 13z',
    up: 'M11 16V7.85l-2.6 2.6L7 9l5-5 5 5-1.4 1.45-2.6-2.6V16zm-5 4q-.83 0-1.41-.59T4 18v-3h2v3h12v-3h2v3q0 .83-.59 1.41T18 20z',
    cloudOk: 'M10.6 16.6l5.65-5.65-1.4-1.4-4.25 4.25-2.15-2.15-1.4 1.4zM6.5 20q-2.27 0-3.89-1.57T1 14.58q0-1.95 1.18-3.48T5.25 9.15q.63-2.3 2.5-3.73T12 4q2.93 0 4.96 2.04T19 11q1.73.2 2.86 1.49T23 15.5q0 1.88-1.31 3.19T18.5 20z',
    cloudOff: 'M19.8 22.6L17.15 20H6.5q-2.3 0-3.9-1.6T1 14.5q0-1.92 1.19-3.42T5.25 9.15q.08-.2.15-.39t.15-.41L1.4 4.2l1.4-1.4 18.4 18.4zM21.6 18.75 8.45 5.6q.88-.6 1.86-.9T12.35 4.4q2.93 0 4.96 2.04T19.35 11.4q1.73.2 2.86 1.49T23.35 15.9q0 .98-.38 1.83t-1.37 1.02z',
    warn: 'M1 21L12 2l11 19zm11-3q.43 0 .71-.29T13 17t-.29-.71T12 16t-.71.29T11 17t.29.71T12 18m-1-3h2v-5h-2z',
    clock: 'M15.3 16.7l1.4-1.4-3.7-3.7V7h-2v5.4zM12 22q-2.08 0-3.9-.79t-3.17-2.14-2.14-3.17T2 12t.79-3.9 2.14-3.17T8.1 2.79 12 2t3.9.79 3.17 2.14 2.14 3.17T22 12t-.79 3.9-2.14 3.17-3.17 2.14T12 22',
    search: 'M19.6 21l-6.3-6.3q-.75.6-1.73.95T9.5 16q-2.73 0-4.61-1.89T3 9.5t1.89-4.61T9.5 3t4.61 1.89T16 9.5q0 1.1-.35 2.08T14.7 13.3l6.3 6.3zM9.5 14q1.88 0 3.19-1.31T14 9.5t-1.31-3.19T9.5 5 6.31 6.31 5 9.5t1.31 3.19T9.5 14',
    share: 'M18 22q-1.25 0-2.12-.87T15 19q0-.17.03-.35t.08-.33l-7.05-4.1q-.43.38-.95.59T6 15q-1.25 0-2.12-.88T3 12t.88-2.12T6 9q.58 0 1.1.21t.95.59l7.05-4.1q-.05-.15-.08-.33T15 5q0-1.25.88-2.12T18 2t2.13.88T21 5t-.87 2.13T18 8q-.58 0-1.1-.21t-.95-.59l-7.05 4.1q.05.15.08.33T9 12t-.03.36-.08.34l7.05 4.1q.43-.38.95-.59T18 16q1.25 0 2.13.88T21 19t-.87 2.13T18 22',
    dl: 'M12 16l-5-5 1.4-1.45 2.6 2.6V4h2v8.15l2.6-2.6L17 11zm-6 4q-.83 0-1.41-.59T4 18v-3h2v3h12v-3h2v3q0 .83-.59 1.41T18 20z',
    del: 'M7 21q-.83 0-1.41-.59T5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .83-.59 1.41T17 21zM17 6H7v13h10zM9 17h2V8H9zm4 0h2V8h-2z',
    undo: 'M7 19v-2h7.1q1.58 0 2.74-1T18 13.5t-1.16-2.5T14.1 10H7.8l2.6 2.6L9 14 4 9l5-5 1.4 1.4L7.8 8h6.3q2.43 0 4.16 1.58T20 13.5t-1.74 3.93T14.1 19z',
    expand: 'M3 21v-6h2v2.6l3.1-3.1 1.4 1.4L6.4 19H9v2zm12 0v-2h2.6l-3.1-3.1 1.4-1.4 3.1 3.1V15h2v6zM8.1 9.5 5 6.4V9H3V3h6v2H6.4l3.1 3.1zm7.8 0-1.4-1.4L17.6 5H15V3h6v6h-2V6.4z',
    vol: 'M14 20.73v-2.05q2.25-.65 3.63-2.5T19 12t-1.37-4.17T14 5.33V3.28q3.1.7 5.05 3.14T21 12t-1.95 5.59T14 20.73M3 15V9h4l5-5v16l-5-5zm11 1V7.95q1.18.55 1.84 1.65T16.5 12q0 1.28-.66 2.36T14 16',
    stop: 'M6 18V6h12v12z',
    play: 'M8 19V5l11 7z',
    mic: 'M12 14q-1.25 0-2.12-.87T9 11V5q0-1.25.88-2.12T12 2t2.13.88T15 5v6q0 1.25-.87 2.13T12 14m-1 7v-3.07q-2.6-.35-4.3-2.33T5 11h2q0 2.08 1.46 3.54T12 16t3.54-1.46T17 11h2q0 2.63-1.7 4.6T13 17.93V21z',
    edit: 'M5 19h1.43l9.78-9.78-1.43-1.43L5 17.58zm-2 2v-4.25L16.2 3.58q.3-.28.66-.43T17.6 3t.78.15.65.45l1.38 1.4q.3.28.44.65t.15.75q0 .4-.15.76t-.44.66L7.25 21zm16-14.6L17.6 5zm-3.53 2.12-.7-.72 1.43 1.43z',
    eye: 'M12 16q1.88 0 3.19-1.31T16.5 11.5t-1.31-3.19T12 7 8.81 8.31 7.5 11.5t1.31 3.19T12 16m0-1.8q-1.13 0-1.91-.79t-.79-1.91.79-1.91T12 8.8t1.91.79.79 1.91-.79 1.91-1.91.79M12 19q-3.65 0-6.65-2.04T1 11.5q1.35-3.42 4.35-5.46T12 4t6.65 2.04T23 11.5q-1.35 3.43-4.35 5.46T12 19',
    eyeOff: 'M16.1 13.3l-1.45-1.45q.23-1.18-.68-2.2T11.7 8.85L10.25 7.4q.43-.2.86-.3T12 7q1.88 0 3.19 1.31T16.5 11.5q0 .5-.1.94t-.3.86m3.2 3.15-1.45-1.4q.95-.73 1.69-1.59T20.8 11.5q-1.25-2.53-3.59-4.01T12 6q-.73 0-1.42.1t-1.38.3L7.65 4.85q1.03-.43 2.1-.64T12 4q3.78 0 6.73 2.09T23 11.5q-.58 1.48-1.51 2.74T19.3 16.45m.5 6.15-4.2-4.15q-.88.28-1.76.41T12 19q-3.78 0-6.73-2.09T1 11.5q.53-1.33 1.33-2.47T4.15 7L1.4 4.2l1.4-1.4 18.4 18.4z',
    lock: 'M6 22q-.83 0-1.41-.59T4 20V10q0-.83.59-1.41T6 8h1V6q0-2.08 1.46-3.54T12 1t3.54 1.46T17 6v2h1q.83 0 1.41.59T20 10v10q0 .83-.59 1.41T18 22zm6-5q.83 0 1.41-.59T14 15t-.59-1.41T12 13t-1.41.59T10 15t.59 1.41T12 17M9 8h6V6q0-1.25-.87-2.12T12 3t-2.12.88T9 6z',
    link: 'M11 17H7q-2.08 0-3.54-1.46T2 12t1.46-3.54T7 7h4v2H7q-1.25 0-2.12.88T4 12t.88 2.13T7 15h4zm-3-4v-2h8v2zm5 4v-2h4q1.25 0 2.13-.87T20 12t-.87-2.12T17 9h-4V7h4q2.08 0 3.54 1.46T22 12t-1.46 3.54T17 17z',
    qr: 'M3 11V3h8v8zm2-2h4V5H5zM3 21v-8h8v8zm2-2h4v-4H5zm8-8V3h8v8zm2-2h4V5h-4zm4 12v-2h2v2zm-6-6v-2h2v2zm2 2v-2h2v2zm-2 2v-2h2v2zm2 2v-2h2v2zm2-2v-2h2v2zm0-4v-2h2v2zm2 2v-2h2v2z',
    copy: 'M9 18q-.83 0-1.41-.59T7 16V4q0-.83.59-1.41T9 2h9q.83 0 1.41.59T20 4v12q0 .83-.59 1.41T18 18zm-4 4q-.83 0-1.41-.59T3 20V6h2v14h11v2z',
    drive: 'M7.71 3.5L1.15 15l3.43 6 6.55-11.5zM9.73 15L6.3 21h13.12l3.43-6zm12.12-1L15.28 2.5H8.43L15 14z',
    person: 'M12 12q-1.65 0-2.82-1.18T8 8t1.18-2.82T12 4t2.83 1.18T16 8t-1.17 2.83T12 12m-8 8v-2.8q0-.85.44-1.56t1.16-1.09q1.55-.78 3.15-1.16T12 13t3.25.39 3.15 1.16q.73.38 1.16 1.09T20 17.2V20z',
    doc: 'M8 18h8v-2H8zm0-4h8v-2H8zm-2 8q-.83 0-1.41-.59T4 20V4q0-.83.59-1.41T6 2h8l6 6v12q0 .83-.59 1.41T18 22zm7-13h5l-5-5z',
    text: 'M9 20V7H4V4h13v3h-5v13zm9 0v-8h-3V9h9v3h-3v8z',
    theme: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zm1 2.07A8 8 0 0 1 13 19.93z',
    broom: 'M2 22v-5q0-1.65 1.18-2.82T6 13h1V9q0-.83.59-1.41T9 7h2V2h2v5h2q.83 0 1.41.59T17 9v4h1q1.65 0 2.83 1.18T22 17v5zm2-2h2v-3h2v3h3v-3h2v3h3v-3h2v3h2v-3q0-.83-.59-1.41T18 15H6q-.83 0-1.41.59T4 17zm5-7h6V9H9z',
    info: 'M11 17h2v-6h-2zm1-8q.43 0 .71-.29T13 8t-.29-.71T12 7t-.71.29T11 8t.29.71T12 9m0 13q-2.08 0-3.9-.79t-3.17-2.14-2.14-3.17T2 12t.79-3.9 2.14-3.17T8.1 2.79 12 2t3.9.79 3.17 2.14 2.14 3.17T22 12t-.79 3.9-2.14 3.17-3.17 2.14T12 22',
    chev: 'M12.6 12 8 7.4 9.4 6l6 6-6 6L8 16.6z',
    more: 'M12 20q-.83 0-1.41-.59T10 18t.59-1.41T12 16t1.41.59T14 18t-.59 1.41T12 20m0-6q-.83 0-1.41-.59T10 12t.59-1.41T12 10t1.41.59T14 12t-.59 1.41T12 14m0-6q-.83 0-1.41-.59T10 6t.59-1.41T12 4t1.41.59T14 6t-.59 1.41T12 8',
    phone: 'M7 23q-.83 0-1.41-.59T5 21V3q0-.83.59-1.41T7 1h10q.83 0 1.41.59T19 3v18q0 .83-.59 1.41T17 23zm0-5h10V6H7z',
    file: 'M6 22q-.83 0-1.41-.59T4 20V4q0-.83.59-1.41T6 2h8l6 6v12q0 .83-.59 1.41T18 22zm7-13V4H6v16h12V9z',
  };
  T.icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n] || ''}"/></svg>`;
})();
