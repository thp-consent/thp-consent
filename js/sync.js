/* THP Consent web app – uploading. Everything is saved on the phone first; this only sends.
 * Modes: 'script' (THP Apps Script + team key or invite link), 'drive' (Sign in with Google),
 * 'local' (nothing uploads; the person shares PDFs to Drive by hand). Same order as v1:
 * group sessions → forms → photo consents → withdrawal requests. */
(() => {
  'use strict';
  const T = window.T, S = T.settings, DB = T.DB;
  const GRACE_MS = 8000; // "Undo" time after Save: nothing uploads before this

  /* ---------------- Apps Script ---------------- */
  async function post(payload) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      const res = await fetch(S.url, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ key: S.key, ...payload }), signal: ctrl.signal, redirect: 'follow',
      });
      const text = await res.text();
      let j; try { j = JSON.parse(text); } catch { throw new Error('Unexpected reply from Google (check the upload link in Settings).'); }
      if (!j.ok) throw Object.assign(new Error(j.error || 'Upload refused'), { fatal: true });
      return j;
    } finally { clearTimeout(timer); }
  }
  T.post = post;

  T.testConnection = async () => {
    if (!S.url || !S.key) return '✗ Add the upload link and team key first.';
    if (!navigator.onLine) return '✗ No internet right now. You can still collect forms; test again later.';
    try {
      const u = new URL(S.url); u.searchParams.set('key', S.key);
      const j = await (await fetch(u, { redirect: 'follow' })).json();
      return j.ok && j.keyValid ? (j.guest ? `✓ Connected as guest “${j.guest}”. Forms go to THP Ghana's Google Drive.` : '✓ Connected. Forms will be saved to Google Drive.')
        : j.off ? '✗ This invite link has been turned off. Please contact THP Ghana.'
          : j.ok ? '✗ Connected, but the team key is wrong.' : '✗ ' + (j.error || 'Failed');
    } catch (_) { return '✗ Could not reach the upload link. Check the link and the internet.'; }
  };

  /* The app and the uploader both save records. The uploader only ever changes its own fields, on top of
     the latest copy, so neither overwrites the other (e.g. a person added to a session during an upload). */
  const OWN = ['status', 'error', 'tries', 'folderUrl', 'pdfUrl', 'sentAt', 'drive', 'sessionFolder'];
  async function save(store, key, rec, extra = {}) {
    const latest = await DB.get(store, rec[key]);
    if (!latest) throw Object.assign(new Error('removed'), { removed: true }); // deleted / undone meanwhile
    OWN.forEach((k) => { if (k in rec) latest[k] = rec[k]; });
    Object.assign(latest, extra);
    await DB.put(store, latest);
    return latest;
  }
  T._syncSave = save;

  /* ---------------- the loop ---------------- */
  let running = null, again = false, graceTimer = null;
  const listeners = new Set();
  T.onSync = (fn) => listeners.add(fn);
  const emit = (state) => listeners.forEach((fn) => { try { fn(state); } catch (_) {} });
  T.syncState = { busy: false, msg: '', needSignIn: false };
  const setState = (o) => { Object.assign(T.syncState, o); emit(T.syncState); };

  /** Uploads what is waiting. Safe to call often; calls while running are merged. */
  T.sync = (opts = {}) => {
    if (running) { again = true; return running; }
    running = (async () => {
      try { await runOnce(opts); } finally { running = null; }
      if (again) { again = false; return T.sync(); }
    })();
    return running;
  };

  async function runOnce({ interactive = false } = {}) {
    const mode = T.mode();
    if (mode === 'local') return setState({ busy: false, msg: '', needSignIn: false });
    if (!T.connected()) return setState({ busy: false, msg: 'not-set-up', needSignIn: false });
    if (!navigator.onLine) return setState({ busy: false, msg: 'offline' });
    if (mode === 'drive' && !T.Drive.hasToken()) {
      if (!interactive) return setState({ busy: false, msg: 'sign-in', needSignIn: true });
      try { await T.Drive.signIn(false); } catch (e) { return setState({ busy: false, msg: e.message, needSignIn: true }); }
    }
    const now = Date.now();
    const ready = (r) => r.status !== 'sent' && !(r.savedAt && now - Date.parse(r.savedAt) < GRACE_MS);
    let sent = 0, failed = 0, firstFatal = '';
    setState({ busy: true, msg: 'uploading', needSignIn: false });
    const KEY = { sessions: 'sessionId', forms: 'consentId', photos: 'photoId', withdrawals: 'withdrawalId' };
    const fail = async (store, r, e) => {
      if (e.removed) return;
      // no internet / weak signal / Google busy: not a problem, it just waits and tries again later
      const net = !e.fatal && !e.needSignIn;
      r.status = net ? 'pending' : 'error'; r.error = net ? '' : (e.name === 'AbortError' ? 'Timed out' : e.message); r.tries = (r.tries || 0) + 1;
      try { await save(store, KEY[store], r); } catch (_) { return; }
      failed++;
      if (e.needSignIn) { setState({ needSignIn: true }); throw Object.assign(new Error('sign-in'), { stop: true, needSignIn: true }); }
      if (!e.fatal) throw Object.assign(new Error('network'), { stop: true });
      if (!firstFatal) firstFatal = r.error;
    };
    try {
      // 1) group sessions
      const sessions = await DB.all('sessions');
      for (const s of sessions.filter((x) => x.status !== 'sent')) {
        try {
          let j;
          if (mode === 'drive') j = await T.Drive.sendSession(s, () => save('sessions', 'sessionId', s));
          else { const { repSignatureData, ...data } = s.data; j = await post({ type: 'session', session: data }); }
          s.status = 'sent'; s.folderUrl = j.folderUrl || ''; s.error = ''; s.sentAt = new Date().toISOString();
          const latest = await save('sessions', 'sessionId', s);
          if (latest.closed && latest.data.groupPhoto) { delete latest.data.groupPhoto; await DB.put('sessions', latest); }
        } catch (e) { await fail('sessions', s, e); }
      }
      const sentSessions = new Map((await DB.all('sessions')).filter((x) => x.status === 'sent').map((x) => [x.sessionId, x]));
      // 2) forms (a form in a group session waits for its session)
      const forms = (await DB.all('forms')).filter((r) => ready(r) && r.data && (!r.data.sessionId || sentSessions.has(r.data.sessionId)))
        .sort((a, b) => a.savedAt.localeCompare(b.savedAt));
      for (const r of forms) {
        try {
          let j;
          if (mode === 'drive') {
            const pdf = await T.pdfFor(r);
            const ses = r.data.sessionId ? sentSessions.get(r.data.sessionId) : null;
            if (ses && ses.drive) r.sessionFolder = ses.drive.folder;
            j = await T.Drive.sendForm(r, pdf, () => save('forms', 'consentId', r));
          } else j = await post({ record: r.data });
          r.status = 'sent'; r.pdfUrl = j.pdfUrl || ''; r.sentAt = new Date().toISOString(); r.error = '';
          const latest = await save('forms', 'consentId', r);
          delete latest.data; await DB.put('forms', latest); // the PDF copy on this phone stays
          sent++;
        } catch (e) { await fail('forms', r, e); }
        emit(T.syncState);
      }
      // 3) photo consents
      const pics = (await DB.all('photos')).filter(ready).sort((a, b) => a.savedAt.localeCompare(b.savedAt));
      for (const r of pics) {
        try {
          const j = mode === 'drive' ? await T.Drive.sendPhoto(r, () => save('photos', 'photoId', r)) : await post({ type: 'photo', photo: r.data });
          r.status = 'sent'; r.folderUrl = j.folderUrl || ''; r.sentAt = new Date().toISOString(); r.error = '';
          const latest = await save('photos', 'photoId', r);
          latest.data = undefined; await DB.put('photos', latest); // the copies stay in "piccopies"
          sent++;
        } catch (e) { await fail('photos', r, e); }
        emit(T.syncState);
      }
      // 4) withdrawal / change requests (no Undo wait: staff already confirmed)
      const wds = (await DB.all('withdrawals')).filter((r) => r.status !== 'sent');
      for (const r of wds) {
        try {
          if (mode === 'drive') await T.Drive.sendWithdrawal(r, () => save('withdrawals', 'withdrawalId', r));
          else await post({ type: 'withdrawal', withdrawal: r.data });
          r.status = 'sent'; r.sentAt = new Date().toISOString(); r.error = '';
          await save('withdrawals', 'withdrawalId', r); sent++;
        } catch (e) { await fail('withdrawals', r, e); }
      }
      setState({ busy: false, msg: firstFatal ? 'problem' : failed ? 'retry' : sent ? 'done' : 'idle', sent, failed });
    } catch (e) {
      if (!e.stop) { console.error(e); setState({ busy: false, msg: 'retry' }); }
      else setState({ busy: false, msg: e.needSignIn ? 'sign-in' : 'unreachable' });
    }
    // anything still inside its Undo time: come back when that ends
    const waiting = [...await DB.all('forms'), ...await DB.all('photos')].filter((r) => r.status !== 'sent' && r.savedAt && Date.now() - Date.parse(r.savedAt) < GRACE_MS);
    if (waiting.length) {
      clearTimeout(graceTimer);
      const next = Math.min(...waiting.map((r) => Date.parse(r.savedAt) + GRACE_MS)) - Date.now() + 300;
      graceTimer = setTimeout(() => T.sync(), Math.max(300, next));
    }
  }

  window.addEventListener('online', () => T.sync());
  setInterval(() => navigator.onLine && T.sync(), 3 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine) T.sync(); });
})();
