/* THP Consent web app – "Sign in with Google" mode (no Apps Script needed).
 * Uses Google's own sign-in (Google Identity Services) with the drive.file permission: the app can
 * only see and change the files it creates itself, never anything else in the person's Drive.
 * Files: Drive › "THP Ghana – Consent Forms" › YYYY › MM - Month › Community › PDF / photos
 * Register: a Google Sheet "THP Ghana – Consent register" made by the app, one tab per kind. */
(() => {
  'use strict';
  const T = window.T, S = T.settings;
  const CFG = window.THP_CONFIG || {};
  // dev/test only: a local fake of Google's APIs (set in the browser console, never in the field)
  const DEV = localStorage.getItem('thp-dev-gapi') || '';
  const API = DEV || 'https://www.googleapis.com';
  const SHEETS = DEV ? DEV + '/sheets' : 'https://sheets.googleapis.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const ROOT_NAME = 'THP Ghana – Consent Forms';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const D = (T.Drive = {});
  D.available = () => !!(CFG.GOOGLE_CLIENT_ID || DEV);

  /* ---------------- sign-in ---------------- */
  let token = '', tokenExp = 0, client = null;
  const TOK = 'thp-drive-token';
  try { const t = JSON.parse(sessionStorage.getItem(TOK) || 'null'); if (t && t.exp > Date.now() + 60e3) { token = t.token; tokenExp = t.exp; } } catch (_) {}
  D.hasToken = () => !!token && tokenExp > Date.now() + 60e3;

  function loadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => res(); s.onerror = () => rej(new Error('Could not reach Google sign-in. Check the internet.'));
      document.head.appendChild(s);
    });
  }
  /** Must run from a tap (Google opens a small sign-in window). */
  D.signIn = async (interactive = true) => {
    if (DEV) { token = 'dev-token'; tokenExp = Date.now() + 3600e3; save(); return token; }
    if (!CFG.GOOGLE_CLIENT_ID) throw new Error('Sign in with Google is not set up for this app yet.');
    await loadGis();
    return new Promise((res, rej) => {
      client = google.accounts.oauth2.initTokenClient({
        client_id: CFG.GOOGLE_CLIENT_ID, scope: SCOPE,
        hint: (S.drive && S.drive.email) || undefined,
        callback: (r) => {
          if (r.error) return rej(new Error(r.error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed: ' + r.error));
          token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000; save(); res(token);
        },
        error_callback: (e) => rej(new Error(e && e.type === 'popup_closed' ? 'Google sign-in was closed.' : 'Google sign-in window was blocked. Tap again.')),
      });
      client.requestAccessToken({ prompt: interactive && !(S.drive && S.drive.rootId) ? 'consent' : '' });
    });
  };
  const save = () => { try { sessionStorage.setItem(TOK, JSON.stringify({ token, exp: tokenExp })); } catch (_) {} };
  D.signOut = () => {
    if (token && window.google && google.accounts) try { google.accounts.oauth2.revoke(token, () => {}); } catch (_) {}
    token = ''; tokenExp = 0; sessionStorage.removeItem(TOK);
  };

  /* ---------------- HTTP ---------------- */
  async function api(url, opts = {}) {
    if (!D.hasToken()) throw Object.assign(new Error('Sign in with Google again to upload (Settings).'), { needSignIn: true });
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal, headers: { Authorization: 'Bearer ' + token, ...(opts.headers || {}) } });
      if (res.status === 401) { token = ''; throw Object.assign(new Error('Sign in with Google again to upload (Settings).'), { needSignIn: true }); }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (j.error && (j.error.message || j.error)) || res.statusText;
        const quota = res.status === 403 && /quota|storage/i.test(msg);
        throw Object.assign(new Error(quota ? 'The Google Drive is full.' : 'Google Drive: ' + msg), { fatal: res.status < 500 && res.status !== 429, status: res.status });
      }
      return j;
    } finally { clearTimeout(timer); }
  }
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  /* ---------------- folders ---------------- */
  async function folder(name, parent) {
    const key = (parent || 'root') + '/' + name;
    const cache = S.drive.folders || (S.drive.folders = {});
    if (cache[key]) return cache[key];
    const found = await api(`${API}/drive/v3/files?fields=files(id)&q=${encodeURIComponent(`name='${q(name)}' and mimeType='application/vnd.google-apps.folder' and trashed=false` + (parent ? ` and '${parent}' in parents` : ''))}`);
    const id = found.files && found.files[0] ? found.files[0].id
      : (await api(`${API}/drive/v3/files?fields=id`, json({ name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) }))).id;
    cache[key] = id; T.saveSettings();
    return id;
  }
  const titleCase = (s) => String(s || '').trim().toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase());
  async function placeFolder(dateISO, community) {
    const [y, m] = String(dateISO || T.todayISO()).split('-');
    const mi = Math.max(1, Math.min(12, parseInt(m, 10) || 1));
    const yearId = await folder(y || String(new Date().getFullYear()), S.drive.rootId);
    const monthId = await folder(`${String(mi).padStart(2, '0')} - ${MONTHS[mi - 1]}`, yearId);
    return folder(T.safeName(titleCase(community)) || 'Unknown community', monthId);
  }
  async function upload(blob, name, parent, mime) {
    const boundary = 'thp' + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name, parents: [parent] });
    const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime || blob.type}\r\n\r\n`, blob, `\r\n--${boundary}--`]);
    return api(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  }

  /* ---------------- the register Sheet ---------------- */
  const TABS = {
    Consents: ['Consent ID', 'Date', 'Full name', 'Preferred name', 'Community', 'Age', 'Under 18', 'Gender', 'Represents community',
      'Contact', 'Description', 'Guardian', 'Guardian relationship', 'Project / activity', 'THP representative', 'THP representative role',
      'PDF', 'Photo', 'Group session', 'Device', 'Signed on device at', 'Uploaded at', 'Status', 'Collected by (guest)', 'App version'],
    Sessions: ['Session ID', 'Date', 'Community', 'Project / activity', 'THP representative', 'Group photo', 'Folder', 'Device', 'Started on device at', 'Uploaded at'],
    'Photo consents': ['Photo ID', 'Date', 'Name', 'Community', 'Type', 'Person photo', 'Consent form photo', 'Folder', 'Project / activity', 'THP representative', 'Device', 'Taken on device at', 'Uploaded at'],
    Withdrawals: ['Request ID', 'Consent ID', 'Name', 'Community', 'Request', 'Details', 'Date', 'Received by', 'Signature', 'Device', 'Uploaded at', 'Handled'],
  };
  const STATUS_COL = 'W'; // Consents › Status
  async function ensureSheet() {
    if (S.drive.sheetId) return S.drive.sheetId;
    const ss = await api(`${SHEETS}/v4/spreadsheets?fields=spreadsheetId,spreadsheetUrl`, json({
      properties: { title: 'THP Ghana – Consent register' },
      sheets: Object.entries(TABS).map(([title, head]) => ({
        properties: { title, gridProperties: { frozenRowCount: 1 } },
        data: [{ startRow: 0, startColumn: 0, rowData: [{ values: head.map((h) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true } } })) }] }],
      })),
    }));
    // put the Sheet inside the THP folder so everything is in one place
    try { await api(`${API}/drive/v3/files/${ss.spreadsheetId}?addParents=${S.drive.rootId}&removeParents=root&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch (_) {}
    S.drive.sheetId = ss.spreadsheetId; S.drive.sheetUrl = ss.spreadsheetUrl; T.saveSettings();
    return ss.spreadsheetId;
  }
  const link = (url, label) => (url ? `=HYPERLINK("${url}","${label}")` : '');
  async function appendRow(tab, row) {
    const id = await ensureSheet();
    const clean = row.map((v) => (typeof v === 'string' && /^[=+\-@]/.test(v) && !v.startsWith('=HYPERLINK(') ? "'" + v : v ?? ''));
    await api(`${SHEETS}/v4/spreadsheets/${id}/values/${encodeURIComponent(`'${tab}'!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      json({ values: [clean] }));
  }

  /** First sign-in: make (or find) the folder and the Sheet. */
  D.connect = async () => {
    await D.signIn(true);
    S.drive = S.drive || { folders: {} };
    S.drive.rootId = await folder(ROOT_NAME, null);
    S.drive.rootUrl = `https://drive.google.com/drive/folders/${S.drive.rootId}`;
    await ensureSheet();
    try { const me = await api(`${API}/drive/v3/about?fields=user(emailAddress)`); S.drive.email = me.user.emailAddress; } catch (_) {}
    S.mode = 'drive'; T.saveSettings();
    return S.drive;
  };

  /* If someone deleted or moved the app's folders in Drive, the saved folder IDs no longer work (404).
     Then forget them, make the folders again and try once more. */
  async function fresh(rec, put, fn) {
    try { return await fn(); }
    catch (e) {
      if (e.status !== 404) throw e;
      S.drive.folders = {}; S.drive.sheetId = ''; S.drive.sheetUrl = '';
      S.drive.rootId = await folder(ROOT_NAME, null);
      S.drive.rootUrl = `https://drive.google.com/drive/folders/${S.drive.rootId}`;
      T.saveSettings();
      rec.drive = {}; // everything made before is gone with the folder: start this item again
      delete rec.sessionFolder;
      await put();
      await ensureSheet();
      return fn();
    }
  }

  /* ---------------- uploads (each step remembered, so a retry never makes doubles) ---------------- */
  // rec.drive = { pdf, photo, row, ... } is saved after every step by the caller's put()
  D.sendForm = async (rec, pdfBlob, put) => fresh(rec, put, async () => {
    const r = rec.data, p = (rec.drive = rec.drive || {});
    const base = T.safeName([r.consentDate, r.fullName, r.community].join('_')) + '_' + r.consentId.slice(-5);
    let parent = p.folder;
    if (!parent) {
      parent = r.sessionId && rec.sessionFolder ? rec.sessionFolder : await placeFolder(r.consentDate, r.community);
      p.folder = parent; await put();
    }
    if (!p.pdf) { const f = await upload(pdfBlob, base + '.pdf', parent, 'application/pdf'); p.pdf = f.webViewLink || f.id; await put(); }
    if (r.photo && !p.photo) { const f = await upload(T.dataUrlBlob(r.photo), base + '_photo.jpg', parent, 'image/jpeg'); p.photo = f.webViewLink || f.id; await put(); }
    if (!p.row) {
      await appendRow('Consents', [r.consentId, r.consentDate, r.fullName, r.preferredName, r.community, r.age, r.isMinor ? 'Yes' : 'No', r.gender,
        r.representsCommunity, r.contact, r.description, r.guardianName, r.guardianRelationship, r.project, r.repName, r.repRole || '',
        link(p.pdf, 'PDF'), link(p.photo, 'Photo'), r.sessionName || '', r.device, r.createdAt, new Date().toISOString(), 'Active', r.guestName || '', r.appVersion]);
      p.row = true; await put();
    }
    return { pdfUrl: p.pdf };
  });
  D.sendSession = async (rec, put) => fresh(rec, put, async () => {
    const s = rec.data, p = (rec.drive = rec.drive || {});
    if (!p.folder) {
      const place = await placeFolder(s.date, s.community);
      p.folder = await folder(T.safeName(`Group session – ${s.project} – ${s.date}`), place); await put();
    }
    if (s.groupPhoto && !p.photo) { const f = await upload(T.dataUrlBlob(s.groupPhoto), T.safeName(`Group photo – ${s.sessionName}`) + '.jpg', p.folder, 'image/jpeg'); p.photo = f.webViewLink || f.id; await put(); }
    if (!p.row) {
      const rep = s.repName + (s.repRole ? ` (${s.repRole})` : '');
      await appendRow('Sessions', [s.sessionId, s.date, s.community, s.project, rep, link(p.photo, 'Group photo'),
        link(`https://drive.google.com/drive/folders/${p.folder}`, 'Folder'), s.device, s.createdAt, new Date().toISOString()]);
      p.row = true; await put();
    }
    return { folderUrl: `https://drive.google.com/drive/folders/${p.folder}`, folderId: p.folder };
  });
  D.sendPhoto = async (rec, put) => fresh(rec, put, async () => {
    const ph = rec.data, p = (rec.drive = rec.drive || {});
    if (!p.folder) { p.folder = await placeFolder(ph.date, ph.community); await put(); }
    const nm = T.safeName(ph.name) || ph.photoId;
    if (!p.person) { const f = await upload(T.dataUrlBlob(ph.personPhoto), `${nm} – Person.jpg`, p.folder, 'image/jpeg'); p.person = f.webViewLink || f.id; await put(); }
    if (ph.formPhoto && !p.form) { const f = await upload(T.dataUrlBlob(ph.formPhoto), `${nm} – Consent form.jpg`, p.folder, 'image/jpeg'); p.form = f.webViewLink || f.id; await put(); }
    if (!p.row) {
      const rep = ph.repName + (ph.repRole ? ` (${ph.repRole})` : '');
      await appendRow('Photo consents', [ph.photoId, ph.date, ph.name, ph.community, ph.mode === 'person' ? 'Person only' : 'Person + consent form',
        link(p.person, 'Person'), link(p.form, 'Consent form'), link(`https://drive.google.com/drive/folders/${p.folder}`, 'Folder'),
        ph.project, rep, ph.device, ph.createdAt, new Date().toISOString()]);
      p.row = true; await put();
    }
    return { folderUrl: `https://drive.google.com/drive/folders/${p.folder}` };
  });
  D.sendWithdrawal = async (rec, put) => fresh(rec, put, async () => {
    const w = rec.data, p = (rec.drive = rec.drive || {});
    if (w.signature && !p.sig) {
      const place = await placeFolder(w.date, w.community || 'No community');
      const f = await upload(T.dataUrlBlob(w.signature), `${T.safeName(w.name) || w.withdrawalId} – Withdrawal signature.png`, place, 'image/png');
      p.sig = f.webViewLink || f.id; await put();
    }
    if (!p.row) {
      await appendRow('Withdrawals', [w.withdrawalId, w.consentId || '', w.name, w.community || '', w.request === 'withdraw' ? 'Withdraw' : 'Change',
        w.details || '', w.date, w.receivedBy, link(p.sig, 'Signature'), w.device || '', new Date().toISOString(), 'No']);
      p.row = true; await put();
    }
    if (w.consentId && !p.status) { // mark the consent in the register
      try {
        const id = await ensureSheet();
        const col = await api(`${SHEETS}/v4/spreadsheets/${id}/values/${encodeURIComponent("'Consents'!A:A")}`);
        const i = (col.values || []).findIndex((r) => r[0] === w.consentId);
        if (i > 0) await api(`${SHEETS}/v4/spreadsheets/${id}/values/${encodeURIComponent(`'Consents'!${STATUS_COL}${i + 1}`)}?valueInputOption=RAW`,
          { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: [[w.request === 'withdraw' ? 'Withdrawn' : 'Modified']] }) });
      } catch (_) { /* the request row is what matters; the status is a convenience */ }
      p.status = true; await put();
    }
    return {};
  });
})();
