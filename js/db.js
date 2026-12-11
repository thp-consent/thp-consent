/* THP Consent web app – storage on the device.
 * IndexedDB "thp-consent" keeps the same stores and record shapes as v1.x, so forms saved by an
 * older version (still waiting to upload) are uploaded by this one. New in v2: withdrawals, voices. */
(() => {
  'use strict';
  const T = window.T;

  const DB = (T.DB = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((res, rej) => {
        const r = indexedDB.open('thp-consent', 6);
        r.onupgradeneeded = () => {
          const db = r.result;
          const mk = (n, k) => { if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: k }); };
          mk('forms', 'consentId'); mk('pdfs', 'consentId'); mk('sessions', 'sessionId');
          mk('photos', 'photoId'); mk('piccopies', 'photoId');
          mk('withdrawals', 'withdrawalId'); mk('voices', 'code');
        };
        r.onsuccess = () => { this._db = r.result; res(this._db); };
        r.onerror = () => rej(r.error);
        r.onblocked = () => rej(new Error('Close the other open copies of this app, then try again.'));
      });
    },
    async tx(store, mode, fn) {
      const db = await this.open();
      return new Promise((res, rej) => {
        const t = db.transaction(store, mode);
        const out = fn(t.objectStore(store));
        t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined);
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error || new Error('Storage full?'));
      });
    },
    put: (store, rec) => DB.tx(store, 'readwrite', (s) => s.put(rec)),
    get: (store, id) => DB.tx(store, 'readonly', (s) => s.get(id)),
    all: (store) => DB.tx(store, 'readonly', (s) => s.getAll()),
    del: (store, id) => DB.tx(store, 'readwrite', (s) => s.delete(id)),
  });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /* ---------------- settings (localStorage, same key as v1) ---------------- */
  const SETTINGS_KEY = 'thp-settings';
  const defaults = {
    url: '', key: '', device: '', rep: '', repRole: '', project: '', autoDownload: false, repSig: null,
    guest: false, guestName: '', mode: '', theme: 'system', largeText: false, autoClean: false,
    drive: null, // { rootId, rootUrl, sheetId, sheetUrl, email, folders: {path: id} }
  };
  const S = (T.settings = Object.assign({}, defaults, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')));
  // v1 had no "mode": a phone with a link and key uploads through the THP Apps Script.
  if (!S.mode && S.url && S.key) S.mode = 'script';
  T.saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(S));
  T.repReady = () => !!(S.rep && S.repRole && S.project && T.hasSig(S.repSig));
  /** 'script' = THP Apps Script + team key, 'drive' = my Google Drive (sign in), 'local' = this phone only. */
  T.mode = () => (S.guest ? 'script' : S.mode || '');
  T.connected = () => (T.mode() === 'script' ? !!(S.url && S.key) : T.mode() === 'drive' ? !!(S.drive && S.drive.rootId) : T.mode() === 'local');

  /* ---------------- remembered values (communities, projects, roles) ---------------- */
  T.remembered = (k) => JSON.parse(localStorage.getItem('thp-list-' + k) || '[]');
  T.remember = (k, v) => {
    if (!v) return;
    const list = T.remembered(k).filter((x) => x.toLowerCase() !== v.toLowerCase());
    list.unshift(v);
    localStorage.setItem('thp-list-' + k, JSON.stringify(list.slice(0, 30)));
  };

  /* ---------------- everything saved, as one list (the Saved tab) ---------------- */
  // kind: form | photo | session | withdrawal ; status: pending | error | sent
  T.items = async () => {
    const [forms, pdfs, sessions, photos, pics, wds] = await Promise.all(
      ['forms', 'pdfs', 'sessions', 'photos', 'piccopies', 'withdrawals'].map((s) => DB.all(s)));
    const out = [];
    const formIds = new Set();
    forms.forEach((r) => {
      formIds.add(r.consentId);
      const s = r.summary || {};
      out.push({ kind: 'form', id: r.consentId, name: s.name || '', community: s.community || '', date: s.date || '',
        minor: !!s.minor, status: r.status || 'pending', error: r.error || '', url: r.pdfUrl || '',
        savedAt: r.savedAt || '', sentAt: r.sentAt || '', sessionId: (r.data && r.data.sessionId) || r.sessionId || '' });
    });
    // PDF copies whose upload record was tidied away (v1 kept only 100) still show, as uploaded.
    pdfs.forEach((p) => {
      if (formIds.has(p.consentId)) return;
      out.push({ kind: 'form', id: p.consentId, name: p.name, community: p.community, date: p.date, minor: !!p.minor,
        status: 'sent', error: '', url: '', savedAt: p.createdAt || '', sentAt: '' });
    });
    const photoIds = new Set();
    photos.forEach((r) => {
      photoIds.add(r.photoId);
      const s = r.summary || {};
      out.push({ kind: 'photo', id: r.photoId, name: s.name || '', community: s.community || '', date: s.date || '',
        mode: s.mode, status: r.status || 'pending', error: r.error || '', url: r.folderUrl || '', savedAt: r.savedAt || '', sentAt: r.sentAt || '' });
    });
    pics.forEach((c) => {
      if (photoIds.has(c.photoId)) return;
      out.push({ kind: 'photo', id: c.photoId, name: c.name, community: c.community, date: c.date, mode: c.mode,
        status: 'sent', error: '', url: '', savedAt: c.createdAt || '', sentAt: '' });
    });
    sessions.forEach((r) => {
      const d = r.data || {};
      out.push({ kind: 'session', id: r.sessionId, name: d.sessionName || 'Group session', community: d.community || '',
        date: d.date || '', people: r.people || 0, closed: !!r.closed, status: r.status || 'pending', error: r.error || '',
        url: r.folderUrl || '', savedAt: r.createdAt || '', sentAt: r.sentAt || '' });
    });
    wds.forEach((r) => {
      const s = r.summary || {};
      out.push({ kind: 'withdrawal', id: r.withdrawalId, name: s.name || '', community: s.community || '', date: s.date || '',
        request: s.request, status: r.status || 'pending', error: r.error || '', url: '', savedAt: r.savedAt || '', sentAt: r.sentAt || '' });
    });
    return out.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  };

  /* ---------------- "remove copies after 30 days" (uploaded items only) ---------------- */
  T.autoClean = async () => {
    if (!S.autoClean) return 0;
    const cut = new Date(Date.now() - 30 * 864e5).toISOString();
    let n = 0;
    for (const r of await DB.all('forms')) if (r.status === 'sent' && r.savedAt < cut) { await DB.del('forms', r.consentId); await DB.del('pdfs', r.consentId); n++; }
    for (const p of await DB.all('pdfs')) if (p.createdAt < cut && !(await DB.get('forms', p.consentId))) { await DB.del('pdfs', p.consentId); n++; }
    for (const r of await DB.all('photos')) if (r.status === 'sent' && r.savedAt < cut) { await DB.del('photos', r.photoId); await DB.del('piccopies', r.photoId); n++; }
    for (const c of await DB.all('piccopies')) if (c.createdAt < cut && !(await DB.get('photos', c.photoId))) { await DB.del('piccopies', c.photoId); n++; }
    for (const r of await DB.all('withdrawals')) if (r.status === 'sent' && r.savedAt < cut) { await DB.del('withdrawals', r.withdrawalId); n++; }
    for (const r of await DB.all('sessions')) if (r.status === 'sent' && r.closed && r.createdAt < cut) { await DB.del('sessions', r.sessionId); n++; }
    return n;
  };

  /** What to do about an upload problem, in plain words (same advice as the Android app). */
  T.advice = (err) => {
    const e = String(err || '').toLowerCase();
    if (e.includes('turned off')) return 'THP Ghana turned this invite link off. Ask them for a new link, then open it on this phone.';
    if (e.includes('key is not valid') || e.includes('not valid')) return 'The team key on this phone is wrong. Settings → check the key, then tap Test connection.';
    if (e.includes('sign in') || e.includes('google drive')) return 'Open Settings and tap “Sign in with Google” again, then Upload.';
    if (e.includes('group session')) return 'Its group session must upload first. Open the session in Saved and see what it needs.';
    if (e.includes('missing:') || e.includes('invalid')) return 'Google says something is missing. Check the form, or contact THP Ghana with the ID above.';
    if (e.includes('server error')) return 'Google had a problem. It tries again by itself; if it keeps failing, contact THP Ghana.';
    return 'It tries again by itself. If it keeps failing, contact THP Ghana with the ID above.';
  };
})();
