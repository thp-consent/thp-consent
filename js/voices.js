/* THP Consent web app – read the form aloud.
 * English uses the phone's own voice. Other languages (Twi, Ewe, Dagbani, Hausa…) are recorded once
 * by a staff member: 5 parts = the introduction + the 4 statements. A language can be shared to
 * other phones as a "voice pack" (.zip with meta.json + 0.m4a … 4.m4a), the same format as the
 * Android app, so packs move between the web app and the Android app. Everything works offline. */
(() => {
  'use strict';
  const T = window.T, DB = T.DB;
  const PARTS = 5;
  const V = (T.Voices = { PARTS });
  V.codeFor = (name) => String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'lang';
  V.list = async () => (await DB.all('voices')).map((v) => ({ code: v.code, name: v.name, count: (v.parts || []).filter(Boolean).length }))
    .sort((a, b) => a.name.localeCompare(b.name));
  V.get = (code) => DB.get('voices', code);
  V.create = async (name) => {
    const code = V.codeFor(name);
    const old = await DB.get('voices', code);
    if (!old) await DB.put('voices', { code, name: name.trim(), parts: Array(PARTS).fill(null) });
    return code;
  };
  V.setPart = async (code, i, blob) => { const v = await DB.get('voices', code); v.parts[i] = blob; await DB.put('voices', v); };
  V.remove = (code) => DB.del('voices', code);

  /* ---------------- recording ---------------- */
  let rec = null, chunks = [];
  const mime = () => ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  V.canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  V.startRecording = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    chunks = [];
    rec = new MediaRecorder(stream, mime() ? { mimeType: mime() } : undefined);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start();
  };
  V.stopRecording = () => new Promise((res) => {
    if (!rec) return res(null);
    rec.onstop = () => { rec.stream.getTracks().forEach((t) => t.stop()); const b = new Blob(chunks, { type: rec.mimeType || 'audio/webm' }); rec = null; res(b.size ? b : null); };
    rec.stop();
  });

  /* ---------------- playing ---------------- */
  let audio = null, stopFlag = false;
  V.stop = () => {
    stopFlag = true;
    if (audio) { audio.pause(); audio = null; }
    try { speechSynthesis.cancel(); } catch (_) {}
  };
  const playBlob = (blob) => new Promise((res) => {
    const url = URL.createObjectURL(blob);
    audio = new Audio(url);
    audio.onended = audio.onerror = () => { URL.revokeObjectURL(url); res(); };
    audio.play().catch(() => res());
  });
  const say = (text) => new Promise((res) => {
    if (!window.speechSynthesis) return res();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB'; u.rate = 0.9;
    u.onend = u.onerror = () => res();
    speechSynthesis.speak(u);
  });
  /** Reads part 0 (intro) and parts 1-4 (statements). onPart(i) lets the screen highlight it. */
  V.read = async (code, texts, onPart) => {
    V.stop(); stopFlag = false;
    const v = code && code !== 'en' ? await DB.get('voices', code) : null;
    for (let i = 0; i < PARTS; i++) {
      if (stopFlag) break;
      onPart && onPart(i);
      if (v) { if (v.parts[i]) await playBlob(v.parts[i]); }
      else await say(texts[i]);
    }
    onPart && onPart(-1);
  };
  V.playOne = (blob) => { V.stop(); stopFlag = false; return playBlob(blob); };

  /* ---------------- voice packs (.zip) ---------------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) { // [{name, data:Uint8Array}] → Blob, "stored" (no compression; audio is compressed already)
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    for (const f of files) {
      const nm = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true);
      h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nm.length, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + n;
    }
    const cdSize = central.reduce((s, x) => s + x.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
  }
  async function unzip(buf) { // reads the central directory: works with Android's packs (deflated + data descriptors)
    const u8 = new Uint8Array(buf), dv = new DataView(buf), out = {};
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a zip file');
    let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      if (!(name === 'meta.json' || /^\d\.m4a$/.test(name))) continue;
      if (csize > 30e6) throw new Error('Too large');
      const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      const raw = u8.slice(start, start + csize);
      if (method === 0) out[name] = raw;
      else if (method === 8) out[name] = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    }
    return out;
  }
  V.exportPack = async (code) => {
    const v = await DB.get('voices', code);
    const files = [{ name: 'meta.json', data: new TextEncoder().encode(JSON.stringify({ name: v.name, code: v.code })) }];
    for (let i = 0; i < PARTS; i++) if (v.parts[i]) files.push({ name: `${i}.m4a`, data: new Uint8Array(await v.parts[i].arrayBuffer()) });
    return new File([zip(files)], `THP Consent voice – ${v.name}.zip`, { type: 'application/zip' });
  };
  /** Returns the language name, or throws when the file is not a voice pack. */
  V.importPack = async (file) => {
    if (file.size > 60e6) throw new Error('This file is too large to be a voice pack.');
    const f = await unzip(await file.arrayBuffer());
    let name = '';
    try { name = JSON.parse(new TextDecoder().decode(f['meta.json'])).name; } catch (_) {}
    const parts = Array.from({ length: PARTS }, (_, i) => (f[`${i}.m4a`] ? new Blob([f[`${i}.m4a`]], { type: 'audio/mp4' }) : null));
    if (!name || !parts.some(Boolean)) throw new Error('This file is not a THP Consent voice pack.');
    await DB.put('voices', { code: V.codeFor(name), name, parts });
    return name;
  };
  V._zip = zip; V._unzip = unzip; // for tests
})();
