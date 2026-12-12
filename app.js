(() => {
  'use strict';
  const store = window.EFDPStore;
  const root = document.getElementById('app');
  const folderInput = document.getElementById('folder-input');
  const CATEGORIES = [
    ['EM', 'Executing the Mission'], ['LP', 'Leading People'],
    ['MR', 'Managing Resources'], ['IU', 'Improving the Unit'],
    ['HLR', 'Higher Level Reviewer']
  ];
  const PERIODS = [['current', 'Current EPB'], ['previous1', 'Previous EPB'], ['previous2', 'Two EPBs ago']];
  const Awards = window.AwardTemplate;
  const awardTemplate = () => state.config?.awardTemplate || Awards.legacy;
  const awardCategories = () => Awards.entries(awardTemplate());
  const noteRequired = () => state.config?.type !== 'awards' || awardTemplate().noteRequired;
  const SCORE_MEANINGS = [
    [6, 'Lowest', 'Below average'], [6.5, 'Well below average', 'Below average'],
    [7, 'Slightly below average', 'Below average'], [7.5, 'Average', 'Average'],
    [8, 'Slightly above average', 'Above average'], [8.5, 'Strong', 'Above average'],
    [9, 'Few could be better', 'Outstanding'], [9.5, 'Outstanding', 'Outstanding'],
    [10, 'Absolutely superior', 'Outstanding']
  ];
  const state = { config: null, packages: [], grades: {}, currentId: null, selectedFiles: [], folderName: '', boardImports: [], modal: '', gradeTab: 'scores', followPdf: false, currentPdfPage: 1, pdfPageCount: 1, objectUrl: null, packetUrl: null, scanToken: 0, scanResults: [], scanStatus: '', saving: false };
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const theme = state.config?.theme;
    document.documentElement.dataset.theme = theme === 'light' || theme === 'dark'
      ? theme : systemTheme.matches ? 'dark' : 'light';
  }
  systemTheme.addEventListener('change', applyTheme);
  applyTheme();
  let saveTimer, saveQueuedAt, gradeResizeObserver;
  let queueSearch = '', queueFilter = 'all', narrowPane = 'pdf';
  const pdfPageCounts = new WeakMap();

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const gradeKey = id => `${state.config?.type || 'efdp'}:${id}`;
  const requiredCount = () => state.config?.type === 'awards' ? awardCategories().length : CATEGORIES.length + 2;
  const hasPackageNote = entry => Boolean(entry?.packageNote?.trim());
  const progress = entry => ({ done: requiredScoreCount(entry) + Number(noteRequired() && hasPackageNote(entry)) + (entry?.finalScore ? 1 : 0), total: requiredCount() + 1 + Number(noteRequired()) });
  const complete = entry => !!entry?.finalScore && (!noteRequired() || hasPackageNote(entry)) && requiredScoreCount(entry) === requiredCount();
  const decorationNotes = entry => (entry?.decorations || [])
    .map(({ name, note }) => ({ name: (name || '').trim(), note: (note || '').trim() }))
    .filter(item => item.name || item.note);
  const count = () => state.packages.filter(item => complete(state.grades[gradeKey(item.id)])).length;
  const selected = () => state.packages.find(item => item.id === state.currentId);
  const grade = () => state.grades[gradeKey(state.currentId)] || (state.grades[gradeKey(state.currentId)] = { epbs: {}, awards: {}, decorations: [], packageNote: '', finalScore: '', updatedAt: '' });
  const allScores = entry => {
    if (state.config?.type === 'awards') return awardCategories().map(([key]) => Number(entry?.awards?.[key]?.score)).filter(n => n >= 6 && n <= 10);
    const epbs = entry?.epbs || {};
    return CATEGORIES.map(([key]) => Number(epbs.current?.[key]?.score)).filter(n => n >= 6 && n <= 10);
  };
  const requiredScoreCount = entry => state.config?.type === 'awards'
    ? awardCategories().filter(([key, , commentRequired]) => Number(entry?.awards?.[key]?.score) >= 6 && Number(entry?.awards?.[key]?.score) <= 10 && (!commentRequired || entry?.awards?.[key]?.comment?.trim())).length
    : CATEGORIES.filter(([key]) => Number(entry?.epbs?.current?.[key]?.score) >= 6 && Number(entry?.epbs?.current?.[key]?.score) <= 10).length
      + ['previous1', 'previous2'].filter(period => entry?.epbs?.[period]?.narrative?.trim()).length;
  const average = values => values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(2) : '—';
  const periodAverage = (entry, period) => average(CATEGORIES.map(([key]) => Number(entry?.epbs?.[period]?.[key]?.score)).filter(n => n >= 6 && n <= 10));
  const scoreMeaning = value => SCORE_MEANINGS.find(([number]) => number === Number(value))?.[1] || '';
  const scoreOptions = value => `<option value="">— Select score —</option>${SCORE_MEANINGS.map(([number, meaning]) => `<option value="${number}" ${value !== '' && Number(value) === number ? 'selected' : ''}>${number} · ${meaning}</option>`).join('')}`;
  const initials = name => (name || '').split(/\s+/).slice(-2).map(x => x[0] || '').join('').toUpperCase();

  function notify(message) {
    document.querySelector('.toast')?.remove();
    const element = document.createElement('div');
    element.className = 'toast'; element.textContent = message; document.body.append(element);
    setTimeout(() => element.remove(), 3500);
  }
  function errorMessage(error) { return error?.name === 'QuotaExceededError' ? 'Browser storage is full. Use a smaller PDF folder or free browser storage.' : (error?.message || 'Something went wrong.'); }

  const sessionData = () => ({ config: state.config, grades: state.grades, currentId: state.currentId, boardImports: state.boardImports });
  const browserSaveLocation = 'No file autosave is active. Download a checkpoint before closing.';
  let browserCacheAvailable = true;
  let directFileSave = typeof window.showSaveFilePicker === 'function';
  let sessionFile, fileWrite = Promise.resolve(), fileDirty = false, saveGeneration = 0, saveStatus = '', fileHealth = '', lastVerifiedFile;
  const canOpenLinkedFile = () => directFileSave && typeof window.showOpenFilePicker === 'function';
  const saveLocation = () => sessionFile ? `Autosave file: ${sessionFile.name}. Click for recovery options.` : browserSaveLocation;
  function fileSaveDetails() {
    const confirmed = lastVerifiedFile?.handle === sessionFile && lastVerifiedFile;
    return [saveStatus, confirmed ? `Last verified write: ${confirmed.at.toLocaleString()}.` : 'No verified write to this file yet.',
      confirmed?.progressOnly ? 'This file saves progress only. Keep the original PDF folder to resume.' : '', fileHealth]
      .filter(Boolean).join(' ');
  }
  function saveStatusTone(status) {
    if (/failed|unavailable/i.test(status)) return 'error';
    if (/verified|downloaded/i.test(status)) return 'confirmed';
    if (/needed|pending|saving/i.test(status)) return 'pending';
    return 'idle';
  }
  function showSaveStatus(text) {
    saveStatus = text;
    const status = document.getElementById('save-status');
    if (status) {
      if (status.textContent !== text) status.textContent = text;
      const tone = saveStatusTone(text);
      if (status.dataset.tone !== tone) status.dataset.tone = tone;
      const title = sessionFile ? `${saveLocation()} ${fileSaveDetails()}` : saveLocation();
      if (status.title !== title) status.title = title;
    }
    const details = document.getElementById('file-save-details');
    if (details) details.textContent = fileSaveDetails();
  }

  function saveToSessionFile(handle, session, packages) {
    const job = fileWrite.then(async () => {
      const progressOnly = progressSessionFiles.has(handle) || preferProgressCheckpoint(packages);
      const prepare = progressOnly ? makeProgressCheckpoint : makeBackup;
      const backup = await prepare(session, packages);
      const writer = await handle.createWritable();
      try {
        await writer.write(backup);
        await writer.close();
        const saved = await handle.getFile();
        const mismatch = 'The file did not match the saved session when read back.';
        if (saved.size !== backup.size) throw Error(mismatch);
        const chunkSize = 1024 * 1024;
        for (let offset = 0; offset < backup.size; offset += chunkSize) {
          const [written, expected] = await Promise.all([saved, backup].map(async file =>
            new Uint8Array(await file.slice(offset, offset + chunkSize).arrayBuffer())));
          if (written.some((byte, index) => byte !== expected[index])) throw Error(mismatch);
        }
        if (progressOnly) progressSessionFiles.add(handle);
        return progressOnly;
      } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
      }
    });
    fileWrite = job.catch(() => {});
    return job;
  }
  async function persist(force = false) {
    if (!state.config || (!force && !sessionFile && !state.packages.length)) return;
    clearTimeout(saveTimer);
    saveQueuedAt = undefined;
    const handle = sessionFile;
    const generation = ++saveGeneration;
    try {
      if (handle) {
        fileDirty = true;
        showSaveStatus('Saving to session file…');
        const progressOnly = await saveToSessionFile(handle, structuredClone(sessionData()), state.packages);
        if (handle === sessionFile) {
          lastVerifiedFile = { handle, at: new Date(), progressOnly };
          fileHealth = '';
        }
      } else if (browserCacheAvailable) {
        await store.put('state', sessionData(), 'session');
      }
      if (generation === saveGeneration) {
        if (handle) fileDirty = false;
        showSaveStatus(handle ? 'File save verified' : fileDirty ? 'Checkpoint needed' : saveStatus.endsWith('download requested') ? saveStatus : 'No file autosave');
      } else if (handle === sessionFile && handle) {
        showSaveStatus(saveStatus);
      }
      return true;
    } catch (error) {
      if (!handle) {
        browserCacheAvailable = false;
        if (generation === saveGeneration) showSaveStatus('Checkpoint needed');
        notify('Browser storage is unavailable. Download a checkpoint before closing.');
        return true;
      }
      if (generation === saveGeneration) fileHealth = `Latest changes could not be verified. Check file health or download a checkpoint. ${errorMessage(error)}`;
      if (generation === saveGeneration) showSaveStatus('File save failed');
      notify(`Could not save: ${errorMessage(error)}`);
      return false;
    }
  }
  function queueSave() {
    clearTimeout(saveTimer);
    markUnsaved();
    const now = performance.now();
    saveQueuedAt ??= now;
    let delay = 350;
    if (sessionFile) {
      const sizeMiB = state.packages.reduce((sum, item) => sum + item.file.size, 0) / 1048576;
      const knownPages = state.packages.reduce((sum, item) => sum + (pdfPageCounts.get(item.file) || 0), 0);
      delay = Math.max(350, Math.min(2500, Math.max(sizeMiB * 60, knownPages * 20)));
    }
    saveTimer = setTimeout(() => persist(), Math.min(delay, Math.max(0, 8000 - (now - saveQueuedAt))));
  }
  function markUnsaved() {
    fileDirty = true;
    saveGeneration++;
    showSaveStatus(sessionFile ? 'File changes pending…' : 'Checkpoint needed');
  }
  function closeObjectUrl() { if (state.objectUrl) URL.revokeObjectURL(state.objectUrl); state.objectUrl = null; }

  const guide = text => `<details class="section-guide"><summary>How to use this section</summary><p>${text}</p></details>`;

  function awardGroupFields(group = { name: '', keys: ['new'] }) {
    return `<div class="award-template-group" data-keys="${esc(group.keys.join(','))}"><label>Group name <input class="text-input" data-group-name value="${esc(group.name)}" maxlength="80"></label><label>Statements <input class="text-input" data-group-count type="number" min="1" max="100" value="${group.keys.length}"></label><label><input type="checkbox" data-group-required ${group.commentRequired ? 'checked' : ''}> Require comments</label><button class="text-link" type="button" data-remove-award-group>Remove</button></div>`;
  }

  function renderAwardTemplate(template) {
    return `<fieldset id="award-template" ${state.config?.type === 'awards' ? '' : 'hidden disabled'}><legend>AF 1206 scorecard</legend>
      <div class="settings-tools"><button type="button" class="btn btn-secondary" data-award-preset>Load four-statement preset</button><button type="button" class="btn btn-secondary" data-add-award-group>Add group</button><button type="button" class="btn btn-secondary" data-import-award-template>Import template</button><button type="button" class="btn btn-secondary" data-download-award-template>Download template</button></div>
      <label>Template name <input class="text-input" id="award-template-name" value="${esc(template.name)}" maxlength="80"></label>
      <label>Award cycle and category <input class="text-input" id="award-cycle" value="${esc(template.cycle)}" maxlength="100"></label>
      <div id="award-groups">${template.groups.map(awardGroupFields).join('')}</div>
      <label><input id="award-note-required" type="checkbox" ${template.noteRequired ? 'checked' : ''}> Require overall package note</label>
      <p class="field-note">Each statement requires a score. Share the downloaded template with all graders for this award cycle.</p>
    </fieldset>`;
  }

  function readAwardTemplate() {
    const groups = [...document.querySelectorAll('.award-template-group')];
    const reserved = new Set(groups.flatMap(row => row.dataset.keys === 'new' ? [] : row.dataset.keys.split(',')));
    return Awards.validate({
      name: document.getElementById('award-template-name').value,
      cycle: document.getElementById('award-cycle').value,
      noteRequired: document.getElementById('award-note-required').checked,
      groups: groups.map((row, index) => {
        const count = Number(row.querySelector('[data-group-count]').value);
        if (!Number.isInteger(count) || count < 1 || count > 100) throw Error('Enter 1 to 100 statements per group.');
        const keys = row.dataset.keys === 'new' ? [] : row.dataset.keys.split(',').slice(0, count);
        for (let statement = 1; keys.length < count; statement++) {
          const key = `g${index + 1}s${statement}`;
          if (!reserved.has(key)) { keys.push(key); reserved.add(key); }
        }
        return { name: row.querySelector('[data-group-name]').value, commentRequired: row.querySelector('[data-group-required]').checked, keys };
      }),
    });
  }

  const templateInput = document.createElement('input');
  templateInput.type = 'file';
  templateInput.accept = '.json,application/json';
  templateInput.addEventListener('change', async () => {
    const file = templateInput.files[0];
    templateInput.value = '';
    if (!file) return;
    try {
      const template = Awards.validate(JSON.parse(await file.text()));
      const fieldset = document.getElementById('award-template');
      if (!fieldset || fieldset.disabled) return;
      fieldset.outerHTML = renderAwardTemplate(template);
      const updated = document.getElementById('award-template');
      updated.hidden = updated.disabled = false;
    } catch (error) { notify(errorMessage(error)); }
  });

  function renderSetup() {
    gradeResizeObserver?.disconnect();
    cancelPdfWork();
    closeObjectUrl();
    root.innerHTML = `<main class="setup-shell">
      <aside class="setup-aside"><div class="brand"><span class="brand-icon">✦</span> Teal Line</div>
        <div class="aside-copy"><h1>Grader workspace</h1><p>Review EFDP or AF 1206 packages and send your completed scorecards to the recorder.</p></div></aside>
      <section class="setup-main"><div class="setup-card"><h2>Grading session</h2>
        ${guide('Enter your rank and name as it should appear in the Board room. Pick the correct board type, then choose the folder containing the approved package PDFs.')}<div class="session-resume"><div><strong>Resume grading</strong><p class="field-note">Open your session file or latest checkpoint.</p></div><button type="button" class="btn btn-secondary" data-open-session>Resume previous session</button></div><details class="start-fresh" ${state.config ? 'open' : ''}><summary>Start fresh session</summary><form id="setup-form" class="form-grid">
          <div><label class="field-label" for="grader-name">Rank and name</label><input class="text-input" id="grader-name" type="text" required maxlength="100" placeholder="MSgt Alex Example" value="${esc(state.config?.name || '')}"><p class="field-note">This name appears on every exported package score.</p></div>
          <div><label class="field-label" for="board-type">Board type</label><select class="select-input" id="board-type"><option value="efdp" ${state.config?.type !== 'awards' ? 'selected' : ''}>EFDP · EPB package review</option><option value="awards" ${state.config?.type === 'awards' ? 'selected' : ''}>Standard award board · AF 1206</option></select><p class="field-note">Choose the scorecard that matches the selected PDF folder.</p></div>
          ${renderAwardTemplate(state.config?.awardTemplate || (state.config?.type === 'awards' ? Awards.legacy : Awards.quarterly))}
          <div><span class="field-label">Package folder</span><div class="folder-picker"><div><strong id="folder-name">${esc(state.folderName || (state.packages.length ? state.config?.folderName : 'No folder selected'))}</strong><small id="folder-count">${state.selectedFiles.length || state.packages.length ? `${state.selectedFiles.length || state.packages.length} PDF${(state.selectedFiles.length || state.packages.length) === 1 ? '' : 's'} ready` : 'Choose a folder containing PDF packages'}</small></div><button type="button" class="btn btn-secondary" id="choose-folder">Choose folder</button></div><p class="field-note">Select the folder for this board cycle.</p></div>
          <div><label class="field-label" for="save-mode">Save method</label><select class="select-input" id="save-mode"><option value="checkpoint">Download checkpoints manually</option>${directFileSave ? `<option value="file" ${sessionFile ? 'selected' : ''}>Autosave to a chosen file</option>` : ''}</select><p class="field-note">${directFileSave ? 'File autosave checks write and read access before confirming the file. In checkpoint mode, download a checkpoint before closing.' : 'Download a checkpoint before closing. This browser cannot save directly to a file.'}</p></div>
          <div><p class="error hidden" id="setup-error"></p><div class="setup-actions"><button class="btn btn-primary" type="submit">Enter workspace →</button></div></div>
        </form></details>${canOpenLinkedFile() ? '<button type="button" class="text-link" data-restore-backup>Open checkpoint with standard file picker</button>' : ''}<p class="field-note" style="margin-top:18px">Consolidating scores? <a href="board-room/index.html">Open the Board room ↗</a></p></div></section></main>`;
  }

  function packageStatus(item) {
    const entry = state.grades[gradeKey(item.id)];
    if (complete(entry)) return ['done', 'Graded'];
    if (requiredScoreCount(entry) || entry?.decorations?.length || entry?.packageNote?.trim()) return ['progress', 'In progress'];
    return ['', 'Awaiting grading'];
  }
  function feedbackCount(entry) {
    if (!entry) return 0;
    if (state.config.type === 'awards') return awardCategories().filter(([key]) => entry.awards?.[key]?.comment?.trim()).length;
    return CATEGORIES.filter(([key]) => entry.epbs?.current?.[key]?.comment?.trim()).length + (entry.decorations || []).filter(item => item.note?.trim()).length;
  }
  const readyToExport = () => state.packages.length > 0 && count() === state.packages.length;
  const exportLabel = ready => ready ? 'Export completed results' : 'Export results';

  function refreshProgress() {
    const completed = count();
    const total = state.packages.length;
    const ready = total > 0 && completed === total;
    const setText = (element, value) => {
      if (element && element.textContent !== value) element.textContent = value;
    };
    const setWidth = (element, done, total) => {
      const width = `${Math.round(done / total * 100)}%`;
      if (element && element.style.width !== width) element.style.width = width;
    };
    const exportButton = document.getElementById('export-button');
    if (exportButton) {
      exportButton.classList.toggle('export-ready', ready);
      setText(exportButton.querySelector('.export-label'), exportLabel(ready));
    }
    const next = document.getElementById('next-package');
    if (next && next.disabled !== ready) next.disabled = ready;
    setText(document.getElementById('overall-progress'), `${completed} of ${total} graded`);
    setWidth(document.getElementById('overall-progress-fill'), completed, total);

    const entry = grade(), p = progress(entry);
    const button = root.querySelector('.package-item.active');
    if (button) {
      const [statusClass, label] = packageStatus(selected());
      if (button.dataset.gradeStatus !== statusClass) {
        button.dataset.gradeStatus = statusClass;
        if (queueFilter !== 'all') filterPackageQueue();
      }
      const dot = button.querySelector('.status-dot');
      const className = statusClass ? `status-dot ${statusClass}` : 'status-dot';
      if (dot.className !== className) dot.className = className;
      setText(button.querySelector('.status-text'), label);
      setText(button.querySelector('.mini-count'), `${p.done}/${p.total} steps`);
      setWidth(button.querySelector('.mini-fill'), p.done, p.total);
    }
    const current = document.getElementById('current-progress');
    setText(current, `${p.done} of ${p.total} steps complete`);
    const currentFill = document.getElementById('current-progress-fill');
    setWidth(currentFill, p.done, p.total);
    const feedback = document.getElementById('feedback-count');
    const notes = feedbackCount(entry);
    setText(feedback, `${notes} feedback note${notes === 1 ? '' : 's'} · optional, encouraged`);
    const noteStatus = document.getElementById('package-note-status');
    setText(noteStatus, hasPackageNote(entry) ? 'Entered' : noteRequired() ? 'Required' : 'Optional');
    const award = document.getElementById('award-progress');
    if (award) {
      setText(award, `${requiredScoreCount(entry)}/${requiredCount()} complete`);
      awardTemplate().groups.forEach((group, index) => setText(document.querySelector(`[data-award-group-progress="${index}"]`), awardGroupProgress(group, entry)));
    }
    for (const [period] of PERIODS) {
      const label = document.querySelector(`[data-period-progress="${period}"]`);
      setText(label, period === 'current'
        ? `${CATEGORIES.filter(([key]) => Number(entry.epbs?.current?.[key]?.score) >= 6).length}/5 scored`
        : entry.epbs?.[period]?.narrative?.trim() ? 'Narrative added' : 'Narrative needed');
    }
  }
  function filterPackageQueue() {
    const list = root.querySelector('.package-list');
    if (!list) return;
    const query = queueSearch.trim().toLowerCase().replace(/_/g, ' ');
    const rows = [...list.querySelectorAll('[data-package]')];
    const visible = rows.filter(row => {
      const name = row.querySelector('.package-name').textContent.toLowerCase().replace(/_/g, ' ');
      const matchesStatus = queueFilter === 'all' || (row.dataset.gradeStatus === 'done') === (queueFilter === 'done');
      row.hidden = !matchesStatus || !name.includes(query);
      row.tabIndex = -1;
      return !row.hidden;
    });
    const first = visible.find(row => row.classList.contains('active')) || visible[0];
    if (first) first.tabIndex = 0;
    const status = document.getElementById('queue-match-count');
    status.textContent = visible.length === rows.length ? '' : visible.length ? `${visible.length} of ${rows.length} shown` : 'No matching packages';
  }

  function renderWorkspace() {
    if (!state.config || !state.packages.length) return renderSetup();
    const item = selected() || state.packages[0];
    state.currentId = item.id;
    const queueOffset = root.querySelector(".package-list")?.scrollTop || 0;
    root.innerHTML = `<div class="workspace" data-pane="${narrowPane}"><a class="skip-link" href="#grading-panel">Skip to grading</a><header class="topbar"><div class="workspace-nav"><div class="brand"><span class="brand-icon">✦</span> Teal Line</div><a class="text-link" href="board-room/index.html">Board room ↗</a></div><button type="button" class="topbar-center save-status-chip" id="save-status" data-tone="${saveStatusTone(saveStatus)}" title="${esc(sessionFile ? `${saveLocation()} ${fileSaveDetails()}` : saveLocation())}">${esc(saveStatus || (sessionFile ? 'Session file connected' : 'No file autosave'))}</button><div class="top-actions"><button type="button" class="btn btn-secondary" id="print-all-button">Print options</button><button class="btn btn-primary${readyToExport() ? ' export-ready' : ''}" id="export-button"><span class="export-sparkle" aria-hidden="true">✦</span><span class="export-label">${exportLabel(readyToExport())}</span></button><button class="btn btn-secondary" id="settings-button">Settings</button><span class="avatar" title="${esc(state.config.name)}">${esc(initials(state.config.name))}</span></div></header>
      <nav class="narrow-workspace-nav" aria-label="Grader panels">${[['queue', 'Packages', 'package-queue'], ['pdf', 'PDF', 'package-viewer'], ['score', 'Scorecard', 'grading-panel']].map(([pane, label, id]) => `<button type="button" data-narrow-pane="${pane}" aria-controls="${id}" aria-pressed="${pane === narrowPane}">${label}</button>`).join('')}</nav>
      <div class="desk" style="--grade-width:${Number(state.config.gradeWidth) || 360}px"><aside class="sidebar" id="package-queue"><div class="sidebar-head"><div class="queue-heading"><div class="section-kicker">Package queue</div><button type="button" class="text-link" id="my-rankings">My rankings</button></div><h2 id="overall-progress">${count()} of ${state.packages.length} graded</h2><div class="progress-track"><div class="progress-fill" id="overall-progress-fill" style="width:${Math.round(count() / state.packages.length * 100)}%"></div></div></div><div class="queue-controls">
      <label class="sr-only" for="queue-search">Find a package</label><input id="queue-search" type="search" value="${esc(queueSearch)}" placeholder="Find a package">
      <label class="sr-only" for="queue-filter">Package status</label><select id="queue-filter"><option value="all">All packages</option><option value="unfinished" ${queueFilter === 'unfinished' ? 'selected' : ''}>Needs grading</option><option value="done" ${queueFilter === 'done' ? 'selected' : ''}>Graded</option></select>
      <small id="queue-match-count" role="status"></small></div><nav class="package-list" aria-label="PDF packages">${state.packages.map(pkg => { const [statusClass, statusLabel] = packageStatus(pkg); return `<button class="package-item ${pkg.id === item.id ? 'active' : ''}" data-package="${esc(pkg.id)}" aria-current="${pkg.id === item.id}" data-grade-status="${statusClass}" tabindex="${pkg.id === item.id ? 0 : -1}"><span class="package-icon">PDF</span><span><span class="package-name">${esc(pkg.name)}</span><span class="status"><i class="status-dot ${statusClass}"></i><span class="status-text">${statusLabel}</span></span><span class="mini-count">${progress(state.grades[gradeKey(pkg.id)]).done}/${progress(state.grades[gradeKey(pkg.id)]).total} steps</span><span class="mini-track"><span class="mini-fill" style="width:${Math.round(progress(state.grades[gradeKey(pkg.id)]).done / progress(state.grades[gradeKey(pkg.id)]).total * 100)}%"></span></span></span></button>`; }).join('')}</nav><div class="sidebar-foot"><button type="button" class="btn btn-secondary" id="next-package" style="width:100%;margin-bottom:8px" ${count() === state.packages.length ? "disabled" : ""}>Next ungraded package</button><button class="btn btn-secondary" id="add-folder" style="width:100%">Replace PDF folder</button></div></aside>
      <main class="viewer" id="package-viewer"><div class="viewer-toolbar"><div style="min-width:0"><div class="viewer-title">${esc(item.name)}</div><div class="viewer-sub">Package ${state.packages.findIndex(p => p.id === item.id) + 1} of ${state.packages.length}</div></div><div class="viewer-actions"><button class="btn btn-secondary" data-rotate="-90" aria-label="Rotate current page counterclockwise">↶</button><button class="btn btn-secondary" data-rotate="90" aria-label="Rotate current page clockwise">↷</button><div class="markup-tools" role="group" aria-label="PDF markup">
        ${[['highlight', '▰', 'Highlight'], ['draw', '✎', 'Draw'], ['text', 'T', 'Text note'], ['move', '✥', 'Move'], ['edit', 'T✎', 'Edit note'], ['delete', '×', 'Delete mark']].map(([mode, icon, label]) => `<button type="button" class="btn btn-secondary markup-icon" data-markup-mode="${mode}" aria-label="${label}" aria-pressed="false" title="${label}"><span aria-hidden="true">${icon}</span></button>`).join('')}
        <button type="button" class="btn btn-secondary markup-icon" id="undo-markup" aria-label="Undo last mark on page" title="Undo last mark on page" disabled><span aria-hidden="true">↩</span></button>
      </div><button class="btn btn-secondary" id="open-pdf">Open original ↗</button></div></div><small id="markup-hint" class="markup-hint" aria-live="polite" hidden></small><div class="viewer-guide">${guide('Select a package on the left. Read the PDF here while the scan runs. Rotate sideways pages with the arrow buttons. Review the original page before relying on a highlighted phrase.')}</div><div class="scan-summary" id="scan-summary">Scanning searchable PDF text…</div><div class="pdf-stage" id="pdf-stage"><div class="pdf-fallback">Opening PDF…</div></div></main>
      <div class="grade-divider" tabindex="0" role="separator" aria-label="Resize grading panel" aria-orientation="vertical" aria-controls="grading-panel" title="Drag to resize grading panel"><span aria-hidden="true">↔</span></div><aside class="grade-panel" id="grading-panel" tabindex="-1"><div class="grade-head"><div class="section-kicker">${state.config.type === 'awards' ? 'Award evaluation' : 'EFDP evaluation'}</div><h2>Package scoring</h2><div class="muted" style="font-size:12px">${state.config.type === 'awards' ? 'Score each AF 1206 area from 6 to 10 in half point steps.' : 'Score the current EPB and narrate the two earlier EPBs.'}</div><div class="grade-helpers"><button class="text-link" id="score-guide-button">View scoring guide ↗</button><button class="follow-pdf" id="follow-pdf" type="button" aria-pressed="${state.followPdf}" title="Keep the scorecard aligned with the PDF page">${state.followPdf ? 'Following PDF' : 'Follow PDF off'} · page <span id="follow-page">${state.currentPdfPage}</span></button></div><div class="grade-tabs"><button class="grade-tab ${state.gradeTab === 'scores' ? 'active' : ''}" data-grade-tab="scores">Scorecard</button><button class="grade-tab ${state.gradeTab === 'signals' ? 'active' : ''}" data-grade-tab="signals">Signals <span id="signal-count">${(state.scanResults || []).length}</span></button></div><div class="current-progress"><div><strong id="current-progress">${progress(grade()).done} of ${progress(grade()).total} steps complete</strong><span id="feedback-count">${feedbackCount(grade())} feedback notes · optional, encouraged</span></div><div class="progress-track"><div class="progress-fill" id="current-progress-fill" style="width:${Math.round(progress(grade()).done / progress(grade()).total * 100)}%"></div></div></div></div><div class="grade-scroll" id="grade-scroll"></div><div class="grade-foot"><button class="btn btn-secondary" id="save-button">${checkpointButtonLabel()}</button><button class="btn btn-primary" id="review-button">Review & final score</button></div></aside></div></div><div id="modal-host"></div>`;
    filterPackageQueue();
    root.querySelector(".package-list").scrollTop = queueOffset;
    bindGradeDivider();
    renderGrade();
    loadPdf(item);
  }
  function setWorkspacePane(pane) {
    narrowPane = pane;
    root.querySelector('.workspace').dataset.pane = pane;
    root.querySelectorAll('[data-narrow-pane]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.narrowPane === pane)));
  }

  function revealQueuePackage(button) {
    if (!button?.hidden) return;
    queueSearch = '';
    queueFilter = 'all';
    document.getElementById('queue-search').value = queueSearch;
    document.getElementById('queue-filter').value = queueFilter;
    filterPackageQueue();
  }

  function selectWorkspacePackage(button, pane = 'pdf') {
    const current = root.querySelector('.package-item.active');
    current?.classList.remove('active');
    current?.setAttribute('aria-current', 'false');
    const tabStop = root.querySelector('.package-item[tabindex="0"]');
    if (tabStop) tabStop.tabIndex = -1;
    button.classList.add('active');
    button.setAttribute('aria-current', 'true');
    button.tabIndex = 0;
    state.currentId = button.dataset.package;
    const item = selected();
    setWorkspacePane(pane);
    root.querySelector('.viewer-title').textContent = item.name;
    root.querySelector('.viewer-sub').textContent = `Package ${state.packages.indexOf(item) + 1} of ${state.packages.length}`;
    const stage = document.getElementById('pdf-stage');
    delete stage.dataset.activeMarkup;
    stage.classList.remove('markup-active', 'markup-move', 'scan-mode');
    stage.innerHTML = '<div class="pdf-fallback">Opening PDF…</div>';
    stage.scrollTop = 0;
    stage.scrollLeft = 0;
    const hint = document.getElementById('markup-hint');
    hint.hidden = true;
    hint.textContent = '';
    root.querySelectorAll('[data-markup-mode]').forEach(tool => tool.setAttribute('aria-pressed', 'false'));
    root.querySelectorAll('[data-grade-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.gradeTab === state.gradeTab));
    document.getElementById('grade-scroll').scrollTop = 0;
    renderGrade();
    refreshProgress();
    loadPdf(item);
  }

  function bindGradeDivider() {
    const divider = root.querySelector('.grade-divider');
    const desk = divider.closest('.desk');
    const panel = root.querySelector('#grading-panel');
    const maxWidth = () => Math.floor(window.innerWidth * 0.48);
    const width = () => Math.round(panel.getBoundingClientRect().width);
    const updateAria = () => {
      divider.setAttribute('aria-valuemin', '280');
      divider.setAttribute('aria-valuemax', maxWidth());
      divider.setAttribute('aria-valuenow', width());
    };
    const setWidth = value => {
      desk.style.setProperty('--grade-width', `${Math.max(280, Math.min(maxWidth(), value))}px`);
      updateAria();
    };
    const saveWidth = () => {
      state.config.gradeWidth = width();
      markUnsaved();
      persist(true);
    };

    const observer = new ResizeObserver(updateAria);
    observer.observe(panel);
    // Disconnect when the workspace is replaced.
    const previousObserver = gradeResizeObserver;
    previousObserver?.disconnect();
    gradeResizeObserver = observer;
    updateAria();
    let drag;
    divider.addEventListener('pointerdown', event => {
      if (event.button !== 0 || drag) return;
      drag = { id: event.pointerId, x: event.clientX, width: width() };
      divider.focus();
      divider.setPointerCapture(event.pointerId);
      divider.classList.add('dragging');
    });
    divider.addEventListener('pointermove', event => {
      if (drag?.id === event.pointerId) setWidth(drag.width + drag.x - event.clientX);
    });
    divider.addEventListener('lostpointercapture', event => {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      divider.classList.remove('dragging');
      saveWidth();
    });
    divider.addEventListener('keydown', event => {
      const values = { ArrowLeft: width() + 24, ArrowRight: width() - 24, Home: 280, End: maxWidth() };
      if (!Object.hasOwn(values, event.key)) return;
      event.preventDefault();
      setWidth(values[event.key]);
      saveWidth();
    });
  }
  function awardGroupProgress(group, entry) {
    const complete = group.keys.filter(key => {
      const cell = entry.awards?.[key];
      return Number(cell?.score) >= 6 && Number(cell?.score) <= 10 && (!group.commentRequired || cell.comment?.trim());
    }).length;
    return `${complete}/${group.keys.length} complete`;
  }

  function renderGrade() {
    const entry = grade();
    if (state.gradeTab === 'signals') { renderSignalsPanel(); return; }
    if (state.config.type === 'awards') {
      const template = awardTemplate();
      const groups = template.groups.map((group, groupIndex) => {
        const statements = Awards.entries({ groups: [group] });
        const body = statements.map(([key, label, commentRequired]) => {
          const cell = entry.awards?.[key] || {};
          return `<div class="score-row"><div class="score-row-top"><label class="score-label" for="award-${key}">${esc(group.keys.length === 1 ? label : `Statement ${group.keys.indexOf(key) + 1}`)}</label><select class="score-select" id="award-${key}" data-award-key="${key}" data-award-field="score" aria-label="${esc(label)} score">${scoreOptions(cell.score || '')}</select></div><div class="score-meaning" data-score-meaning>${esc(scoreMeaning(cell.score))}</div><textarea class="comment-input" rows="2" data-award-key="${key}" data-award-field="comment" placeholder="${commentRequired ? 'Required comment' : 'Optional comment'}" aria-label="${esc(label)} comment" ${commentRequired ? 'required' : ''}>${esc(cell.comment || '')}</textarea></div>`;
        }).join('');
        return `<details class="grade-section award-score-group" ${groupIndex === 0 || template.groups.length <= 4 && awardCategories().length <= 6 ? 'open' : ''}><summary>${esc(group.name)} · <span data-award-group-progress="${groupIndex}">${awardGroupProgress(group, entry)}</span></summary>${body}</details>`;
      }).join('');
      document.getElementById('grade-scroll').innerHTML = guide('Score each performance statement. Check which comments are required by the template.') + `<section class="grade-section"><div class="epb-header"><span class="epb-title">${esc(template.name)}</span><span class="epb-pill" id="award-progress">${requiredScoreCount(entry)}/${requiredCount()} complete</span></div><small>${esc(template.cycle)}</small></section>${groups}<div class="summary-strip"><span>Entered score average</span><strong id="live-average">${average(allScores(entry))}</strong></div>${packageNoteField(entry)}`;
      return;
    }
    document.getElementById('grade-scroll').innerHTML = guide('Rate the five areas on the current EPB. Write one narrative for each earlier EPB. Write a package note at the bottom, then open Review & final score. Decoration and category comments are optional.') + `<section class="grade-section" data-score-section="current"><div class="epb-header"><span class="epb-title">Current EPB</span><span class="epb-pill" data-period-progress="current">${CATEGORIES.filter(([key]) => Number(entry.epbs?.current?.[key]?.score) >= 6).length}/5 scored</span></div>${CATEGORIES.map(([key, label]) => { const cell = entry.epbs?.current?.[key] || {}; return `<div class="score-row"><div class="score-row-top"><label class="score-label" for="score-current-${key}">${key} <span style="font-weight:400;color:#819187">· ${label}</span></label><select class="score-select" id="score-current-${key}" data-period="current" data-key="${key}" data-field="score" aria-label="Current EPB ${label} score">${scoreOptions(cell.score)}</select></div><div class="score-meaning" data-score-meaning>${esc(scoreMeaning(cell.score))}</div><textarea class="comment-input" rows="1" data-period="current" data-key="${key}" data-field="comment" placeholder="Add feedback for the member…" aria-label="Current EPB ${label} comment">${esc(cell.comment || '')}</textarea></div>`; }).join('')}</section>
      ${PERIODS.slice(1).map(([period, title]) => `<section class="grade-section" data-score-section="${period}"><div class="epb-header"><span class="epb-title">${title}</span><span class="epb-pill" data-period-progress="${period}">${entry.epbs?.[period]?.narrative?.trim() ? 'Narrative added' : 'Narrative needed'}</span></div><p class="muted" style="font-size:12px">Describe this EPB's performance, impact, and growth. No numeric rating is needed.</p><label class="field-label" for="narrative-${period}">Review narrative</label><textarea class="comment-input" id="narrative-${period}" rows="5" data-period="${period}" data-field="narrative" placeholder="What did this EPB show? Include evidence and context for the final decision…" aria-label="${title} review narrative">${esc(entry.epbs?.[period]?.narrative || '')}</textarea></section>`).join('')}
      <section class="grade-section"><div class="epb-header"><span class="epb-title">Decorations</span><span class="epb-pill">OPTIONAL</span></div><p class="muted" style="font-size:12px">Record any decorations you want to discuss and your thoughts about them.</p><div id="decorations">${entry.decorations.map((decoration, index) => decorationHtml(decoration, index)).join('')}</div><button class="text-link" id="add-decoration">＋ Add decoration</button></section>
      <div class="summary-strip"><span style="font-size:12px;color:#64816e">Entered score average</span><strong id="live-average">${average(allScores(entry))}</strong></div>${packageNoteField(entry)}`;
    scrollGradeToPage();
  }
  function periodForPage(page, total) {
    if (total <= 3) return PERIODS[Math.min(2, page - 1)][0];
    if (page <= 2) return 'current';
    return PERIODS[Math.min(2, 1 + Math.floor((page - 3) * 2 / Math.max(1, total - 3)))][0];
  }
  function scrollGradeToPage() {
    if (!state.followPdf || state.gradeTab !== 'scores' || state.config.type !== 'efdp') return;
    const panel = document.getElementById('grade-scroll');
    const section = panel?.querySelector(`[data-score-section="${periodForPage(state.currentPdfPage, state.pdfPageCount)}"]`);
    if (!section || document.activeElement?.matches('.grade-panel textarea, .grade-panel input, .grade-panel select')) return;
    panel.scrollTop += section.getBoundingClientRect().top - panel.getBoundingClientRect().top - 12;
  }
  function syncPdfScroll(stage) {
    const cards = [...stage.querySelectorAll('.scanned-page')];
    if (!cards.length) return;
    const top = stage.getBoundingClientRect().top + 45;
    let page = 1, distance = Infinity;
    cards.forEach((card, index) => { const d = Math.abs(card.getBoundingClientRect().top - top); if (d < distance) { distance = d; page = index + 1; } });
    if (page === state.currentPdfPage) return;
    state.currentPdfPage = page;
    refreshMarkupTools();
    const indicator = document.getElementById('follow-page');
    if (indicator) indicator.textContent = page;
    scrollGradeToPage();
  }
  function packageNoteField(entry) {
    return `<section class="grade-section package-note-section">
      <div class="epb-header"><label class="epb-title" for="package-note">Package note</label><span class="epb-pill" id="package-note-status">${hasPackageNote(entry) ? 'Entered' : noteRequired() ? 'Required' : 'Optional'}</span></div>
      <p class="muted" id="package-note-help">Summarize what stood out and what the member could improve. This note is included in your export and meeting packet.</p>
      <textarea class="textarea" id="package-note" rows="5" ${noteRequired() ? 'required' : ''} aria-describedby="package-note-help" placeholder="Add your overall feedback…">${esc(entry.packageNote || '')}</textarea>
    </section>`;
  }
  function renderSignalsPanel() {
    const matches = state.scanResults || [];
    const status = state.scanStatus || 'Scanning this PDF…';
    document.getElementById('grade-scroll').innerHTML = guide('Open a result to read the phrase on its page. Use Scan all pages as images if the PDF text looks incomplete. Signals help you find evidence during your review.') + `<section class="grade-section"><div class="epb-header"><span class="epb-title">Evidence signals</span><span class="epb-pill">${matches.length} FOUND</span></div><p class="muted" style="font-size:12px">Color flags mark language for your review. A mention is not proof of an award or an automatic score. Check the surrounding passage and the member it refers to.</p><p class="scan-status">${esc(status)}</p><button type="button" class="text-link" id="force-ocr">Scan all pages as images</button>${window.EFDPScanner.BUCKETS.map(bucket => { const hits = matches.map((match, index) => ({ ...match, index })).filter(match => match.bucket === bucket.id); return hits.length ? `<section class="signal-group"><h3><i style="background:${bucket.color}"></i>${esc(bucket.label)} <span>${hits.length}</span></h3><p>${esc(bucket.description)}</p>${hits.map(hit => `<article class="signal-card"><div class="signal-card-top"><strong>Page ${hit.page}${hit.source === 'OCR' ? ' · OCR' : ''}</strong><button class="text-link" data-jump-page="${hit.page}">Go to page ↗</button></div><div class="signal-phrase">${esc(hit.phrase)}</div><p>${esc(hit.context)}</p></article>`).join('')}</section>` : ''; }).join('')}${!matches.length && !status.startsWith('Scanning') && !status.startsWith('Opening PDF') ? '<div class="empty">No rule matches in searchable text. Read the package in full before deciding a score.</div>' : ''}</section>`;
  }
  function decorationHtml(decoration, index) {
    return `<div class="decoration-card" data-decoration="${index}"><input class="text-input" data-decoration-field="name" placeholder="Decoration name" aria-label="Decoration name" value="${esc(decoration.name || '')}"><textarea class="comment-input decoration-note" rows="1" data-decoration-field="note" placeholder="Your thoughts on this decoration…" aria-label="Decoration note">${esc(decoration.note || '')}</textarea><button class="text-link" data-remove-decoration="${index}" style="color:#ac6353">Remove</button></div>`;
  }
  const displayedScanMatches = new WeakMap();
  function renderScanSummary(progress) {
    const summary = document.getElementById('scan-summary');
    if (!summary) return;
    const matches = state.scanResults || [];
    const status = state.scanStatus || 'Scanning…';
    const previous = displayedScanMatches.get(summary);
    const changed = !previous || matches.length !== previous.length || matches.some((match, index) => match !== previous[index]);
    if (changed) {
      const counts = new Map();
      for (const match of matches) counts.set(match.bucket, (counts.get(match.bucket) || 0) + 1);
      summary.innerHTML = `<span class="scan-summary-status"></span>${window.EFDPScanner.BUCKETS.filter(bucket => counts.has(bucket.id)).map(bucket => `<span class="scan-chip"><i style="background:${bucket.color}"></i>${esc(bucket.label)} ${counts.get(bucket.id)}</span>`).join('')}`;
      displayedScanMatches.set(summary, matches);
      const badge = document.getElementById('signal-count');
      if (badge) badge.textContent = matches.length;
    }
    summary.querySelector('.scan-summary-status').textContent = status;
    let bar = summary.querySelector('progress');
    if (progress) {
      if (!bar) { bar = document.createElement('progress'); summary.append(bar); }
      bar.max = progress.pages;
      bar.value = progress.value;
      bar.setAttribute('aria-label', progress.rendering ? 'PDF rendering progress' : 'Evidence scan progress');
    } else {
      bar?.remove();
    }
    if (state.gradeTab === 'signals') {
      const panelStatus = document.querySelector('#grade-scroll .scan-status');
      if (changed || (!progress && !matches.length) || !panelStatus) renderSignalsPanel();
      else panelStatus.textContent = status;
    }
  }
  // Rotated pages can finish scanning before the original document scan.
  const rotatedSignals = new Map();
  const rotationRequests = new Map();
  let pdfRequest;
  function cancelPdfWork() {
    pdfRequest?.abort();
    for (const request of rotationRequests.values()) request.abort();
    rotationRequests.clear();
  }
  let forceCurrentOcr = false;
  function mergeRotatedSignals(matches) {
    if (!rotatedSignals.size) return matches;
    return [...matches.filter(match => !rotatedSignals.has(match.page)), ...[...rotatedSignals.values()].flat()]
      .sort((a, b) => a.page - b.page || a.start - b.start);
  }

  const markup = window.EFDPMarkup;
  function marksFor(id, page) {
    return state.config.pageMarkup?.[gradeKey(id)]?.[page] || [];
  }

  function refreshMarkupTools() {
    const undo = document.getElementById('undo-markup');
    if (undo) undo.disabled = !marksFor(state.currentId, state.currentPdfPage).length;
  }

  function requestMarkupText(initial) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'markup-note-dialog';
      const editing = initial !== null;
      dialog.setAttribute('aria-label', editing ? 'Edit text note' : 'Add text note');
      dialog.innerHTML = `<form method="dialog"><label for="markup-text">Text note</label><textarea id="markup-text" rows="4" maxlength="${markup.noteLimit}" aria-describedby="markup-text-count" class="textarea" required autofocus></textarea><p id="markup-text-count" class="field-note markup-text-count">0 / ${markup.noteLimit} characters</p><div class="review-actions"><button type="submit" value="cancel" class="btn btn-secondary" formnovalidate>Cancel</button><button type="submit" value="add" class="btn btn-primary">${editing ? 'Save note' : 'Add note'}</button></div></form>`;
      const textarea = dialog.querySelector('textarea');
      const counter = dialog.querySelector('#markup-text-count');
      const showCount = () => { counter.textContent = `${textarea.value.length} / ${markup.noteLimit} characters`; };
      textarea.value = initial || '';
      showCount();
      textarea.addEventListener('input', showCount);
      document.body.append(dialog);
      dialog.addEventListener('close', () => {
        const value = dialog.returnValue === 'add' ? textarea.value.trim() : '';
        dialog.remove();
        resolve(value);
      }, { once: true });
      dialog.showModal();
    });
  }

  const connectMarkup = (item, token = state.scanToken) => (card, viewport, page) => markup.connect(card, viewport, {
    mode: () => document.getElementById('pdf-stage')?.dataset.activeMarkup,
    read: () => marksFor(item.id, page),
    add: mark => {
      if (item.id !== state.currentId || token !== state.scanToken) return;
      const pages = (state.config.pageMarkup ||= {})[gradeKey(item.id)] ||= {};
      (pages[page] ||= []).push(mark);
      state.currentPdfPage = page;
      const indicator = document.getElementById('follow-page');
      if (indicator) indicator.textContent = page;
      const displayed = document.getElementById(card.id);
      if (displayed && displayed !== card) markup.redraw(displayed);
      refreshMarkupTools();
      queueSave();
    },
    replace: (original, revised) => {
      if (item.id !== state.currentId || token !== state.scanToken) return;
      const marks = marksFor(item.id, page);
      const index = marks.indexOf(original);
      if (index < 0) return;
      if (revised) marks[index] = revised;
      else marks.splice(index, 1);
      const displayed = document.getElementById(card.id);
      if (displayed && displayed !== card) markup.redraw(displayed);
      refreshMarkupTools();
      queueSave();
    },
    text: requestMarkupText,
  });

  async function rotateCurrentPage(item, page, change) {
    const card = document.getElementById(`pdf-page-${page}`);
    const body = card?.querySelector('.scanned-page-body');
    if (!body) return;
    const stage = document.getElementById('pdf-stage');
    const rotations = (state.config.rotations ||= {})[item.id] ||= {};
    const rotation = rotations[page] = ((rotations[page] || 0) + change + 360) % 360;
    const delta = (rotation - Number(card.dataset.rotation) + 360) % 360;
    const swapped = delta % 180 !== 0;
    const width = parseFloat(body.style.width), height = parseFloat(body.style.height);
    card.style.width = `${swapped ? height : width}px`;
    const slot = body.parentElement;
    slot.style.height = `${swapped ? width : height}px`;
    body.style.transform = `translate(-50%, -50%) rotate(${delta}deg)`;
    body.dataset.previewRotation = delta;
    body.classList.add('rotated-page-body');
    queueSave();

    rotationRequests.get(page)?.abort();
    const request = new AbortController(), token = state.scanToken;
    rotationRequests.set(page, request);
    const isCurrent = () => !request.signal.aborted && token === state.scanToken;
    const preview = document.createElement('div');
    try {
      const result = await window.EFDPViewer.show(item.file, preview, () => {}, isCurrent, { [page]: rotation },
        forceCurrentOcr, { onlyPage: page, width: stage.clientWidth, onPage: connectMarkup(item), signal: request.signal });
      if (!result || !isCurrent() || result.ocrError) return;
      const replacement = preview.querySelector('.scanned-page');
      if (!replacement || !card.isConnected) return;
      card.replaceWith(replacement);
      markup.redraw(replacement);
      rotatedSignals.set(page, result.matches);
      const matches = state.scanResults = mergeRotatedSignals(state.scanResults || []);
      if (state.scanStatus?.includes('signals across')) {
        state.scanStatus = state.scanStatus.replace(/^\d+ signals/, `${matches.length} signals`);
      }
      renderScanSummary();
    } catch {
      // The visible rotation and existing highlights remain usable if a rescan fails.
    } finally {
      if (rotationRequests.get(page) === request) rotationRequests.delete(page);
    }
  }

  async function loadPdf(item, returnPage = 1, forceOcr = false) {
    const token = ++state.scanToken;
    cancelPdfWork();
    const { signal } = pdfRequest = new AbortController();
    rotatedSignals.clear();
    forceCurrentOcr = forceOcr;
    state.currentPdfPage = 1;
    state.pdfPageCount = 1;
    refreshMarkupTools();
    const pageIndicator = document.getElementById('follow-page');
    if (pageIndicator) pageIndicator.textContent = '1';
    scrollGradeToPage();
    closeObjectUrl();
    const stage = document.getElementById('pdf-stage');
    stage.onscroll = () => syncPdfScroll(stage);
    if (!item?.file) { stage.innerHTML = '<div class="pdf-fallback">PDF unavailable. Replace the folder in Settings.</div>'; return; }
    state.objectUrl = URL.createObjectURL(item.file);
    state.scanResults = [];
    state.scanStatus = 'Scanning pages…';
    renderScanSummary();
    try {
      const result = await window.EFDPViewer.show(item.file, stage, ({ matches, page, pages, ocrPages = 0, cachedOcrPages = 0, rendering = false, processed = 0, eta = null }) => {
        if (token !== state.scanToken) return;
        state.pdfPageCount = pages;
        pdfPageCounts.set(item.file, pages);
        if (rendering && page === returnPage && returnPage > 1) document.getElementById(`pdf-page-${page}`)?.scrollIntoView({ block: 'start' });
        state.scanResults = mergeRotatedSignals(matches);
        state.scanStatus = rendering
          ? `Opening PDF · ${page}/${pages} pages ready`
          : `Scanning evidence · ${Math.floor(processed)}/${pages} pages${cachedOcrPages ? ` · ${cachedOcrPages} cached` : ''}${eta > 0 ? ` · about ${eta}s left` : ''}`;
        renderScanSummary({ pages, value: rendering ? page : processed, rendering });
      }, () => !signal.aborted && token === state.scanToken && state.currentId === item.id, state.config.rotations?.[item.id], forceOcr, { onPage: connectMarkup(item), signal });
      if (token !== state.scanToken || !result) return;
      const matches = state.scanResults = mergeRotatedSignals(result.matches);
      state.scanStatus = `${matches.length} signals across ${result.pages} page${result.pages === 1 ? '' : 's'}${result.ocrPages ? ` · OCR ${result.ocrPages} (${result.cachedOcrPages} cached)` : ''}${result.ocrError ? ` · OCR unavailable: ${result.ocrError}` : ''}`;
      renderScanSummary();
    } catch (error) {
      if (signal.aborted || token !== state.scanToken) return;
      stage.classList.remove('scan-mode');
      const frame = document.createElement('iframe');
      frame.className = 'pdf-frame'; frame.title = `PDF: ${item.name}`;
      frame.src = `${state.objectUrl}#toolbar=1&navpanes=0`;
      stage.replaceChildren(frame);
      state.scanStatus = `Scan unavailable: ${errorMessage(error)}. Original PDF shown.`;
      renderScanSummary();
    }
  }
  function updateGradeField(target) {
    const entry = grade();
    const { period, key, field } = target.dataset;
    entry.epbs[period] ||= {};
    if (field === 'narrative') {
      if (entry.epbs[period].narrative !== target.value) entry.finalScore = '';
      entry.epbs[period].narrative = target.value;
    } else {
      entry.epbs[period][key] ||= { score: '', comment: '' };
      if (field === 'score' && entry.epbs[period][key].score !== target.value) entry.finalScore = '';
      entry.epbs[period][key][field] = target.value;
    }
    entry.updatedAt = new Date().toISOString();
    if (field === 'score') target.closest('.score-row')?.querySelector('[data-score-meaning]')?.replaceChildren(document.createTextNode(scoreMeaning(target.value)));
    document.getElementById('live-average').textContent = average(allScores(entry));
    refreshProgress();
    queueSave();
  }
  function updateAwardField(target) {
    const entry = grade();
    const { awardKey, awardField } = target.dataset;
    entry.awards ||= {};
    entry.awards[awardKey] ||= { score: '', comment: '' };
    if ((awardField === 'score' || awardCategories().some(([key, , required]) => key === awardKey && required)) && entry.awards[awardKey][awardField] !== target.value) entry.finalScore = '';
    entry.awards[awardKey][awardField] = target.value;
    entry.updatedAt = new Date().toISOString();
    if (awardField === 'score') target.closest('.score-row')?.querySelector('[data-score-meaning]')?.replaceChildren(document.createTextNode(scoreMeaning(target.value)));
    document.getElementById('live-average').textContent = average(allScores(entry));
    refreshProgress();
    queueSave();
  }
  function trend(entry) {
    const prior = ['previous1', 'previous2'].filter(period => entry.epbs?.[period]?.narrative?.trim()).length;
    return { text: 'Compare the two earlier narratives with the current EPB before choosing the final score.', className: 'trend-flat', delta: `${prior}/2 prior narratives` };
  }
  function reviewPackageNote(entry) {
    return entry.packageNote?.trim() ? `<div class="review-section"><h3>Package note</h3><div class="review-note package-note-text">${esc(entry.packageNote.trim())}</div></div>` : '';
  }
  function openReview() {
    const entry = grade(); const t = trend(entry);
    state.modal = 'review';
    if (state.config.type === 'awards') {
      document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Review award score"><div class="modal-head"><div><div class="section-kicker">Final decision · award board</div><h2>Review this AF 1206</h2><div class="muted" style="font-size:12px">${esc(selected().name)} · ${esc(state.config.name)}</div></div><button class="icon-btn" data-close-modal aria-label="Close">×</button></div>${guide('Review the entered scores and notes, then select your final package score. The average is a reference. Save your final score before exporting results.')}<div class="review-grid"><div class="metric"><small>Entered average</small><strong>${average(allScores(entry))}</strong><span>${allScores(entry).length} of ${awardCategories().length} areas scored</span></div><div class="metric"><small>Highest area</small><strong>${allScores(entry).length ? Math.max(...allScores(entry)) : '—'}</strong><span>Evidence to consider</span></div><div class="metric"><small>Lowest area</small><strong>${allScores(entry).length ? Math.min(...allScores(entry)) : '—'}</strong><span>Opportunity for feedback</span></div></div><div class="insight">Review each area and its notes before making a final package judgment. The average is a reference, not an automatic final score.</div><div class="review-section"><h3>AF 1206 scorecard</h3>${awardCategories().map(([key, label, commentRequired]) => { const cell = entry.awards?.[key] || {}; return `<div class="review-line"><span>${esc(label)}</span><b>${esc(cell.score || '—')}</b></div>${cell.comment ? `<div class="review-note">${esc(cell.comment)}</div>` : ''}`; }).join('')}</div>${reviewPackageNote(entry)}<div class="review-section"><label class="field-label" for="final-score">Final package score · 6–10 in half points</label><select class="select-input final-score" id="final-score">${scoreOptions(entry.finalScore)}</select><div class="score-meaning" id="final-score-meaning">${esc(scoreMeaning(entry.finalScore))}</div><p class="field-note">Complete all ratings and any required comments before finalizing.</p><p class="error hidden" id="review-error"></p></div><div class="review-actions"><button class="btn btn-secondary" data-close-modal>Back to grading</button><button class="btn btn-primary" id="finalize-button">Save final score</button></div></div></div>`;
      return;
    }
    document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Review package score"><div class="modal-head"><div><div class="section-kicker">Final decision</div><h2>Review this package</h2><div class="muted" style="font-size:12px">${esc(selected().name)} · ${esc(state.config.name)}</div></div><button class="icon-btn" data-close-modal aria-label="Close">×</button></div>
      ${guide('Review the entered scores and notes, then select your final package score. The average is a reference. Save your final score before exporting results.')}<div class="review-grid"><div class="metric"><small>Current EPB</small><strong>${periodAverage(entry, 'current')}</strong><span>Average entered score</span></div><div class="metric"><small>Previous 2 EPBs</small><strong>${['previous1', 'previous2'].filter(period => entry.epbs?.[period]?.narrative?.trim()).length}/2</strong><span>Narratives entered</span></div><div class="metric"><small>Overall entered</small><strong>${average(allScores(entry))}</strong><span>${allScores(entry).length} scored items</span></div></div>
      <div class="insight"><strong class="${t.className}">Prior EPBs ${t.delta}</strong> · ${t.text} The prior EPBs are narrative context, not numeric ratings.</div>
      <div class="review-section"><h3>Current EPB</h3>${CATEGORIES.map(([key, label]) => { const cell = entry.epbs?.current?.[key] || {}; return `<div class="review-line"><span>${esc(label)}</span><b>${esc(cell.score || '—')}</b></div>${cell.comment ? `<div class="review-note">${esc(cell.comment)}</div>` : ''}`; }).join('')}</div>
      ${PERIODS.slice(1).map(([period, title]) => `<div class="review-section"><h3>${title} · narrative</h3><div class="review-note">${esc(entry.epbs?.[period]?.narrative || 'No narrative entered')}</div></div>`).join('')}
      ${decorationNotes(entry).length ? `<div class="review-section"><h3>Decorations</h3>${decorationNotes(entry).map(d => `<div class="review-line"><span>${esc(d.name || 'Untitled decoration')}</span></div>${d.note ? `<div class="review-note">${esc(d.note)}</div>` : ''}`).join('')}</div>` : ''}
      ${reviewPackageNote(entry)}<div class="review-section"><label class="field-label" for="final-score">Final package score · 6–10 in half points</label><select class="select-input final-score" id="final-score">${scoreOptions(entry.finalScore)}</select><div class="score-meaning" id="final-score-meaning">${esc(scoreMeaning(entry.finalScore))}</div><p class="field-note">Your final judgment can differ from the entered score average.</p><p class="error hidden" id="review-error"></p></div><div class="review-actions"><button class="btn btn-secondary" data-close-modal>Back to grading</button><button class="btn btn-primary" id="finalize-button">Save final score</button></div></div></div>`;
  }
  function openRankings() {
    state.modal = 'rankings';
    const ranked = state.packages.map(pkg => ({ pkg, entry: state.grades[gradeKey(pkg.id)] }))
      .filter(({ entry }) => complete(entry))
      .sort((a, b) => Number(b.entry.finalScore) - Number(a.entry.finalScore) ||
        a.pkg.name.localeCompare(b.pkg.name, undefined, { numeric: true }));
    let rank = 0;
    const rows = ranked.map(({ pkg, entry }, index) => {
      if (!index || Number(entry.finalScore) !== Number(ranked[index - 1].entry.finalScore)) rank = index + 1;
      const name = pkg.name.replace(/\.pdf$/i, '').replace(/^\d+_/, '').replace(/_/g, ' ');
      return `<li><button type="button" class="personal-rank-row" data-ranked-package="${esc(pkg.id)}" title="${esc(pkg.name)}">
        <span class="personal-rank-position"><span class="sr-only">Rank </span>${rank}</span><span class="personal-rank-name">${esc(name)}</span>
        <strong><span class="sr-only">Final score </span>${esc(entry.finalScore)}</strong><span aria-hidden="true">›</span>
      </button></li>`;
    }).join('');
    document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop">
      <div class="modal personal-rank-dialog" role="dialog" aria-modal="true" aria-labelledby="personal-rank-title">
        <div class="modal-head"><div><h2 id="personal-rank-title">My rankings</h2><p class="field-note">${ranked.length} of ${state.packages.length} packages graded</p></div><button class="icon-btn" data-close-modal aria-label="Close">×</button></div>
        ${ranked.length ? `<p>Sorted by your final scores. Select a package to reopen it.</p><ul class="personal-rank-list">${rows}</ul>`
          : '<p>Finalize a package score to see it here.</p>'}
      </div>
    </div>`;
  }

  function openCredits() {
    state.modal = 'credits';
    document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop">
      <div class="modal about-dialog" role="dialog" aria-modal="true" aria-labelledby="credits-title">
        <div class="modal-head">
          <div class="about-title"><span class="brand-icon" aria-hidden="true">✦</span><h2 id="credits-title">About Teal Line</h2></div>
          <button class="icon-btn" data-close-modal aria-label="Close">×</button>
        </div>
        <p class="about-description">An offline workspace for grading EFDP and AF 1206 packages and running boards.</p>
        <div class="about-byline">
          <img class="about-photo" src="assets/creator-photo.jpg" alt="Nathaniel Pahlow at the beach" width="88" height="120">
          <div><span>Designed and built by</span><strong>Nathaniel Pahlow</strong></div>
        </div>
        <nav class="about-links" aria-label="Creator and project links">
          <a href="https://github.com/Chapsticking" target="_blank" rel="noopener noreferrer">GitHub profile <span aria-hidden="true">↗</span></a>
          <a href="https://www.linkedin.com/in/nathaniel-pahlow/" target="_blank" rel="noopener noreferrer">LinkedIn <span aria-hidden="true">↗</span></a>
          <a href="https://github.com/Chapsticking/EFDP-1206-Award-Grading-Tool" target="_blank" rel="noopener noreferrer">Project repository <span aria-hidden="true">↗</span></a>
        </nav>
        <details class="about-extra"><summary>Teal assessment</summary><p>This app was graded 10 out of 10 for teal. The board is still investigating the other colors.</p></details>
      </div>
    </div>`;
  }
  function openSettings() {
    state.modal = 'settings';
    document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Settings"><div class="modal-head"><div><div class="section-kicker">Session</div><h2>Settings</h2></div><button class="icon-btn" data-close-modal aria-label="Close">×</button></div>${guide('Change your appearance and manage how the grader saves your session.')}<div class="settings-row"><div><strong>Grader</strong><small>${esc(state.config.name)}</small></div><button class="btn btn-secondary" id="edit-setup">Edit setup</button></div><div class="settings-row"><div><strong>Package folder</strong><small>${esc(state.config.folderName)} · ${state.packages.length} PDFs stored locally</small></div><button class="btn btn-secondary" id="settings-replace-folder">Replace folder</button></div><div class="settings-row"><label for="appearance">Appearance</label><select class="select-input" id="appearance"><option value="system">System</option><option value="light" ${state.config.theme === 'light' ? 'selected' : ''}>Light</option><option value="dark" ${state.config.theme === 'dark' ? 'selected' : ''}>Dark</option></select></div><div class="settings-row"><div><strong>${sessionFile ? 'Linked session file' : 'Manual checkpoints'}</strong><small>${sessionFile ? esc(sessionFile.name) : 'Download a checkpoint before closing.'}</small></div>${directFileSave ? '<button type="button" class="btn btn-primary" id="choose-session-file">Choose save file</button>' : '<span class="save-file-unavailable"><button type="button" class="btn btn-secondary" aria-disabled="true" aria-describedby="save-file-help">Choose save file</button><span id="save-file-help" class="save-file-help" role="tooltip">Your browser or organization’s settings do not allow direct file writes. Use Download checkpoint to save your session manually.</span></span>'}</div>${sessionFile ? `<p class="field-note">The browser shares the filename only. Look for it in the folder you chose when linking the file.</p><div class="settings-row"><div><strong>Session file health</strong><small id="file-save-details" role="status">${esc(fileSaveDetails())}</small></div><button type="button" class="btn btn-secondary" id="check-session-file">Check file health</button><button type="button" class="btn btn-secondary" id="disconnect-file">Use manual checkpoints</button></div>` : ''}<div class="settings-tools">${canOpenLinkedFile() ? '<button type="button" class="btn btn-secondary" data-open-session>Open existing session file</button>' : ''}<button type="button" class="btn btn-secondary" id="download-backup">${directFileSave ? 'Download session backup' : 'Download checkpoint'}</button>${window.crypto?.subtle ? '<button type="button" class="btn btn-secondary" id="download-progress-only">Download progress only</button>' : ''}<button type="button" class="btn btn-secondary" data-restore-backup>Restore checkpoint</button></div><button type="button" class="text-link" id="credits-button">About Teal Line</button></div></div>`;
  }
  const backupInput = document.getElementById('backup-input');
  const readPdf = file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const backupLayout = 'one-package-per-line';
  const backupPrefix = JSON.stringify({ layout: backupLayout }).slice(0, -1) + ',';

  async function makeBackup(session, packages, onProgress) {
    const header = JSON.stringify({ layout: backupLayout, format: 'teal-line-grader-backup', version: 1, session });
    const parts = [header.slice(0, -1), ',"packages":[\n'];
    for (const [index, { id, name, path, file }] of packages.entries()) {
      const pdf = await readPdf(file);
      if (parts.length > 2) parts.push(',\n');
      parts.push(new Blob([JSON.stringify({ id, name, path, pdf })]));
      onProgress?.(index + 1, packages.length);
    }
    parts.push('\n]}');
    return new Blob(parts, { type: 'application/json' });
  }

  const progressLayout = 'reconnect-pdfs';
  // Base64 brings 1.5 GiB of PDFs to roughly 2 GiB before checkpoint metadata.
  const fullCheckpointThreshold = 1536 * 1024 ** 2;
  const pdfDigests = new WeakMap();
  const progressSessionFiles = new WeakSet();

  function preferProgressCheckpoint(packages = state.packages) {
    return Boolean(window.crypto?.subtle && packages.reduce((size, pkg) => size + pkg.file.size, 0) >= fullCheckpointThreshold);
  }

  function checkpointButtonLabel() {
    return sessionFile ? 'Save progress' : preferProgressCheckpoint() ? 'Download progress checkpoint' : 'Download checkpoint';
  }

  const relativePath = path => path.slice(path.indexOf('/') + 1);
  async function pdfDigest(file) {
    if (!pdfDigests.has(file)) {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      pdfDigests.set(file, Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join(''));
    }
    return pdfDigests.get(file);
  }

  async function makeProgressCheckpoint(session, packages, onProgress) {
    const manifest = [];
    for (const [index, { id, name, path, file }] of packages.entries()) {
      manifest.push({ id, name, path, size: file.size, digest: await pdfDigest(file) });
      onProgress?.(index + 1, packages.length);
    }
    return new Blob([JSON.stringify({ format: 'teal-line-grader-backup', version: 1,
      layout: progressLayout, session, packages: manifest })], { type: 'application/json' });
  }

  function sessionFilename(boardType) {
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map(part => String(part).padStart(2, '0')).join('-');
    return `Session_${boardType === 'awards' ? '1206' : 'EFDP'}_${date}.json`;
  }

  const sessionPickerId = 'teal-line-session';
  const sessionFileTypes = [{ description: 'Teal Line session', accept: { 'application/json': ['.json'] } }];
  async function chooseSessionFile(button) {
    if (!directFileSave) return downloadBackup(button);
    button.disabled = true;
    try {
      const handle = await window.showSaveFilePicker({ id: sessionPickerId, suggestedName: sessionFilename(state.config.type), types: sessionFileTypes });
      const previous = sessionFile;
      sessionFile = handle;
      if (await persist(true)) {
        document.getElementById('save-button').textContent = 'Save progress';
        openSettings();
      }
      else {
        sessionFile = previous;
        fileHealth = '';
        markUnsaved();
        openSettings();
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        if (['SecurityError', 'NotAllowedError', 'NotSupportedError'].includes(error.name)) {
          directFileSave = false;
          document.getElementById('save-button').textContent = checkpointButtonLabel();
          openSettings();
          notify('Direct writes are blocked. Download a checkpoint to keep your work.');
        } else notify('Could not connect to that file. Use Download session backup in Settings.');
      }
    } finally {
      button.disabled = false;
    }
  }

  async function resumeSessionFile() {
    if (!canOpenLinkedFile()) { backupInput.click(); return; }
    try {
      const [handle] = await window.showOpenFilePicker({ id: sessionPickerId, types: sessionFileTypes });
      const file = await handle.getFile();
      const writable = await handle.requestPermission({ mode: 'readwrite' }) === 'granted';
      await restoreSession(file, writable ? handle : null);
      if (!writable) notify('File write access was unavailable. Use Choose save file or download a backup to keep your changes.');
    } catch (error) {
      if (error.name !== 'AbortError') notify(`Could not open the autosave file: ${errorMessage(error)}. Use the standard checkpoint file picker instead.`);
    }
  }

  let checkpointInProgress = false;
  async function downloadBackup(button, progressOnly = false) {
    if (checkpointInProgress) { notify('A checkpoint is already being prepared.'); return; }
    const generation = saveGeneration;
    const session = structuredClone(sessionData());
    const packages = [...state.packages];
    const label = button.textContent;
    checkpointInProgress = true;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Preparing checkpoint…';
    try {
      const prepare = progressOnly ? makeProgressCheckpoint : makeBackup;
      const backup = await prepare(session, packages, (completed, total) => {
        const next = `Preparing checkpoint · ${Math.floor(completed / total * 100)}%`;
        if (button.textContent !== next) button.textContent = next;
      });
      const url = URL.createObjectURL(backup);
      const link = document.createElement('a');
      link.href = url;
      const filename = sessionFilename(session.config.type);
      link.download = progressOnly ? filename.replace('.json', '_Progress.json') : filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      if (!sessionFile && generation === saveGeneration) { fileDirty = false; showSaveStatus(progressOnly ? 'Progress checkpoint download requested' : 'Checkpoint download requested'); }
      notify(progressOnly ? 'Check Downloads for your progress file. Keep the original PDF folder with it.'
        : 'Check Downloads for your checkpoint. Open it with Resume previous session.');
    } catch (error) {
      notify(`Could not create backup: ${errorMessage(error)}`);
    } finally {
      checkpointInProgress = false;
      button.textContent = label;
      button.removeAttribute('aria-busy');
      button.disabled = false;
    }
  }

  backupInput.addEventListener('change', async () => {
    const file = backupInput.files[0];
    backupInput.value = '';
    if (!file) return;
    try { await restoreSession(file); }
    catch (error) { notify(`Could not restore backup: ${errorMessage(error)}`); }
  });

  async function* backupLines(file) {
    const reader = file.stream().pipeThrough(new TextDecoderStream('utf-8', { fatal: true })).getReader();
    let pending = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        pending += value;
        let start = 0;
        for (let end = pending.indexOf('\n'); end !== -1; end = pending.indexOf('\n', start)) {
          yield pending.slice(start, end);
          start = end + 1;
        }
        if (start) pending = pending.slice(start);
      }
      if (pending) yield pending;
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
  }

  async function* readBackup(file) {
    if (await file.slice(0, backupPrefix.length).text() !== backupPrefix) {
      const { packages, ...metadata } = JSON.parse(await file.text());
      if (!Array.isArray(packages)) throw Error('Choose a valid Teal Line grader session backup.');
      yield metadata;
      yield* packages;
      return;
    }
    const headerSuffix = ',"packages":[';
    let needPackage = true;
    let first = true;
    let closed = false;
    for await (const line of backupLines(file)) {
      if (first && line.endsWith(headerSuffix)) {
        first = false;
        yield JSON.parse(line.slice(0, -headerSuffix.length) + '}');
      } else if (!first && !needPackage && line === ']}') {
        closed = true;
      } else if (!first && !closed && needPackage) {
        needPackage = line.endsWith(',');
        yield JSON.parse(needPackage ? line.slice(0, -1) : line);
      } else {
        throw Error('The session backup contains an invalid PDF list.');
      }
    }
    if (!closed) throw Error('The session backup is incomplete.');
  }

  async function restoreSession(file, handle = null) {
    const entries = readBackup(file);
    try {
      const { value: metadata } = await entries.next();
      await restoreBackupEntries(metadata, entries, handle);
    } finally {
      await entries.return();
    }
  }

  async function restoreBackupEntries({ format, version, layout, session }, entries, handle) {
    if (format !== 'teal-line-grader-backup' || version !== 1 ||
        typeof session?.config?.name !== 'string' || !session.config.name.trim() ||
        !['efdp', 'awards'].includes(session.config.type) || !session.grades ||
        typeof session.grades !== 'object' || Array.isArray(session.grades) ||
        !Array.isArray(session.boardImports)) {
      throw Error('Choose a valid Teal Line grader session backup.');
    }
    if (layout === progressLayout) {
      const manifest = [];
      const paths = new Set(), ids = new Set();
      for await (const pkg of entries) {
        if (typeof pkg?.id !== 'string' || !pkg.id || ids.has(pkg.id) ||
            typeof pkg.name !== 'string' || !/\.pdf$/i.test(pkg.name) ||
            typeof pkg.path !== 'string' || !relativePath(pkg.path) || paths.has(relativePath(pkg.path)) ||
            !Number.isSafeInteger(pkg.size) || pkg.size <= 0 || !/^[0-9a-f]{64}$/.test(pkg.digest)) {
          throw Error('The progress checkpoint has a missing or invalid PDF entry.');
        }
        paths.add(relativePath(pkg.path));
        ids.add(pkg.id);
        manifest.push(pkg);
      }
      if (!manifest.length) throw Error('The progress checkpoint lists no PDFs.');
      reconnectCheckpoint(session, manifest, handle);
      return;
    }
    const ids = new Set();
    const restored = [];
    for await (const { id, name, path, pdf } of entries) {
      if (typeof id !== 'string' || !id || ids.has(id) || typeof name !== 'string' ||
          !/\.pdf$/i.test(name) || typeof path !== 'string' || typeof pdf !== 'string') {
        throw Error('The backup has a missing or duplicate PDF entry.');
      }
      ids.add(id);
      let bytes;
      if (typeof Uint8Array.fromBase64 === 'function') {
        bytes = Uint8Array.fromBase64(pdf);
      } else {
        const binary = atob(pdf);
        bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
      }
      if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw Error(`Invalid PDF: ${name}`);
      restored.push({ id, name, path, file: new File([bytes], name, { type: 'application/pdf' }) });
    }
    if (!restored.length) throw Error('The session backup contains no PDFs.');
    await activateRestoredSession(session, restored, handle);
  }

  const checkpointFolder = document.getElementById('checkpoint-folder');
  let reconnecting;
  function reconnectCheckpoint(session, manifest, handle) {
    if (!window.crypto?.subtle) throw Error('Open this progress checkpoint in a browser that supports local file verification.');
    reconnecting?.dialog.close();
    const dialog = document.createElement('dialog');
    dialog.className = 'markup-note-dialog checkpoint-reconnect';
    dialog.setAttribute('aria-labelledby', 'checkpoint-reconnect-title');
    dialog.innerHTML = `<h2 id="checkpoint-reconnect-title">Reconnect package PDFs</h2><p>Choose the original package folder. The progress checkpoint lists ${manifest.length} PDFs and contains your grades, notes, and markup.</p>
      <p class="field-note" role="status"></p><form method="dialog" class="review-actions"><button class="btn btn-secondary">Cancel</button><button class="btn btn-primary" type="button" data-choose-checkpoint-folder>Choose PDF folder</button></form>`;
    dialog.querySelector('[data-choose-checkpoint-folder]').onclick = () => checkpointFolder.click();
    dialog.addEventListener('close', () => {
      if (reconnecting?.dialog === dialog) reconnecting = null;
      dialog.remove();
    }, { once: true });
    reconnecting = { dialog, session, manifest, handle };
    document.body.append(dialog);
    dialog.showModal();
  }

  checkpointFolder.addEventListener('change', async () => {
    const files = Array.from(checkpointFolder.files);
    checkpointFolder.value = '';
    if (!files.length || !reconnecting) return;
    const request = reconnecting;
    const { dialog, session, manifest, handle } = request;
    const button = dialog.querySelector('[data-choose-checkpoint-folder]');
    const status = dialog.querySelector('[role=status]');
    button.disabled = true;
    try {
      const byPath = new Map(files.map(file => [relativePath(file.webkitRelativePath || file.name), file]));
      const packages = [];
      for (const [index, pkg] of manifest.entries()) {
        if (request !== reconnecting || !dialog.open) return;
        status.textContent = `Verifying PDF ${index + 1} of ${manifest.length}…`;
        const file = byPath.get(relativePath(pkg.path));
        if (!file || file.size !== pkg.size || await pdfDigest(file) !== pkg.digest) {
          throw Error(`${pkg.name} is missing or differs from the original. Choose the original folder.`);
        }
        const { id, name, path } = pkg;
        packages.push({ id, name, path, file });
      }
      if (request !== reconnecting || !dialog.open) return;
      dialog.close();
      if (handle) progressSessionFiles.add(handle);
      await activateRestoredSession(session, packages, handle);
    } catch (error) {
      status.textContent = errorMessage(error);
    } finally {
      button.disabled = false;
    }
  });

  async function activateRestoredSession(session, restored, handle) {
    if (state.config && !window.confirm('Restore this backup? It will replace the grader session and PDFs currently saved in this browser.')) return;
    clearTimeout(saveTimer);
    saveQueuedAt = undefined;
    await fileWrite;
    if (!restored.some(pkg => pkg.id === session.currentId)) session.currentId = restored[0].id;
    if (!handle && browserCacheAvailable) {
      try { await store.replacePackages(restored, session); }
      catch { browserCacheAvailable = false; }
    }
    sessionFile = handle;
    fileDirty = false;
    saveStatus = handle ? 'Session file connected' : 'Checkpoint restored';
    fileHealth = '';
    Object.assign(state, session, { packages: restored, scanResults: [], scanStatus: '', modal: '' });
    applyTheme();
    renderWorkspace();
    if (handle) await persist(true);
  }

  function openScoreGuide() {
    state.modal = 'guide';
    document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Scoring guide"><div class="modal-head"><div><div class="section-kicker">Half point scale</div><h2>Scoring guide</h2><div class="muted" style="font-size:12px">Use the same meaning for every EPB area, award area, and final score.</div></div><button class="icon-btn" data-close-modal aria-label="Close">×</button></div><div class="score-guide">${['Outstanding','Above average','Average','Below average'].map(tier => `<section class="guide-tier"><h3>${tier}</h3>${SCORE_MEANINGS.filter(([, , group]) => group === tier).reverse().map(([score, meaning]) => `<div class="guide-line"><strong>${score}</strong><span>${meaning}</span></div>`).join('')}</section>`).join('')}</div><p class="field-note">The guide describes the score scale; it does not calculate a package decision for you.</p></div></div>`;
  }
  function openPrintOptions() {
    state.modal = 'print-options';
    const total = state.packages.length;
    const options = [
      ['summary', 'Current summary only', 'Scores and feedback for the selected package.'],
      ['summaries', 'All summaries only', `Scores and feedback for ${total} package${total === 1 ? '' : 's'}.`],
      ['marked', 'Current PDF with markup', 'The selected PDF with your highlights, drawings, and notes.'],
      ['packet', 'Full meeting packet', 'All summaries and annotated source pages.'],
    ];
    document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop"><div class="modal print-dialog" role="dialog" aria-modal="true" aria-label="Print options"><div class="modal-head"><div><h2>Print options</h2><p class="muted">Choose what to include in the PDF.</p></div><button class="icon-btn" data-close-modal aria-label="Close">×</button></div>
      <div class="print-options">${options.map(([output, label, description]) => `<button type="button" class="print-choice" data-print-output="${output}" aria-label="${label}"><strong>${label}</strong><span>${description}</span></button>`).join('')}</div>
      <p class="field-note print-current"><strong>Selected package</strong> ${esc(selected()?.name)}</p>
    </div></div>`;
  }

  async function openMeetingPacket(output) {
    const request = Symbol();
    activePrintRequest = request;
    state.modal = 'packet';
    const host = document.getElementById('modal-host');
    const packages = ['summary', 'marked'].includes(output) ? [selected()] : state.packages;
    const title = { packet: 'Full meeting packet', summaries: 'All grading summaries', summary: 'Current grading summary', marked: 'Current PDF with markup' }[output];
    host.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Preparing PDF"><div class="modal-head"><h2>Preparing PDF</h2><button class="icon-btn" data-close-modal aria-label="Close">×</button></div><p class="muted">Building ${esc(title.toLowerCase())} locally.</p></div></div>`;
    try {
      const blob = await window.EFDPPrint.buildCombined({ config: state.config, packages, grades: state.grades, output });
      if (state.modal !== 'packet' || activePrintRequest !== request) return;
      if (state.packetUrl) URL.revokeObjectURL(state.packetUrl);
      state.packetUrl = URL.createObjectURL(blob);
      const filename = `${state.config.type.toUpperCase()}-${output}-${new Date().toISOString().slice(0,10)}.pdf`;
      host.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Meeting packet ready"><div class="modal-head"><div><div class="section-kicker">Ready to print</div><h2>${esc(title)}</h2></div><button class="icon-btn" data-close-modal aria-label="Close">×</button></div><div class="review-actions"><a class="btn btn-secondary" href="${esc(state.packetUrl)}" download="${esc(filename)}">Download PDF</a><a class="btn btn-primary" href="${esc(state.packetUrl)}" target="_blank" rel="noopener">Open PDF &amp; print ↗</a></div></div></div>`;
    } catch (error) {
      if (state.modal !== 'packet' || activePrintRequest !== request) return;
      host.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="Meeting packet error"><div class="modal-head"><h2>Could not build PDF</h2><button class="icon-btn" data-close-modal aria-label="Close">×</button></div><p class="error">${esc(errorMessage(error))}</p><div class="review-actions"><button class="btn btn-secondary" id="print-review-only">Open review sheets</button></div></div></div>`;
    }
  }
  let activePrintRequest;
  function missingGradeEntries(entry) {
    const missing = [];
    const rated = value => Number(value) >= 6 && Number(value) <= 10;
    if (state.config.type === 'awards') {
      for (const [key, title, needsComment] of awardCategories()) {
        const cell = entry?.awards?.[key];
        if (!rated(cell?.score)) missing.push({ label: `${title} score`, selector: `#award-${CSS.escape(key)}` });
        else if (needsComment && !cell.comment?.trim()) missing.push({ label: `${title} comment`, selector: `[data-award-key="${CSS.escape(key)}"][data-award-field="comment"]` });
      }
    } else {
      for (const [key] of CATEGORIES) {
        if (!rated(entry?.epbs?.current?.[key]?.score)) missing.push({ label: `${key} rating`, selector: `#score-current-${key}` });
      }
      for (const [period, title] of PERIODS.slice(1)) {
        if (!entry?.epbs?.[period]?.narrative?.trim()) missing.push({ label: `${title} narrative`, selector: `#narrative-${period}` });
      }
    }
    if (noteRequired() && !hasPackageNote(entry)) missing.push({ label: 'Package note', selector: '#package-note' });
    if (!entry?.finalScore) missing.push({ label: 'Final score', selector: '#review-button' });
    return missing;
  }

  function checkExport() {
    const unfinished = state.packages.filter(pkg => !complete(state.grades[gradeKey(pkg.id)]));
    if (!unfinished.length) { exportScores(); return; }
    state.modal = 'export-warning';
    const list = unfinished.map(pkg => {
      const entry = state.grades[gradeKey(pkg.id)];
      const missing = missingGradeEntries(entry);
      const label = missing.slice(0, 4).map(item => item.label).join(', ') + (missing.length > 4 ? ` and ${missing.length - 4} more` : '');
      return `<li><button type="button" class="text-link" data-export-package="${esc(pkg.id)}">${esc(pkg.name)}</button><small>${esc(label)}</small></li>`;
    }).join('');
    document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="export-warning-title"><div class="modal-head"><h2 id="export-warning-title">Grading is unfinished</h2><button class="icon-btn" data-close-modal aria-label="Close">×</button></div><p>${unfinished.length} of ${state.packages.length} packages still need work. Choose a package to finish grading. The Board room flags missing final scores from draft exports.</p><ul class="export-missing">${list}</ul><div class="review-actions"><button class="btn btn-secondary" id="export-draft">Export draft anyway</button><button class="btn btn-primary" data-export-package="${esc(unfinished[0].id)}">Go to next unfinished</button></div></div></div>`;
  }

  function exportScores() {
    const payload = { format: 'efdp-board-desk', version: 2, boardType: state.config.type, ...(state.config.type === 'awards' ? { awardTemplate: Awards.validate(awardTemplate()) } : {}), exportedAt: new Date().toISOString(), grader: state.config.name, packages: state.packages.map(pkg => {
      const entry = state.grades[gradeKey(pkg.id)] || { epbs: {}, awards: {}, decorations: [], packageNote: '', finalScore: '' };
      const { pdfNotes: legacyPdfNotes, ...exportEntry } = entry;
      return { id: pkg.id, name: pkg.name, path: pkg.path, ...exportEntry, finalScore: complete(entry) ? entry.finalScore : '', decorations: decorationNotes(entry), epbs: state.config.type === 'efdp' ? {
        current: entry.epbs?.current || {},
        previous1: { narrative: entry.epbs?.previous1?.narrative || '' },
        previous2: { narrative: entry.epbs?.previous2?.narrative || '' },
      } : entry.epbs };
    }) };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url;
    link.download = `${state.config.type.toUpperCase()}-scores-${state.config.name.replace(/[^a-z0-9]+/gi, '-')}-${new Date().toISOString().slice(0,10)}.json`;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    if (!readyToExport()) {
      notify('Draft scores exported as JSON.');
      return;
    }
    state.modal = 'export-complete';
    document.getElementById('modal-host').innerHTML = `<div class="modal-backdrop"><div class="modal export-handoff" role="dialog" aria-modal="true" aria-labelledby="export-complete-title"><div class="modal-head"><div><div class="section-kicker">Grading complete</div><h2 id="export-complete-title">Send your results to the meeting recorder</h2></div><button class="icon-btn" data-close-modal aria-label="Close">×</button></div><p>Look for this file in your Downloads folder, or wherever your browser saves downloads:</p><p class="export-filename"><strong>${esc(link.download)}</strong></p><p>Send that JSON file to the meeting recorder so they can import your scores into the Board room.</p><div class="review-actions"><button class="btn btn-primary" data-close-modal>Done</button></div></div></div>`;

  }
  folderInput.addEventListener('change', () => {
    const files = [...folderInput.files].filter(file => file.name.toLowerCase().endsWith('.pdf')).sort((a,b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true }));
    if (!files.length) return notify('No PDF files were found in that folder.');
    state.selectedFiles = files;
    state.folderName = files[0].webkitRelativePath?.split('/')[0] || 'Selected folder';
    if (state.config && !document.getElementById('setup-form')) replaceFolder();
    else {
      const name = document.getElementById('folder-name'); const counter = document.getElementById('folder-count');
      if (name) name.textContent = state.folderName;
      if (counter) counter.textContent = `${files.length} PDF${files.length === 1 ? '' : 's'} ready`;
    }
    folderInput.value = '';
  });

  async function replaceFolder() {
    if (!state.selectedFiles.length) return;
    const packages = state.selectedFiles.map(file => ({ id: file.webkitRelativePath || file.name, name: file.name, path: file.webkitRelativePath || file.name, file }));
    state.packages = packages;
    queueSearch = '';
    queueFilter = 'all';
    state.scanResults = [];
    state.scanStatus = '';
    state.config.folderName = state.folderName;
    state.currentId = packages[0].id;
    state.selectedFiles = [];
    markUnsaved();
    if (sessionFile) {
      const saving = persist(true);
      renderWorkspace();
      await saving;
      return;
    }
    const cache = browserCacheAvailable
      ? store.replacePackages(packages, sessionData()).catch(() => { browserCacheAvailable = false; })
      : Promise.resolve();
    renderWorkspace();
    await cache;
    if (state.packages === packages && !browserCacheAvailable) {
      notify('PDFs are open. Download a checkpoint before closing to keep your work.');
    }
  }


  let activeDialog, dialogOpener;
  new MutationObserver(() => {
    const dialog = root.querySelector('[aria-modal="true"]');
    if (dialog === activeDialog) return;
    if (dialog) {
      if (!activeDialog) dialogOpener = document.activeElement;
      root.querySelector('.workspace').inert = true;
      (dialog.querySelector('#final-score, [data-export-package], [data-close-modal]') || dialog).focus();
    } else {
      const workspace = root.querySelector('.workspace');
      if (workspace) workspace.inert = false;
      if (dialogOpener?.isConnected) dialogOpener.focus();
    }
    activeDialog = dialog;
  }).observe(root, { childList: true, subtree: true });

  function hasUnsavedFinalScore() {
    const field = document.getElementById('final-score');
    return Boolean(state.modal === 'review' && field?.value && field.value !== String(grade().finalScore || ''));
  }

  function closeModal() {
    state.modal = '';
    document.getElementById('modal-host').replaceChildren();
  }

  function requestModalClose() {
    if (!hasUnsavedFinalScore()) { closeModal(); return; }
    const save = document.getElementById('finalize-button');
    if (!document.getElementById('unsaved-final-score')) {
      save.closest('.review-actions').insertAdjacentHTML('beforebegin', `<section id="unsaved-final-score" class="warning unsaved-final" aria-labelledby="unsaved-final-title"><strong id="unsaved-final-title">Leave without saving your final score?</strong><p>To keep the score you chose, use <strong>Save final score</strong> in the bottom right.</p><div class="unsaved-final-actions"><button type="button" class="btn btn-secondary" id="discard-final-score">Leave without saving</button><button type="button" class="btn btn-primary" id="keep-final-score">Keep reviewing</button></div></section>`);
    }
    document.getElementById('keep-final-score').focus();
  }

  window.addEventListener('beforeunload', event => {
    if (!hasUnsavedFinalScore() && !fileDirty) return;
    event.preventDefault();
    event.returnValue = '';
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && activeDialog) {
      event.preventDefault();
      requestModalClose();
      return;
    }
    if (event.key === 'Tab' && activeDialog) {
      const controls = [...activeDialog.querySelectorAll('button, a[href], select, input, textarea, summary')]
        .filter(control => !control.disabled && control.tabIndex >= 0 && control.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (first && ((event.shiftKey && document.activeElement === first) ||
        (!event.shiftKey && document.activeElement === last))) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
      return;
    }
    const item = event.target.closest('[data-package]');
    if (!item || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const items = [...item.closest('.package-list').querySelectorAll('[data-package]:not([hidden])')];
    const index = items.indexOf(item);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
      Math.max(0, Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
    event.preventDefault();
    item.tabIndex = -1;
    items[next].tabIndex = 0;
    items[next].focus();
  });

  root.addEventListener('submit', async event => {
    if (event.target.id !== 'setup-form') return;
    event.preventDefault();
    const name = document.getElementById('grader-name').value.trim().replace(/\s+/g, ' ');
    const error = document.getElementById('setup-error');
    if (!name || (!state.selectedFiles.length && !state.packages.length)) { error.textContent = !name ? 'Enter your rank and name.' : 'Choose a folder containing at least one PDF.'; error.classList.remove('hidden'); return; }
    const type = document.getElementById('board-type').value;
    let template;
    if (type === 'awards') {
      try {
        template = readAwardTemplate();
        if (Object.keys(state.grades).some(key => key.startsWith('awards:')) &&
            JSON.stringify(Awards.validate(awardTemplate())) !== JSON.stringify(template)) {
          throw Error('An awards scorecard already has grades in this session. Keep its template or start a separate grading session for the new rubric.');
        }
      } catch (failure) { error.textContent = failure.message; error.classList.remove('hidden'); return; }
    }
    const mode = document.getElementById('save-mode').value;
    if (mode === 'file' && !sessionFile) {
      try { sessionFile = await window.showSaveFilePicker({ id: sessionPickerId, suggestedName: sessionFilename(document.getElementById('board-type').value), types: sessionFileTypes }); }
      catch (failure) {
        if (failure.name === 'AbortError') return;
        directFileSave = false;
        document.getElementById('save-mode').querySelector('[value="file"]').remove();
        error.textContent = 'Direct file access is unavailable. Continue with manual checkpoints and download one before closing.';
        error.classList.remove('hidden');
        return;
      }
    } else if (mode === 'checkpoint') {
      await fileWrite;
      sessionFile = null;
    }
    markUnsaved();
    state.config = { ...state.config, name, type, ...(template ? { awardTemplate: template } : {}), folderName: state.folderName || state.config?.folderName || 'Selected folder' };
    if (state.selectedFiles.length) await replaceFolder();
    else { await persist(true); renderWorkspace(); }
  });

  root.addEventListener('input', event => {
    const target = event.target;
    if (target.id === 'queue-search') {
      queueSearch = target.value;
      filterPackageQueue();
      return;
    }
    if (target.id === 'package-note') {
      const entry = grade();
      entry.packageNote = target.value;
      entry.updatedAt = new Date().toISOString();
      refreshProgress(); queueSave();
      return;
    }
    if (target.dataset.field) updateGradeField(target);
    if (target.dataset.awardField) updateAwardField(target);
    const card = target.closest('[data-decoration]');
    if (card && target.dataset.decorationField) {
      const entry = grade(); entry.decorations[Number(card.dataset.decoration)][target.dataset.decorationField] = target.value;
      entry.updatedAt = new Date().toISOString();
      refreshProgress();
      queueSave();
    }
  });
  root.addEventListener('change', event => {
    if (event.target.id === 'queue-filter') {
      queueFilter = event.target.value;
      filterPackageQueue();
      return;
    }
    if (event.target.id === 'board-type') {
      const fieldset = document.getElementById('award-template');
      fieldset.hidden = fieldset.disabled = event.target.value !== 'awards';
    }
    if (event.target.id === 'appearance') {
      state.config.theme = event.target.value;
      markUnsaved();
      applyTheme();
      persist(true);
      return;
    }
    if (event.target.dataset.field) updateGradeField(event.target);
    if (event.target.dataset.awardField) updateAwardField(event.target);
    if (event.target.id === 'final-score') { const label = document.getElementById('final-score-meaning'); if (label) label.textContent = scoreMeaning(event.target.value); }
  });
  root.addEventListener('click', async event => {
    const target = event.target;
    if (target.closest('[data-award-preset]')) {
      document.getElementById('award-groups').innerHTML = Awards.quarterly.groups.map(awardGroupFields).join('');
      document.getElementById('award-template-name').value = Awards.quarterly.name;
      return;
    }
    if (target.closest('[data-add-award-group]')) { document.getElementById('award-groups').insertAdjacentHTML('beforeend', awardGroupFields()); return; }
    if (target.closest('[data-remove-award-group]')) { target.closest('.award-template-group').remove(); return; }
    if (target.closest('[data-import-award-template]')) { templateInput.click(); return; }
    if (target.closest('[data-download-award-template]')) {
      try {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(readAwardTemplate(), null, 2)], { type: 'application/json' }));
        link.download = 'Award-template.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      } catch (error) { notify(errorMessage(error)); }
      return;
    }
    if (target.closest('#choose-folder,#add-folder,#settings-replace-folder')) { folderInput.click(); return; }
    if (target.closest('#my-rankings')) { openRankings(); return; }
    let packageButton = target.closest('[data-package]');
    const ranked = target.closest('[data-ranked-package]');
    if (ranked) {
      packageButton = root.querySelector(`[data-package="${CSS.escape(ranked.dataset.rankedPackage)}"]`);
      state.gradeTab = 'scores';
      dialogOpener = null;
      closeModal();
    }
    const nextPackage = target.closest('#next-package');
    if (nextPackage) {
      const index = state.packages.findIndex(item => item.id === state.currentId);
      const next = [...state.packages.slice(index + 1), ...state.packages.slice(0, index + 1)]
        .find(item => !complete(state.grades[gradeKey(item.id)]));
      packageButton = next && root.querySelector(`[data-package="${CSS.escape(next.id)}"]`);
    }
    if (packageButton) {
      revealQueuePackage(packageButton);
      selectWorkspacePackage(packageButton);
      requestAnimationFrame(() => {
        if (!packageButton.isConnected || state.currentId !== packageButton.dataset.package) return;
        const narrow = matchMedia('(max-width: 800px)').matches;
        if (!narrow && (ranked || nextPackage)) packageButton.scrollIntoView({ block: 'nearest' });
        const focus = narrow ? root.querySelector('[data-narrow-pane="pdf"]') : packageButton;
        focus?.focus({ preventScroll: true });
      });
      if (sessionFile) queueSave(); else await persist();
      return;
    }
    const pane = target.closest('[data-narrow-pane]');
    if (pane || target.closest('.skip-link')) {
      if (pane || matchMedia('(max-width: 800px)').matches) {
        event.preventDefault();
        setWorkspacePane(pane?.dataset.narrowPane || 'score');
        if (!pane) document.getElementById('grading-panel')?.focus();
      }
      return;
    }
    if (target.closest('#force-ocr')) { loadPdf(selected(), state.currentPdfPage, true); return; }
    const rotate = target.closest('[data-rotate]');
    if (rotate) {
      await rotateCurrentPage(selected(), state.currentPdfPage, Number(rotate.dataset.rotate));
      return;
    }
    if (target.closest('#open-pdf')) { if (state.objectUrl) window.open(state.objectUrl, '_blank', 'noopener'); return; }
    const markupTool = target.closest('[data-markup-mode]');
    if (markupTool) {
      const stage = document.getElementById('pdf-stage');
      const mode = stage.dataset.activeMarkup === markupTool.dataset.markupMode ? '' : markupTool.dataset.markupMode;
      stage.dataset.activeMarkup = mode;
      stage.classList.toggle('markup-active', Boolean(mode));
      stage.classList.toggle('markup-move', mode === 'move');
      root.querySelectorAll('[data-markup-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.markupMode === mode)));
      const hint = document.getElementById('markup-hint');
      hint.hidden = !mode;
      hint.textContent = {
        highlight: 'Drag over the area to highlight.', draw: 'Drag to draw on the page.', text: 'Click the page where the note should start.', move: 'Drag an existing mark to reposition it.', edit: 'Click a text note to edit it.', delete: 'Click a mark to delete it.',
      }[mode] || '';
      return;
    }
    if (target.closest('#undo-markup')) {
      const page = state.currentPdfPage;
      const marks = marksFor(state.currentId, page);
      if (marks.length) {
        marks.pop();
        const card = document.getElementById(`pdf-page-${page}`);
        if (card) markup.redraw(card);
        refreshMarkupTools();
        queueSave();
      }
      return;
    }
    if (target.closest('#print-all-button')) { openPrintOptions(); return; }
    const printOutput = target.closest('[data-print-output]');
    if (printOutput) { openMeetingPacket(printOutput.dataset.printOutput); return; }
    if (target.closest('#print-review-only')) { if (!window.EFDPPrint.open({ config: state.config, packages: state.packages, grades: state.grades })) notify('The print view was blocked. Allow this page to open a tab, then try again.'); return; }
    if (target.closest('#add-decoration')) { grade().decorations.push({ name: '', note: '' }); renderGrade(); refreshProgress(); queueSave(); return; }
    const remove = target.closest('[data-remove-decoration]');
    if (remove) { grade().decorations.splice(Number(remove.dataset.removeDecoration), 1); renderGrade(); refreshProgress(); queueSave(); return; }
    const saveButton = target.closest('#save-button');
    if (saveButton) {
      if (!sessionFile) await downloadBackup(saveButton, preferProgressCheckpoint());
      else if (await persist(true)) notify(sessionFile ? 'Progress saved to the session file.' : 'Download a checkpoint to keep your progress.');
      return;
    }
    if (target.closest('#review-button')) { openReview(); return; }
    if (target.closest('#credits-button')) { openCredits(); return; }
    if (target.closest('#score-guide-button')) { openScoreGuide(); return; }
    const jump = target.closest('[data-jump-page]');
    if (jump) { document.getElementById(`pdf-page-${jump.dataset.jumpPage}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (target.closest('#follow-pdf')) {
      state.followPdf = !state.followPdf;
      const button = document.getElementById('follow-pdf');
      button.setAttribute('aria-pressed', String(state.followPdf));
      button.innerHTML = `${state.followPdf ? 'Following PDF' : 'Follow PDF off'} · page <span id="follow-page">${state.currentPdfPage}</span>`;
      if (state.followPdf) scrollGradeToPage();
      return;
    }
    const gradeTab = target.closest('[data-grade-tab]');
    if (gradeTab) { state.gradeTab = gradeTab.dataset.gradeTab; document.querySelectorAll('[data-grade-tab]').forEach(button => button.classList.toggle('active', button.dataset.gradeTab === state.gradeTab)); renderGrade(); return; }
    if (target.closest('#finalize-button')) {
      const score = document.getElementById('final-score').value;
      const required = requiredCount();
      if (!score || (noteRequired() && !hasPackageNote(grade())) || requiredScoreCount(grade()) < required) {
        const error = document.getElementById('review-error');
        error.textContent = !score ? 'Select a final score from 6 to 10.' : noteRequired() && !hasPackageNote(grade()) ? 'Add a package note at the bottom of the scorecard before saving your final score.' : `Complete all ${required} required scorecard entries before finalizing.`;
        error.classList.remove('hidden');
        return;
      }
      const entry = grade();
      const previous = { finalScore: entry.finalScore, updatedAt: entry.updatedAt };
      markUnsaved();
      entry.finalScore = score; entry.updatedAt = new Date().toISOString();
      if (!await persist(true)) { Object.assign(entry, previous); return; } state.modal = ''; renderWorkspace(); notify(sessionFile ? 'Final score saved to the session file.' : 'Final score recorded. Download a checkpoint to keep it.'); return;
    }
    if (target.closest('#discard-final-score')) { closeModal(); return; }
    if (target.closest('#keep-final-score')) {
      document.getElementById('unsaved-final-score').remove();
      document.getElementById('finalize-button').focus();
      return;
    }
    if (target.closest('[data-close-modal]') || target.classList.contains('modal-backdrop')) { requestModalClose(); return; }
    if (target.closest('#choose-session-file')) { chooseSessionFile(target.closest('#choose-session-file')); return; }
    if (target.closest('[data-open-session]')) { resumeSessionFile(); return; }
    if (target.closest('[data-restore-backup]')) { backupInput.click(); return; }
    const downloadProgress = target.closest('#download-progress-only');
    if (downloadProgress) { downloadBackup(downloadProgress, true); return; }
    if (target.closest('#download-backup')) { downloadBackup(target.closest('#download-backup')); return; }
    if (target.closest('#settings-button,#save-status')) { openSettings(); return; }
    if (target.closest('#edit-setup')) { state.modal = ''; renderSetup(); return; }
    if (target.closest('#check-session-file')) {
      const button = target.closest('#check-session-file');
      button.disabled = true;
      await persist(true);
      button.disabled = false;
      if (button.isConnected && document.activeElement === document.body) button.focus();
      return;
    }
    if (target.closest('#disconnect-file')) {
      await fileWrite;
      sessionFile = null;
      markUnsaved();
      document.getElementById('save-button').textContent = checkpointButtonLabel();
      openSettings();
      return;
    }
    if (target.closest('#export-button')) { checkExport(); return; }
    if (target.closest('#export-draft')) {
      state.modal = '';
      document.getElementById('modal-host').replaceChildren();
      exportScores();
      return;
    }
    const unfinished = target.closest('[data-export-package]');
    if (unfinished) {
      const button = root.querySelector(`[data-package="${CSS.escape(unfinished.dataset.exportPackage)}"]`);
      if (!button) return;
      state.gradeTab = 'scores';
      dialogOpener = null;
      closeModal();
      revealQueuePackage(button);
      selectWorkspacePackage(button, 'score');
      const next = missingGradeEntries(grade())[0];
      const field = next && root.querySelector(next.selector);
      if (field?.closest('details')) field.closest('details').open = true;
      requestAnimationFrame(() => {
        if (field?.isConnected) {
          field.focus({ preventScroll: true });
          field.scrollIntoView({ block: 'nearest' });
        }
      });
      if (sessionFile) queueSave(); else persist();
      return;
    }
  });

  async function start() {
    try {
      const [session, packages] = await Promise.all([store.get('state', 'session'), store.all('packages')]);
      if (session) Object.assign(state, { config: session.config || null, grades: session.grades || {}, currentId: session.currentId || null, boardImports: session.boardImports || [] });
      state.packages = packages || [];
      applyTheme();
      let migrated = false;
      for (const item of state.packages) {
        if (state.grades[item.id] && !state.grades[`efdp:${item.id}`]) {
          state.grades[`efdp:${item.id}`] = state.grades[item.id];
          delete state.grades[item.id];
          migrated = true;
        }
      }
      if (!state.packages.some(item => item.id === state.currentId)) state.currentId = state.packages[0]?.id || null;
      for (const entry of Object.values(state.grades)) {
        if (Array.isArray(entry.pdfNotes)) {
          const olderNotes = entry.pdfNotes.map(note => {
            const location = note.page ? `Page ${note.page}` : 'PDF observation';
            const quote = note.quote?.trim() ? ` · “${note.quote.trim()}”` : '';
            return `${location}${quote}: ${note.comment?.trim() || ''}`.trim();
          }).filter(Boolean);
          if (olderNotes.length) entry.packageNote = [entry.packageNote?.trim(), `Earlier notes:\n${olderNotes.join('\n\n')}`].filter(Boolean).join('\n\n');
          delete entry.pdfNotes;
          migrated = true;
        }
        for (const period of ['previous1', 'previous2']) {
          const prior = entry.epbs?.[period];
          if (!prior || prior.narrative !== undefined) continue;
          const notes = CATEGORIES.flatMap(([key, label]) => prior[key]?.comment?.trim() ? [`${label}: ${prior[key].comment.trim()}`] : []);
          prior.narrative = notes.join('\n');
          migrated = true;
        }
      }
      if (migrated) await persist(true);
      if (state.config && state.packages.length) renderWorkspace(); else renderSetup();
    } catch {
      browserCacheAvailable = false;
      renderSetup();
    }
  }
  start();
})();
