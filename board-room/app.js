/* The president's workspace is deliberately separate from grader storage. */
(() => {
  const M = window.BoardModel;
  const app = document.getElementById('app');
  const input = document.getElementById('imports');
  const DB = 'efdp-board-room';
  const initial = () => ({ config: null, imports: {}, revisions: {}, history: [], locked: null });
  let state = initial(), tab = 'ranking', selected = null, hovered = null, notice = '';

  function db() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('state');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function read() {
    const database = await db();
    return new Promise((resolve, reject) => {
      const req = database.transaction('state').objectStore('state').get('board');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function save() {
    const database = await db();
    return new Promise((resolve, reject) => {
      const req = database.transaction('state', 'readwrite').objectStore('state').put(state, 'board');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => new Date().toISOString();
  const date = s => s ? new Date(s).toLocaleString() : '—';
  const fmt = n => Number(n).toFixed(2);
  const label = key => ({ current: 'Current EPB', previous1: 'Previous EPB', previous2: 'Two EPBs ago', EM: 'Executing the Mission', LP: 'Leading People', MR: 'Managing Resources', IU: 'Improving the Unit', HLR: 'Higher Level Reviewer' }[key] || key);
  const scoreOptions = (row, grader) => `<option value="" selected disabled>Choose a revised score</option>` + M.scoreValues.filter(n => !M.checkRevision(row, grader, n)).map(n => `<option value="${n}">${n}</option>`).join('');
  const regradeOptions = score => `<option value="" selected disabled>Choose a revised score</option>` + M.scoreValues.filter(n => n !== Number(score)).map(n => `<option value="${n}">${n}</option>`).join('');
  function toast(message) { notice = message; render(); setTimeout(() => { if (notice === message) { notice = ''; const el = document.getElementById('notice'); if (el) el.textContent = ''; } }, 5000); }
  function event(type, data) { state.history.push({ at: now(), type, ...data }); }
  function scoreMap(report) { return Object.fromEntries(report.packages.map(p => [M.keyOf(p), Number(p.finalScore)])); }
  function invalidateLock() { if (state.locked) { event('Board order reopened', { reason: 'Board data changed after the order was recorded.' }); state.locked = null; } }

  function setup() {
    app.innerHTML = `<main class="setup"><div class="setup-mark">✦ EFDP BOARD ROOM</div><h1>Set the board before importing scores.</h1><p>Enter the available allocations first. The ranking table will show both cut lines as soon as results are loaded. Your work stays in this browser.</p><form id="setup-form" class="setup-card"><label>Board title<input name="title" required maxlength="100" value="${esc(state.config?.title || 'EFDP Board')}"></label><div class="setup-grid"><label>Promote Now allocations<input name="pn" type="number" min="0" max="999" required value="${state.config?.pn ?? 1}"></label><label>Must Promote allocations<input name="mp" type="number" min="0" max="999" required value="${state.config?.mp ?? 1}"></label></div><p class="hint">These are planning inputs. The board must still settle open splits and cut-line ties before recording its order.</p><button class="primary" type="submit">Create board room</button></form><a class="back" href="../index.html">← Grader workspace</a></main>`;
  }

  function stats(rows) {
    const splits = rows.filter(r => r.openSplit).length;
    const boundaries = [Number(state.config.pn), Number(state.config.pn) + Number(state.config.mp)];
    const ties = boundaries.filter((c, i) => c > 0 && c < rows.length && boundaries.indexOf(c) === i && rows[c - 1].rankingScore === rows[c].rankingScore).length;
    const overAllocated = Number(state.config.pn) + Number(state.config.mp) > rows.length;
    const complete = rows.length > 0 && !splits && !ties && !overAllocated && rows.every(r => r.entries.length === Object.keys(state.imports).length);
    return { splits, ties, overAllocated, complete };
  }
  function render() {
    if (!state.config) return setup();
    const rows = M.rows(state), s = stats(rows);
    if (selected && !rows.some(r => r.key === selected)) selected = null;
    app.innerHTML = `<div class="shell"><header class="topbar"><div class="brand"><span class="brand-icon">✦</span><div><small>President's workspace</small><strong>${esc(state.config.title)}</strong></div></div><div class="top-actions"><span class="saved">Saved on this device</span><button data-action="export" class="ghost">Export board record</button><button data-action="briefing" class="primary">Colonel briefing</button></div></header><div class="subbar"><a href="../index.html">← Grader workspace</a><span>EFDP · ${Object.keys(state.imports).length} grader exports · ${rows.length} packages</span><button data-action="settings">Allocations: ${state.config.pn} PN / ${state.config.mp} MP</button></div><main class="main"><section class="headline"><div><span class="eyebrow">BOARD DECISION WORKSPACE</span><h1>See the whole board.</h1><p>Compare final scores, read each grader’s rationale, and record package regrades or split resolutions.</p></div><div class="headline-actions"><button data-action="import" class="primary">Import score files</button><button data-action="demo" class="secondary">Load five-grader demo</button></div></section><div class="metrics"><div class="metric"><span>Packages</span><strong>${rows.length}</strong></div><div class="metric"><span>Open splits</span><strong>${s.splits}</strong></div><div class="metric"><span>Cut-line ties</span><strong>${s.ties}</strong></div><div class="metric"><span>Board order</span><strong class="metric-status">${state.locked ? 'Recorded' : s.complete ? 'Ready to record' : 'Provisional'}</strong></div></div><nav class="tabs" aria-label="Board room views">${[['ranking','Ranking table'],['patterns','Grader patterns'],['history','Score history'],['briefing','Briefing view']].map(([id,name]) => `<button data-tab="${id}" class="${tab === id ? 'active' : ''}" aria-current="${tab === id ? 'page' : 'false'}">${name}</button>`).join('')}</nav>${tab === 'ranking' ? ranking(rows,s) : tab === 'patterns' ? patterns(rows) : tab === 'history' ? history(rows) : briefing(rows,s)}</main><div id="notice" class="notice" role="status">${esc(notice)}</div><div id="hover-preview" class="hover-preview" hidden></div></div>`;
  }

  function ranking(rows, s) {
    if (!rows.length) return `<section class="empty"><div class="empty-icon">▤</div><h2>Bring in the grader exports</h2><p>Import the board members’ JSON score files, or load the fictional five-grader example. Your ${state.config.pn} Promote Now and ${state.config.mp} Must Promote cut lines are already set.</p></section>`;
    const pn = Number(state.config.pn), mp = Number(state.config.mp);
    const head = `<thead><tr><th>Order</th><th>Member / package</th><th>Board score</th><th>Grader finals</th><th>Spread</th><th>Current EPB avg</th><th>Projected placement</th><th>Status</th></tr></thead>`;
    let body = '';
    rows.forEach((r, i) => {
      if (i === pn && pn > 0) body += `<tr class="cut"><td colspan="8"><span>Promote Now cut line</span><em>Top ${pn} allocation${pn === 1 ? '' : 's'}</em></td></tr>`;
      if (i === pn + mp && mp > 0) body += `<tr class="cut mp"><td colspan="8"><span>Must Promote cut line</span><em>Next ${mp} allocation${mp === 1 ? '' : 's'}</em></td></tr>`;
      const status = r.openSplit ? '<span class="tag warn">Split in discussion</span>' : r.cutTie ? '<span class="tag warn">Cut-line tie</span>' : r.entries.some(e => e.revision) ? '<span class="tag good">Revised votes</span>' : '<span class="tag quiet">Aligned</span>';
      body += `<tr class="member-row ${selected === r.key ? 'selected' : ''}" data-member="${esc(r.key)}" tabindex="0" aria-label="Review ${esc(r.name)}"><td class="rank">${r.rank.toString().padStart(2,'0')}</td><td><strong>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</strong><small>${esc(r.name)}</small></td><td><strong>${fmt(r.rankingScore)}</strong><small>${'Grader final-score average'}</small></td><td><div class="score-pills">${r.entries.map(e => `<span title="${esc(e.grader)}">${e.score}</span>`).join('')}</div></td><td>${fmt(r.spread)}</td><td>${fmt(r.currentAverage)}</td><td><span class="placement ${r.placement === 'Promote Now' ? 'pn' : r.placement === 'Must Promote' ? 'mp' : ''}">${r.placement}</span></td><td>${status}${r.cutTie && r.openSplit ? '<span class="tag warn">Cut-line tie</span>' : ''}</td></tr>`;
    });
    if (pn >= rows.length) body += `<tr class="cut"><td colspan="8"><span>Promote Now cut line</span><em>Below current list</em></td></tr>`;
    if (pn + mp >= rows.length && mp > 0) body += `<tr class="cut mp"><td colspan="8"><span>Must Promote cut line</span><em>Below current list</em></td></tr>`;
    return `<div class="workgrid"><section class="table-card"><div class="section-head"><div><h2>Ranked packages</h2><p>Hover for every grader’s preview. Select a member to review all comments.</p></div><span class="table-count">${rows.length} members</span></div><div class="table-scroll"><table>${head}<tbody>${body}</tbody></table></div><div class="table-foot">Projected placement follows the average of current grader votes. Open splits and ties remain visible.</div></section><aside class="detail" id="detail">${selected ? detail(rows.find(r => r.key === selected)) : `<div class="detail-empty"><div>↗</div><h2>Select a member</h2><p>Review every grader’s comments and settle score differences here.</p></div>`}</aside></div>`;
  }

  function graderCard(e) {
    return `<details class="grader-card"><summary><span><strong>${esc(e.grader)}</strong><small>${e.revision ? `Revised from ${e.originalScore} · ${esc(date(e.revision.at))}` : `Exported ${esc(date(e.exportedAt))}`}</small></span><b>${e.score}</b></summary><div class="grader-body">${e.revision ? `<p class="annotation"><b>Reason for revision</b><br>${esc(e.revision.reason)}</p>` : ''}${`<div class="period"><h4>Current EPB</h4>${M.areas.map(area => { const v = e.package.epbs.current[area]; return `<div class="area"><div><b>${area}</b><span>${label(area)}</span><strong>${esc(v.score)}</strong></div>${v.comment ? `<p>${esc(v.comment)}</p>` : ''}</div>`; }).join('')}</div>` + M.periods.slice(1).map(period => `<div class="period"><h4>${label(period)} · narrative</h4><p class="annotation">${esc(M.narrative(e.package, period) || 'No narrative supplied in this earlier export.')}</p></div>`).join('')}${(e.package.decorations || []).length ? `<h4>Decorations</h4>${e.package.decorations.map(d => `<p class="annotation"><b>${esc(d.name)} · ${esc(d.score)}</b><br>${esc(d.note || '')}</p>`).join('')}` : ''}${(e.package.pdfNotes || []).length ? `<h4>PDF page notes</h4>${e.package.pdfNotes.map(n => `<p class="annotation"><b>Page ${esc(n.page)} · ${esc(n.quote || '')}</b><br>${esc(n.comment || '')}</p>`).join('')}` : ''}</div></details>`;
  }

  function regradeForm(r) {
    const first = r.entries[0];
    return `<section class="decision regrade"><h3>Regrade this package</h3><p>Have the board member review their score, choose a new final score, and record why it changed. A regrade may create a split; any new split will appear below for resolution.</p><form class="regrade-form" data-key="${esc(r.key)}"><label>Board member<select name="grader" required>${r.entries.map(e => `<option value="${esc(e.grader)}">${esc(e.grader)}</option>`).join('')}</select></label><div class="regrade-current">Current package score <strong data-current-score>${first.score}</strong></div><label>Change score to<select name="score" required>${regradeOptions(first.score)}</select></label><label>Why this score changed<textarea name="reason" required maxlength="2000" placeholder="Summarize the evidence and discussion…"></textarea></label><label class="revision-confirm"><input type="checkbox" name="attest" required> I am the selected board member, and this is my revised score.</label><button class="primary" type="submit">Record regrade</button></form></section>`;
  }

  function detail(r) {
    if (!r) return '';
    const splitEntries = r.entries.filter(e => r.splitGraders.includes(e.grader)).sort((a,b) => b.score-a.score);
    const splitArea = r.openSplit ? `<section class="decision"><h3>Split discussion · ${fmt(r.spread)} point spread</h3><p>The graders below have scores at least two points apart. They discuss the record, then an involved grader may revise their own final package score. A revision cannot introduce a new conflicting pair.</p><div class="split-pairs">${r.splitPairs.map(pair => `<div><strong>${esc(pair.a.grader)} · ${pair.a.score}</strong><span>↔</span><strong>${esc(pair.b.grader)} · ${pair.b.score}</strong></div>`).join('')}</div>${splitEntries.map(e => { const options = scoreOptions(r,e.grader); const available = M.scoreValues.some(n => !M.checkRevision(r,e.grader,n)); return `<div class="split-grader"><h4>${esc(e.grader)} · current final score ${e.score}</h4><p class="split-rationale">${esc(e.package.epbs.current.EM.comment || 'Open the grader review below for their rationale.')}</p>${available ? `<form class="revision-form" data-key="${esc(r.key)}" data-grader="${esc(e.grader)}"><label>My revised final score<select name="score" required>${options}</select></label><label>Why I changed my score<textarea name="reason" required maxlength="2000" placeholder="Record the discussion and evidence behind this change…"></textarea></label><label class="revision-confirm"><input type="checkbox" name="attest" required> I am ${esc(e.grader)} and this is my revised score.</label><button class="primary" type="submit">Record ${esc(e.grader)}'s revision</button></form>` : '<p class="hint">Another involved grader needs to revise first.</p>'}</div>`; }).join('')}</section>` : `<section class="decision"><h3>No open split</h3><p>All grader final scores are within two points. Any meeting revisions remain in the score history.</p></section>`;
    return `<div class="detail-head"><span class="eyebrow">MEMBER REVIEW</span><h2>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</h2><small>${esc(r.name)}</small></div><div class="detail-metrics"><div><span>Average</span><strong>${fmt(r.average)}</strong></div><div><span>Spread</span><strong>${fmt(r.spread)}</strong></div><div><span>Current EPB avg</span><strong>${fmt(r.currentAverage)}</strong></div></div><div class="trend"><span>Earlier EPBs: ${r.priorCoverage}/${r.entries.length * 2} narratives available</span></div>${regradeForm(r)}${splitArea}${r.entries.some(e => e.revision) ? `<section class="revision-history"><h3>Meeting revisions</h3>${r.entries.filter(e => e.revision).map(e => `<div><strong>${esc(e.grader)} · ${e.originalScore} → ${e.score}</strong><p>${esc(e.revision.reason)}</p><button type="button" class="text-button" data-action="undo-revision" data-grader="${esc(e.grader)}">Undo revision</button></div>`).join('')}</section>` : ''}<section class="grader-list"><h3>All graders’ full reviews</h3><p>Open a grader to review current EPB scores, both earlier narratives, decorations, and PDF page notes.</p>${r.entries.map(graderCard).join('')}</section>`;
  }

  function patterns(rows) {
    if (!rows.length) return `<section class="empty"><h2>Import grader exports to compare scoring patterns.</h2></section>`;
    const cards = M.graderPatterns(rows).map(g => `<section class="pattern-card"><div class="pattern-top"><div><h3>${esc(g.grader)}</h3><p>Average difference from the other graders on the same packages</p></div><strong class="${g.tendency > 0 ? 'up' : g.tendency < 0 ? 'down' : ''}">${g.tendency > 0 ? '+' : ''}${fmt(g.tendency)}</strong></div><div class="pattern-track"><span style="left:${Math.max(0,Math.min(100,50+g.tendency*15))}%"></span></div><table><thead><tr><th>Member</th><th>Grader</th><th>Other graders’ mean</th><th>Difference</th></tr></thead><tbody>${g.comparisons.map(c => `<tr><td>${esc(c.member.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</td><td>${fmt(c.score)}</td><td>${fmt(c.peerMean)}</td><td class="${c.difference > 0 ? 'up' : c.difference < 0 ? 'down' : ''}">${c.difference > 0 ? '+' : ''}${fmt(c.difference)}</td></tr>`).join('')}</tbody></table></section>`).join('');
    return `<div class="view-intro"><h2>Grader patterns</h2><p>Each difference compares one grader’s current final score with the other graders’ mean for that same member. This is a discussion aid, not a finding about a person. Small boards provide limited evidence.</p></div><div class="pattern-grid">${cards}</div>`;
  }

  function history(rows) {
    const events = [...state.history].reverse();
    return `<div class="view-intro"><h2>Score history</h2><p>Every grader import and meeting revision is recorded locally. A grader export cannot reveal edits made before it was exported.</p></div><div class="history-layout"><section class="table-card"><div class="section-head"><h2>Member timelines</h2></div>${rows.length ? rows.map(r => { const relevant = events.filter(e => e.key === r.key || (e.type.includes('import') && e.scores?.[r.key] !== undefined)); return `<details class="history-member"><summary>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}<span>${relevant.length} events</span></summary>${relevant.map(e => `<div class="history-event"><time>${esc(date(e.at))}</time><strong>${esc(e.type)}</strong><p>${esc(e.grader || '')}${e.scores?.[r.key] !== undefined ? ` · imported score ${esc(e.scores[r.key])}` : ''}${e.before?.[r.key] !== undefined ? ` · previous score ${esc(e.before[r.key])}` : ''}${e.score !== undefined ? ` · revised to ${esc(e.score)}` : ''}${e.reason ? ` · ${esc(e.reason)}` : ''}</p></div>`).join('')}</details>`; }).join('') : '<p class="pad">Import score files to start a member timeline.</p>'}</section><section class="table-card"><div class="section-head"><h2>Board activity</h2></div>${events.map(e => `<div class="history-event"><time>${esc(date(e.at))}</time><strong>${esc(e.type)}</strong><p>${esc(e.grader || e.reason || e.member || '')}</p></div>`).join('') || '<p class="pad">No activity yet.</p>'}</section></div>`;
  }

  function briefing(rows, s) {
    const status = state.locked ? `Recorded ${date(state.locked.at)}` : s.complete ? 'Ready to record' : 'Provisional — open items remain';
    return `<div class="briefing"><div class="briefing-title"><div><span class="eyebrow">COMMAND BRIEFING · EFDP</span><h1>${esc(state.config.title)}</h1><p>${rows.length} packages · ${Object.keys(state.imports).length} graders · ${state.config.pn} Promote Now / ${state.config.mp} Must Promote</p></div><div class="briefing-actions"><button data-action="print" class="secondary">Print briefing</button><button data-action="lock" class="primary" ${!s.complete || state.locked ? 'disabled' : ''}>Record board order</button></div></div><div class="briefing-status ${s.complete ? 'ready' : ''}"><strong>${esc(status)}</strong><span>${s.splits} open splits · ${s.ties} cut-line ties${s.overAllocated ? ' · allocations exceed package count' : ''}${rows.some(r => r.entries.length !== Object.keys(state.imports).length) ? ' · incomplete grader coverage' : ''}</span></div><section class="table-card"><div class="section-head"><h2>Board order and allocation lines</h2></div><div class="table-scroll"><table><thead><tr><th>Order</th><th>Member</th><th>Grader average</th><th>Spread</th><th>Placement</th><th>Status</th></tr></thead><tbody>${rows.map((r,i) => `${i === Number(state.config.pn) ? '<tr class="cut"><td colspan="6">PROMOTE NOW CUT LINE</td></tr>' : ''}${i === Number(state.config.pn) + Number(state.config.mp) ? '<tr class="cut mp"><td colspan="6">MUST PROMOTE CUT LINE</td></tr>' : ''}<tr><td>${r.rank}</td><td><strong>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</strong></td><td>${fmt(r.average)}</td><td>${fmt(r.spread)}</td><td>${r.placement}</td><td>${r.openSplit ? 'Open grader split' : r.cutTie ? 'Cut-line tie' : r.entries.some(e => e.revision) ? 'Grader votes revised' : 'Aligned'}</td></tr>`).join('')}</tbody></table></div></section><div class="briefing-bottom"><section class="table-card"><div class="section-head"><h2>Items requiring attention</h2></div>${rows.filter(r => r.openSplit || r.cutTie).map(r => `<p class="brief-note"><strong>${esc(r.name)}</strong> · ${r.openSplit ? `grader spread ${fmt(r.spread)}` : 'cut-line tie'}</p>`).join('') || '<p class="pad">No open splits or cut-line ties.</p>'}</section><section class="table-card"><div class="section-head"><h2>Grader revisions</h2></div>${rows.flatMap(r => r.entries.filter(e => e.revision).map(e => `<p class="brief-note"><strong>${esc(r.name)} · ${esc(e.grader)}</strong><br>${e.originalScore} → ${e.score} · ${esc(e.revision.reason)}</p>`)).join('') || '<p class="pad">No grader scores revised in this meeting.</p>'}</section></div><p class="brief-footer">Local board working record · Generated ${esc(date(now()))}. A grader revision changes that grader’s final score; no separate board score is assigned.</p></div>`;
  }

  async function importReports(reports, source = 'file') {
    let changed = 0, errors = [];
    for (const raw of reports) {
      try {
        const report = M.validate(raw);
        const current = state.imports[report.grader];
        if (current && JSON.stringify(current) === JSON.stringify(report)) continue;
        const existingKeys = Object.keys(state.imports).length ? new Set(Object.values(state.imports)[0].packages.map(M.keyOf)) : null;
        if (existingKeys && (existingKeys.size !== report.packages.length || report.packages.some(p => !existingKeys.has(M.keyOf(p))))) throw Error(`${report.grader}: package set differs from this board.`);
        const before = current ? scoreMap(current) : {};
        state.imports[report.grader] = report;
        const scores = scoreMap(report);
        for (const [key, score] of Object.entries(scores)) if (current && before[key] !== score && state.revisions?.[key]?.[report.grader]) {
          const old = state.revisions[key][report.grader];
          delete state.revisions[key][report.grader];
          event('Meeting revision superseded by grader import', { key, grader: report.grader, before: { [key]: old.score }, score, reason: 'A new grader export replaced the meeting revision.' });
        }
        invalidateLock();
        event(current ? 'Revised grader import' : 'Grader import', { grader: report.grader, source, before, scores });
        changed++;
      } catch (e) { errors.push(e.message); }
    }
    if (changed) await save();
    toast(`${changed} grader export${changed === 1 ? '' : 's'} loaded.${errors.length ? ` ${errors.join(' ')}` : ''}`);
  }

  app.addEventListener('submit', async e => {
    if (e.target.id === 'setup-form') {
      e.preventDefault(); const f = new FormData(e.target);
      state.config = { title: String(f.get('title')).trim(), pn: Number(f.get('pn')), mp: Number(f.get('mp')) };
      event('Board configured', { reason: `${state.config.pn} Promote Now; ${state.config.mp} Must Promote` });
      await save(); render(); return;
    }
    if (e.target.id === 'settings-form') {
      e.preventDefault(); const f = new FormData(e.target);
      state.config = { title: String(f.get('title')).trim(), pn: Number(f.get('pn')), mp: Number(f.get('mp')) };
      invalidateLock(); event('Allocations changed', { reason: `${state.config.pn} Promote Now; ${state.config.mp} Must Promote` });
      await save(); tab = 'ranking'; render(); return;
    }
    if (e.target.matches('.regrade-form')) {
      e.preventDefault(); const f = new FormData(e.target), key = e.target.dataset.key;
      const grader = String(f.get('grader') || ''), score = Number(f.get('score'));
      const reason = String(f.get('reason') || '').trim();
      if (!f.get('attest') || !reason) return toast('The revising board member must confirm their name and explain the change.');
      const row = M.rows(state).find(r => r.key === key);
      if (!row) return toast('Package not found.');
      const error = M.checkRegrade(row, grader, score);
      if (error) return toast(error);
      const entry = row.entries.find(item => item.grader === grader);
      state.revisions[key] ||= {};
      state.revisions[key][grader] = { score, reason, at: now(), originalScore: entry.originalScore };
      invalidateLock(); event('Package regraded', { key, grader, score, reason, before: { [key]: entry.score } });
      await save();
      const newRow = M.rows(state).find(r => r.key === key);
      toast(newRow.openSplit && !row.openSplit ? 'Regrade recorded. This package now has a split to resolve.' : 'Regrade recorded.');
      return;
    }
    if (e.target.matches('.revision-form')) {
      e.preventDefault(); const f = new FormData(e.target), key = e.target.dataset.key, grader = e.target.dataset.grader;
      const score = Number(f.get('score')), reason = String(f.get('reason') || '').trim();
      if (!f.get('attest') || !reason) return toast('The revising grader must confirm their name and explain the change.');
      const row = M.rows(state).find(r => r.key === key);
      if (!row) return toast('Package not found.');
      const error = M.checkRevision(row, grader, score);
      if (error) return toast(error);
      const entry = row.entries.find(item => item.grader === grader);
      state.revisions[key] ||= {};
      state.revisions[key][grader] = { score, reason, at: now(), originalScore: entry.originalScore };
      invalidateLock(); event('Grader final score revised', { key, grader, score, reason, before: { [key]: entry.score } });
      await save(); render(); return;
    }
  });

  app.addEventListener('change', e => {
    if (!e.target.matches('.regrade-form [name="grader"]')) return;
    const form = e.target.form;
    const row = M.rows(state).find(r => r.key === form.dataset.key);
    const entry = row?.entries.find(item => item.grader === e.target.value);
    if (!entry) return;
    form.querySelector('[data-current-score]').textContent = entry.score;
    form.elements.score.innerHTML = regradeOptions(entry.score);
  });

  app.addEventListener('click', async e => {
    const tabButton = e.target.closest('[data-tab]');
    if (tabButton) { tab = tabButton.dataset.tab; render(); return; }
    const row = e.target.closest('[data-member]');
    if (row) { selected = row.dataset.member; render(); return; }
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    if (action === 'import') input.click();
    if (action === 'demo') await importReports(window.BOARD_DEMO_REPORTS || [], 'bundled fictional demo');
    if (action === 'briefing') { tab = 'briefing'; render(); }
    if (action === 'settings') {
      app.innerHTML = `<main class="setup"><div class="setup-mark">✦ EFDP BOARD ROOM</div><h1>Board allocations</h1><form id="settings-form" class="setup-card"><label>Board title<input name="title" required maxlength="100" value="${esc(state.config.title)}"></label><div class="setup-grid"><label>Promote Now allocations<input name="pn" type="number" min="0" max="999" required value="${state.config.pn}"></label><label>Must Promote allocations<input name="mp" type="number" min="0" max="999" required value="${state.config.mp}"></label></div><button class="primary" type="submit">Save allocations</button></form><button class="text-button" data-action="cancel-settings">← Return to board</button></main>`;
    }
    if (action === 'cancel-settings') render();
    if (action === 'undo-revision' && selected) {
      const grader = e.target.closest('[data-grader]')?.dataset.grader;
      const old = state.revisions?.[selected]?.[grader];
      if (!old) return;
      delete state.revisions[selected][grader];
      invalidateLock(); event('Grader meeting revision undone', { key: selected, grader, before: { [selected]: old.score }, score: old.originalScore, reason: old.reason });
      await save(); render();
    }
    if (action === 'lock') {
      const rows = M.rows(state), s = stats(rows);
      if (!s.complete) return toast('Resolve open splits, ties, and missing grader scores first.');
      state.locked = { at: now(), order: rows.map(r => ({ key: r.key, score: r.rankingScore, placement: r.placement })) };
      event('Board order recorded', { reason: `${rows.length} packages; ${state.config.pn} PN; ${state.config.mp} MP` }); await save(); render();
    }
    if (action === 'print') window.print();
    if (action === 'export') {
      const blob = new Blob([JSON.stringify({ format: 'efdp-board-room', version: 2, exportedAt: now(), ...state }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = `efdp-board-record-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  });
  app.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-member]')) { e.preventDefault(); selected = e.target.dataset.member; render(); } });
  app.addEventListener('mouseover', e => {
    const tr = e.target.closest('[data-member]'); if (!tr || hovered === tr.dataset.member) return;
    hovered = tr.dataset.member;
    const r = M.rows(state).find(x => x.key === hovered), preview = document.getElementById('hover-preview');
    if (!r || !preview) return;
    const visible = r.entries;
    preview.innerHTML = `<strong>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</strong><small>Grader final scores and first comments</small>${visible.map(x => `<p><b>${esc(x.grader)} · ${x.score}</b><br>${esc(x.package.epbs.current.EM.comment || 'No current EPB comment')}</p>`).join('')}<em>Click to see the full reviews</em>`;
    preview.hidden = false;
    const rect = tr.getBoundingClientRect(); preview.style.top = `${Math.min(rect.top, innerHeight - 350)}px`; preview.style.left = `${Math.min(rect.right + 8, innerWidth - 340)}px`;
  });
  app.addEventListener('mouseout', e => { if (e.target.closest('[data-member]') && !e.relatedTarget?.closest?.('[data-member]')) { hovered = null; const p = document.getElementById('hover-preview'); if (p) p.hidden = true; } });
  input.addEventListener('change', async () => {
    const reports = [];
    for (const file of input.files) { try { reports.push(JSON.parse(await file.text())); } catch { toast(`${file.name} is not valid JSON.`); } }
    input.value = '';
    await importReports(reports);
  });
  (async () => {
    try {
      state = await read() || initial();
      state.revisions ||= {};
      if (state.decisions) {
        if (Object.keys(state.decisions).length) {
          state.locked = null;
          event('Earlier board-level decisions retired', { reason: 'Split resolution now requires a grader final-score revision.' });
        }
        delete state.decisions;
        await save();
      }
    } catch (e) { notice = `Local storage unavailable: ${e.message}`; }
    render();
  })();
})();
