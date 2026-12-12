/* Awards workspace. EFDP state and its board record are stored separately. */
window.AwardsBoard = (() => {
  const T = window.AwardTemplate, M = window.BoardModel;
  const host = document.getElementById('awards-board'), efdp = document.getElementById('app');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const name = value => value.replace(/(?:_AF1206)?\.pdf$/i, '').replace(/^\d+_/, '').replace(/_/g, ' ');
  const storageKey = 'teal-line-awards-pilot';
  const options = score => M.scoreValues.map(value => `<option ${value === score ? 'selected' : ''}>${value}</option>`).join('');
  const blank = () => ({ reports: [], revisions: [], decisions: [], feedback: {}, threshold: 2, expectedGraders: 2, recommendation: null, recommendationHistory: [] });
  const picker = document.getElementById('awards-import');
  let state = blank(), demo = false, selected = null, message = '', nomineeSearch = '';
  function save() {
    if (demo) return;
    try { localStorage.setItem(storageKey, JSON.stringify(state)); }
    catch { message = 'Browser storage is unavailable. Download the board record before closing.'; }
  }
  function load() {
    try { return JSON.parse(localStorage.getItem(storageKey)) || blank(); }
    catch { return blank(); }
  }
  function reopenRecommendation(reason) {
    if (!state.recommendation) return;
    (state.recommendationHistory ||= []).push({ ...state.recommendation, reopenedAt: new Date().toISOString(), reason });
    state.recommendation = null;
  }

  function validate(report) {
    if (report?.format !== 'efdp-board-desk' || report.boardType !== 'awards' || typeof report.grader !== 'string' ||
        !report.grader.trim() || !Array.isArray(report.packages) || !report.packages.length) throw Error('Choose an AF 1206 grader export.');
    const template = T.validate(report.awardTemplate || T.legacy);
    const keys = new Set();
    for (const pkg of report.packages) {
      const key = M.keyOf(pkg);
      if (!key || keys.has(key) || typeof pkg.name !== 'string') throw Error('Every nominee must have a unique PDF filename.');
      keys.add(key);
      if (pkg.finalScore !== '' && pkg.finalScore != null && !M.valid(pkg.finalScore)) throw Error(`Invalid final score for ${pkg.name}.`);
      for (const [id, , required] of T.entries(template)) {
        const cell = pkg.awards?.[id];
        if ((cell?.score && !M.valid(cell.score)) || (cell?.comment != null && typeof cell.comment !== 'string')) throw Error(`Invalid statement rating or comment for ${pkg.name}.`);
        if (M.valid(pkg.finalScore) && (!M.valid(cell?.score) || (required && !cell.comment?.trim()))) throw Error(`A required statement entry is missing for ${pkg.name}.`);
      }
      if ((pkg.packageNote != null && typeof pkg.packageNote !== 'string') ||
          (M.valid(pkg.finalScore) && template.noteRequired && !pkg.packageNote?.trim())) throw Error(`Check the package note for ${pkg.name}.`);
    }
    return { ...report, awardTemplate: template };
  }
  function addReports(rawReports) {
    const reports = rawReports.map(validate);
    const expected = JSON.stringify((state.reports[0] || reports[0]).awardTemplate);
    if (reports.some(report => JSON.stringify(report.awardTemplate) !== expected)) throw Error('These files use different templates or award cycles. Import one award category and cycle at a time.');
    let changed = false;
    for (const report of reports) {
      const index = state.reports.findIndex(old => old.grader === report.grader);
      if (index < 0) { state.reports.push(report); changed = true; }
      else if (JSON.stringify(state.reports[index]) !== JSON.stringify(report)) {
        state.reports[index] = report;
        changed = true;
      }
    }
    if (changed) reopenRecommendation('Grader exports changed');
    save();
  }
  function rows() {
    const members = new Map();
    for (const report of state.reports) for (const pkg of report.packages) {
      const key = M.keyOf(pkg);
      if (!members.has(key)) members.set(key, { key, name: name(pkg.name), votes: [] });
      if (M.valid(pkg.finalScore)) {
        const revision = state.revisions.findLast(item => item.key === key && item.grader === report.grader && item.exportedAt === report.exportedAt && item.original === Number(pkg.finalScore));
        members.get(key).votes.push({ grader: report.grader, score: revision?.score ?? Number(pkg.finalScore), original: Number(pkg.finalScore), exportedAt: report.exportedAt, pkg });
      }
    }
    return [...members.values()].map(row => {
      const scores = row.votes.map(vote => vote.score);
      const total = scores.reduce((sum, value) => sum + value, 0);
      return { ...row, total, average: M.mean(scores), spread: scores.length ? Math.max(...scores) - Math.min(...scores) : 0,
        missing: state.reports.filter(report => !row.votes.some(vote => vote.grader === report.grader)).map(report => report.grader) };
    }).sort((a, b) => (a.missing.length > 0) - (b.missing.length > 0) || b.total - a.total || a.name.localeCompare(b.name));
  }
  function ties(members) {
    const groups = new Map();
    for (const row of members) {
      if (row.missing.length) continue;
      if (!groups.has(row.total)) groups.set(row.total, []);
      groups.get(row.total).push(row);
    }
    return [...groups.values()].filter(group => group.length > 1);
  }
  function tieKey(group) {
    return JSON.stringify(group.map(row => [row.key, row.votes.map(vote => [vote.grader, vote.score]).sort()]).sort());
  }
  function resolution(group) {
    const decision = state.decisions.findLast(item => item.key === tieKey(group));
    return decision?.reopened ? null : decision;
  }
  function report(row) {
    const template = state.reports[0].awardTemplate;
    const anonymize = value => {
      const identities = [...new Set([...state.reports.map(item => item.grader), ...state.decisions.map(item => item.president)].filter(Boolean))];
      const pattern = identities.map(identity => identity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      return pattern ? value.replace(new RegExp(pattern, 'gi'), '[name removed]') : value;
    };
    const list = values => [...new Set(values.filter(value => value?.trim()).map(anonymize))].sort().map(value => `<li>${esc(value)}</li>`).join('');
    const overall = list(row.votes.map(vote => vote.pkg.packageNote));
    return `<article class="awards-report feedback-report awards-member-report">
      <header><p class="feedback-kicker">Member development report</p><h2>${esc(row.name)}</h2><p>${esc(template.name)} · ${esc(template.cycle)}</p></header>
      ${Object.hasOwn(state.feedback, row.key) && state.feedback[row.key] ? `<section class="feedback-leader">
        <div class="feedback-role"><h4>Board President feedback</h4></div><p class="feedback-quote">${esc(anonymize(state.feedback[row.key]))}</p>
      </section>` : ''}
      <section class="awards-member-statements">
        <div class="feedback-section-head"><h3>Performance statements <span class="feedback-section-note">Anonymous board feedback</span></h3></div>
        ${T.entries(template).map(([key, label]) => {
          const average = M.mean(row.votes.map(vote => vote.pkg.awards?.[key]?.score).filter(M.valid).map(Number));
          const comments = list(row.votes.map(vote => vote.pkg.awards?.[key]?.comment));
          return `<section class="feedback-area awards-member-statement">
            <div><h4>${esc(label)}</h4>${average == null ? '' : `<p class="feedback-summary">Average <strong>${average.toFixed(2)}</strong></p>`}</div>
            <div class="feedback-topic">${comments ? `<ul>${comments}</ul>` : '<p class="feedback-summary">No written feedback recorded.</p>'}</div>
          </section>`;
        }).join('')}
      </section>
      <section class="feedback-package"><div class="feedback-section-head"><h3>Overall board feedback</h3></div>
        <div class="feedback-topic">${overall ? `<ul>${overall}</ul>` : '<p class="feedback-summary">No overall comments recorded.</p>'}</div>
      </section>
    </article>`;
  }
  function highlightVoteSplits(form) {
    const rows = [...form.querySelectorAll('.award-vote')];
    const votes = rows.map(row => ({
      name: row.querySelector('[data-voter]').textContent,
      score: Number(row.querySelector('select').value),
    }));
    const draft = rows.some((row, index) => Number(row.dataset.savedScore) !== votes[index].score);
    let pairs = 0;
    rows.forEach((row, index) => {
      const matches = votes.flatMap((vote, other) => {
        const gap = Math.abs(votes[index].score - vote.score);
        return other !== index && gap >= state.threshold ? [`${vote.name} (${vote.score}, ${gap} point gap)`] : [];
      });
      pairs += matches.length;
      row.classList.toggle('award-vote-split', matches.length > 0);
      row.querySelector('.award-split-peers').textContent = matches.length ? `Split with ${matches.join('; ')}` : '';
    });
    const status = form.querySelector('.award-split-status');
    status.classList.toggle('award-issue', pairs > 0);
    status.textContent = pairs
      ? `${draft ? 'Draft: ' : ''}${pairs / 2} open split ${pairs === 2 ? 'pair' : 'pairs'}`
      : draft ? 'Draft scores clear all splits. Save revisions to apply.' : 'No open splits.';
  }

  function boardChecks(members, groups) {
    const expected = state.expectedGraders || 2;
    const missing = members.filter(row => row.missing.length);
    const splits = members.filter(row => row.spread >= state.threshold);
    const unresolved = groups.filter(group => !resolution(group));
    return {
      expected, missing, splits, unresolved,
      ready: members.length > 0 && state.reports.length === expected && !missing.length && !splits.length && !unresolved.length,
    };
  }

  function filterNominees() {
    const search = nomineeSearch.trim().toLowerCase().replace(/_/g, ' ');
    const nominees = [...host.querySelectorAll('[data-award-nominee-row]')];
    const shown = nominees.filter(row => {
      row.hidden = !row.dataset.awardNomineeRow.includes(search);
      return !row.hidden;
    }).length;
    const status = host.querySelector('#awards-match-count');
    if (status) status.textContent = search ? (shown ? `${shown} of ${nominees.length} shown` : 'No nominees match') : '';
  }

  function render() {
    const members = rows(), groups = ties(members);
    const template = state.reports[0]?.awardTemplate;
    const ordered = [...members];
    for (const group of groups) {
      const decision = resolution(group);
      if (decision) ordered.splice(ordered.indexOf(group[0]), group.length, ...decision.order.map(key => group.find(row => row.key === key)));
    }
    const { expected, missing, splits, unresolved, ready } = boardChecks(members, groups);
    const openTies = unresolved.length, openSplits = splits.length;
    const row = members.find(item => item.key === selected);
    host.innerHTML = `<header class="topbar"><div class="brand"><span class="brand-icon">✦</span><div><small>${demo ? 'Fictional practice board' : 'President’s workspace'}</small><strong>Awards board</strong></div></div><div class="top-actions">${demo ? '' : '<button class="ghost" data-award-action="demo">Try fictional awards board</button>'}<button class="ghost" data-award-action="leave">Return to EFDP</button><button type="button" class="ghost" data-open-board-preferences>Settings</button></div></header>
    <main class="main awards-main"><section class="board-toolbar"><div><strong>${esc(template?.name || 'AF 1206 awards')}</strong><div>${esc(template?.cycle || 'Import scorecards for one award cycle.')}</div></div><div class="board-toolbar-actions">
    <button class="primary" data-award-action="import">Import award scores</button><button class="secondary" data-award-action="archive" ${template ? '' : 'disabled'}>Download award record</button></div></section>
    ${message ? `<p class="board-next" role="status">${esc(message)}</p>` : ''}
    ${!template ? '<div class="empty">Import AF 1206 score exports or return to the board entry to open the fictional awards board.</div>' : `
      <section class="board-toolbar"><strong>${state.reports.length} graders · ${members.length} nominees · ${openSplits} open splits · ${openTies} unresolved ties</strong>
      <label>Expected graders <input id="award-expected" type="number" min="1" max="100" value="${state.expectedGraders || 2}"></label><label>Split threshold <select id="award-threshold">${[0.5,1,1.5,2,2.5,3,3.5,4].map(value => `<option ${value === state.threshold ? 'selected' : ''}>${value}</option>`).join('')}</select></label></section>
      <section class="award-validation ${ready ? 'award-validated' : ''}" aria-label="Award recommendation status">
        <h2>${ready ? 'Board validated' : 'Action required before recording'}</h2>
        ${ready ? '<p>All expected votes are in. No open splits or unresolved ties.</p>' : `<p>Clear the items below to record the award recommendation.</p><ul>
          ${state.reports.length !== expected ? `<li><button class="text-button" data-award-focus="award-expected">Review grader count</button> · ${state.reports.length} of ${expected} scorecards imported</li>` : ''}
          ${missing.map(item => `<li><button class="text-button" data-nominee="${esc(item.key)}">Missing votes · ${esc(item.name)}</button> · ${esc(item.missing.join(', '))}</li>`).join('')}
          ${splits.map(item => `<li><button class="text-button" data-nominee="${esc(item.key)}">Review split · ${esc(item.name)}</button> · ${item.spread.toFixed(2)} point spread</li>`).join('')}
          ${unresolved.map(group => `<li><button class="text-button" data-award-focus="award-tie-${groups.indexOf(group)}">Resolve tie · ${group[0].average.toFixed(2)}</button> · ${group.map(item => esc(item.name)).join(', ')}</li>`).join('')}
        </ul>`}</section>
      <section class="table-card"><div class="section-head"><div><h2>Ranked nominees</h2><p>Ranked by average final vote. Select a nominee to review votes, revisions, and feedback.</p></div><button class="secondary" data-award-action="print-all" ${members.some(item => item.missing.length) ? 'disabled' : ''}>Print all feedback</button></div>
      <div class="ranking-controls"><label class="filter-search">Find a nominee<input id="awards-search" type="search" value="${esc(nomineeSearch)}" placeholder="Search by name"></label><span class="table-count" id="awards-match-count" role="status"></span></div>
      <div class="table-scroll"><table><thead><tr><th>Order</th><th>Nominee</th><th>Average final vote</th><th>Spread</th><th>Status</th></tr></thead><tbody>${ordered.map((item, index) => {
        const group = groups.find(group => group.includes(item));
        const unresolvedTie = group && !resolution(group);
        const flags = [
          item.missing.length ? `Missing votes: ${esc(item.missing.join(', '))}` : '',
          item.spread >= state.threshold ? 'Open split' : '',
          unresolvedTie ? 'Unresolved tie' : '',
        ].filter(Boolean);
        return `<tr class="${flags.length ? 'award-row-attention' : ''}" data-award-nominee-row="${esc(item.name.toLowerCase())}"><td>${flags.length ? '—' : index + 1}</td><td><button class="command-member" data-nominee="${esc(item.key)}">${esc(item.name)}</button></td><td>${item.average?.toFixed(2) ?? '—'}</td><td>${item.spread.toFixed(2)}</td><td>${flags.length ? flags.map(flag => `<span class="award-issue">${flag}</span>`).join(' ') : group ? 'Tie resolved' : 'Ready'}</td></tr>`;
      }).join('')}</tbody></table></div></section>
      ${groups.map((group, index) => {
        const decision = resolution(group);
        const previous = state.decisions.findLast(item => item.key === tieKey(group) && !item.reopened);
        return `<section id="award-tie-${index}" class="table-card awards-tie ${decision ? '' : 'award-row-attention'}" tabindex="-1"><div class="section-head"><div><h2>${decision ? 'Tie resolved' : 'Resolve tie'} · ${group[0].average.toFixed(2)}</h2><p>${group.map(item => esc(item.name)).join(' · ')}</p></div></div>
        ${decision ? `<p class="pad">${decision.order.map(key => esc(group.find(item => item.key === key).name)).join(' → ')} · ${esc(decision.president)} · ${esc(decision.reason)}</p><div class="pad"><button type="button" class="secondary" data-reopen-tie="${index}">Revise tie decision</button></div>` : `<form data-tie="${index}" class="pad awards-fields">${group.map((item, position) => `<label>${esc(item.name)} <select name="rank" aria-label="Tie rank for ${esc(item.name)}">${group.map((_, i) => `<option ${i === (previous?.order.indexOf(item.key) ?? position) ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>`).join('')}<label>Board president <input name="president" value="${esc(previous?.president)}" required></label><label>Method and rationale <input name="reason" required></label><button class="primary">Record tie decision</button></form>`}</section>`;
      }).join('')}
      <section class="table-card pad"><h2>Award recommendation</h2>${state.recommendation ? `<p>Recorded for ${esc(state.recommendation.president)} · ${esc(new Date(state.recommendation.at).toLocaleString())}</p><button class="secondary" data-award-action="print-order">Print recommendation</button> <button class="secondary" data-award-action="reopen-recommendation">Revise recommendation</button>` : ready ? `<form id="award-recommendation" class="awards-fields"><label>Board president <input name="president" value="${esc(state.recommendationHistory?.at(-1)?.president)}" required></label><button class="primary">Record recommendation</button></form>` : '<p>The recommendation is blocked until the board is validated.</p><button type="button" class="primary" disabled>Record recommendation</button>'}</section>
      ${state.recommendationHistory?.length || state.decisions.some(item => item.reopened) ? `<details class="table-card pad"><summary>Decision history</summary><ul>
        ${(state.recommendationHistory || []).map(item => `<li>Recommendation recorded for ${esc(item.president)} on ${esc(new Date(item.at).toLocaleString())}. ${esc(item.order.map(row => row.name).join(' → '))}. Reopened: ${esc(item.reason)}.</li>`).join('')}
        ${state.decisions.filter(item => item.reopened).map(item => `<li>Tie decision reopened on ${esc(new Date(item.at).toLocaleString())}. Previous order: ${esc((item.previousOrder || item.previous.order.map(name)).join(' → '))}. Recorded for ${esc(item.previous.president)}. ${esc(item.previous.reason)}</li>`).join('')}
      </ul></details>` : ''}
      ${state.revisions.length ? `<details class="table-card pad"><summary>Score revision history · ${state.revisions.length}</summary><ul>${state.revisions.map(item => `<li>${esc(name(item.key))} · ${esc(item.grader)} · ${item.before} → ${item.score} · ${esc(item.reason)}</li>`).join('')}</ul></details>` : ''}
    `}</main>${row ? `<dialog id="awards-nominee"><div class="detail-head"><h2>${esc(row.name)}</h2><button class="secondary review-close" data-award-action="close">Close</button></div><div class="pad"><form id="award-regrade"><h3>Final votes</h3>
      <p class="award-split-status" role="status"></p>
      ${row.votes.map(vote => `<div class="award-vote" data-saved-score="${vote.score}"><div><strong><span data-voter>${esc(vote.grader)}</span> · ${vote.score}</strong><small class="award-split-peers"></small></div><select name="score" aria-label="Revised score for ${esc(vote.grader)}">${options(vote.score)}</select><input name="reason" aria-label="Reason for ${esc(vote.grader)}" placeholder="Reason if changed"></div>`).join('')}
      <button class="secondary" ${row.votes.length ? '' : 'disabled'}>Save grader revisions</button></form>
      <form id="award-feedback" class="awards-fields"><label>Board President feedback <textarea name="comment" placeholder="What worked, and what should improve?">${esc(state.feedback[row.key])}</textarea></label><button class="secondary">Save feedback</button></form>
      <details><summary>Preview member feedback</summary>${report(row)}</details><button class="primary" data-award-action="print-one" ${row.missing.length ? 'disabled' : ''}>Print member feedback</button></div></dialog>` : ''}`;
    filterNominees();
    const dialog = host.querySelector('dialog');
    if (dialog) { highlightVoteSplits(dialog.querySelector('#award-regrade')); dialog.showModal(); dialog.addEventListener('close', () => { selected = null; render(); }, { once: true }); }
  }
  function open(reports = [], practice = false) {
    demo = practice;
    state = practice ? { ...blank(), expectedGraders: reports.length } : load();
    selected = null;
    message = '';
    nomineeSearch = '';
    try { if (reports.length) addReports(reports); }
    catch (error) { message = error.message; }
    efdp.hidden = true;
    host.hidden = false;
    render();
  }
  picker.addEventListener('change', async () => {
    const files = [...picker.files];
    picker.value = '';
    if (!files.length) return;
    try { addReports(await Promise.all(files.map(async file => JSON.parse(await file.text())))); message ||= `Imported ${files.length} score files.`; }
    catch (error) { message = error.message; }
    render();
  });
  host.addEventListener('input', event => {
    if (event.target.id !== 'awards-search') return;
    nomineeSearch = event.target.value;
    filterNominees();
  });
  host.addEventListener('change', event => {
    if (event.target.matches('#award-regrade select[name="score"]')) {
      highlightVoteSplits(event.target.form);
      return;
    }
    if (event.target.id === 'award-threshold') state.threshold = Number(event.target.value);
    else if (event.target.id === 'award-expected') {
      if (!event.target.checkValidity() || !event.target.value) { event.target.reportValidity(); return; }
      state.expectedGraders = Number(event.target.value);
    } else return;
    reopenRecommendation('Board validation settings changed');
    save();
    render();
  });
  host.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target, fields = new FormData(form), members = rows();
    const row = members.find(item => item.key === selected);
    message = '';
    if (form.id === 'award-regrade' && row) {
      const scores = fields.getAll('score').map(Number), reasons = fields.getAll('reason');
      const changes = row.votes.flatMap((vote, i) => scores[i] === vote.score ? [] : [{ key: row.key, grader: vote.grader, original: vote.original, exportedAt: vote.exportedAt, before: vote.score, score: scores[i], reason: reasons[i].trim(), at: new Date().toISOString() }]);
      if (changes.some(item => !item.reason || !M.valid(item.score))) {
        const reason = [...form.querySelectorAll('[name="reason"]')].find((input, i) => scores[i] !== row.votes[i].score && !input.value.trim());
        if (reason) { reason.setCustomValidity('Enter a reason for the changed score.'); reason.reportValidity(); reason.addEventListener('input', () => reason.setCustomValidity(''), { once: true }); }
        return;
      }
      state.revisions.push(...changes);
      if (changes.length) reopenRecommendation('Grader votes revised');
    } else if (form.id === 'award-feedback' && row) {
      state.feedback = { ...state.feedback, [row.key]: fields.get('comment').trim() };
    } else if (form.id === 'award-recommendation') {
      const groups = ties(members), president = fields.get('president').trim();
      if (!president || !boardChecks(members, groups).ready) return;
      const order = members.map(item => ({ key: item.key, name: item.name, average: item.average }));
      for (const group of groups) {
        order.splice(order.findIndex(item => item.key === group[0].key), group.length,
          ...resolution(group).order.map(key => order.find(item => item.key === key)));
      }
      state.recommendation = { president, at: new Date().toISOString(), order };
    } else if (form.dataset.tie != null) {
      const group = ties(members)[Number(form.dataset.tie)];
      const ranks = fields.getAll('rank').map(Number), president = fields.get('president').trim(), reason = fields.get('reason').trim();
      if (!group || ranks.length !== group.length || new Set(ranks).size !== group.length || !president || !reason) {
        message = 'Give each tied nominee a distinct rank and enter the president’s name and rationale.';
        render();
        return;
      }
      state.decisions.push({ key: tieKey(group), order: group.map((row, i) => ({ key: row.key, rank: ranks[i] })).sort((a, b) => a.rank - b.rank).map(item => item.key),
        president, reason, at: new Date().toISOString() });
    }
    save();
    render();
  });
  host.addEventListener('click', event => {
    const focus = event.target.closest('[data-award-focus]');
    if (focus) {
      const destination = document.getElementById(focus.dataset.awardFocus);
      destination?.focus();
      return;
    }
    const nominee = event.target.closest('[data-nominee]');
    if (nominee) { selected = nominee.dataset.nominee; render(); return; }
    const reopenTie = event.target.closest('[data-reopen-tie]');
    if (reopenTie) {
      const group = ties(rows())[Number(reopenTie.dataset.reopenTie)];
      const decision = group && resolution(group);
      if (!decision) return;
      state.decisions.push({ key: decision.key, reopened: true, at: new Date().toISOString(), previous: decision, previousOrder: decision.order.map(key => group.find(item => item.key === key).name) });
      reopenRecommendation('President tie decision reopened');
      save();
      render();
      host.querySelector(`[data-tie="${reopenTie.dataset.reopenTie}"] select`)?.focus();
      return;
    }
    const action = event.target.closest('[data-award-action]')?.dataset.awardAction;
    if (action === 'reopen-recommendation') {
      reopenRecommendation('Reopened for revision');
      save();
      render();
      host.querySelector('#award-recommendation input')?.focus();
      return;
    }
    if (action === 'demo') { open(window.AWARD_DEMO_REPORTS, true); return; }
    if (action === 'leave') { host.hidden = true; host.replaceChildren(); efdp.hidden = false; return; }
    if (action === 'close') { selected = null; render(); }
    if (action === 'import') picker.click();
    if (action === 'archive') {
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([JSON.stringify({ format: 'teal-line-awards-record', version: 1, ...state }, null, 2)], { type: 'application/json' }));
      link.href = url;
      link.download = 'Award-board-record.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    if (['print-one', 'print-all', 'print-order'].includes(action)) {
      const output = document.getElementById('awards-print');
      const members = rows().filter(row => !row.missing.length && (action === 'print-all' || row.key === selected));
      const final = state.recommendation;
      output.innerHTML = action === 'print-order' && final
        ? `<article class="awards-report"><h2>Award board recommendation</h2><p>${esc(state.reports[0].awardTemplate.cycle)}</p><table><thead><tr><th>Order</th><th>Nominee</th><th>Board average</th></tr></thead><tbody>${final.order.map((item, index) => `<tr><td>${index + 1}</td><td>${esc(item.name)}</td><td>${item.average.toFixed(2)}</td></tr>`).join('')}</tbody></table><p>Recorded for ${esc(final.president)} · ${esc(new Date(final.at).toLocaleDateString())}</p><p>Board President signature (if required) ______________________________</p></article>`
        : members.map(report).join('');
      document.body.classList.add('print-awards');
      try { window.print(); } finally { document.body.classList.remove('print-awards'); output.replaceChildren(); }
    }
  });
  return { open };
})();
