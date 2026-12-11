/* THP Ghana – consent web app v2 (screens). Works fully offline: every form, photo and request is
 * saved on the phone first (IndexedDB) with a PDF copy made on the phone, and uploads by itself
 * when there is internet (js/sync.js). Same flow as the Android app 1.2. */
(() => {
  'use strict';
  const T = window.T, S = T.settings, DB = T.DB;
  const { $, $$, esc } = T;
  const form = $('#consentForm');

  /* ======================= basics ======================= */
  const fillIcons = (root = document) => $$('[data-icon]', root).forEach((el) => { if (!el.firstChild) el.innerHTML = T.icon(el.dataset.icon); });
  fillIcons();
  $('#btnBack').innerHTML = T.icon('back');
  const applyLarge = () => document.documentElement.classList.toggle('large', !!S.largeText);
  applyLarge();
  /** Appearance: 'system' follows the phone, 'light' / 'dark' are fixed. */
  const applyTheme = () => {
    const t = ['light', 'dark'].includes(S.theme) ? S.theme : 'system', root = document.documentElement;
    root.classList.toggle('light', t === 'light'); root.classList.toggle('dark', t === 'dark');
    // browser bar colour follows the choice when it is fixed
    const l = $('#tcLight'), d = $('#tcDark');
    if (l && d) { l.content = t === 'dark' ? '#121427' : '#32347C'; d.content = t === 'light' ? '#32347C' : '#121427'; }
    $$('#setTheme button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === t)));
  };
  applyTheme();
  $('#setTheme').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    S.theme = b.dataset.v; T.saveSettings(); applyTheme(); T.haptic();
  });
  const fillList = (id, k, extra = []) => {
    const vals = [...T.remembered(k), ...extra.filter((e) => !T.remembered(k).some((v) => v.toLowerCase() === e.toLowerCase()))];
    $(id).innerHTML = vals.map((v) => `<option value="${esc(v)}">`).join('');
  };
  const ROLES = ['Programme Officer', 'Field Officer', 'Communications Officer', 'M&E Officer', 'Project Coordinator', 'Animator', 'Volunteer', 'Intern'];
  const fillLists = () => { fillList('#communityList', 'community'); fillList('#projectList', 'project'); fillList('#roleList', 'role', ROLES); };
  fillLists();
  const val = (n) => (form.elements[n]?.value || '').trim().replace(/\s+/g, ' ');
  const nowISO = () => new Date().toISOString();

  /* ======================= navigation ======================= */
  // Root screens are the three tabs. Everything else is a "flow" screen with a back arrow.
  const TITLES = { collect: 'THP Consent', saved: 'Saved', settings: 'Settings', detail: '', voices: 'Read-aloud languages',
    session: 'New group session', photo: 'Photo consent', withdraw: 'Withdraw or change', done: '' };
  let current = 'collect', tab = 'collect', backTo = null;
  function show(id, opts = {}) {
    $$('main > .screen, form > .screen').forEach((s) => (s.hidden = true));
    const isForm = id === 'form';
    document.body.classList.toggle('in-form', isForm);
    const root = ['collect', 'saved', 'settings'].includes(id);
    document.body.classList.toggle('in-flow', !root && !isForm);
    if (!isForm) $('#scr-' + id).hidden = false;
    $('#stepnav').hidden = !isForm;
    $('#progress').hidden = !isForm;
    $('#sessionBar').hidden = true;
    current = id;
    if (root) { tab = id; $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === id)); }
    backTo = root ? null : opts.back || tab;
    $('#btnBack').hidden = root;
    $('#appbarLogo').hidden = !root;
    setTitle(opts.title ?? TITLES[id] ?? '', opts.sub || '');
    window.scrollTo(0, 0);
    if (!root) armTrap();
  }
  const setTitle = (t, sub = '') => { $('#appTitle').textContent = t; $('#appSub').textContent = sub; };
  const goTab = (t) => { show(t); if (t === 'collect') refreshCollect(); if (t === 'saved') renderSaved(); if (t === 'settings') openSettings(); };
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) goTab(b.dataset.tab); });

  async function goBack() {
    if (T._dlg) { T._dlg(); return; }
    if (!$('#sheet').hidden) { closeSheet(); return; }
    if (!$('#sigFull').hidden) { T.closeFullSig(false); return; }
    if (current === 'form') { stepBack(); return; }
    if (current === 'done') { finishDone(); goTab('collect'); return; }
    if (current === 'voices') T.Voices.stop();
    if (backTo === 'detail' && lastDetail) { openDetail(lastDetail.kind, lastDetail.id); return; }
    goTab(backTo || 'collect');
  }
  $('#btnBack').addEventListener('click', goBack);
  // Android back button: keep one history entry while away from a tab root.
  let trapArmed = false;
  const armTrap = () => { if (!trapArmed) { history.pushState({ trap: 1 }, ''); trapArmed = true; } };
  T.pushBack = armTrap;
  window.addEventListener('popstate', () => {
    trapArmed = false;
    const root = ['collect', 'saved', 'settings'].includes(current) && $('#sheet').hidden && $('#sigFull').hidden && !T._dlg;
    if (root) { if (current !== 'collect') { goTab('collect'); armTrap(); } return; }
    goBack();
    if (!(['collect', 'saved', 'settings'].includes(current))) armTrap(); else armTrap();
  });

  /* ======================= bottom sheet ======================= */
  function openSheet(html, onClick) {
    const s = $('#sheet');
    s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    fillIcons(s);
    s.hidden = false;
    s.onclick = (e) => { if (e.target === s) closeSheet(); else onClick && onClick(e); };
    armTrap();
  }
  const closeSheet = () => { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; };

  /* ======================= network pill ======================= */
  function updateNet() {
    const on = navigator.onLine, n = $('#netPill');
    n.className = 'net' + (on ? '' : ' off');
    n.textContent = on ? 'Online' : 'Offline';
  }
  window.addEventListener('online', updateNet);
  window.addEventListener('offline', () => { updateNet(); refreshCollect(); });

  /* ======================= date fields ======================= */
  function DateField(el, label) {
    el.innerHTML = `<span class="label">${esc(label)}</span>
      <div class="seg" role="radiogroup"><button type="button" data-d="today" role="radio">Today</button><button type="button" data-d="pick" role="radio">Another day</button></div>
      <input type="date" hidden><small class="date-show"></small>`;
    const inp = $('input', el), showEl = $('.date-show', el);
    const paint = () => {
      $$('.seg button', el).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.d === el.dataset.mode)));
      inp.hidden = el.dataset.mode !== 'pick';
      showEl.textContent = inp.value ? T.pretty(inp.value) : 'Pick the day in the box above';
    };
    const api = {
      el, get: () => inp.value,
      today() { el.dataset.mode = 'today'; inp.max = T.todayISO(); inp.value = T.todayISO(); paint(); },
      set(v) { inp.max = T.todayISO(); if (!v || v === T.todayISO()) return api.today(); el.dataset.mode = 'pick'; inp.value = v; paint(); },
      check() {
        if (!inp.value) return T.fail(el, 'Choose the date');
        if (inp.value > T.todayISO()) return T.fail(el, "The date can't be in the future");
        return true;
      },
      onChange: null,
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('.seg button'); if (!b) return;
      T.clearErr(el);
      if (b.dataset.d === 'today') { api.today(); api.onChange && api.onChange(); return; }
      el.dataset.mode = 'pick'; inp.max = T.todayISO(); paint();
      try { inp.showPicker(); } catch (_) { inp.focus(); }
    });
    inp.addEventListener('change', () => { paint(); T.clearErr(el); api.onChange && api.onChange(); });
    api.today();
    return api;
  }
  const formDate = DateField($('#formDateField'), 'Date of consent');
  const sesDate = DateField($('#sesDateField'), 'Date');
  const pcDate = DateField($('#pcDateField'), 'Date');

  /* ======================= signature pads ======================= */
  const pads = {};
  $$('[data-sig]', form).forEach((el) => { pads[el.dataset.sig] = new T.SigPad(el, { onChange: () => saveDraftSoon() }); T.pads.push(pads[el.dataset.sig]); });
  const setPad = new T.SigPad($('#setRepSig'), { title: 'My signature', onChange: () => { S.repSig = setPad.isEmpty() ? null : setPad.getData(); T.saveSettings(); } });
  const sesPad = new T.SigPad($('#sesRepSig'), { title: 'THP representative signature' });
  const wdPad = new T.SigPad($('#wdSig'), { title: "Person's signature" });
  T.pads.push(setPad, sesPad, wdPad);
  const resizeVisiblePads = () => requestAnimationFrame(() => T.pads.forEach((p) => p.host.offsetParent && p.resize()));

  /* ======================= chips ======================= */
  const chips = {};
  function selectChip(name, v) {
    const group = $(`.chips[data-name="${name}"]`); if (!group) return;
    $$('button', group).forEach((x) => { const on = x.dataset.v === v; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    if (v) chips[name] = v; else delete chips[name];
    const other = form.elements[name + 'Other'];
    if (other) other.hidden = v !== '__other';
    if (name === 'usePreferredName') $('#prefNameWrap').hidden = v !== 'Yes';
  }
  $$('.chips[data-name]', form).forEach((group) => group.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const name = group.dataset.name;
    selectChip(name, chips[name] === b.dataset.v && name === 'gender' ? '' : b.dataset.v); // gender can be un-chosen (optional)
    if (b.dataset.v === '__other') form.elements[name + 'Other']?.focus();
    T.clearErr(group); T.haptic(10); saveDraftSoon();
  }));
  const chipValue = (name) => (chips[name] === '__other' ? val(name + 'Other') || 'Other' : chips[name] || '');

  /* ======================= photo on the form ======================= */
  let photoData = '';
  const setPhoto = (d) => { photoData = d || ''; $('#photoPreview').hidden = !photoData; $('#photoPreview img').src = photoData; };
  $$('[data-photo]').forEach((inp) => inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
    try { setPhoto(await T.shrinkImage(f)); saveDraftSoon(); } catch (_) { T.toast('Could not read that picture.'); }
  }));
  $('#btnRemovePhoto').addEventListener('click', () => { setPhoto(''); saveDraftSoon(); });

  /* ======================= the form: steps ======================= */
  let session = null;      // the running group session (IndexedDB record)
  let inSession = false;   // is this form part of it?
  let forceRep = false;    // "Change" tapped on the representative details
  let fromReview = false;  // came to this step from the review page
  let stepIdx = 0;
  const steps = $$('.step', form);
  const age = () => { const a = parseInt(val('age'), 10); return Number.isFinite(a) ? a : null; };
  const isMinor = () => age() !== null && age() < 18;
  const skipRep = () => inSession || (!forceRep && T.repReady());
  // group sessions skip the review page: the check card on the signature step does that job, faster
  const activeSteps = () => steps.filter((s) => (s.dataset.if !== 'minor' || isMinor()) && !(s.dataset.step === 'rep' && skipRep()) && !(s.dataset.step === 'review' && inSession));
  const STEP_TITLES = { consent: 'Consent', about: 'About the person', role: 'Questions', guardian: 'Parent or guardian', sign: 'Signature', rep: 'THP representative', review: 'Check and save' };

  function renderStep() {
    const list = activeSteps();
    stepIdx = Math.max(0, Math.min(stepIdx, list.length - 1));
    show('form', { title: inSession && session ? `Person ${(session.people || 0) + 1}` : 'New consent form', sub: `Step ${stepIdx + 1} of ${list.length} · ${STEP_TITLES[list[stepIdx].dataset.step]}`, back: 'collect' });
    const cur = list[stepIdx];
    cur.hidden = false;
    $('#progressBar').innerHTML = list.map((_, i) => `<span class="${i <= stepIdx ? 'on' : ''}"></span>`).join('');
    $('#sessionBar').hidden = !inSession;
    if (inSession && session) $('#sbText').textContent = `${session.data.sessionName} · person ${(session.people || 0) + 1}`;
    const last = stepIdx === list.length - 1;
    $('#btnStepNext').disabled = false;
    $('#btnStepNext').innerHTML = last ? `${T.icon('check')} Save` : 'Next';
    $('#btnStepBack').textContent = stepIdx === 0 ? 'Cancel' : 'Back';
    $('#btnToReview').hidden = !(fromReview && !last);
    $('#btnStepBack').hidden = fromReview && !last;
    onEnterStep(cur.dataset.step);
    resizeVisiblePads();
    saveDraft();
  }
  function onEnterStep(name) {
    if (name !== 'consent') T.Voices.stop();
    if (name === 'consent') renderLangChips();
    if (name === 'sign') {
      const minor = isMinor();
      $('#partSigLabel').textContent = minor ? "Child's signature or mark (optional)" : 'Participant signature or mark';
      $('#partSigField').classList.toggle('req', !minor);
      $('#photoLabel').innerHTML = inSession ? 'Photo of this person <small>(optional — the group photo is already taken)</small>' : 'Photo of the person <small>(optional)</small>';
      $('#formDateField').hidden = inSession;
      if (!inSession) formDate.set(val('consentDate') || formDate.get());
      const card = $('#sessionCheck');
      card.hidden = !inSession;
      if (inSession) {
        const pref = chips.usePreferredName === 'Yes' && val('preferredName') ? ` (“${esc(val('preferredName'))}”)` : '';
        card.innerHTML = `<b>${esc(val('fullName'))}</b>${pref}<br>${esc(val('age'))} years${isMinor() ? ' · guardian ' + esc(val('guardianName')) : ''} · ${esc(T.pretty(session.data.date))}<br><small>Check the name with the person. Tapping Save saves this form.</small>`;
      }
    }
    if (name === 'rep') {
      if (!val('repRole')) form.elements.repRole.value = S.repRole || '';
      if (pads.repSignature.isEmpty() && T.hasSig(S.repSig)) pads.repSignature.setData(S.repSig);
    }
    if (name === 'review') buildReview();
  }

  function validate(name, scope) {
    T.clearErrors(scope);
    let ok = true;
    const need = (n, msg = 'This is needed') => { if (!val(n)) ok = T.fail(form.elements[n], msg) && ok; };
    const needChip = (n, msg = 'Choose one') => {
      if (!chips[n]) ok = T.fail($(`.chips[data-name="${n}"]`), msg) && ok;
      else if (chips[n] === '__other' && !val(n + 'Other')) ok = T.fail(form.elements[n + 'Other'], 'Describe the relationship') && ok;
    };
    const needSig = (n, msg = 'A signature or mark is needed') => { if (pads[n].isEmpty()) ok = T.fail(pads[n].host, msg) && ok; };
    if (name === 'consent' && !['c1', 'c2', 'c3', 'c4'].every((c) => form.elements[c].checked)) ok = T.fail($('[data-group="consents"]'), 'All four statements must be ticked to give consent.');
    if (name === 'about') {
      need('fullName', 'Enter the full name'); need('community', 'Enter the community');
      const a = age(); if (a === null || a < 0 || a > 120) ok = T.fail(form.elements.age, 'Enter the age in years') && ok;
    }
    if (name === 'role') { needChip('representsCommunity'); needChip('usePreferredName'); if (chips.usePreferredName === 'Yes') need('preferredName', 'Enter the name to use'); }
    if (name === 'guardian') { need('guardianName', "Enter the parent's or guardian's name"); needChip('guardianRelationship'); needSig('guardianSignature'); }
    if (name === 'sign') { if (!isMinor()) needSig('participantSignature'); if (!inSession && !formDate.check()) ok = false; }
    if (name === 'rep') { need('project', 'Enter the project or activity'); need('repName', 'Enter your name'); need('repRole', 'Enter your role'); needSig('repSignature'); }
    if (!ok) { $('.invalid', scope)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); T.haptic(60); }
    return ok;
  }

  $('#btnStepNext').addEventListener('click', async () => {
    const list = activeSteps(), cur = list[stepIdx];
    if (!validate(cur.dataset.step, cur)) return;
    if (stepIdx === list.length - 1) return saveForm();
    if (fromReview) { // after a change from the review page, go straight back to it
      const ri = list.findIndex((s) => s.dataset.step === 'review');
      const needsMore = list.slice(stepIdx + 1, ri).some((s) => !validateQuiet(s));
      if (!needsMore) { stepIdx = ri; fromReview = false; renderStep(); return; }
    }
    stepIdx++; renderStep();
  });
  const validateQuiet = (s) => { const ok = validate(s.dataset.step, s); T.clearErrors(s); return ok; };
  $('#btnToReview').addEventListener('click', () => {
    const list = activeSteps(), cur = list[stepIdx];
    if (!validate(cur.dataset.step, cur)) return;
    const firstBad = list.findIndex((s) => s.dataset.step !== 'review' && !validateQuiet(s));
    const ri = list.findIndex((s) => s.dataset.step === 'review');
    stepIdx = firstBad >= 0 && firstBad < ri ? firstBad : ri;
    if (stepIdx === ri) fromReview = false;
    renderStep();
  });
  function stepBack() { if (stepIdx > 0) { stepIdx--; renderStep(); } else leaveForm(); }
  $('#btnStepBack').addEventListener('click', stepBack);
  async function leaveForm() {
    const touched = val('fullName') || ['c1', 'c2', 'c3', 'c4'].some((c) => form.elements[c].checked);
    if (touched && !(await T.ask({ title: 'Leave this form?', text: 'What you entered for this person will be lost.', confirm: 'Leave', danger: true }))) return;
    T.Voices.stop(); clearDraft(); goTab('collect');
  }

  form.addEventListener('input', (e) => { T.clearErr(e.target); saveDraftSoon(); });
  form.addEventListener('change', (e) => {
    if (/^c[1-4]$/.test(e.target.name)) { T.clearErr($('[data-group="consents"]')); T.haptic(10); }
    saveDraftSoon();
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  $('#btnAgreeAll').addEventListener('click', () => { ['c1', 'c2', 'c3', 'c4'].forEach((c) => (form.elements[c].checked = true)); T.clearErr($('[data-group="consents"]')); saveDraftSoon(); });

  /* ---------------- read aloud ---------------- */
  let reading = null;
  async function renderLangChips() {
    const langs = (await T.Voices.list()).filter((l) => l.count > 0);
    const all = [{ code: 'en', name: 'English' }, ...langs];
    $('#langChips').innerHTML = all.map((l) => `<button type="button" data-code="${esc(l.code)}" class="${reading === l.code ? 'on' : ''}">${T.icon(reading === l.code ? 'stop' : 'vol')}${esc(l.name)}</button>`).join('');
  }
  const readTexts = () => [0, 1, 2, 3, 4].map((i) => $(`[data-read="${i}"]`).textContent.trim());
  $('#langChips').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-code]'); if (!b) return;
    const code = b.dataset.code;
    if (reading === code) { T.Voices.stop(); reading = null; renderLangChips(); clearReadMarks(); return; }
    reading = code; renderLangChips();
    const myRun = Symbol(); readRun = myRun;
    await T.Voices.read(code, readTexts(), (i) => {
      clearReadMarks();
      const el = i >= 0 && $(`[data-read="${i}"]`);
      if (el) { el.classList.add('reading'); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    });
    if (readRun === myRun) { reading = null; renderLangChips(); $('#btnAgreeAll').hidden = false; }
  });
  let readRun = null;
  const clearReadMarks = () => $$('.reading').forEach((x) => x.classList.remove('reading'));

  /* ---------------- start / reset ---------------- */
  function resetForm(keep = {}) {
    form.reset();
    Object.keys(chips).forEach((k) => delete chips[k]);
    $$('.chips button', form).forEach((b) => { b.classList.remove('on'); b.removeAttribute('aria-pressed'); });
    $$('input[name$="Other"]', form).forEach((i) => (i.hidden = true));
    $('#prefNameWrap').hidden = true;
    Object.values(pads).forEach((p) => { p.strokes = []; p.box = null; p.fitInk = false; p.redraw(); p.host.classList.remove('signed'); });
    setPhoto('');
    T.clearErrors(form);
    form.elements.community.value = keep.community || '';
    form.elements.project.value = keep.project || S.project || '';
    form.elements.repName.value = keep.repName || S.rep || (S.guest ? S.guestName : '') || '';
    form.elements.repRole.value = keep.repRole || S.repRole || '';
    formDate.today();
    $('#btnAgreeAll').hidden = true;
    clearReadMarks(); reading = null;
    fillLists();
  }
  function startForm(keep = {}, opts = {}) {
    inSession = !!(opts.session && session);
    forceRep = false; fromReview = false;
    if (inSession) keep = { ...keep, community: session.data.community };
    resetForm(keep);
    stepIdx = 0;
    renderStep();
  }

  /* ---------------- draft autosave (survives closing the app) ---------------- */
  const DRAFT_KEY = 'thp-draft';
  let draftTimer;
  function saveDraftSoon() { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 250); }
  function snapshot() {
    const fields = {};
    Array.from(form.elements).forEach((el) => { if (el.name && el.type !== 'file' && el.type !== 'button') fields[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    fields.consentDate = formDate.get();
    return { v: 4, stepIdx, fields, chips: { ...chips }, photo: photoData, savedAt: Date.now(), inSession, sessionId: inSession && session ? session.sessionId : '', forceRep,
      pads: Object.fromEntries(Object.entries(pads).map(([k, p]) => [k, p.getData()])) };
  }
  function saveDraft() {
    clearTimeout(draftTimer);
    if (current !== 'form') return;
    const d = snapshot();
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); }
    catch (_) { d.photo = ''; try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (__) {} }
  }
  function clearDraft() { clearTimeout(draftTimer); localStorage.removeItem(DRAFT_KEY); }
  function loadDraft() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (_) { return null; } }
  async function restoreDraft(d, opts = {}) {
    inSession = false; forceRep = !!d.forceRep; fromReview = false;
    if (d.inSession && d.sessionId) { const s = await DB.get('sessions', d.sessionId); if (s && !s.closed) { session = s; inSession = true; } }
    resetForm();
    Object.entries(d.fields || {}).forEach(([k, v]) => { const el = form.elements[k]; if (!el || !el.name) return; if (el.type === 'checkbox') el.checked = !!v; else el.value = v; });
    if (d.fields && d.fields.consentDate) formDate.set(d.fields.consentDate);
    Object.entries(d.chips || {}).forEach(([k, v]) => { if (!(k === 'gender' && v !== 'Male' && v !== 'Female')) selectChip(k, v); });
    stepIdx = opts.toReview ? 99 : d.stepIdx || 0;
    renderStep(); // lays the pads out before the signatures are drawn into them
    Object.entries(d.pads || {}).forEach(([k, v]) => pads[k] && v && v.strokes && v.strokes.length && pads[k].setData(v));
    setPhoto(d.photo || '');
    renderStep(); // again, now that signatures and photo are back (the review page shows them)
    if (!opts.quiet) T.toast('Continuing the unfinished form');
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveDraft(); });
  window.addEventListener('pagehide', saveDraft);

  /* ---------------- collect, review, save ---------------- */
  function repDetails() {
    const consentDate = inSession ? session.data.date || T.todayISO() : formDate.get() || T.todayISO();
    if (inSession) return { project: session.data.project, repName: session.data.repName, repRole: session.data.repRole || '', repSignature: session.data.repSignature, consentDate, consentTime: '' };
    if (skipRep()) return { project: S.project, repName: S.rep, repRole: S.repRole, repSignature: T.sigURL(S.repSig), consentDate, consentTime: '' };
    return { project: val('project'), repName: val('repName'), repRole: val('repRole'), repSignature: pads.repSignature.toDataURL(), consentDate, consentTime: '' };
  }
  function collect() {
    const minor = isMinor();
    return {
      consentId: T.newId('THP'), appVersion: T.APP_VERSION, device: S.device || '', createdAt: nowISO(), timezoneOffsetMin: new Date().getTimezoneOffset(),
      consents: { notAffected: form.elements.c1.checked, noPayment: form.elements.c2.checked, storageAndUse: form.elements.c3.checked, canWithdraw: form.elements.c4.checked },
      fullName: val('fullName'), community: val('community'), age: age(), isMinor: minor, gender: chips.gender || '',
      description: val('description'), contact: val('contact'),
      representsCommunity: chips.representsCommunity || '', usePreferredName: chips.usePreferredName || '',
      preferredName: chips.usePreferredName === 'Yes' ? val('preferredName') : '',
      guardianName: minor ? val('guardianName') : '', guardianRelationship: minor ? chipValue('guardianRelationship') : '',
      guardianSignature: minor ? pads.guardianSignature.toDataURL() : '',
      participantSignature: pads.participantSignature.toDataURL(), photo: photoData,
      ...repDetails(),
      sessionId: inSession ? session.sessionId : '', sessionName: inSession ? session.data.sessionName : '',
      guestName: S.guest ? S.guestName : '',
    };
  }
  function buildReview() {
    const d = collect();
    const img = (src) => (src ? { html: `<img src="${src}" alt="">` } : '—');
    const rows = [
      ['consent', 'Consent statements', 'All 4 agreed ✓'],
      ['about', 'Full name', d.fullName], ['role', 'Preferred name', d.preferredName || '—'], ['about', 'Community', d.community],
      ['role', 'Represents community', d.representsCommunity], ['about', 'Age', d.age + (d.isMinor ? ' (under 18)' : '')],
      ['about', 'Gender', d.gender || '—'], ['about', 'Description', d.description || '—'], ['about', 'Contact', d.contact || '—'],
    ];
    if (d.isMinor) { rows.push(['guardian', 'Parent / guardian', `${d.guardianName} (${d.guardianRelationship})`]); rows.push(['guardian', 'Guardian signature', img(d.guardianSignature)]); }
    rows.push(['sign', d.isMinor ? "Child's signature" : 'Signature', img(d.participantSignature)]);
    rows.push(['sign', 'Photo', img(d.photo)]);
    rows.push(['sign', 'Date', T.pretty(d.consentDate) + (inSession ? ' (session)' : '')]);
    const repStep = inSession ? '' : 'rep';
    rows.push([repStep, 'Project / activity', d.project]);
    rows.push([repStep, 'THP representative', d.repName]);
    rows.push([repStep, 'Role', d.repRole || '—']);
    rows.push([repStep, 'Rep. signature', img(d.repSignature)]);
    $('#reviewList').innerHTML = rows.map(([step, k, v]) =>
      `<div class="kv ${step ? '' : 'static'}" ${step ? `data-go="${step}" role="button" tabindex="0"` : ''}><span class="k">${esc(k)}</span><span class="v">${typeof v === 'object' ? v.html : esc(v)}</span></div>`).join('');
  }
  $('#reviewList').addEventListener('click', (e) => {
    const row = e.target.closest('[data-go]'); if (!row) return;
    if (row.dataset.go === 'rep') forceRep = true;
    const i = activeSteps().findIndex((s) => s.dataset.step === row.dataset.go);
    if (i >= 0) { fromReview = true; stepIdx = i; renderStep(); }
  });

  let lastSaved = null; // { data, keep, wasSession, pdf:{blob,fileName}, draft }
  let undoTimer = null;
  async function saveForm() {
    const btn = $('#btnStepNext');
    btn.disabled = true;
    const data = collect();
    // the same person saved twice by mistake?
    const dup = (await DB.all('forms')).find((r) => r.summary && T.norm(r.summary.name) === T.norm(data.fullName) && T.norm(r.summary.community) === T.norm(data.community) && r.summary.date === data.consentDate);
    if (dup && !(await T.ask({ title: 'Already saved?', text: `${data.fullName} from ${data.community} was already saved for this date (${dup.consentId}).\n\nSave this form as well?`, confirm: 'Save again', cancel: 'Go back' }))) { btn.disabled = false; return; }
    btn.innerHTML = 'Saving…';
    const draft = snapshot();
    const rec = { consentId: data.consentId, status: 'pending', savedAt: data.createdAt,
      summary: { name: data.fullName, community: data.community, date: data.consentDate, minor: data.isMinor }, data };
    try { await DB.put('forms', rec); }
    catch (e) { await T.tell('Could not save on this phone', (e && e.message) || 'The phone storage may be full.'); renderStep(); return; }
    let pdf = null;
    try {
      const blob = await window.ConsentPDF.build(inSession ? { ...data, groupPhoto: session.data.groupPhoto } : data);
      const fileName = window.ConsentPDF.fileName(data);
      const meta = { consentId: data.consentId, fileName, name: data.fullName, community: data.community, date: data.consentDate, minor: data.isMinor, createdAt: data.createdAt, size: blob.size };
      try { await DB.put('pdfs', { ...meta, blob }); } catch (_) { await DB.put('pdfs', { ...meta, bytes: await blob.arrayBuffer() }); }
      pdf = { blob, fileName };
    } catch (e) { console.error('PDF failed', e); T.toast('Saved. The PDF copy could not be made on this phone.', 4000); }
    T.remember('community', data.community); T.remember('project', data.project); if (data.repRole) T.remember('role', data.repRole);
    if (!inSession && !skipRep()) { // remember the representative, so the step is skipped next time
      S.rep = data.repName; S.repRole = data.repRole; S.project = data.project; S.repSig = pads.repSignature.getData(); T.saveSettings();
    }
    const wasSession = inSession;
    if (inSession) {
      const cur = (await DB.get('sessions', session.sessionId)) || session;
      await saveSession({ people: (cur.people || 0) + 1, minors: (cur.minors || 0) + (data.isMinor ? 1 : 0), names: [...(cur.names || []), data.fullName] });
    }
    clearDraft();
    lastSaved = { data, wasSession, pdf, draft, keep: { community: data.community, project: data.project, repName: data.repName, repRole: data.repRole } };
    showDone();
    if (pdf && S.autoDownload) T.download(pdf.blob, pdf.fileName);
    T.sync();
  }

  function showDone() {
    const { data, wasSession, pdf } = lastSaved;
    show('done', { title: '', back: 'collect' });
    $('#doneTitle').textContent = wasSession ? `Saved · ${session ? session.people : ''} in this session` : 'Consent saved';
    $('#doneId').textContent = data.consentId;
    $('#doneMsg').textContent = doneMsg();
    $('#btnDoneNext').textContent = wasSession && session ? `Next person (${session.people + 1})` : 'Next person · same community';
    $('#btnDoneNew').hidden = wasSession;
    $('#btnDoneEnd').hidden = !wasSession;
    $('#btnDoneOpen').disabled = $('#btnDoneShare').disabled = !pdf;
    $('#btnDoneDrive').hidden = T.mode() !== 'local' || !pdf;
    T.haptic(30);
    // Undo: nothing uploads during these 8 seconds
    const bar = $('#undoBar');
    $('#undoText').textContent = `Saved · ${data.fullName}`;
    bar.hidden = false;
    const t = $('#undoTimer'); t.classList.remove('run'); void t.offsetWidth; t.classList.add('run');
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => { bar.hidden = true; }, 8000);
  }
  function doneMsg() {
    const m = T.mode();
    if (m === 'local') return 'Saved on this phone. Tap “Save to Google Drive” to keep a copy in Drive.';
    if (!T.connected()) return 'Saved on this phone. It uploads once Settings says where forms go.';
    return navigator.onLine ? 'Saved on this phone. It uploads in a few seconds.' : 'Saved on this phone. It uploads by itself when there is internet.';
  }
  const finishDone = () => { $('#undoBar').hidden = true; clearTimeout(undoTimer); };
  $('#btnUndo').addEventListener('click', async () => {
    if (!lastSaved) return;
    const { data, draft, wasSession } = lastSaved;
    const rec = await DB.get('forms', data.consentId);
    finishDone();
    if (!rec || rec.status === 'sent') { T.toast('Too late to undo: it has uploaded already.'); return; }
    await DB.del('forms', data.consentId); await DB.del('pdfs', data.consentId);
    if (wasSession && session) {
      const cur = (await DB.get('sessions', session.sessionId)) || session;
      await saveSession({ people: Math.max(0, (cur.people || 1) - 1), minors: Math.max(0, (cur.minors || 0) - (data.isMinor ? 1 : 0)), names: (cur.names || []).slice(0, -1) });
    }
    lastSaved = null;
    await restoreDraft(draft, { toReview: true, quiet: true });
    T.toast('Not saved. You can change it and save again.');
  });
  $('#btnDoneOpen').addEventListener('click', () => lastSaved && lastSaved.pdf && T.openBlob(lastSaved.pdf.blob, lastSaved.pdf.fileName));
  $('#btnDoneShare').addEventListener('click', () => lastSaved && lastSaved.pdf && sharePdf(lastSaved.data.consentId));
  $('#btnDoneDrive').addEventListener('click', () => lastSaved && sharePdf(lastSaved.data.consentId));
  $('#btnDoneNext').addEventListener('click', () => { finishDone(); if (lastSaved && lastSaved.wasSession && session) startForm({}, { session: true }); else startForm(lastSaved ? lastSaved.keep : {}); });
  $('#btnDoneNew').addEventListener('click', () => { finishDone(); const k = lastSaved ? lastSaved.keep : {}; startForm({ project: k.project, repName: k.repName, repRole: k.repRole }); });
  $('#btnDoneEnd').addEventListener('click', () => { finishDone(); endSession(); });

  /* ======================= PDFs and photos on the phone ======================= */
  const pdfBlob = (rec) => rec.blob || new Blob([rec.bytes], { type: 'application/pdf' });
  T.pdfFor = async (r) => {
    const p = await DB.get('pdfs', r.consentId);
    if (p) return pdfBlob(p);
    let data = r.data;
    if (data.sessionId) { const s = await DB.get('sessions', data.sessionId); if (s && s.data.groupPhoto) data = { ...data, groupPhoto: s.data.groupPhoto }; }
    return window.ConsentPDF.build(data);
  };
  async function sharePdf(id) {
    const p = await DB.get('pdfs', id); if (!p) { T.toast('The PDF copy is no longer on this phone.'); return; }
    const files = [new File([pdfBlob(p)], p.fileName, { type: 'application/pdf' })];
    const f = await DB.get('forms', id);
    if (f && f.data && f.data.photo) files.push(new File([T.dataUrlBlob(f.data.photo)], p.fileName.replace(/\.pdf$/, '_photo.jpg'), { type: 'image/jpeg' }));
    const ok = await T.shareFiles(files, p.name);
    if (ok || !navigator.canShare) { p.sharedAt = nowISO(); await DB.put('pdfs', p); refreshCollect(); }
  }
  const picName = (c, k) => `${T.safeName(c.name) || c.photoId} – ${k === 'form' ? 'Consent form' : 'Person'}.jpg`;
  const picFiles = (c) => [['person', c.personPhoto], ['form', c.formPhoto]].filter(([, d]) => d).map(([k, d]) => new File([T.dataUrlBlob(d)], picName(c, k), { type: 'image/jpeg' }));
  async function sharePics(id) {
    const c = await DB.get('piccopies', id); if (!c) { T.toast('These pictures are no longer on this phone.'); return; }
    const ok = await T.shareFiles(picFiles(c), c.name);
    if (ok || !navigator.canShare) { c.sharedAt = nowISO(); await DB.put('piccopies', c); refreshCollect(); }
  }

  /* ======================= group sessions ======================= */
  const ACTIVE_KEY = 'thp-active-session';
  /** Saves the app's own session fields without overwriting what the uploader stored meanwhile. */
  async function saveSession(patch = {}) {
    const latest = (await DB.get('sessions', session.sessionId)) || session;
    const { data: dataPatch, ...rest } = patch;
    Object.assign(latest, rest);
    if (dataPatch) Object.assign(latest.data, dataPatch);
    await DB.put('sessions', latest);
    session = latest;
  }
  async function loadSession() { const id = localStorage.getItem(ACTIVE_KEY); if (!id) return null; const s = await DB.get('sessions', id); return s && !s.closed ? s : null; }
  let groupPhoto = '';
  const setGroupPhoto = (d) => { groupPhoto = d || ''; $('#groupPreview').hidden = !groupPhoto; $('#groupPreview img').src = groupPhoto; };
  $$('[data-groupphoto]').forEach((inp) => inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
    try { setGroupPhoto(await T.shrinkImage(f, 1600, 0.78)); } catch (_) { T.toast('Could not read that picture.'); }
  }));
  $('#btnRemoveGroupPhoto').addEventListener('click', () => setGroupPhoto(''));
  function openSessionSetup() {
    const scr = $('#scr-session'); T.clearErrors(scr);
    $('#sesCommunity').value = ''; $('#sesProject').value = S.project || ''; sesDate.today();
    $('#sesRep').value = S.rep || (S.guest ? S.guestName : '') || ''; $('#sesRole').value = S.repRole || '';
    setGroupPhoto(''); fillLists();
    show('session', { back: 'collect' });
    requestAnimationFrame(() => { sesPad.resize(); if (T.hasSig(S.repSig)) sesPad.setData(S.repSig); else sesPad.clear(); });
  }
  $('#scr-session').addEventListener('input', (e) => T.clearErr(e.target));
  $('#btnNewSession').addEventListener('click', async () => {
    if (session) { T.toast('A group session is already running.'); return; }
    openSessionSetup();
  });
  $('#btnBeginSession').addEventListener('click', async () => {
    const scr = $('#scr-session'); T.clearErrors(scr);
    let ok = true;
    [['#sesCommunity', 'Enter the community'], ['#sesProject', 'Enter the project or activity'], ['#sesRep', 'Enter the THP representative'], ['#sesRole', 'Enter the role']]
      .forEach(([sel, msg]) => { if (!$(sel).value.trim()) ok = T.fail($(sel), msg) && ok; });
    if (sesPad.isEmpty()) ok = T.fail(sesPad.host, 'A signature is needed') && ok;
    if (!sesDate.check()) ok = false;
    if (!ok) { $('.invalid', scr)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); T.haptic(60); return; }
    if (!groupPhoto && !(await T.ask({ title: 'No group photo', text: 'Start the session without a group photo?', confirm: 'Start' }))) return;
    const community = $('#sesCommunity').value.trim(), project = $('#sesProject').value.trim();
    const repName = $('#sesRep').value.trim(), repRole = $('#sesRole').value.trim();
    const sessionId = T.newId('GS'), now = nowISO();
    session = { sessionId, status: 'pending', closed: false, people: 0, minors: 0, names: [], createdAt: now,
      data: { sessionId, sessionName: `${community} – ${project}`, community, project, repName, repRole, repSignature: sesPad.toDataURL(), groupPhoto,
        date: sesDate.get(), device: S.device || '', createdAt: now, appVersion: T.APP_VERSION, guestName: S.guest ? S.guestName : '' } };
    await DB.put('sessions', session);
    localStorage.setItem(ACTIVE_KEY, sessionId);
    T.remember('community', community); T.remember('project', project); T.remember('role', repRole);
    if (!S.rep) { S.rep = repName; S.repRole = repRole; if (!T.hasSig(S.repSig)) S.repSig = sesPad.getData(); T.saveSettings(); }
    T.sync();
    T.toast('Group session started');
    startForm({}, { session: true });
  });
  async function endSession(force) {
    if (!session) return;
    if (force !== true && !(await T.ask({ title: 'End the group session?', text: `${session.data.sessionName}\n${session.people || 0} ${session.people === 1 ? 'person' : 'people'} added.`, confirm: 'End session' }))) return;
    await saveSession({ closed: true, closedAt: nowISO() });
    if (session.status === 'sent' && session.data.groupPhoto) { delete session.data.groupPhoto; await DB.put('sessions', session); }
    localStorage.removeItem(ACTIVE_KEY);
    const n = session.people || 0;
    session = null; inSession = false;
    if (current === 'form') clearDraft();
    goTab('collect');
    T.toast(`Session ended · ${n} ${n === 1 ? 'person' : 'people'}`);
    T.sync();
  }
  $('#btnScNext').addEventListener('click', () => startForm({}, { session: true }));
  $('#btnScEnd').addEventListener('click', () => endSession());

  /* ======================= photo consent ======================= */
  const pc = { mode: 'both', shots: { person: '', form: '' } };
  function pcSetMode(m) {
    pc.mode = m;
    $$('#pcMode button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === m)));
    $('.pc-shot[data-shot="form"]').hidden = m !== 'both';
    $('.pc-shot[data-shot="person"] .label').textContent = m === 'both' ? 'Picture of the person' : 'Picture of the person (for example holding their consent form)';
    $('#pcNameHint').textContent = m === 'both' ? 'Saved as “Name – Person.jpg” and “Name – Consent form.jpg”.' : 'Saved as “Name – Person.jpg”.';
  }
  function pcSetShot(k, d) {
    pc.shots[k] = d || '';
    const f = $(`.pc-shot[data-shot="${k}"]`);
    $('.photo-preview', f).hidden = !d; $('.photo-preview img', f).src = d || '';
    if (d) T.clearErr(f);
  }
  function openPhotoConsent(keepCommunity, keepDate) {
    T.clearErrors($('#scr-photo'));
    $('#pcName').value = ''; $('#pcCommunity').value = keepCommunity || ''; pcDate.set(keepDate || '');
    pcSetShot('person', ''); pcSetShot('form', ''); pcSetMode(pc.mode); fillLists();
    show('photo', { back: 'collect' });
  }
  $('#scr-photo').addEventListener('input', (e) => T.clearErr(e.target));
  $('#pcMode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) pcSetMode(b.dataset.mode); });
  $$('[data-shot-input]').forEach((inp) => inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
    const k = inp.dataset.shotInput;
    try { pcSetShot(k, k === 'form' ? await T.shrinkImage(f, 2200, 0.85) : await T.shrinkImage(f, 1600, 0.8)); } catch (_) { T.toast('Could not read that picture.'); }
  }));
  $$('[data-shot-remove]').forEach((b) => b.addEventListener('click', () => pcSetShot(b.closest('.pc-shot').dataset.shot, '')));
  $('#btnNewPhoto').addEventListener('click', () => openPhotoConsent());
  $('#btnPcSave').addEventListener('click', async () => {
    const scr = $('#scr-photo'); T.clearErrors(scr);
    const name = $('#pcName').value.trim().replace(/\s+/g, ' '), community = $('#pcCommunity').value.trim();
    let ok = true;
    if (!pcDate.check()) ok = false;
    if (!name) ok = T.fail($('#pcName'), "Enter the person's name") && ok;
    if (!pc.shots.person) ok = T.fail($('.pc-shot[data-shot="person"] .photo-row'), 'Take a picture of the person') && ok;
    if (pc.mode === 'both' && !pc.shots.form) ok = T.fail($('.pc-shot[data-shot="form"] .photo-row'), 'Take a picture of the paper form') && ok;
    if (!ok) { $('.invalid', scr)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); T.haptic(60); return; }
    const btn = $('#btnPcSave'); btn.disabled = true;
    const data = { photoId: T.newId('PH'), appVersion: T.APP_VERSION, device: S.device || '', guestName: S.guest ? S.guestName : '',
      createdAt: nowISO(), date: pcDate.get(), time: '', mode: pc.mode, name, community,
      project: S.project || '', repName: S.rep || (S.guest ? S.guestName : '') || '', repRole: S.repRole || '',
      personPhoto: pc.shots.person, formPhoto: pc.mode === 'both' ? pc.shots.form : '' };
    try { await DB.put('photos', { photoId: data.photoId, status: 'pending', savedAt: data.createdAt, summary: { name, community, date: data.date, mode: data.mode }, data }); }
    catch (e) { btn.disabled = false; await T.tell('Could not save on this phone', (e && e.message) || 'The phone storage may be full.'); return; }
    const copy = { photoId: data.photoId, name, community, date: data.date, time: '', mode: data.mode, createdAt: data.createdAt, personPhoto: data.personPhoto, formPhoto: data.formPhoto };
    try { await DB.put('piccopies', copy); } catch (_) { T.toast('Saved for upload, but the phone copy could not be kept (storage full?).', 4000); }
    btn.disabled = false;
    if (community) T.remember('community', community);
    if (S.autoDownload) picFiles(copy).forEach((f, i) => setTimeout(() => T.download(f, f.name), i * 700));
    T.haptic(30);
    T.toast(`Saved · ${name}` + (T.mode() === 'local' ? '' : navigator.onLine ? ' · uploading' : ' · uploads when online'), 3200);
    openPhotoConsent(community, data.date);
    T.sync();
  });

  /* ======================= withdraw / change ======================= */
  let wdKind = 'withdraw', wdBack = 'collect';
  function setWdKind(k) { wdKind = k; $$('#wdKind button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === k))); $('#wdDetailsField').classList.toggle('req', k === 'change'); }
  function openWithdraw(pre = {}, back = 'collect') {
    T.clearErrors($('#scr-withdraw'));
    setWdKind('withdraw');
    $('#wdId').value = pre.consentId || ''; $('#wdName').value = pre.name || ''; $('#wdCommunity').value = pre.community || ''; $('#wdDetails').value = '';
    wdBack = back;
    wdPad.clear();
    show('withdraw', { back });
    requestAnimationFrame(() => wdPad.resize());
  }
  $('#wdKind').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setWdKind(b.dataset.v); });
  $('#scr-withdraw').addEventListener('input', (e) => T.clearErr(e.target));
  $('#btnWdSave').addEventListener('click', async () => {
    const scr = $('#scr-withdraw'); T.clearErrors(scr);
    const name = $('#wdName').value.trim().replace(/\s+/g, ' '), details = $('#wdDetails').value.trim();
    let ok = true;
    if (!name) ok = T.fail($('#wdName'), "Enter the person's name") && ok;
    if (wdKind === 'change' && !details) ok = T.fail($('#wdDetails'), 'Describe what should change') && ok;
    const cid = $('#wdId').value.trim().toUpperCase();
    if (cid && !/^THP-\d{8}-[A-Z0-9]{5}$/.test(cid)) ok = T.fail($('#wdId'), 'A consent ID looks like THP-20261211-K4FF9 (or leave it empty)') && ok;
    if (!ok) { T.haptic(60); return; }
    if (!(await T.ask({ title: wdKind === 'withdraw' ? 'Record withdrawal?' : 'Record change?', text: `${name}${cid ? ' · ' + cid : ''}\nTHP Ghana will see it in the Withdrawals tab.`, confirm: 'Save request' }))) return;
    const now = nowISO();
    const data = { withdrawalId: T.newId('WD'), consentId: cid, name, community: $('#wdCommunity').value.trim(), request: wdKind, details,
      date: T.todayISO(), receivedBy: S.rep ? S.rep + (S.repRole ? ` (${S.repRole})` : '') : (S.guest ? S.guestName : 'THP staff'),
      signature: wdPad.isEmpty() ? '' : wdPad.toDataURL(), device: S.device || '', guestName: S.guest ? S.guestName : '', createdAt: now, appVersion: T.APP_VERSION };
    await DB.put('withdrawals', { withdrawalId: data.withdrawalId, status: 'pending', savedAt: now, summary: { name, community: data.community, date: data.date, request: wdKind, consentId: cid }, data });
    T.toast('Request saved' + (T.mode() === 'local' ? ' on this phone' : ' · it uploads by itself'));
    T.sync();
    if (wdBack === 'detail' && lastDetail) openDetail(lastDetail.kind, lastDetail.id); else goTab('saved');
  });

  /** Phone copies that are in no Google Drive yet: not uploaded and not shared by hand. */
  async function notInDrive() {
    const [pdfs, pics, forms, photos] = await Promise.all([DB.all('pdfs'), DB.all('piccopies'), DB.all('forms'), DB.all('photos')]);
    const waitingForms = new Set(forms.filter((r) => r.status !== 'sent').map((r) => r.consentId));
    const waitingPhotos = new Set(photos.filter((r) => r.status !== 'sent').map((r) => r.photoId));
    return [...pdfs.filter((p) => !p.sharedAt && waitingForms.has(p.consentId)), ...pics.filter((p) => !p.sharedAt && waitingPhotos.has(p.photoId))];
  }

  /* ======================= collect (home) ======================= */
  async function counts() {
    const items = await T.items();
    const today = T.todayISO();
    const local = T.mode() === 'local';
    const notShared = (await notInDrive()).length;
    return {
      items, local, notShared,
      formsToday: items.filter((i) => i.kind === 'form' && i.savedAt && T.dayOf(i.savedAt) === today).length,
      photosToday: items.filter((i) => i.kind === 'photo' && i.savedAt && T.dayOf(i.savedAt) === today).length,
      waiting: items.filter((i) => i.status !== 'sent' && !(i.kind === 'session' && i.status === 'pending' && false)).length,
      problems: items.filter((i) => i.status === 'error' && /not valid|turned off|missing|invalid|full|sign in/i.test(i.error)).length,
      errors: items.filter((i) => i.status === 'error').length,
    };
  }
  async function refreshCollect() {
    const c = await counts();
    $('#todayDate').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    $('#stForms').textContent = c.formsToday; $('#stPhotos').textContent = c.photosToday;
    $('#stWaiting').textContent = c.local ? c.notShared : c.waiting;
    $('#stWaitingLbl').textContent = c.local ? 'not in Drive' : 'to upload';
    $('#savedDot').hidden = !c.errors;
    // status line
    const st = T.syncState, line = $('#syncLine'), btn = $('#btnSyncNow');
    let txt, icon = 'cloudOk';
    if (c.local) { txt = c.notShared ? `Kept on this phone · ${c.notShared} not saved to Drive yet` : 'Kept on this phone · all saved to Drive'; icon = 'phone'; }
    else if (!T.connected()) { txt = 'Not uploading yet · tap to choose where forms go'; icon = 'cloudOff'; }
    else if (st.busy) { txt = 'Uploading…'; icon = 'up'; }
    else if (!navigator.onLine) { txt = c.waiting ? `Offline · ${c.waiting} will upload when there is internet` : 'Offline · everything is uploaded'; icon = 'cloudOff'; }
    else if (st.needSignIn && c.waiting) { txt = `${c.waiting} waiting · tap to sign in with Google and upload`; icon = 'up'; }
    else if (c.errors) { txt = `${c.errors} need attention · tap to see`; icon = 'warn'; }
    else if (c.waiting && st.msg === 'unreachable') { txt = `Weak internet · ${c.waiting} will upload later by itself`; icon = 'cloudOff'; }
    else if (c.waiting) { txt = `${c.waiting} waiting · tap to upload now`; icon = 'up'; }
    else { txt = c.items.length ? 'Everything is uploaded ✓' : 'Ready'; }
    line.textContent = txt;
    btn.querySelector('.ic')?.remove();
    btn.insertAdjacentHTML('afterbegin', T.icon(icon));
    btn.classList.toggle('busy', !!st.busy);
    // banners
    const b = [];
    if (!T.connected() && !S.guest) b.push(`<div class="banner info">${T.icon('info')}<div><b>Where should forms go?</b>You can collect forms now. Choose in Settings where they upload. <br><button type="button" class="btn" data-go="settings">Choose</button></div></div>`);
    if (c.problems) b.push(`<div class="banner bad">${T.icon('warn')}<div><b>Some items can't upload</b>${esc(T.advice(c.items.find((i) => i.status === 'error').error))}<br><button type="button" class="btn" data-go="attention">See them</button></div></div>`);
    if (updateReady) b.push(`<div class="banner info">${T.icon('info')}<div><b>A new version is ready</b>It starts the next time the app opens. <button type="button" class="btn" data-go="reload">Restart now</button></div></div>`);
    $('#banners').innerHTML = b.join('');
    // session
    $('#sessionCard').hidden = !session;
    $('#btnNewSession').hidden = !!session;
    if (session) {
      $('#scName').textContent = session.data.sessionName;
      $('#scMeta').textContent = `${session.people || 0} ${session.people === 1 ? 'person' : 'people'}${session.minors ? ` (${session.minors} under 18)` : ''} · started ${new Date(session.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      const names = session.names || [];
      $('#scPeople').innerHTML = names.slice(-12).map((n) => `<span>${esc(n)}</span>`).join('') + (names.length > 12 ? `<span>+${names.length - 12}</span>` : '');
      $('#btnScNext').textContent = `Next person (${(session.people || 0) + 1})`;
    }
    $('#guestPill').hidden = !S.guest;
    $('#guestPill').textContent = S.guest ? `Collecting for THP Ghana as ${S.guestName}` : '';
    if (current === 'saved') renderSaved();
  }
  $('#banners').addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]'); if (!g) return;
    if (g.dataset.go === 'settings') goTab('settings');
    if (g.dataset.go === 'attention') { savedFilter = 'attention'; goTab('saved'); }
    if (g.dataset.go === 'reload') location.reload();
  });
  $('#btnSyncNow').addEventListener('click', async () => {
    if (T.mode() === 'local') { goTab('saved'); return; }
    if (!T.connected()) { goTab('settings'); return; }
    const c = await counts();
    if (c.errors && !T.syncState.needSignIn) { savedFilter = 'attention'; goTab('saved'); return; }
    if (!navigator.onLine) { T.toast('No internet now. Forms upload by themselves later.'); return; }
    T.sync({ interactive: true });
  });
  $('#btnNewForm').addEventListener('click', async () => {
    if (session && !(await T.ask({ title: 'A group session is running', text: 'Start a single form outside the session?', confirm: 'Single form' }))) return;
    startForm();
  });
  T.onSync(async () => {
    if (['collect', 'saved'].includes(current)) refreshCollect();
    if (current === 'done' && lastSaved) {
      const r = await DB.get('forms', lastSaved.data.consentId);
      if (r && r.status === 'sent') $('#doneMsg').textContent = 'Saved on this phone and uploaded to Google Drive ✓';
      else if (r && r.status === 'error') $('#doneMsg').textContent = 'Saved on this phone. The upload needs attention: see the Saved tab.';
      else if (r && T.syncState.msg === 'unreachable') $('#doneMsg').textContent = 'Saved on this phone. The internet is weak, so it will upload later by itself.';
    }
  });

  /* ======================= saved ======================= */
  let savedFilter = 'all';
  $('#savedFilters').addEventListener('click', (e) => { const b = e.target.closest('button[data-f]'); if (!b) return; savedFilter = b.dataset.f; renderSaved(); });
  $('#savedSearch').addEventListener('input', () => renderSaved());
  const KIND_ICON = { form: 'doc', photo: 'camera', session: 'people', withdrawal: 'undo' };
  function badge(i, local, shared) {
    if (i.status === 'sent') return '<span class="badge sent">Uploaded</span>';
    if (i.status === 'error') return '<span class="badge err">Needs attention</span>';
    if (local) return shared ? '<span class="badge sent">Shared</span>' : '<span class="badge local">On phone</span>';
    if (i.savedAt && Date.now() - Date.parse(i.savedAt) < 8000) return '<span class="badge">Just saved</span>';
    return '<span class="badge wait">Waiting</span>';
  }
  async function renderSaved() {
    const local = T.mode() === 'local';
    const [items, pdfs, pics] = await Promise.all([T.items(), DB.all('pdfs'), DB.all('piccopies')]);
    const shared = new Set([...pdfs.filter((p) => p.sharedAt).map((p) => p.consentId), ...pics.filter((p) => p.sharedAt).map((p) => p.photoId)]);
    const q = T.norm($('#savedSearch').value);
    const match = (i) => {
      if (q && !T.norm(`${i.name} ${i.community} ${i.id} ${i.date}`).includes(q)) return false;
      if (savedFilter === 'attention') return i.status === 'error';
      if (savedFilter === 'waiting') return i.status !== 'sent';
      if (['form', 'photo', 'session', 'withdrawal'].includes(savedFilter)) return i.kind === savedFilter;
      return true;
    };
    const n = { attention: items.filter((i) => i.status === 'error').length, waiting: items.filter((i) => i.status !== 'sent').length };
    $$('#savedFilters button').forEach((b) => {
      b.classList.toggle('on', b.dataset.f === savedFilter);
      b.setAttribute('aria-selected', String(b.dataset.f === savedFilter));
      const k = n[b.dataset.f];
      b.innerHTML = b.innerHTML.replace(/<span class="n">.*<\/span>/, '') + (k ? `<span class="n">${k}</span>` : '');
    });
    const notShared = (await notInDrive()).length;
    $('#localShare').hidden = !local || !notShared;
    $('#localShareN').textContent = `${notShared} ${notShared === 1 ? 'item is' : 'items are'}`;
    const shown = items.filter(match);
    const byDay = new Map();
    shown.forEach((i) => { const d = i.savedAt ? T.dayOf(i.savedAt) : 'Older'; if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(i); });
    const today = T.todayISO(), yest = T.dayOf(new Date(Date.now() - 864e5).toISOString());
    const dayName = (d) => (d === today ? 'Today' : d === yest ? 'Yesterday' : d === 'Older' ? 'Older' : T.short(d));
    $('#savedList').innerHTML = shown.length ? [...byDay].map(([d, list]) => `<div class="day">${dayName(d)}</div><div class="group">${list.map((i) => {
      const sub = i.kind === 'session' ? `${i.people} ${i.people === 1 ? 'person' : 'people'} · ${i.closed ? 'ended' : 'running'}`
        : i.kind === 'withdrawal' ? `${i.request === 'withdraw' ? 'Withdraw' : 'Change'} request${i.community ? ' · ' + i.community : ''}`
          : `${i.community || 'No community'}${i.kind === 'photo' ? ' · photo' : ''}${i.minor ? ' · under 18' : ''}`;
      return `<button type="button" class="item" data-kind="${i.kind}" data-id="${esc(i.id)}"><span class="av">${T.icon(KIND_ICON[i.kind])}</span>
        <span class="tx"><b>${esc(i.name || '(no name)')}</b><small>${esc(sub)}</small></span>${badge(i, local, shared.has(i.id))}</button>`;
    }).join('')}</div>`).join('')
      : `<div class="empty">${T.icon(savedFilter === 'attention' ? 'check' : 'box')}<p>${q ? 'Nothing matches.' : savedFilter === 'attention' ? 'Nothing needs attention.' : 'Nothing saved yet. Every form, photo and request you save shows here.'}</p></div>`;
    $('#savedFoot').textContent = items.length ? `${items.length} on this phone${S.autoClean ? ' · uploaded items are removed after 30 days' : ''}` : '';
  }
  $('#savedList').addEventListener('click', (e) => { const b = e.target.closest('.item'); if (b) openDetail(b.dataset.kind, b.dataset.id); });
  $('#btnShareAll').addEventListener('click', async () => {
    const todo = await notInDrive();
    const files = [];
    for (const p of todo) {
      if (p.consentId) files.push(new File([pdfBlob(p)], p.fileName, { type: 'application/pdf' }));
      else files.push(...picFiles(p));
    }
    if (!files.length) return;
    const ok = await T.shareFiles(files.slice(0, 60), 'THP consent forms');
    if (ok || !navigator.canShare) {
      for (const p of todo) { p.sharedAt = nowISO(); await DB.put(p.consentId ? 'pdfs' : 'piccopies', p); }
      if (files.length > 60) T.toast('Shared the first 60. Tap again for the rest.');
      refreshCollect(); renderSaved();
    }
  });

  /* ---------------- detail ---------------- */
  let lastDetail = null;
  async function openDetail(kind, id) {
    lastDetail = { kind, id };
    const it = (await T.items()).find((i) => i.kind === kind && i.id === id);
    if (!it) { goTab('saved'); return; }
    const local = T.mode() === 'local';
    const rows = [];
    const actions = [];
    const kv = (k, v) => rows.push(`<div class="kv"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`);
    const statusTxt = it.status === 'sent' ? `Uploaded${it.sentAt ? ' · ' + new Date(it.sentAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : ''}`
      : it.status === 'error' ? 'Not uploaded yet: needs attention' : local ? 'On this phone' : 'Waiting to upload';
    kv(kind === 'form' ? 'Consent ID' : 'ID', esc(it.id));
    if (it.community) kv('Community', esc(it.community));
    if (it.date) kv('Date', esc(T.pretty(it.date)));
    kv('Status', esc(statusTxt));
    if (it.url && /^https?:/.test(it.url)) kv('Google Drive', `<a href="${esc(it.url)}" target="_blank" rel="noopener">Open in Drive</a>`);
    if (kind === 'form') {
      const pdf = await DB.get('pdfs', id);
      if (pdf) {
        actions.push(`<button type="button" class="btn filled wide" data-a="open">${T.icon('doc')}Open PDF</button>`);
        actions.push(`<button type="button" class="btn tonal wide" data-a="share">${T.icon(local ? 'drive' : 'share')}${local ? 'Save to Google Drive' : 'Share PDF'}</button>`);
      } else kv('PDF', 'No copy on this phone');
      actions.push(`<button type="button" class="btn tonal wide" data-a="withdraw">${T.icon('undo')}Withdraw or change this consent</button>`);
    }
    if (kind === 'photo') {
      const c = await DB.get('piccopies', id);
      if (c) {
        rows.unshift(`<div class="kv"><span class="k">Pictures</span><span class="v"><img src="${c.personPhoto}" alt="">${c.formPhoto ? ` <img src="${c.formPhoto}" alt="">` : ''}</span></div>`);
        actions.push(`<button type="button" class="btn tonal wide" data-a="sharepics">${T.icon(local ? 'drive' : 'share')}${local ? 'Save to Google Drive' : 'Share pictures'}</button>`);
      }
    }
    if (kind === 'session') {
      const s = await DB.get('sessions', id);
      kv('People', String(s.people || 0) + (s.minors ? ` (${s.minors} under 18)` : ''));
      kv('Representative', esc(s.data.repName + (s.data.repRole ? ` (${s.data.repRole})` : '')));
      if (session && session.sessionId === id) actions.push(`<button type="button" class="btn filled wide" data-a="endsession">End this session</button>`);
    }
    if (kind === 'withdrawal') {
      const w = await DB.get('withdrawals', id);
      kv('Request', w.data.request === 'withdraw' ? 'Withdraw consent' : 'Change consent');
      if (w.data.consentId) kv('Consent ID', esc(w.data.consentId));
      if (w.data.details) kv('Details', esc(w.data.details));
      kv('Recorded by', esc(w.data.receivedBy));
    }
    if (it.status !== 'sent' && !local && T.connected()) actions.push(`<button type="button" class="btn tonal wide" data-a="retry">${T.icon('up')}Try uploading now</button>`);
    if (kind === 'form' || kind === 'photo') actions.push(`<button type="button" class="btn text danger" data-a="delete">${T.icon('del')}Delete from this phone</button>`);
    show('detail', { title: { form: 'Consent form', photo: 'Photo consent', session: 'Group session', withdrawal: 'Request' }[kind], back: 'saved' });
    $('#dtHead').innerHTML = `<div class="av">${T.icon(KIND_ICON[kind])}</div><h1>${esc(it.name || '(no name)')}</h1>${badge(it, local, false)}`;
    $('#dtRows').innerHTML = rows.join('');
    $('#dtAdvice').hidden = it.status !== 'error';
    $('#dtAdvice').innerHTML = it.status === 'error' ? `<b>What to do</b>${esc(T.advice(it.error))}<br><small>Google said: ${esc(it.error)}</small>` : '';
    $('#dtActions').innerHTML = actions.join('');
  }
  $('#dtActions').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]'); if (!b || !lastDetail) return;
    const { kind, id } = lastDetail, a = b.dataset.a;
    if (a === 'open') { const p = await DB.get('pdfs', id); p && T.openBlob(pdfBlob(p), p.fileName); }
    if (a === 'share') { await sharePdf(id); openDetail(kind, id); }
    if (a === 'sharepics') { await sharePics(id); openDetail(kind, id); }
    if (a === 'withdraw') { const it = (await T.items()).find((i) => i.id === id); openWithdraw({ consentId: id, name: it.name, community: it.community }, 'detail'); }
    if (a === 'endsession') endSession();
    if (a === 'retry') { if (!navigator.onLine) { T.toast('No internet right now.'); return; } await T.sync({ interactive: true }); openDetail(kind, id); }
    if (a === 'delete') {
      const store = kind === 'form' ? 'forms' : 'photos';
      const rec = await DB.get(store, id);
      const notUp = rec && rec.status !== 'sent';
      const ok = await T.ask({ title: 'Delete from this phone?', danger: true, confirm: 'Delete',
        text: notUp ? (T.mode() === 'local' ? "It is not in Google Drive yet (unless you shared it). This can't be undone." : "It has NOT uploaded yet. Deleting it means it will never reach Google Drive. This can't be undone.")
          : "The copy in Google Drive stays. This can't be undone." });
      if (!ok) return;
      if (kind === 'form') { await DB.del('forms', id); await DB.del('pdfs', id); } else { await DB.del('photos', id); await DB.del('piccopies', id); }
      T.toast('Deleted from this phone'); goTab('saved');
    }
  });

  /* ======================= settings ======================= */
  const modeCfg = () => {
    const m = S.guest ? 'script' : S.mode;
    $('#guestCard').hidden = !S.guest; $('#modeCard').hidden = !!S.guest;
    $$('#modePick button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === m)));
    $('#cfgScript').hidden = m !== 'script' || S.guest;
    $('#cfgDrive').hidden = m !== 'drive' || !T.Drive.available();
    $('#cfgDriveNone').hidden = m !== 'drive' || T.Drive.available();
    $('#cfgLocal').hidden = m !== 'local';
    const on = !!(S.drive && S.drive.rootId);
    $('#driveOff').hidden = on; $('#driveOn').hidden = !on;
    if (on) { $('#driveEmail').textContent = S.drive.email || 'Google account'; $('#driveFolderLink').href = S.drive.rootUrl || '#'; $('#driveSheetLink').href = S.drive.sheetUrl || '#'; }
    $('#inviteSection').hidden = S.guest || m !== 'script';
  };
  function openSettings() {
    $('#setUrl').value = S.url; $('#setKey').value = S.key; $('#setKey').type = 'password'; $('#btnEye').innerHTML = T.icon('eye');
    $('#setRep').value = S.rep; $('#setRole').value = S.repRole; $('#setProject').value = S.project; $('#setDevice').value = S.device;
    $('#setLarge').checked = !!S.largeText; $('#setAutoDl').checked = !!S.autoDownload; $('#setAutoClean').checked = !!S.autoClean;
    $('#guestNameShow').textContent = S.guestName || 'Guest';
    $('#testMsg').textContent = ''; $('#testMsgGuest').textContent = ''; $('#driveMsg').textContent = ''; $('#inviteMsg').textContent = '';
    $('#versionLine').textContent = `THP Ghana Consent · web app ${T.APP_VERSION}`;
    $('#btnInstall').hidden = !installEvt;
    modeCfg(); renderInvites(); fillLists();
    T.Voices.list().then((l) => { $('#voicesSub').textContent = 'English' + (l.length ? ' · ' + l.map((x) => x.name).join(' · ') : ' · record Twi, Ewe, Dagbani…'); });
    if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then((e) => { $('#storageLine').textContent = `${T.fmtSize(e.usage || 0)} used on this phone`; });
    requestAnimationFrame(() => { setPad.resize(); if (T.hasSig(S.repSig)) setPad.setData(S.repSig); else setPad.clear(); });
  }
  // every field saves as you type (no Save button to forget)
  const bindText = (sel, key, after) => $(sel).addEventListener('input', () => { S[key] = $(sel).value.trim(); T.saveSettings(); after && after(); });
  bindText('#setRep', 'rep'); bindText('#setRole', 'repRole'); bindText('#setProject', 'project'); bindText('#setDevice', 'device');
  $('#setRole').addEventListener('change', () => T.remember('role', S.repRole));
  $('#setProject').addEventListener('change', () => T.remember('project', S.project));
  bindText('#setUrl', 'url', () => { $('#testMsg').textContent = ''; });
  bindText('#setKey', 'key', () => { $('#testMsg').textContent = ''; });
  $('#setUrl').addEventListener('change', () => T.sync());
  $('#setKey').addEventListener('change', () => T.sync());
  $('#setLarge').addEventListener('change', () => { S.largeText = $('#setLarge').checked; T.saveSettings(); applyLarge(); resizeVisiblePads(); });
  $('#setAutoDl').addEventListener('change', () => { S.autoDownload = $('#setAutoDl').checked; T.saveSettings(); });
  $('#setAutoClean').addEventListener('change', async () => {
    S.autoClean = $('#setAutoClean').checked; T.saveSettings();
    if (S.autoClean) { const n = await T.autoClean(); if (n) T.toast(`Removed ${n} old uploaded ${n === 1 ? 'copy' : 'copies'}`); }
  });
  $('#btnEye').addEventListener('click', async () => {
    const k = $('#setKey');
    if (k.type === 'password') {
      if (!(await T.ask({ title: 'Show the team key?', text: 'Anyone who sees the key can upload to THP Ghana. Make sure nobody is looking at the screen.', confirm: 'Show' }))) return;
      k.type = 'text'; $('#btnEye').innerHTML = T.icon('eyeOff'); $('#btnEye').setAttribute('aria-label', 'Hide team key');
    } else { k.type = 'password'; $('#btnEye').innerHTML = T.icon('eye'); $('#btnEye').setAttribute('aria-label', 'Show team key'); }
  });
  $('#modePick').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-mode]'); if (!b) return;
    const m = b.dataset.mode;
    if (m === S.mode) return;
    if (m === 'local' && (await counts()).waiting && S.mode && !(await T.ask({ title: 'Stop uploading?', text: 'Items waiting to upload stay on this phone. They upload again if you switch back.', confirm: 'Only on this phone' }))) return;
    S.mode = m; T.saveSettings(); modeCfg(); refreshCollect();
    if (m === 'script' && !S.url) $('#setUrl').focus();
    T.sync();
  });
  $('#btnTest').addEventListener('click', async () => { $('#testMsg').textContent = 'Testing…'; $('#testMsg').textContent = await T.testConnection(); T.sync(); });
  $('#btnTestGuest').addEventListener('click', async () => { $('#testMsgGuest').textContent = 'Testing…'; $('#testMsgGuest').textContent = await T.testConnection(); });
  $('#btnDriveConnect').addEventListener('click', async () => {
    const m = $('#driveMsg');
    if (!navigator.onLine) { m.textContent = 'You need internet once to sign in. You can collect forms now and sign in later.'; return; }
    m.textContent = 'Opening Google…';
    try { await T.Drive.connect(); m.textContent = '✓ Ready. Forms will be saved in your Google Drive.'; modeCfg(); T.sync({ interactive: true }); refreshCollect(); }
    catch (e) { m.textContent = '✗ ' + e.message; }
  });
  $('#btnDriveOut').addEventListener('click', async () => {
    if (!(await T.ask({ title: 'Sign out of Google?', text: 'Forms stay on this phone and upload again when you sign back in.', confirm: 'Sign out' }))) return;
    T.Drive.signOut(); S.drive = null; T.saveSettings(); modeCfg(); refreshCollect();
  });
  $('#btnLeaveGuest').addEventListener('click', async () => {
    const waiting = (await counts()).waiting;
    if (!(await T.ask({ title: 'Stop using this invite link?', danger: true, confirm: 'Stop', text: waiting ? `${waiting} item(s) have NOT uploaded yet. They stay on this phone and will not upload.` : 'Forms you collect afterwards stay on this phone.' }))) return;
    Object.assign(S, { url: '', key: '', guest: false, guestName: '', mode: 'local' }); T.saveSettings();
    T.toast('Invite link removed from this phone'); goTab('collect');
  });
  $('#btnVoices').addEventListener('click', () => openVoices());
  $('#btnStaffQr').addEventListener('click', async () => {
    if (!S.url || !S.key) { T.toast('Add the upload link and team key first.'); return; }
    if (!(await T.ask({ title: 'Show the staff QR code?', text: 'This QR code contains the team key. Only show it to THP staff, and only scan it on a THP phone.', confirm: 'Show QR' }))) return;
    const link = `${appUrl()}#setup=${T.b64url(JSON.stringify({ u: S.url, k: S.key }))}`;
    showQr('Set up a staff phone', 'On the other phone, open the camera and scan this. The app opens and sets itself up for the THP team.', link, false);
  });

  /* ---------------- invites (guests send to THP's Drive) ---------------- */
  const INV_KEY = 'thp-invites';
  const invites = () => JSON.parse(localStorage.getItem(INV_KEY) || '[]');
  const appUrl = () => location.origin + location.pathname;
  function renderInvites() {
    const list = invites();
    $('#inviteList').innerHTML = list.length ? '<p class="label muted" style="margin:.8rem 0 0">Links you made (they work offline here)</p>' + list.map((i, n) =>
      `<div class="invite"><b>${esc(i.name)}</b><small>Made ${esc(T.short(T.dayOf(i.createdAt)))}</small>
        <div class="row2"><button type="button" class="btn tonal" data-inv="qr" data-n="${n}">${T.icon('qr')}QR code</button>
        <button type="button" class="btn tonal" data-inv="share" data-n="${n}">${T.icon('share')}Send link</button></div></div>`).join('') : '';
  }
  const inviteText = (i) => `Hi ${i.name.split(/[\s–-]/)[0]}, please use this link to collect THP Ghana consent forms. Open it in Chrome once with internet; it sets itself up. Then tap ⋮ → Add to Home screen. After that it works without internet.\n\n${i.link}`;
  $('#btnMakeInvite').addEventListener('click', async () => {
    const m = $('#inviteMsg');
    const name = $('#invName').value.trim().replace(/\s+/g, ' ');
    if (!name) { m.textContent = "Type the person's name first."; $('#invName').focus(); return; }
    if (!S.url || !S.key) { m.textContent = 'Add the upload link and team key above first.'; return; }
    if (!navigator.onLine) { m.textContent = 'Making a new invite needs internet once (THP Ghana registers the name). Invites you already made work offline below.'; return; }
    const btn = $('#btnMakeInvite'); btn.disabled = true; m.textContent = 'Creating…';
    try {
      const j = await T.post({ type: 'invite', name, device: S.device || '' });
      const inv = { name: j.name, link: `${appUrl()}#invite=${T.b64url(JSON.stringify({ u: S.url, k: j.guestKey, n: j.name }))}`, createdAt: nowISO() };
      localStorage.setItem(INV_KEY, JSON.stringify([inv, ...invites()].slice(0, 40)));
      $('#invName').value = ''; m.textContent = `✓ Ready for ${j.name}. It is listed in the Sheet's Guests tab.`;
      renderInvites();
      showQr(`Invite · ${j.name}`, 'Let them scan this with their phone camera. The first time needs internet for a few seconds; after that the app works offline.', inv.link, inv);
    } catch (e) { m.textContent = '✗ ' + (e.name === 'AbortError' ? 'Timed out. Try again.' : e.message); }
    finally { btn.disabled = false; }
  });
  $('#inviteList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-inv]'); if (!b) return;
    const i = invites()[+b.dataset.n]; if (!i) return;
    if (b.dataset.inv === 'qr') showQr(`Invite · ${i.name}`, 'Let them scan this with their phone camera. The first time needs internet for a few seconds; after that the app works offline.', i.link, i);
    else T.shareText(inviteText(i));
  });
  function showQr(title, text, link, inv) {
    let img = '';
    try { img = T.qrCanvas(link, 6).toDataURL('image/png'); } catch (e) { T.toast('Could not make the QR code: ' + e.message); return; }
    openSheet(`<h2>${esc(title)}</h2><div class="qr-box"><img src="${img}" alt="QR code"><p>${esc(text)}</p></div>
      <div class="row2">${inv ? `<button type="button" class="btn tonal" data-q="send">${T.icon('share')}Send link</button><button type="button" class="btn tonal" data-q="copy">${T.icon('copy')}Copy link</button>` : ''}
      <button type="button" class="btn tonal" data-q="png">${T.icon('dl')}Save QR picture</button></div>
      <button type="button" class="btn filled wide" data-q="close">Done</button>`, (e) => {
      const b = e.target.closest('[data-q]'); if (!b) return;
      if (b.dataset.q === 'close') closeSheet();
      if (b.dataset.q === 'send') T.shareText(inviteText(inv));
      if (b.dataset.q === 'copy') T.copy(inviteText(inv)).then(() => T.toast('Link copied'));
      if (b.dataset.q === 'png') T.shareFiles([new File([T.dataUrlBlob(img)], T.safeName(title) + ' QR.png', { type: 'image/png' })], title);
    });
  }

  /* ======================= voices screen ======================= */
  let veCode = null, recording = -1;
  async function openVoices() { veCode = null; show('voices', { back: 'settings' }); renderVoices(); }
  async function renderVoices() {
    const list = await T.Voices.list();
    $('#voiceList').innerHTML = `<div class="cell"><span>${T.icon('vol')}</span><span><b>English</b><small>The phone's own voice</small></span></div>` +
      list.map((l) => `<button type="button" class="cell" data-code="${esc(l.code)}"><span>${T.icon('mic')}</span><span><b>${esc(l.name)}</b><small>${l.count === T.Voices.PARTS ? 'Ready · all 5 parts recorded' : `${l.count} of ${T.Voices.PARTS} parts recorded`}</small></span>${T.icon('chev')}</button>`).join('');
    $('#voiceEdit').hidden = !veCode;
    if (veCode) renderParts();
  }
  const PART_NAMES = ['Introduction', 'Statement 1', 'Statement 2', 'Statement 3', 'Statement 4'];
  async function renderParts() {
    const v = await T.Voices.get(veCode); if (!v) { veCode = null; return renderVoices(); }
    $('#veTitle').textContent = v.name;
    const texts = readTexts();
    $('#veParts').innerHTML = PART_NAMES.map((n, i) => `<div class="vpart"><span class="tx"><b>${n}${v.parts[i] ? ' ✓' : ''}</b><small>${esc(texts[i])}</small></span>
      ${v.parts[i] ? `<button type="button" class="tbtn sm" data-p="play" data-i="${i}" aria-label="Play ${n}">${T.icon('play')}</button>` : ''}
      <button type="button" class="tbtn sm ${recording === i ? 'rec' : ''}" data-p="rec" data-i="${i}">${recording === i ? T.icon('stop') + 'Stop' : T.icon('mic') + (v.parts[i] ? 'Redo' : 'Record')}</button></div>`).join('');
  }
  $('#voiceList').addEventListener('click', (e) => { const b = e.target.closest('[data-code]'); if (!b) return; veCode = b.dataset.code; renderVoices(); setTimeout(() => $('#voiceEdit').scrollIntoView({ behavior: 'smooth' }), 50); });
  $('#btnAddLang').addEventListener('click', async () => {
    const name = $('#newLang').value.trim(); if (!name) { $('#newLang').focus(); return; }
    if (/^english$/i.test(name)) { T.toast('English is already there.'); return; }
    veCode = await T.Voices.create(name); $('#newLang').value = ''; renderVoices();
    setTimeout(() => $('#voiceEdit').scrollIntoView({ behavior: 'smooth' }), 50);
  });
  $('#veParts').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    const i = +b.dataset.i;
    if (b.dataset.p === 'play') { const v = await T.Voices.get(veCode); T.Voices.playOne(v.parts[i]); return; }
    if (recording === i) { const blob = await T.Voices.stopRecording(); recording = -1; if (blob) await T.Voices.setPart(veCode, i, blob); renderVoices(); return; }
    if (recording >= 0) { T.toast('Stop the other recording first.'); return; }
    if (!T.Voices.canRecord()) { T.tell('Recording is not possible here', 'This browser cannot record. Use Chrome on the phone, or record in the Android app and import the voice pack.'); return; }
    try { await T.Voices.startRecording(); recording = i; renderParts(); }
    catch (_) { T.tell('Microphone blocked', 'Allow the microphone for this app (tap the lock icon next to the address, then Microphone → Allow), then try again.'); }
  });
  $('#btnVePlayAll').addEventListener('click', () => T.Voices.read(veCode, readTexts()));
  $('#btnVeShare').addEventListener('click', async () => { const f = await T.Voices.exportPack(veCode); T.shareFiles([f], f.name); });
  $('#btnVeDelete').addEventListener('click', async () => {
    const v = await T.Voices.get(veCode);
    if (!(await T.ask({ title: `Delete ${v.name}?`, text: "Its recordings are removed from this phone. This can't be undone.", confirm: 'Delete', danger: true }))) return;
    await T.Voices.remove(veCode); veCode = null; renderVoices();
  });
  $('#importPack').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const name = await T.Voices.importPack(f); T.toast(`${name} added`); veCode = T.Voices.codeFor(name); renderVoices(); }
    catch (err) { T.tell('Could not import', err.message); }
  });

  /* ======================= invite / staff-setup links ======================= */
  function readLink() {
    const m = location.hash.match(/^#(invite|setup)=([A-Za-z0-9_-]+)/);
    if (!m) return null;
    try { const o = JSON.parse(T.unb64url(m[2])); return o && o.u && o.k ? { type: m[1], ...o } : null; } catch (_) { return null; }
  }
  async function applyLink(o) {
    history.replaceState(null, '', location.pathname + location.search);
    if (S.key === o.k) { T.toast('This phone is already set up.'); return; }
    if (o.type === 'setup') {
      if (!(await T.ask({ title: 'Set up this phone for the THP team?', text: 'Forms from this phone will upload to THP Ghana with the team key. Only do this on a THP phone.', confirm: 'Set up' }))) return;
      Object.assign(S, { url: o.u, key: o.k, guest: false, guestName: '', mode: 'script' }); T.saveSettings();
      T.tell('This phone is ready', 'Now add your name, role and signature in Settings → My details.');
      return;
    }
    const name = String(o.n || 'Guest');
    if (S.key && !S.guest && !(await T.ask({ title: 'Switch to a guest link?', text: `This phone is set up for the THP team. Switch it to the guest link for “${name}”?\n\nOnly do this if it is not a staff phone.`, confirm: 'Switch' }))) return;
    Object.assign(S, { url: o.u, key: o.k, guest: true, guestName: name, mode: 'script' });
    if (!S.device || /^Guest – /.test(S.device)) S.device = 'Guest – ' + name;
    T.saveSettings();
    await T.tell(`Welcome, ${name}!`, 'This app is set up for THP Ghana. It works without internet: every form is saved on this phone as a PDF and uploads to THP Ghana by itself when there is internet.\n\nTip: tap ⋮ → Add to Home screen, so it opens like an app.');
  }

  // a link opened while the app is already open only changes the #part: apply it too
  window.addEventListener('hashchange', async () => {
    const link = readLink();
    if (!link) return;
    await applyLink(link);
    refreshCollect();
    if (current === 'settings') goTab('settings');
  });

  /* ======================= install + updates ======================= */
  let installEvt = null, updateReady = false;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (current === 'settings') $('#btnInstall').hidden = false; });
  $('#btnInstall').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $('#btnInstall').hidden = true; });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) { hadController = true; return; }
      // a new version took over: reload now if nothing is being filled in, else offer it on the home screen
      if (['collect', 'saved', 'settings'].includes(current) && $('#sheet').hidden && !T._dlg) location.reload();
      else { updateReady = true; refreshCollect(); }
    });
  }

  /* ======================= boot ======================= */
  updateNet();
  history.replaceState({ home: true }, '');
  (async () => {
    try { await DB.open(); }
    catch (e) { await T.tell('Storage problem', 'This browser blocks saving on the phone (private mode?). Open the app in normal Chrome.'); }
    const link = readLink();
    if (link) await applyLink(link);
    session = await loadSession();
    const draft = loadDraft();
    if (draft && Date.now() - (draft.savedAt || 0) < 7 * 864e5) await restoreDraft(draft);
    else { clearDraft(); goTab('collect'); }
    T.autoClean().catch(() => {});
    T.sync();
  })();
})();
