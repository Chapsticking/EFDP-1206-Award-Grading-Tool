
/* === board-room/model.js === */
/* Pure board calculations. No browser APIs here so the rules can be checked directly. */
(function (root) {
  const areas = ['EM', 'LP', 'MR', 'IU', 'HLR'];
  const periods = ['current', 'previous1', 'previous2'];
  const scoreValues = Array.from({ length: 9 }, (_, i) => 6 + i / 2);
  const keyOf = p => String(p?.path || p?.name || '').split('/').pop().toLowerCase();
  const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const round = n => Math.round(n * 100) / 100;
  const valid = n => scoreValues.includes(Number(n));
  const narrative = (pkg, period) => {
    const prior = pkg.epbs?.[period];
    if (prior?.narrative?.trim()) return prior.narrative.trim();
    return areas.flatMap(area => prior?.[area]?.comment?.trim() ? [`${area}: ${prior[area].comment.trim()}`] : []).join('\n');
  };
  const packageNote = pkg => {
    const earlier = (pkg.pdfNotes || []).map(note => `Page ${note.page || '?'}${note.quote?.trim() ? ` · “${note.quote.trim()}”` : ''}: ${note.comment?.trim() || ''}`).join('\n\n');
    return [pkg.packageNote?.trim(), earlier].filter(Boolean).join('\n\n');
  };
  const pairKey = (a, b) => [a, b].sort().join('\u0000');
  function splitPairs(entries) {
    const pairs = [];
    for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
      if (Math.abs(entries[i].score - entries[j].score) >= 2) pairs.push({ key: pairKey(entries[i].grader, entries[j].grader), a: entries[i], b: entries[j] });
    }
    return pairs;
  }
  function checkRegrade(row, grader, nextScore) {
    if (!valid(nextScore)) return 'Choose a score from 6 to 10 in half point steps.';
    const current = row.entries.find(e => e.grader === grader);
    if (!current) return 'Choose a grader on this package.';
    if (Number(nextScore) === current.score) return 'Choose a different score.';
    return '';
  }
  function validate(report) {
    if (report?.format !== 'efdp-board-desk' || report?.boardType !== 'efdp' || (typeof report.grader !== 'string' || !report.grader.trim() || Object.hasOwn(Object.prototype, report.grader)) || !Array.isArray(report.packages) || !report.packages.length) throw Error('Choose an EFDP grader export with a grader name and package list.');
    const seen = new Set();
    for (const p of report.packages) {
      const key = keyOf(p);
      if (!key || seen.has(key)) throw Error('A package is missing a unique PDF name.');
      seen.add(key);

    }
    return report;
  }

  function rows(state) {
    const reports = Object.values(state.imports || {}).filter(report => !state.config?.voters?.length || state.config.voters.includes(report.grader));
    const roster = state.config?.candidates || [];
    const map = new Map(roster.map(name => [keyOf({ name }), { key: keyOf({ name }), name, entries: [] }]));
    for (const report of reports) for (const p of report.packages) {
      const key = keyOf(p);
      if (roster.length && !map.has(key)) continue;
      if (!map.has(key)) map.set(key, { key, name: p.name, entries: [] });
      if (!valid(p.finalScore)) continue;
      const revision = state.revisions?.[key]?.[report.grader];
      map.get(key).entries.push({ grader: report.grader, package: p, originalScore: Number(p.finalScore), score: revision ? Number(revision.score) : Number(p.finalScore), revision, exportedAt: report.exportedAt });
    }
    const output = [...map.values()].map(row => {
      const scores = row.entries.map(e => e.score);
      const average = scores.length ? round(mean(scores)) : null;
      const spread = scores.length ? round(Math.max(...scores) - Math.min(...scores)) : null;
      const pairs = splitPairs(row.entries);
      const currentScores = row.entries.flatMap(e => areas.map(a => e.package.epbs?.current?.[a]?.score)).filter(valid).map(Number);
      const currentAverage = currentScores.length ? round(mean(currentScores)) : null;
      const priorCoverage = row.entries.reduce((count, e) => count + periods.slice(1).filter(period => narrative(e.package, period)).length, 0);
      return { ...row, average, spread, splitPairs: pairs, splitGraders: [...new Set(pairs.flatMap(p => [p.a.grader, p.b.grader]))], rankingScore: average, currentAverage, priorCoverage, openSplit: pairs.length > 0 };
    });
    output.sort((a, b) => (b.rankingScore ?? -Infinity) - (a.rankingScore ?? -Infinity) || a.name.localeCompare(b.name));
    const pn = Number(state.config?.pn || 0), mp = Number(state.config?.mp || 0);
    for (let i = 0; i < output.length; i++) {
      const row = output[i];
      row.rank = i + 1;
      row.placement = i < pn ? 'Promote Now' : i < pn + mp ? 'Must Promote' : 'Promote';
      row.cutTie = [pn, pn + mp].some(c => c > 0 && c < output.length && (i === c - 1 || i === c) && output[c - 1].rankingScore === output[c].rankingScore);
    }
    return output;
  }

  function graderPatterns(rows) {
    const map = new Map();
    for (const row of rows) for (const e of row.entries) {
      const peerScores = row.entries.filter(x => x.grader !== e.grader).map(x => x.score);
      if (!peerScores.length) continue;
      if (!map.has(e.grader)) map.set(e.grader, []);
      map.get(e.grader).push({ member: row.name, score: e.score, peerMean: round(mean(peerScores)), difference: round(e.score - mean(peerScores)) });
    }
    return [...map].map(([grader, comparisons]) => ({ grader, comparisons, tendency: round(mean(comparisons.map(c => c.difference))), largestDifference: Math.max(...comparisons.map(c => Math.abs(c.difference))) })).sort((a, b) => a.grader.localeCompare(b.grader));
  }

  const api = { areas, periods, scoreValues, keyOf, round, mean, valid, narrative, packageNote, validate, rows, graderPatterns, splitPairs, checkRegrade };
  root.BoardModel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);

;

/* === board-room/demo.js === */
/* Fictional, offline practice board. Generated from simulation/board-import. */
window.BOARD_DEMO_REPORTS = [{"format":"efdp-board-desk","version":1,"boardType":"efdp","simulated":true,"exportedAt":"2026-12-07T01:00:30.000Z","grader":"SMSgt Elena Hart","packages":[{"id":"EFDP/01_MSgt_Avery_Bennett.pdf","name":"01_MSgt_Avery_Bennett.pdf","path":"EFDP/01_MSgt_Avery_Bennett.pdf","epbs":{"current":{"EM":{"score":"9.5","comment":"The 43 discrepancy reduction shows mission impact. The result supports 9.5 for executing the mission."},"LP":{"score":"9","comment":"The 96% qualification result and commander coin show leader reach. The result supports 9 for leading people."},"MR":{"score":"9","comment":"The budget shift sustained 24-hour response capability. The result supports 9 for managing resources."},"IU":{"score":"9","comment":"The checklist was adopted outside the home unit. The result supports 9 for improving the unit."},"HLR":{"score":"9","comment":"The current EPB supports broader responsibility. The result supports 9 for higher level reviewer."}},"previous1":{"EM":{"score":"9","comment":"Turnover redesign reduced missed actions by 31%. The result supports 9 for executing the mission."},"LP":{"score":"8.5","comment":"Six team leads received targeted mentoring. The result supports 8.5 for leading people."},"MR":{"score":"8.5","comment":"Readiness assets were tracked without loss. The result supports 8.5 for managing resources."},"IU":{"score":"8.5","comment":"The squadron-wide audit tracker created repeatable value. The result supports 8.5 for improving the unit."},"HLR":{"score":"8.5","comment":"The earlier record shows emerging leadership. The result supports 8.5 for higher level reviewer."}},"previous2":{"EM":{"score":"8.5","comment":"Daily airfield checks met requirements. The result supports 8.5 for executing the mission."},"LP":{"score":"8","comment":"Three junior members received reporting training. The result supports 8 for leading people."},"MR":{"score":"8","comment":"Supply logs remained accurate. The result supports 8 for managing resources."},"IU":{"score":"8","comment":"The handoff template was a useful early improvement. The result supports 8 for improving the unit."},"HLR":{"score":"8","comment":"The oldest record shows a reliable foundation. The result supports 8 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Commendation Medal","score":"9.5","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 9.5."},{"name":"Air and Space Achievement Medal","score":"9","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 9."}],"pdfNotes":[{"page":2,"quote":"selected as NCO of the Quarter","comment":"Recognition is supported by the current EPB narrative. SMSgt Elena Hart flagged this for discussion."},{"page":4,"quote":"Suggested a clearer handoff template","comment":"The older record helps show growth over time. SMSgt Elena Hart flagged this for discussion."}],"finalScore":"9","updatedAt":"2026-12-07T01:00:00.000Z"},{"id":"EFDP/02_TSgt_Jordan_Rivera.pdf","name":"02_TSgt_Jordan_Rivera.pdf","path":"EFDP/02_TSgt_Jordan_Rivera.pdf","epbs":{"current":{"EM":{"score":"8.5","comment":"The 118 priority incidents show sustained technical delivery. The result supports 8.5 for executing the mission."},"LP":{"score":"8","comment":"The eight-person response cell shows leadership scope. The result supports 8 for leading people."},"MR":{"score":"8","comment":"License and equipment decisions stayed within budget. The result supports 8 for managing resources."},"IU":{"score":"8","comment":"Incident handoff standards improved documentation. The result supports 8 for improving the unit."},"HLR":{"score":"8","comment":"The current record is strong and consistent. The result supports 8 for higher level reviewer."}},"previous1":{"EM":{"score":"8.5","comment":"The 104 incident reviews met response targets. The result supports 8.5 for executing the mission."},"LP":{"score":"8","comment":"Four analysts had development plans. The result supports 8 for leading people."},"MR":{"score":"8","comment":"Equipment inventory was accurately tracked. The result supports 8 for managing resources."},"IU":{"score":"8","comment":"Exercise lessons were added to playbooks. The result supports 8 for improving the unit."},"HLR":{"score":"8","comment":"Technical expertise remained dependable. The result supports 8 for higher level reviewer."}},"previous2":{"EM":{"score":"8","comment":"Ninety-six events had timely escalation. The result supports 8 for executing the mission."},"LP":{"score":"7.5","comment":"Shift lead duties supported newer analysts. The result supports 7.5 for leading people."},"MR":{"score":"7.5","comment":"Inventories and audit records were maintained. The result supports 7.5 for managing resources."},"IU":{"score":"7.5","comment":"Knowledge base work improved continuity. The result supports 7.5 for improving the unit."},"HLR":{"score":"7.5","comment":"The oldest record establishes a steady baseline. The result supports 7.5 for higher level reviewer."}}},"awards":{},"decorations":[],"pdfNotes":[{"page":2,"quote":"118 priority incidents","comment":"The output is strong; compare mission scope with the other packages. SMSgt Elena Hart flagged this for discussion."}],"finalScore":"8","updatedAt":"2026-12-07T01:00:01.000Z"},{"id":"EFDP/03_SrA_Morgan_Lee.pdf","name":"03_SrA_Morgan_Lee.pdf","path":"EFDP/03_SrA_Morgan_Lee.pdf","epbs":{"current":{"EM":{"score":"7.5","comment":"Two delayed reconciliations limit the latest mission rating. The result supports 7.5 for executing the mission."},"LP":{"score":"7","comment":"Planned mentoring sessions were not completed. The result supports 7 for leading people."},"MR":{"score":"7","comment":"A corrected inventory variance needs context. The result supports 7 for managing resources."},"IU":{"score":"7","comment":"The tracking pilot has not yet demonstrated sustained results. The result supports 7 for improving the unit."},"HLR":{"score":"7","comment":"The current record identifies consistency goals. The result supports 7 for higher level reviewer."}},"previous1":{"EM":{"score":"8","comment":"Clinical supply demand was met during a staffing gap. The result supports 8 for executing the mission."},"LP":{"score":"7.5","comment":"Two junior teammates received transition support. The result supports 7.5 for leading people."},"MR":{"score":"7.5","comment":"The 420K dollar stock account had timely checks. The result supports 7.5 for managing resources."},"IU":{"score":"7.5","comment":"Reorder guidance was simplified. The result supports 7.5 for improving the unit."},"HLR":{"score":"7.5","comment":"The middle record shows adaptability. The result supports 7.5 for higher level reviewer."}},"previous2":{"EM":{"score":"9","comment":"Critical stock moved during the regional exercise. The result supports 9 for executing the mission."},"LP":{"score":"8.5","comment":"Cross-training supported team resilience. The result supports 8.5 for leading people."},"MR":{"score":"8.5","comment":"Seventy-five thousand dollars of excess inventory was recovered. The result supports 8.5 for managing resources."},"IU":{"score":"8.5","comment":"The shortage dashboard improved review time. The result supports 8.5 for improving the unit."},"HLR":{"score":"8.5","comment":"The oldest record supports strong potential. The result supports 8.5 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Achievement Medal","score":"7.5","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 7.5."}],"pdfNotes":[{"page":2,"quote":"nominated for Airman of the Year","comment":"A nomination is not a confirmed award win; verify before weighting it. SMSgt Elena Hart flagged this for discussion."},{"page":4,"quote":"recovered 75K dollars of excess inventory","comment":"The older EPB appears stronger than the current one. SMSgt Elena Hart flagged this for discussion."}],"finalScore":"7","updatedAt":"2026-12-07T01:00:02.000Z"},{"id":"EFDP/04_SMSgt_Samira_Wells.pdf","name":"04_SMSgt_Samira_Wells.pdf","path":"EFDP/04_SMSgt_Samira_Wells.pdf","epbs":{"current":{"EM":{"score":"10","comment":"The 430-person exercise shows broad mission scope. The result supports 10 for executing the mission."},"LP":{"score":"9.5","comment":"Eighteen flight leads received scenario coaching. The result supports 9.5 for leading people."},"MR":{"score":"9.5","comment":"The 3.2M dollar risk review shows resource stewardship. The result supports 9.5 for managing resources."},"IU":{"score":"9.5","comment":"The action system closed 82% of issues in one quarter. The result supports 9.5 for improving the unit."},"HLR":{"score":"9.5","comment":"The senior rater recommended advanced assignments. The result supports 9.5 for higher level reviewer."}},"previous1":{"EM":{"score":"9.5","comment":"Eleven events were planned without missed tasking. The result supports 9.5 for executing the mission."},"LP":{"score":"9","comment":"Supervisor development had measurable completion. The result supports 9 for leading people."},"MR":{"score":"9","comment":"Contract monitoring corrected recurring gaps. The result supports 9 for managing resources."},"IU":{"score":"9","comment":"The risk dashboard aided commander decisions. The result supports 9 for improving the unit."},"HLR":{"score":"9","comment":"The previous record shows strong judgment. The result supports 9 for higher level reviewer."}},"previous2":{"EM":{"score":"9","comment":"Section operations stayed stable during transition. The result supports 9 for executing the mission."},"LP":{"score":"8.5","comment":"New officers and civilian supervisors were mentored. The result supports 8.5 for leading people."},"MR":{"score":"8.5","comment":"Accountable property passed inspection. The result supports 8.5 for managing resources."},"IU":{"score":"8.5","comment":"Continuity documents and training paths were refreshed. The result supports 8.5 for improving the unit."},"HLR":{"score":"8.5","comment":"The oldest record shows clear leadership potential. The result supports 8.5 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Meritorious Service Medal","score":"10","note":"Meritorious Service Medal is listed in the package. I considered its relevance and timing before assigning 10."},{"name":"Air and Space Commendation Medal","score":"9.5","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 9.5."},{"name":"Air and Space Achievement Medal","score":"9","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 9."}],"pdfNotes":[{"page":2,"quote":"closed 82% of issues","comment":"This is a strong result, though members may differ on its weight. SMSgt Elena Hart flagged this for discussion."},{"page":1,"quote":"Meritorious Service Medal","comment":"Confirm the decoration belongs to the nominee and period under review. SMSgt Elena Hart flagged this for discussion."}],"finalScore":"9.5","updatedAt":"2026-12-07T01:00:03.000Z"}]},{"format":"efdp-board-desk","version":1,"boardType":"efdp","simulated":true,"exportedAt":"2026-12-07T01:01:30.000Z","grader":"MSgt Devin Cole","packages":[{"id":"EFDP/01_MSgt_Avery_Bennett.pdf","name":"01_MSgt_Avery_Bennett.pdf","path":"EFDP/01_MSgt_Avery_Bennett.pdf","epbs":{"current":{"EM":{"score":"10","comment":"The 43 discrepancy reduction shows mission impact. I rated this 10 for executing the mission."},"LP":{"score":"9","comment":"The 96% qualification result and commander coin show leader reach. I rated this 9 for leading people."},"MR":{"score":"9.5","comment":"The budget shift sustained 24-hour response capability. I rated this 9.5 for managing resources."},"IU":{"score":"9","comment":"The checklist was adopted outside the home unit. I rated this 9 for improving the unit."},"HLR":{"score":"9.5","comment":"The current EPB supports broader responsibility. I rated this 9.5 for higher level reviewer."}},"previous1":{"EM":{"score":"9.5","comment":"Turnover redesign reduced missed actions by 31%. I rated this 9.5 for executing the mission."},"LP":{"score":"8.5","comment":"Six team leads received targeted mentoring. I rated this 8.5 for leading people."},"MR":{"score":"9","comment":"Readiness assets were tracked without loss. I rated this 9 for managing resources."},"IU":{"score":"8.5","comment":"The squadron-wide audit tracker created repeatable value. I rated this 8.5 for improving the unit."},"HLR":{"score":"9","comment":"The earlier record shows emerging leadership. I rated this 9 for higher level reviewer."}},"previous2":{"EM":{"score":"9","comment":"Daily airfield checks met requirements. I rated this 9 for executing the mission."},"LP":{"score":"8","comment":"Three junior members received reporting training. I rated this 8 for leading people."},"MR":{"score":"8.5","comment":"Supply logs remained accurate. I rated this 8.5 for managing resources."},"IU":{"score":"8","comment":"The handoff template was a useful early improvement. I rated this 8 for improving the unit."},"HLR":{"score":"8.5","comment":"The oldest record shows a reliable foundation. I rated this 8.5 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Commendation Medal","score":"10","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 10."},{"name":"Air and Space Achievement Medal","score":"9.5","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 9.5."}],"pdfNotes":[{"page":2,"quote":"selected as NCO of the Quarter","comment":"Recognition is supported by the current EPB narrative. MSgt Devin Cole flagged this for discussion."},{"page":4,"quote":"Suggested a clearer handoff template","comment":"The older record helps show growth over time. MSgt Devin Cole flagged this for discussion."}],"finalScore":"9.5","updatedAt":"2026-12-07T01:01:00.000Z"},{"id":"EFDP/02_TSgt_Jordan_Rivera.pdf","name":"02_TSgt_Jordan_Rivera.pdf","path":"EFDP/02_TSgt_Jordan_Rivera.pdf","epbs":{"current":{"EM":{"score":"9","comment":"The 118 priority incidents show sustained technical delivery. I rated this 9 for executing the mission."},"LP":{"score":"8","comment":"The eight-person response cell shows leadership scope. I rated this 8 for leading people."},"MR":{"score":"8.5","comment":"License and equipment decisions stayed within budget. I rated this 8.5 for managing resources."},"IU":{"score":"8","comment":"Incident handoff standards improved documentation. I rated this 8 for improving the unit."},"HLR":{"score":"8.5","comment":"The current record is strong and consistent. I rated this 8.5 for higher level reviewer."}},"previous1":{"EM":{"score":"9","comment":"The 104 incident reviews met response targets. I rated this 9 for executing the mission."},"LP":{"score":"8","comment":"Four analysts had development plans. I rated this 8 for leading people."},"MR":{"score":"8.5","comment":"Equipment inventory was accurately tracked. I rated this 8.5 for managing resources."},"IU":{"score":"8","comment":"Exercise lessons were added to playbooks. I rated this 8 for improving the unit."},"HLR":{"score":"8.5","comment":"Technical expertise remained dependable. I rated this 8.5 for higher level reviewer."}},"previous2":{"EM":{"score":"8.5","comment":"Ninety-six events had timely escalation. I rated this 8.5 for executing the mission."},"LP":{"score":"7.5","comment":"Shift lead duties supported newer analysts. I rated this 7.5 for leading people."},"MR":{"score":"8","comment":"Inventories and audit records were maintained. I rated this 8 for managing resources."},"IU":{"score":"7.5","comment":"Knowledge base work improved continuity. I rated this 7.5 for improving the unit."},"HLR":{"score":"8","comment":"The oldest record establishes a steady baseline. I rated this 8 for higher level reviewer."}}},"awards":{},"decorations":[],"pdfNotes":[{"page":2,"quote":"118 priority incidents","comment":"The output is strong; compare mission scope with the other packages. MSgt Devin Cole flagged this for discussion."}],"finalScore":"8.5","updatedAt":"2026-12-07T01:01:01.000Z"},{"id":"EFDP/03_SrA_Morgan_Lee.pdf","name":"03_SrA_Morgan_Lee.pdf","path":"EFDP/03_SrA_Morgan_Lee.pdf","epbs":{"current":{"EM":{"score":"8","comment":"Two delayed reconciliations limit the latest mission rating. I rated this 8 for executing the mission."},"LP":{"score":"7","comment":"Planned mentoring sessions were not completed. I rated this 7 for leading people."},"MR":{"score":"7.5","comment":"A corrected inventory variance needs context. I rated this 7.5 for managing resources."},"IU":{"score":"7","comment":"The tracking pilot has not yet demonstrated sustained results. I rated this 7 for improving the unit."},"HLR":{"score":"7.5","comment":"The current record identifies consistency goals. I rated this 7.5 for higher level reviewer."}},"previous1":{"EM":{"score":"8.5","comment":"Clinical supply demand was met during a staffing gap. I rated this 8.5 for executing the mission."},"LP":{"score":"7.5","comment":"Two junior teammates received transition support. I rated this 7.5 for leading people."},"MR":{"score":"8","comment":"The 420K dollar stock account had timely checks. I rated this 8 for managing resources."},"IU":{"score":"7.5","comment":"Reorder guidance was simplified. I rated this 7.5 for improving the unit."},"HLR":{"score":"8","comment":"The middle record shows adaptability. I rated this 8 for higher level reviewer."}},"previous2":{"EM":{"score":"9.5","comment":"Critical stock moved during the regional exercise. I rated this 9.5 for executing the mission."},"LP":{"score":"8.5","comment":"Cross-training supported team resilience. I rated this 8.5 for leading people."},"MR":{"score":"9","comment":"Seventy-five thousand dollars of excess inventory was recovered. I rated this 9 for managing resources."},"IU":{"score":"8.5","comment":"The shortage dashboard improved review time. I rated this 8.5 for improving the unit."},"HLR":{"score":"9","comment":"The oldest record supports strong potential. I rated this 9 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Achievement Medal","score":"7","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 7."}],"pdfNotes":[{"page":2,"quote":"nominated for Airman of the Year","comment":"A nomination is not a confirmed award win; verify before weighting it. MSgt Devin Cole flagged this for discussion."},{"page":4,"quote":"recovered 75K dollars of excess inventory","comment":"The older EPB appears stronger than the current one. MSgt Devin Cole flagged this for discussion."}],"finalScore":"6.5","updatedAt":"2026-12-07T01:01:02.000Z"},{"id":"EFDP/04_SMSgt_Samira_Wells.pdf","name":"04_SMSgt_Samira_Wells.pdf","path":"EFDP/04_SMSgt_Samira_Wells.pdf","epbs":{"current":{"EM":{"score":"10","comment":"The 430-person exercise shows broad mission scope. I rated this 10 for executing the mission."},"LP":{"score":"9.5","comment":"Eighteen flight leads received scenario coaching. I rated this 9.5 for leading people."},"MR":{"score":"10","comment":"The 3.2M dollar risk review shows resource stewardship. I rated this 10 for managing resources."},"IU":{"score":"9.5","comment":"The action system closed 82% of issues in one quarter. I rated this 9.5 for improving the unit."},"HLR":{"score":"10","comment":"The senior rater recommended advanced assignments. I rated this 10 for higher level reviewer."}},"previous1":{"EM":{"score":"10","comment":"Eleven events were planned without missed tasking. I rated this 10 for executing the mission."},"LP":{"score":"9","comment":"Supervisor development had measurable completion. I rated this 9 for leading people."},"MR":{"score":"9.5","comment":"Contract monitoring corrected recurring gaps. I rated this 9.5 for managing resources."},"IU":{"score":"9","comment":"The risk dashboard aided commander decisions. I rated this 9 for improving the unit."},"HLR":{"score":"9.5","comment":"The previous record shows strong judgment. I rated this 9.5 for higher level reviewer."}},"previous2":{"EM":{"score":"9.5","comment":"Section operations stayed stable during transition. I rated this 9.5 for executing the mission."},"LP":{"score":"8.5","comment":"New officers and civilian supervisors were mentored. I rated this 8.5 for leading people."},"MR":{"score":"9","comment":"Accountable property passed inspection. I rated this 9 for managing resources."},"IU":{"score":"8.5","comment":"Continuity documents and training paths were refreshed. I rated this 8.5 for improving the unit."},"HLR":{"score":"9","comment":"The oldest record shows clear leadership potential. I rated this 9 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Meritorious Service Medal","score":"10","note":"Meritorious Service Medal is listed in the package. I considered its relevance and timing before assigning 10."},{"name":"Air and Space Commendation Medal","score":"9.5","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 9.5."},{"name":"Air and Space Achievement Medal","score":"9","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 9."}],"pdfNotes":[{"page":2,"quote":"closed 82% of issues","comment":"This is a strong result, though members may differ on its weight. MSgt Devin Cole flagged this for discussion."},{"page":1,"quote":"Meritorious Service Medal","comment":"Confirm the decoration belongs to the nominee and period under review. MSgt Devin Cole flagged this for discussion."}],"finalScore":"9.5","updatedAt":"2026-12-07T01:01:03.000Z"}]},{"format":"efdp-board-desk","version":1,"boardType":"efdp","simulated":true,"exportedAt":"2026-12-07T01:02:30.000Z","grader":"MSgt Priya Morgan","packages":[{"id":"EFDP/01_MSgt_Avery_Bennett.pdf","name":"01_MSgt_Avery_Bennett.pdf","path":"EFDP/01_MSgt_Avery_Bennett.pdf","epbs":{"current":{"EM":{"score":"9","comment":"The 43 discrepancy reduction shows mission impact. The evidence supports 9 for executing the mission."},"LP":{"score":"9","comment":"The 96% qualification result and commander coin show leader reach. The evidence supports 9 for leading people."},"MR":{"score":"8.5","comment":"The budget shift sustained 24-hour response capability. The evidence supports 8.5 for managing resources."},"IU":{"score":"8.5","comment":"The checklist was adopted outside the home unit. The evidence supports 8.5 for improving the unit."},"HLR":{"score":"9","comment":"The current EPB supports broader responsibility. The evidence supports 9 for higher level reviewer."}},"previous1":{"EM":{"score":"8.5","comment":"Turnover redesign reduced missed actions by 31%. The evidence supports 8.5 for executing the mission."},"LP":{"score":"8.5","comment":"Six team leads received targeted mentoring. The evidence supports 8.5 for leading people."},"MR":{"score":"8","comment":"Readiness assets were tracked without loss. The evidence supports 8 for managing resources."},"IU":{"score":"8","comment":"The squadron-wide audit tracker created repeatable value. The evidence supports 8 for improving the unit."},"HLR":{"score":"8.5","comment":"The earlier record shows emerging leadership. The evidence supports 8.5 for higher level reviewer."}},"previous2":{"EM":{"score":"8","comment":"Daily airfield checks met requirements. The evidence supports 8 for executing the mission."},"LP":{"score":"8","comment":"Three junior members received reporting training. The evidence supports 8 for leading people."},"MR":{"score":"7.5","comment":"Supply logs remained accurate. The evidence supports 7.5 for managing resources."},"IU":{"score":"7.5","comment":"The handoff template was a useful early improvement. The evidence supports 7.5 for improving the unit."},"HLR":{"score":"8","comment":"The oldest record shows a reliable foundation. The evidence supports 8 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Commendation Medal","score":"9","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 9."},{"name":"Air and Space Achievement Medal","score":"8.5","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 8.5."}],"pdfNotes":[{"page":2,"quote":"selected as NCO of the Quarter","comment":"Recognition is supported by the current EPB narrative. MSgt Priya Morgan flagged this for discussion."},{"page":4,"quote":"Suggested a clearer handoff template","comment":"The older record helps show growth over time. MSgt Priya Morgan flagged this for discussion."}],"finalScore":"8.5","updatedAt":"2026-12-07T01:02:00.000Z"},{"id":"EFDP/02_TSgt_Jordan_Rivera.pdf","name":"02_TSgt_Jordan_Rivera.pdf","path":"EFDP/02_TSgt_Jordan_Rivera.pdf","epbs":{"current":{"EM":{"score":"8","comment":"The 118 priority incidents show sustained technical delivery. The evidence supports 8 for executing the mission."},"LP":{"score":"8","comment":"The eight-person response cell shows leadership scope. The evidence supports 8 for leading people."},"MR":{"score":"7.5","comment":"License and equipment decisions stayed within budget. The evidence supports 7.5 for managing resources."},"IU":{"score":"7.5","comment":"Incident handoff standards improved documentation. The evidence supports 7.5 for improving the unit."},"HLR":{"score":"8","comment":"The current record is strong and consistent. The evidence supports 8 for higher level reviewer."}},"previous1":{"EM":{"score":"8","comment":"The 104 incident reviews met response targets. The evidence supports 8 for executing the mission."},"LP":{"score":"8","comment":"Four analysts had development plans. The evidence supports 8 for leading people."},"MR":{"score":"7.5","comment":"Equipment inventory was accurately tracked. The evidence supports 7.5 for managing resources."},"IU":{"score":"7.5","comment":"Exercise lessons were added to playbooks. The evidence supports 7.5 for improving the unit."},"HLR":{"score":"8","comment":"Technical expertise remained dependable. The evidence supports 8 for higher level reviewer."}},"previous2":{"EM":{"score":"7.5","comment":"Ninety-six events had timely escalation. The evidence supports 7.5 for executing the mission."},"LP":{"score":"7.5","comment":"Shift lead duties supported newer analysts. The evidence supports 7.5 for leading people."},"MR":{"score":"7","comment":"Inventories and audit records were maintained. The evidence supports 7 for managing resources."},"IU":{"score":"7","comment":"Knowledge base work improved continuity. The evidence supports 7 for improving the unit."},"HLR":{"score":"7.5","comment":"The oldest record establishes a steady baseline. The evidence supports 7.5 for higher level reviewer."}}},"awards":{},"decorations":[],"pdfNotes":[{"page":2,"quote":"118 priority incidents","comment":"The output is strong; compare mission scope with the other packages. MSgt Priya Morgan flagged this for discussion."}],"finalScore":"8","updatedAt":"2026-12-07T01:02:01.000Z"},{"id":"EFDP/03_SrA_Morgan_Lee.pdf","name":"03_SrA_Morgan_Lee.pdf","path":"EFDP/03_SrA_Morgan_Lee.pdf","epbs":{"current":{"EM":{"score":"7","comment":"Two delayed reconciliations limit the latest mission rating. The evidence supports 7 for executing the mission."},"LP":{"score":"7","comment":"Planned mentoring sessions were not completed. The evidence supports 7 for leading people."},"MR":{"score":"6.5","comment":"A corrected inventory variance needs context. The evidence supports 6.5 for managing resources."},"IU":{"score":"6.5","comment":"The tracking pilot has not yet demonstrated sustained results. The evidence supports 6.5 for improving the unit."},"HLR":{"score":"7","comment":"The current record identifies consistency goals. The evidence supports 7 for higher level reviewer."}},"previous1":{"EM":{"score":"7.5","comment":"Clinical supply demand was met during a staffing gap. The evidence supports 7.5 for executing the mission."},"LP":{"score":"7.5","comment":"Two junior teammates received transition support. The evidence supports 7.5 for leading people."},"MR":{"score":"7","comment":"The 420K dollar stock account had timely checks. The evidence supports 7 for managing resources."},"IU":{"score":"7","comment":"Reorder guidance was simplified. The evidence supports 7 for improving the unit."},"HLR":{"score":"7.5","comment":"The middle record shows adaptability. The evidence supports 7.5 for higher level reviewer."}},"previous2":{"EM":{"score":"8.5","comment":"Critical stock moved during the regional exercise. The evidence supports 8.5 for executing the mission."},"LP":{"score":"8.5","comment":"Cross-training supported team resilience. The evidence supports 8.5 for leading people."},"MR":{"score":"8","comment":"Seventy-five thousand dollars of excess inventory was recovered. The evidence supports 8 for managing resources."},"IU":{"score":"8","comment":"The shortage dashboard improved review time. The evidence supports 8 for improving the unit."},"HLR":{"score":"8.5","comment":"The oldest record supports strong potential. The evidence supports 8.5 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Achievement Medal","score":"9","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 9."}],"pdfNotes":[{"page":2,"quote":"nominated for Airman of the Year","comment":"A nomination is not a confirmed award win; verify before weighting it. MSgt Priya Morgan flagged this for discussion."},{"page":4,"quote":"recovered 75K dollars of excess inventory","comment":"The older EPB appears stronger than the current one. MSgt Priya Morgan flagged this for discussion."}],"finalScore":"8.5","updatedAt":"2026-12-07T01:02:02.000Z"},{"id":"EFDP/04_SMSgt_Samira_Wells.pdf","name":"04_SMSgt_Samira_Wells.pdf","path":"EFDP/04_SMSgt_Samira_Wells.pdf","epbs":{"current":{"EM":{"score":"9.5","comment":"The 430-person exercise shows broad mission scope. The evidence supports 9.5 for executing the mission."},"LP":{"score":"9.5","comment":"Eighteen flight leads received scenario coaching. The evidence supports 9.5 for leading people."},"MR":{"score":"9","comment":"The 3.2M dollar risk review shows resource stewardship. The evidence supports 9 for managing resources."},"IU":{"score":"9","comment":"The action system closed 82% of issues in one quarter. The evidence supports 9 for improving the unit."},"HLR":{"score":"9.5","comment":"The senior rater recommended advanced assignments. The evidence supports 9.5 for higher level reviewer."}},"previous1":{"EM":{"score":"9","comment":"Eleven events were planned without missed tasking. The evidence supports 9 for executing the mission."},"LP":{"score":"9","comment":"Supervisor development had measurable completion. The evidence supports 9 for leading people."},"MR":{"score":"8.5","comment":"Contract monitoring corrected recurring gaps. The evidence supports 8.5 for managing resources."},"IU":{"score":"8.5","comment":"The risk dashboard aided commander decisions. The evidence supports 8.5 for improving the unit."},"HLR":{"score":"9","comment":"The previous record shows strong judgment. The evidence supports 9 for higher level reviewer."}},"previous2":{"EM":{"score":"8.5","comment":"Section operations stayed stable during transition. The evidence supports 8.5 for executing the mission."},"LP":{"score":"8.5","comment":"New officers and civilian supervisors were mentored. The evidence supports 8.5 for leading people."},"MR":{"score":"8","comment":"Accountable property passed inspection. The evidence supports 8 for managing resources."},"IU":{"score":"8","comment":"Continuity documents and training paths were refreshed. The evidence supports 8 for improving the unit."},"HLR":{"score":"8.5","comment":"The oldest record shows clear leadership potential. The evidence supports 8.5 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Meritorious Service Medal","score":"8.5","note":"Meritorious Service Medal is listed in the package. I considered its relevance and timing before assigning 8.5."},{"name":"Air and Space Commendation Medal","score":"8","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 8."},{"name":"Air and Space Achievement Medal","score":"7.5","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 7.5."}],"pdfNotes":[{"page":2,"quote":"closed 82% of issues","comment":"This is a strong result, though members may differ on its weight. MSgt Priya Morgan flagged this for discussion."},{"page":1,"quote":"Meritorious Service Medal","comment":"Confirm the decoration belongs to the nominee and period under review. MSgt Priya Morgan flagged this for discussion."}],"finalScore":"8","updatedAt":"2026-12-07T01:02:03.000Z"}]},{"format":"efdp-board-desk","version":1,"boardType":"efdp","simulated":true,"exportedAt":"2026-12-07T01:03:30.000Z","grader":"TSgt Riley Brooks","packages":[{"id":"EFDP/01_MSgt_Avery_Bennett.pdf","name":"01_MSgt_Avery_Bennett.pdf","path":"EFDP/01_MSgt_Avery_Bennett.pdf","epbs":{"current":{"EM":{"score":"9.5","comment":"The 43 discrepancy reduction shows mission impact. I weighed this at 9.5 for executing the mission."},"LP":{"score":"9.5","comment":"The 96% qualification result and commander coin show leader reach. I weighed this at 9.5 for leading people."},"MR":{"score":"9","comment":"The budget shift sustained 24-hour response capability. I weighed this at 9 for managing resources."},"IU":{"score":"9.5","comment":"The checklist was adopted outside the home unit. I weighed this at 9.5 for improving the unit."},"HLR":{"score":"9","comment":"The current EPB supports broader responsibility. I weighed this at 9 for higher level reviewer."}},"previous1":{"EM":{"score":"9","comment":"Turnover redesign reduced missed actions by 31%. I weighed this at 9 for executing the mission."},"LP":{"score":"9","comment":"Six team leads received targeted mentoring. I weighed this at 9 for leading people."},"MR":{"score":"8.5","comment":"Readiness assets were tracked without loss. I weighed this at 8.5 for managing resources."},"IU":{"score":"9","comment":"The squadron-wide audit tracker created repeatable value. I weighed this at 9 for improving the unit."},"HLR":{"score":"8.5","comment":"The earlier record shows emerging leadership. I weighed this at 8.5 for higher level reviewer."}},"previous2":{"EM":{"score":"8.5","comment":"Daily airfield checks met requirements. I weighed this at 8.5 for executing the mission."},"LP":{"score":"8.5","comment":"Three junior members received reporting training. I weighed this at 8.5 for leading people."},"MR":{"score":"8","comment":"Supply logs remained accurate. I weighed this at 8 for managing resources."},"IU":{"score":"8.5","comment":"The handoff template was a useful early improvement. I weighed this at 8.5 for improving the unit."},"HLR":{"score":"8","comment":"The oldest record shows a reliable foundation. I weighed this at 8 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Commendation Medal","score":"9.5","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 9.5."},{"name":"Air and Space Achievement Medal","score":"9","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 9."}],"pdfNotes":[{"page":2,"quote":"selected as NCO of the Quarter","comment":"Recognition is supported by the current EPB narrative. TSgt Riley Brooks flagged this for discussion."},{"page":4,"quote":"Suggested a clearer handoff template","comment":"The older record helps show growth over time. TSgt Riley Brooks flagged this for discussion."}],"finalScore":"9","updatedAt":"2026-12-07T01:03:00.000Z"},{"id":"EFDP/02_TSgt_Jordan_Rivera.pdf","name":"02_TSgt_Jordan_Rivera.pdf","path":"EFDP/02_TSgt_Jordan_Rivera.pdf","epbs":{"current":{"EM":{"score":"8.5","comment":"The 118 priority incidents show sustained technical delivery. I weighed this at 8.5 for executing the mission."},"LP":{"score":"8.5","comment":"The eight-person response cell shows leadership scope. I weighed this at 8.5 for leading people."},"MR":{"score":"8","comment":"License and equipment decisions stayed within budget. I weighed this at 8 for managing resources."},"IU":{"score":"8.5","comment":"Incident handoff standards improved documentation. I weighed this at 8.5 for improving the unit."},"HLR":{"score":"8","comment":"The current record is strong and consistent. I weighed this at 8 for higher level reviewer."}},"previous1":{"EM":{"score":"8.5","comment":"The 104 incident reviews met response targets. I weighed this at 8.5 for executing the mission."},"LP":{"score":"8.5","comment":"Four analysts had development plans. I weighed this at 8.5 for leading people."},"MR":{"score":"8","comment":"Equipment inventory was accurately tracked. I weighed this at 8 for managing resources."},"IU":{"score":"8.5","comment":"Exercise lessons were added to playbooks. I weighed this at 8.5 for improving the unit."},"HLR":{"score":"8","comment":"Technical expertise remained dependable. I weighed this at 8 for higher level reviewer."}},"previous2":{"EM":{"score":"8","comment":"Ninety-six events had timely escalation. I weighed this at 8 for executing the mission."},"LP":{"score":"8","comment":"Shift lead duties supported newer analysts. I weighed this at 8 for leading people."},"MR":{"score":"7.5","comment":"Inventories and audit records were maintained. I weighed this at 7.5 for managing resources."},"IU":{"score":"8","comment":"Knowledge base work improved continuity. I weighed this at 8 for improving the unit."},"HLR":{"score":"7.5","comment":"The oldest record establishes a steady baseline. I weighed this at 7.5 for higher level reviewer."}}},"awards":{},"decorations":[],"pdfNotes":[{"page":2,"quote":"118 priority incidents","comment":"The output is strong; compare mission scope with the other packages. TSgt Riley Brooks flagged this for discussion."}],"finalScore":"8","updatedAt":"2026-12-07T01:03:01.000Z"},{"id":"EFDP/03_SrA_Morgan_Lee.pdf","name":"03_SrA_Morgan_Lee.pdf","path":"EFDP/03_SrA_Morgan_Lee.pdf","epbs":{"current":{"EM":{"score":"7.5","comment":"Two delayed reconciliations limit the latest mission rating. I weighed this at 7.5 for executing the mission."},"LP":{"score":"7.5","comment":"Planned mentoring sessions were not completed. I weighed this at 7.5 for leading people."},"MR":{"score":"7","comment":"A corrected inventory variance needs context. I weighed this at 7 for managing resources."},"IU":{"score":"7.5","comment":"The tracking pilot has not yet demonstrated sustained results. I weighed this at 7.5 for improving the unit."},"HLR":{"score":"7","comment":"The current record identifies consistency goals. I weighed this at 7 for higher level reviewer."}},"previous1":{"EM":{"score":"8","comment":"Clinical supply demand was met during a staffing gap. I weighed this at 8 for executing the mission."},"LP":{"score":"8","comment":"Two junior teammates received transition support. I weighed this at 8 for leading people."},"MR":{"score":"7.5","comment":"The 420K dollar stock account had timely checks. I weighed this at 7.5 for managing resources."},"IU":{"score":"8","comment":"Reorder guidance was simplified. I weighed this at 8 for improving the unit."},"HLR":{"score":"7.5","comment":"The middle record shows adaptability. I weighed this at 7.5 for higher level reviewer."}},"previous2":{"EM":{"score":"9","comment":"Critical stock moved during the regional exercise. I weighed this at 9 for executing the mission."},"LP":{"score":"9","comment":"Cross-training supported team resilience. I weighed this at 9 for leading people."},"MR":{"score":"8.5","comment":"Seventy-five thousand dollars of excess inventory was recovered. I weighed this at 8.5 for managing resources."},"IU":{"score":"9","comment":"The shortage dashboard improved review time. I weighed this at 9 for improving the unit."},"HLR":{"score":"8.5","comment":"The oldest record supports strong potential. I weighed this at 8.5 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Achievement Medal","score":"7.5","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 7.5."}],"pdfNotes":[{"page":2,"quote":"nominated for Airman of the Year","comment":"A nomination is not a confirmed award win; verify before weighting it. TSgt Riley Brooks flagged this for discussion."},{"page":4,"quote":"recovered 75K dollars of excess inventory","comment":"The older EPB appears stronger than the current one. TSgt Riley Brooks flagged this for discussion."}],"finalScore":"7","updatedAt":"2026-12-07T01:03:02.000Z"},{"id":"EFDP/04_SMSgt_Samira_Wells.pdf","name":"04_SMSgt_Samira_Wells.pdf","path":"EFDP/04_SMSgt_Samira_Wells.pdf","epbs":{"current":{"EM":{"score":"10","comment":"The 430-person exercise shows broad mission scope. I weighed this at 10 for executing the mission."},"LP":{"score":"10","comment":"Eighteen flight leads received scenario coaching. I weighed this at 10 for leading people."},"MR":{"score":"9.5","comment":"The 3.2M dollar risk review shows resource stewardship. I weighed this at 9.5 for managing resources."},"IU":{"score":"10","comment":"The action system closed 82% of issues in one quarter. I weighed this at 10 for improving the unit."},"HLR":{"score":"9.5","comment":"The senior rater recommended advanced assignments. I weighed this at 9.5 for higher level reviewer."}},"previous1":{"EM":{"score":"9.5","comment":"Eleven events were planned without missed tasking. I weighed this at 9.5 for executing the mission."},"LP":{"score":"9.5","comment":"Supervisor development had measurable completion. I weighed this at 9.5 for leading people."},"MR":{"score":"9","comment":"Contract monitoring corrected recurring gaps. I weighed this at 9 for managing resources."},"IU":{"score":"9.5","comment":"The risk dashboard aided commander decisions. I weighed this at 9.5 for improving the unit."},"HLR":{"score":"9","comment":"The previous record shows strong judgment. I weighed this at 9 for higher level reviewer."}},"previous2":{"EM":{"score":"9","comment":"Section operations stayed stable during transition. I weighed this at 9 for executing the mission."},"LP":{"score":"9","comment":"New officers and civilian supervisors were mentored. I weighed this at 9 for leading people."},"MR":{"score":"8.5","comment":"Accountable property passed inspection. I weighed this at 8.5 for managing resources."},"IU":{"score":"9","comment":"Continuity documents and training paths were refreshed. I weighed this at 9 for improving the unit."},"HLR":{"score":"8.5","comment":"The oldest record shows clear leadership potential. I weighed this at 8.5 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Meritorious Service Medal","score":"10","note":"Meritorious Service Medal is listed in the package. I considered its relevance and timing before assigning 10."},{"name":"Air and Space Commendation Medal","score":"10","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 10."},{"name":"Air and Space Achievement Medal","score":"9.5","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 9.5."}],"pdfNotes":[{"page":2,"quote":"closed 82% of issues","comment":"This is a strong result, though members may differ on its weight. TSgt Riley Brooks flagged this for discussion."},{"page":1,"quote":"Meritorious Service Medal","comment":"Confirm the decoration belongs to the nominee and period under review. TSgt Riley Brooks flagged this for discussion."}],"finalScore":"10","updatedAt":"2026-12-07T01:03:03.000Z"}]},{"format":"efdp-board-desk","version":1,"boardType":"efdp","simulated":true,"exportedAt":"2026-12-07T01:04:30.000Z","grader":"SMSgt Taylor Reed","packages":[{"id":"EFDP/01_MSgt_Avery_Bennett.pdf","name":"01_MSgt_Avery_Bennett.pdf","path":"EFDP/01_MSgt_Avery_Bennett.pdf","epbs":{"current":{"EM":{"score":"10","comment":"The 43 discrepancy reduction shows mission impact. I placed this at 10 for executing the mission."},"LP":{"score":"8.5","comment":"The 96% qualification result and commander coin show leader reach. I placed this at 8.5 for leading people."},"MR":{"score":"9","comment":"The budget shift sustained 24-hour response capability. I placed this at 9 for managing resources."},"IU":{"score":"9","comment":"The checklist was adopted outside the home unit. I placed this at 9 for improving the unit."},"HLR":{"score":"9.5","comment":"The current EPB supports broader responsibility. I placed this at 9.5 for higher level reviewer."}},"previous1":{"EM":{"score":"9.5","comment":"Turnover redesign reduced missed actions by 31%. I placed this at 9.5 for executing the mission."},"LP":{"score":"8","comment":"Six team leads received targeted mentoring. I placed this at 8 for leading people."},"MR":{"score":"8.5","comment":"Readiness assets were tracked without loss. I placed this at 8.5 for managing resources."},"IU":{"score":"8.5","comment":"The squadron-wide audit tracker created repeatable value. I placed this at 8.5 for improving the unit."},"HLR":{"score":"9","comment":"The earlier record shows emerging leadership. I placed this at 9 for higher level reviewer."}},"previous2":{"EM":{"score":"9","comment":"Daily airfield checks met requirements. I placed this at 9 for executing the mission."},"LP":{"score":"7.5","comment":"Three junior members received reporting training. I placed this at 7.5 for leading people."},"MR":{"score":"8","comment":"Supply logs remained accurate. I placed this at 8 for managing resources."},"IU":{"score":"8","comment":"The handoff template was a useful early improvement. I placed this at 8 for improving the unit."},"HLR":{"score":"8.5","comment":"The oldest record shows a reliable foundation. I placed this at 8.5 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Commendation Medal","score":"9.5","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 9.5."},{"name":"Air and Space Achievement Medal","score":"9","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 9."}],"pdfNotes":[{"page":2,"quote":"selected as NCO of the Quarter","comment":"Recognition is supported by the current EPB narrative. SMSgt Taylor Reed flagged this for discussion."},{"page":4,"quote":"Suggested a clearer handoff template","comment":"The older record helps show growth over time. SMSgt Taylor Reed flagged this for discussion."}],"finalScore":"9","updatedAt":"2026-12-07T01:04:00.000Z"},{"id":"EFDP/02_TSgt_Jordan_Rivera.pdf","name":"02_TSgt_Jordan_Rivera.pdf","path":"EFDP/02_TSgt_Jordan_Rivera.pdf","epbs":{"current":{"EM":{"score":"9","comment":"The 118 priority incidents show sustained technical delivery. I placed this at 9 for executing the mission."},"LP":{"score":"7.5","comment":"The eight-person response cell shows leadership scope. I placed this at 7.5 for leading people."},"MR":{"score":"8","comment":"License and equipment decisions stayed within budget. I placed this at 8 for managing resources."},"IU":{"score":"8","comment":"Incident handoff standards improved documentation. I placed this at 8 for improving the unit."},"HLR":{"score":"8.5","comment":"The current record is strong and consistent. I placed this at 8.5 for higher level reviewer."}},"previous1":{"EM":{"score":"9","comment":"The 104 incident reviews met response targets. I placed this at 9 for executing the mission."},"LP":{"score":"7.5","comment":"Four analysts had development plans. I placed this at 7.5 for leading people."},"MR":{"score":"8","comment":"Equipment inventory was accurately tracked. I placed this at 8 for managing resources."},"IU":{"score":"8","comment":"Exercise lessons were added to playbooks. I placed this at 8 for improving the unit."},"HLR":{"score":"8.5","comment":"Technical expertise remained dependable. I placed this at 8.5 for higher level reviewer."}},"previous2":{"EM":{"score":"8.5","comment":"Ninety-six events had timely escalation. I placed this at 8.5 for executing the mission."},"LP":{"score":"7","comment":"Shift lead duties supported newer analysts. I placed this at 7 for leading people."},"MR":{"score":"7.5","comment":"Inventories and audit records were maintained. I placed this at 7.5 for managing resources."},"IU":{"score":"7.5","comment":"Knowledge base work improved continuity. I placed this at 7.5 for improving the unit."},"HLR":{"score":"8","comment":"The oldest record establishes a steady baseline. I placed this at 8 for higher level reviewer."}}},"awards":{},"decorations":[],"pdfNotes":[{"page":2,"quote":"118 priority incidents","comment":"The output is strong; compare mission scope with the other packages. SMSgt Taylor Reed flagged this for discussion."}],"finalScore":"8.5","updatedAt":"2026-12-07T01:04:01.000Z"},{"id":"EFDP/03_SrA_Morgan_Lee.pdf","name":"03_SrA_Morgan_Lee.pdf","path":"EFDP/03_SrA_Morgan_Lee.pdf","epbs":{"current":{"EM":{"score":"8","comment":"Two delayed reconciliations limit the latest mission rating. I placed this at 8 for executing the mission."},"LP":{"score":"6.5","comment":"Planned mentoring sessions were not completed. I placed this at 6.5 for leading people."},"MR":{"score":"7","comment":"A corrected inventory variance needs context. I placed this at 7 for managing resources."},"IU":{"score":"7","comment":"The tracking pilot has not yet demonstrated sustained results. I placed this at 7 for improving the unit."},"HLR":{"score":"7.5","comment":"The current record identifies consistency goals. I placed this at 7.5 for higher level reviewer."}},"previous1":{"EM":{"score":"8.5","comment":"Clinical supply demand was met during a staffing gap. I placed this at 8.5 for executing the mission."},"LP":{"score":"7","comment":"Two junior teammates received transition support. I placed this at 7 for leading people."},"MR":{"score":"7.5","comment":"The 420K dollar stock account had timely checks. I placed this at 7.5 for managing resources."},"IU":{"score":"7.5","comment":"Reorder guidance was simplified. I placed this at 7.5 for improving the unit."},"HLR":{"score":"8","comment":"The middle record shows adaptability. I placed this at 8 for higher level reviewer."}},"previous2":{"EM":{"score":"9.5","comment":"Critical stock moved during the regional exercise. I placed this at 9.5 for executing the mission."},"LP":{"score":"8","comment":"Cross-training supported team resilience. I placed this at 8 for leading people."},"MR":{"score":"8.5","comment":"Seventy-five thousand dollars of excess inventory was recovered. I placed this at 8.5 for managing resources."},"IU":{"score":"8.5","comment":"The shortage dashboard improved review time. I placed this at 8.5 for improving the unit."},"HLR":{"score":"9","comment":"The oldest record supports strong potential. I placed this at 9 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Air and Space Achievement Medal","score":"8","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 8."}],"pdfNotes":[{"page":2,"quote":"nominated for Airman of the Year","comment":"A nomination is not a confirmed award win; verify before weighting it. SMSgt Taylor Reed flagged this for discussion."},{"page":4,"quote":"recovered 75K dollars of excess inventory","comment":"The older EPB appears stronger than the current one. SMSgt Taylor Reed flagged this for discussion."}],"finalScore":"7.5","updatedAt":"2026-12-07T01:04:02.000Z"},{"id":"EFDP/04_SMSgt_Samira_Wells.pdf","name":"04_SMSgt_Samira_Wells.pdf","path":"EFDP/04_SMSgt_Samira_Wells.pdf","epbs":{"current":{"EM":{"score":"10","comment":"The 430-person exercise shows broad mission scope. I placed this at 10 for executing the mission."},"LP":{"score":"9","comment":"Eighteen flight leads received scenario coaching. I placed this at 9 for leading people."},"MR":{"score":"9.5","comment":"The 3.2M dollar risk review shows resource stewardship. I placed this at 9.5 for managing resources."},"IU":{"score":"9.5","comment":"The action system closed 82% of issues in one quarter. I placed this at 9.5 for improving the unit."},"HLR":{"score":"10","comment":"The senior rater recommended advanced assignments. I placed this at 10 for higher level reviewer."}},"previous1":{"EM":{"score":"10","comment":"Eleven events were planned without missed tasking. I placed this at 10 for executing the mission."},"LP":{"score":"8.5","comment":"Supervisor development had measurable completion. I placed this at 8.5 for leading people."},"MR":{"score":"9","comment":"Contract monitoring corrected recurring gaps. I placed this at 9 for managing resources."},"IU":{"score":"9","comment":"The risk dashboard aided commander decisions. I placed this at 9 for improving the unit."},"HLR":{"score":"9.5","comment":"The previous record shows strong judgment. I placed this at 9.5 for higher level reviewer."}},"previous2":{"EM":{"score":"9.5","comment":"Section operations stayed stable during transition. I placed this at 9.5 for executing the mission."},"LP":{"score":"8","comment":"New officers and civilian supervisors were mentored. I placed this at 8 for leading people."},"MR":{"score":"8.5","comment":"Accountable property passed inspection. I placed this at 8.5 for managing resources."},"IU":{"score":"8.5","comment":"Continuity documents and training paths were refreshed. I placed this at 8.5 for improving the unit."},"HLR":{"score":"9","comment":"The oldest record shows clear leadership potential. I placed this at 9 for higher level reviewer."}}},"awards":{},"decorations":[{"name":"Meritorious Service Medal","score":"9.5","note":"Meritorious Service Medal is listed in the package. I considered its relevance and timing before assigning 9.5."},{"name":"Air and Space Commendation Medal","score":"9","note":"Air and Space Commendation Medal is listed in the package. I considered its relevance and timing before assigning 9."},{"name":"Air and Space Achievement Medal","score":"8.5","note":"Air and Space Achievement Medal is listed in the package. I considered its relevance and timing before assigning 8.5."}],"pdfNotes":[{"page":2,"quote":"closed 82% of issues","comment":"This is a strong result, though members may differ on its weight. SMSgt Taylor Reed flagged this for discussion."},{"page":1,"quote":"Meritorious Service Medal","comment":"Confirm the decoration belongs to the nominee and period under review. SMSgt Taylor Reed flagged this for discussion."}],"finalScore":"9","updatedAt":"2026-12-07T01:04:03.000Z"}]}];

;

/* === board-room/app.js === */
/* The president's workspace is deliberately separate from grader storage. */
(() => {
  const M = window.BoardModel;
  const app = document.getElementById('app');
  const input = document.getElementById('imports');
  const DB = 'efdp-board-room';
  const initial = () => ({ config: null, imports: {}, revisions: {}, history: [], locked: null });
  let state = initial(), tab = 'ranking', selected = null, hovered = null, notice = '', regradeWindow = null;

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
  const fmt = n => n == null ? "—" : Number(n).toFixed(2);
  const label = key => ({ current: 'Current EPB', previous1: 'Previous EPB', previous2: 'Two EPBs ago', EM: 'Executing the Mission', LP: 'Leading People', MR: 'Managing Resources', IU: 'Improving the Unit', HLR: 'Higher Level Reviewer' }[key] || key);
  function toast(message) { notice = message; render(); setTimeout(() => { if (notice === message) { notice = ''; const el = document.getElementById('notice'); if (el) el.textContent = ''; } }, 5000); }
  function event(type, data) { state.history.push({ at: now(), type, ...data }); }
  function scoreMap(report) { return Object.fromEntries(report.packages.map(p => [M.keyOf(p), M.valid(p.finalScore) ? Number(p.finalScore) : null])); }
  function invalidateLock() {
    if (!state.locked) return;
    event('Board order reopened', { recommendation: state.locked, commanderDecision: state.commander, reason: 'Board data changed after the order was recorded.' });
    state.locked = null;
    state.commander = null;
    state.commandDraft = null;
  }
  const voters = () => state.config.voters?.length ? state.config.voters : Object.keys(state.imports);
  const rosterFields = (voterList = state.config?.voters || [], candidateList = state.config?.candidates || []) => `<label>Expected voters, one rank and name per line<textarea name="voters" rows="4">${esc(voterList.join('\n'))}</textarea></label><label>MEL-verified candidate PDFs, one filename per line<textarea name="candidates" rows="4">${esc(candidateList.join('\n'))}</textarea></label><p class="hint">Match voter names to grader exports and PDF filenames to the MEL. Both lists are required to record the recommendation.</p>`;
  const lines = (form, key) => [...new Set(String(form.get(key) || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean))];

  function setup() {
    app.innerHTML = `<main class="setup"><div class="setup-mark">✦ EFDP BOARD ROOM</div><h1>Set the board before importing scores.</h1><p>Enter the available allocations first. The ranking table will show both cut lines as soon as results are loaded. Your work stays in this browser.</p><form id="setup-form" class="setup-card"><label>Board title<input name="title" required maxlength="100" value="${esc(state.config?.title || 'EFDP Board')}"></label><div class="setup-grid"><label>Promote Now allocations<input name="pn" type="number" min="0" max="999" required value="${state.config?.pn ?? 1}"></label><label>Must Promote allocations<input name="mp" type="number" min="0" max="999" required value="${state.config?.mp ?? 1}"></label></div>${rosterFields()}<p class="hint">These are planning inputs. The board must still settle open splits and cut-line ties before recording its order.</p><button class="primary" type="submit">Create board room</button></form><a class="back" href="grader.html">← Grader workspace</a></main>`;
  }

  function stats(rows) {
    const splits = rows.filter(r => r.openSplit).length;
    const boundaries = [Number(state.config.pn), Number(state.config.pn) + Number(state.config.mp)];
    const ties = boundaries.filter((c, i) => c > 0 && c < rows.length && boundaries.indexOf(c) === i && rows[c - 1].rankingScore === rows[c].rankingScore).length;
    const overAllocated = Number(state.config.pn) + Number(state.config.mp) > rows.length;
    const missing = rows.reduce((sum, row) => sum + voters().filter(name => !row.entries.some(entry => entry.grader === name)).length, 0);
    const rosterReady = Boolean(state.config.voters?.length && state.config.candidates?.length);
    const complete = rosterReady && rows.length > 0 && !splits && !ties && !overAllocated && !missing;
    return { splits, ties, overAllocated, missing, rosterReady, complete };
  }
  function render() {
    if (!state.config) return setup();
    const rows = M.rows(state), s = stats(rows);
    if (selected && !rows.some(r => r.key === selected)) selected = null;
    app.innerHTML = `<div class="shell"><header class="topbar"><div class="brand"><span class="brand-icon">✦</span><div><small>President's workspace</small><strong>${esc(state.config.title)}</strong></div></div><div class="top-actions"><span class="saved">Saved on this device</span><button data-action="export" class="ghost">Export board record</button><button data-action="briefing" class="primary">Colonel briefing</button></div></header><div class="subbar"><a href="grader.html">← Grader workspace</a><span>EFDP · ${Object.keys(state.imports).length} grader exports · ${rows.length} packages</span><button data-action="settings">Board setup · ${state.config.pn} PN / ${state.config.mp} MP</button></div><main class="main"><section class="headline"><div><span class="eyebrow">BOARD DECISION WORKSPACE</span><h1>See the whole board.</h1><p>Compare final scores, read each grader’s rationale, and record package regrades or split resolutions.</p></div><div class="headline-actions"><button data-action="import" class="primary">Import score files</button><button data-action="demo" class="secondary">Load five-grader demo</button></div></section><div class="metrics"><div class="metric"><span>Packages</span><strong>${rows.length}</strong></div><div class="metric"><span>Open splits</span><strong>${s.splits}</strong></div><div class="metric"><span>Cut-line ties</span><strong>${s.ties}</strong></div><div class="metric"><span>Board order</span><strong class="metric-status">${state.locked ? 'Recorded' : s.complete ? 'Ready to record' : 'Provisional'}</strong></div></div><nav class="tabs" aria-label="Board room views">${[['ranking','Ranking table'],['patterns','Grader patterns'],['history','Score history'],['briefing','Briefing view'],['command','Commander review'],['feedback','Member feedback']].map(([id,name]) => `<button data-tab="${id}" class="${tab === id ? 'active' : ''}" aria-current="${tab === id ? 'page' : 'false'}">${name}</button>`).join('')}</nav>${tab === 'ranking' ? ranking(rows,s) : tab === 'patterns' ? patterns(rows) : tab === 'history' ? history(rows) : tab === 'command' ? commanderReview(rows) : tab === 'feedback' ? feedbackView(rows, s) : briefing(rows,s)}</main><div id="notice" class="notice" role="status">${esc(notice)}</div><div id="hover-preview" class="hover-preview" hidden></div></div>`;
  }

  function ranking(rows, s) {
    if (!rows.length) return `<section class="empty"><div class="empty-icon">▤</div><h2>Bring in the grader exports</h2><p>Import the board members’ JSON score files, or load the fictional five-grader example. Your ${state.config.pn} Promote Now and ${state.config.mp} Must Promote cut lines are already set.</p></section>`;
    const pn = Number(state.config.pn), mp = Number(state.config.mp);
    const names = voters();
    const columns = names.length + 7;
    const head = `<thead><tr><th>Order</th><th>Member / package</th><th>Board average</th>${names.map(name => `<th>${esc(name)}</th>`).join('')}<th>Spread</th><th>Current EPB avg</th><th>Projected placement</th><th>Status</th></tr></thead>`;
    let body = '';
    rows.forEach((r, i) => {
      if (i === pn && pn > 0) body += `<tr class="cut"><td colspan="${columns}"><span>Promote Now cut line</span><em>Top ${pn} allocation${pn === 1 ? '' : 's'}</em></td></tr>`;
      if (i === pn + mp && mp > 0) body += `<tr class="cut mp"><td colspan="${columns}"><span>Must Promote cut line</span><em>Next ${mp} allocation${mp === 1 ? '' : 's'}</em></td></tr>`;
      const status = r.openSplit ? '<span class="tag warn">Split in discussion</span>' : r.cutTie ? '<span class="tag warn">Cut-line tie</span>' : r.entries.some(e => e.revision) ? '<span class="tag good">Revised votes</span>' : '<span class="tag quiet">Aligned</span>';
      body += `<tr class="member-row ${selected === r.key ? 'selected' : ''}" data-member="${esc(r.key)}" tabindex="0" aria-label="Review ${esc(r.name)}"><td class="rank">${r.rank.toString().padStart(2,'0')}</td><td><strong>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</strong><small>${esc(r.name)}</small></td><td><strong>${fmt(r.rankingScore)}</strong><small>${'Grader final-score average'}</small></td>${names.map(name => {
        const vote = r.entries.find(entry => entry.grader === name);
        return vote ? `<td>${vote.score}</td>` : `<td class="missing-vote" aria-label="Missing score from ${esc(name)}">Missing score</td>`;
      }).join('')}<td>${fmt(r.spread)}</td><td>${fmt(r.currentAverage)}</td><td><span class="placement ${r.placement === 'Promote Now' ? 'pn' : r.placement === 'Must Promote' ? 'mp' : ''}">${r.placement}</span></td><td>${status}${r.cutTie && r.openSplit ? '<span class="tag warn">Cut-line tie</span>' : ''}</td></tr>`;
    });
    if (pn >= rows.length) body += `<tr class="cut"><td colspan="${columns}"><span>Promote Now cut line</span><em>Below current list</em></td></tr>`;
    if (pn + mp >= rows.length && mp > 0) body += `<tr class="cut mp"><td colspan="${columns}"><span>Must Promote cut line</span><em>Below current list</em></td></tr>`;
    return `<div class="workgrid"><section class="table-card"><div class="section-head"><div><h2>Ranked packages</h2><p>${s.missing ? `<strong class="missing-vote">${s.missing} missing scores</strong> · ` : ''}${s.rosterReady ? 'Select a member to review all comments.' : 'Confirm the voter and MEL lists in board setup.'}</p></div><span class="table-count">${rows.length} members</span></div><div class="table-scroll"><table>${head}<tbody>${body}</tbody></table></div><div class="table-foot">Projected placement follows the average of current grader votes. Open splits and ties remain visible.</div></section><aside class="detail" id="detail">${selected ? detail(rows.find(r => r.key === selected)) : `<div class="detail-empty"><div>↗</div><h2>Select a member</h2><p>Review every grader’s comments and settle score differences here.</p></div>`}</aside></div>`;
  }

  function graderCard(e) {
    return `<details class="grader-card"><summary><span><strong>${esc(e.grader)}</strong><small>${e.revision ? `Revised from ${e.originalScore} · ${esc(date(e.revision.at))}` : `Exported ${esc(date(e.exportedAt))}`}</small></span><b>${e.score}</b></summary><div class="grader-body">${e.revision ? `<p class="annotation"><b>Reason for revision</b><br>${esc(e.revision.reason)}</p>` : ''}${`<div class="period"><h4>Current EPB</h4>${M.areas.map(area => { const v = e.package.epbs?.current?.[area] || {}; return `<div class="area"><div><b>${area}</b><span>${label(area)}</span><strong>${esc(v.score)}</strong></div>${v.comment ? `<p>${esc(v.comment)}</p>` : ''}</div>`; }).join('')}</div>` + M.periods.slice(1).map(period => `<div class="period"><h4>${label(period)} · narrative</h4><p class="annotation">${esc(M.narrative(e.package, period) || 'No narrative supplied in this earlier export.')}</p></div>`).join('')}${(e.package.decorations || []).length ? `<h4>Decorations</h4>${e.package.decorations.map(d => `<p class="annotation"><b>${esc(d.name || 'Unnamed decoration')}</b><br>${esc(d.note || '')}</p>`).join('')}` : ''}${M.packageNote(e.package) ? `<h4>Package note</h4><p class="annotation package-note-text">${esc(M.packageNote(e.package))}</p>` : ''}</div></details>`;
  }

  function openRegradeWindow(row) {
    if (regradeWindow && !regradeWindow.closed) regradeWindow.close();
    const popup = window.open('', 'teal-line-regrade', 'popup=yes,width=1050,height=760,resizable=yes,scrollbars=yes');
    if (!popup) return toast('Allow pop-ups for this page to open the regrade table.');
    regradeWindow = popup;
    const member = row.name.replace(/\.pdf$/i, '').replace(/^[0-9]+_/, '').replace(/_/g, ' ');
    const voteRows = row.entries.map(entry => `<tr data-vote data-grader="${esc(entry.grader)}" data-current="${entry.score}"><th scope="row">${esc(entry.grader)}${M.packageNote(entry.package) ? `<details class="member-note"><summary>Package note</summary><p>${esc(M.packageNote(entry.package))}</p></details>` : ''}</th><td class="current">${entry.score}</td><td><select aria-label="Revised score for ${esc(entry.grader)}">${M.scoreValues.map(score => `<option value="${score}" ${score === entry.score ? 'selected' : ''}>${score}</option>`).join('')}</select></td><td><textarea aria-label="Reason for ${esc(entry.grader)}" maxlength="2000" rows="2" placeholder="Required if score changes"></textarea></td><td class="split-status" data-split-status>—</td></tr>`).join('');
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Regrade · ${esc(member)}</title><style>
      :root{font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;color:#173b40;background:#f1f7f6}*{box-sizing:border-box}body{margin:0}header{background:#083c42;color:white;padding:22px 30px}header small{color:#a9d4d3;font-weight:800;letter-spacing:.13em}h1{font-size:25px;margin:4px 0}header p{margin:0;color:#c9e6e2;font-size:12px}main{max-width:1050px;margin:auto;padding:24px 30px}p{color:#5b7778}form{background:white;border:1px solid #d5e8e3;border-radius:11px;overflow:hidden;box-shadow:0 7px 22px #0a42400a}.table-wrap{overflow-x:auto}table{width:100%;border-collapse:collapse;min-width:800px;table-layout:fixed}th,td{padding:13px 12px;border-bottom:1px solid #e3eeeb;text-align:left;vertical-align:top}thead th{background:#eaf5f1;color:#577c7a;font-size:11px;text-transform:uppercase;letter-spacing:.06em}tbody th{width:20%;font-size:13px}.member-note{margin-top:6px;font-weight:400}.member-note summary{cursor:pointer;color:#087e83;font-size:11px;font-weight:800}.member-note p{margin:6px 0 0;padding:7px;border-left:2px solid #52aaa3;background:#f0f8f5;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;font-weight:400}td.current{width:10%;font-weight:850;color:#087e83;font-size:17px}td:nth-child(3){width:15%}td:nth-child(4){width:38%}td.split-status{width:17%;font-size:11px;color:#79918e}tr.changed{background:#f0faf5}tr.split{background:#fff2e3}tr.split th{box-shadow:inset 4px 0 #db8a33}tr.split .split-status{color:#96551e;font-weight:800}tr.split.changed{background:#fdf2df}select,textarea{width:100%;border:1px solid #bfd8d5;border-radius:6px;background:white;color:#173b40;padding:8px;font:inherit}textarea{min-height:56px;resize:vertical}tr.changed textarea{border-color:#0d9999}.footer{padding:18px 20px}.impact{margin:0 0 12px;font-size:12px;font-weight:800;color:#087e83}.impact.warn{color:#a45e24}.confirm{display:flex;align-items:start;gap:7px;color:#4b6e6d;font-size:12px}.confirm input{margin-top:2px}.error{min-height:18px;color:#a23f2a;font-size:12px;font-weight:700}.actions{display:flex;gap:10px}.actions button{border:0;border-radius:7px;padding:10px 16px;font:inherit;font-weight:800;cursor:pointer}.save{background:#0d9999;color:white}.save:disabled{opacity:.55}.cancel{background:#e4f2ef;color:#086e74}@media(max-width:650px){header,main{padding:17px}.footer{padding:15px}}
      @media(prefers-color-scheme:dark){:root{color-scheme:dark;background:#112426;color:#e0efed}form,select,textarea{background:#172e31;color:#e0efed;border-color:#405b5d}thead th,.member-note p,tr.changed{background:#213d40;color:#e0efed}tr.split,tr.split.changed{background:#47341e}tr.split .split-status,.impact.warn{color:#ffd295}p,.confirm,.impact,td.current,.member-note summary{color:#a7ceca}th,td{border-color:#405b5d}.error{color:#ffab98}}
    </style></head><body><header><small>EFDP BOARD ROOM · REGRADE & SPLIT REVIEW</small><h1>${esc(member)}</h1><p>${esc(row.name)} · ${row.entries.length} board members</p></header><main><p>Edit final package scores below. Orange rows are graders currently in a split; highlights update as you revise scores. Every changed score needs a reason.</p><form id="bulk-regrade"><div class="table-wrap"><table><thead><tr><th>Board member</th><th>Current</th><th>Revised</th><th>Reason for change</th><th>Split</th></tr></thead><tbody>${voteRows}</tbody></table></div><div class="footer"><p class="impact" id="impact"></p><label class="confirm"><input type="checkbox" id="confirmed" required> The named board members confirmed their revised scores.</label><p class="error" id="error" role="alert"></p><div class="actions"><button class="save" type="submit">Save all changes</button><button class="cancel" type="button" id="cancel">Cancel</button></div></div></form></main></body></html>`);
    popup.document.close();
    popup.focus();
    const form = popup.document.getElementById('bulk-regrade');
    const votes = [...form.querySelectorAll('[data-vote]')];
    const errorBox = popup.document.getElementById('error');
    const snapshot = new Map(row.entries.map(entry => [entry.grader, entry.score]));
    const impact = () => {
      const entries = votes.map(tr => ({ grader: tr.dataset.grader, score: Number(tr.querySelector('select').value) }));
      const changed = votes.filter(tr => Number(tr.querySelector('select').value) !== Number(tr.dataset.current));
      for (const tr of votes) {
        const isChanged = changed.includes(tr);
        tr.classList.toggle('changed', isChanged);
        tr.querySelector('textarea').required = isChanged;
      }
      const pairs = M.splitPairs(entries);
      const conflicts = new Map();
      for (const pair of pairs) {
        for (const [grader, other, gap] of [[pair.a.grader, pair.b.grader, pair.b.score - pair.a.score], [pair.b.grader, pair.a.grader, pair.a.score - pair.b.score]]) {
          if (!conflicts.has(grader)) conflicts.set(grader, []);
          conflicts.get(grader).push(`${other} (${Math.abs(gap)} pt)`);
        }
      }
      for (const tr of votes) {
        const others = conflicts.get(tr.dataset.grader) || [];
        tr.classList.toggle('split', others.length > 0);
        tr.querySelector('[data-split-status]').textContent = others.length ? `↔ ${others.join(', ')}` : '—';
      }
      const message = popup.document.getElementById('impact');
      message.textContent = `${changed.length} score${changed.length === 1 ? '' : 's'} changed · ${pairs.length} split pair${pairs.length === 1 ? '' : 's'} after saving`;
      message.classList.toggle('warn', pairs.length > 0);
      errorBox.textContent = '';
    };
    form.addEventListener('change', impact);
    impact();
    popup.document.getElementById('cancel').addEventListener('click', () => popup.close());
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const live = M.rows(state).find(item => item.key === row.key);
      if (!live || live.entries.length !== snapshot.size || live.entries.some(entry => snapshot.get(entry.grader) !== entry.score)) {
        errorBox.textContent = 'Board scores changed while this window was open. Close and reopen the regrade table.';
        return;
      }
      const changes = votes.map(tr => ({ grader: tr.dataset.grader, score: Number(tr.querySelector('select').value), reason: tr.querySelector('textarea').value.trim() })).filter(change => change.score !== snapshot.get(change.grader));
      if (!changes.length) { errorBox.textContent = 'Change at least one score before saving.'; return; }
      for (const change of changes) {
        const problem = M.checkRegrade(live, change.grader, change.score);
        if (problem || !change.reason) { errorBox.textContent = problem || `${change.grader} needs a reason for the changed score.`; return; }
      }
      const button = form.querySelector('.save');
      button.disabled = true;
      const previousRevisions = state.revisions[row.key] ? { ...state.revisions[row.key] } : null;
      const previousHistoryLength = state.history.length;
      const previousLocked = state.locked;
      try {
        const batch = now();
        state.revisions[row.key] ||= {};
        invalidateLock();
        for (const change of changes) {
          const previous = snapshot.get(change.grader);
          const entry = live.entries.find(item => item.grader === change.grader);
          state.revisions[row.key][change.grader] = { score: change.score, reason: change.reason, at: batch, originalScore: entry.originalScore };
          event('Package regraded', { key: row.key, grader: change.grader, score: change.score, reason: change.reason, before: { [row.key]: previous }, batch });
        }
        await save();
        const newRow = M.rows(state).find(item => item.key === row.key);
        popup.close();
        if (regradeWindow === popup) regradeWindow = null;
        toast(`${changes.length} score${changes.length === 1 ? '' : 's'} updated.${newRow.openSplit ? ` ${newRow.splitPairs.length} split pair${newRow.splitPairs.length === 1 ? '' : 's'} still open.` : live.openSplit ? ' Split resolved.' : ''}`);
      } catch (error) {
        if (previousRevisions) state.revisions[row.key] = previousRevisions;
        else delete state.revisions[row.key];
        state.history.length = previousHistoryLength;
        state.locked = previousLocked;
        button.disabled = false;
        errorBox.textContent = `Could not save regrade: ${error.message}`;
      }
    });
  }

  function detail(r) {
    if (!r) return '';
    const member = r.name.replace(/\.pdf$/i, '').replace(/^[0-9]+_/, '').replace(/_/g, ' ');
    const splitSummary = r.openSplit
      ? `<p class="split-warning">${r.splitPairs.length} split pair${r.splitPairs.length === 1 ? '' : 's'} open · ${fmt(r.spread)} point spread</p><div class="split-pairs">${r.splitPairs.map(pair => `<div><strong>${esc(pair.a.grader)} · ${pair.a.score}</strong><span>↔</span><strong>${esc(pair.b.grader)} · ${pair.b.score}</strong></div>`).join('')}</div>`
      : '<p class="split-clear">No open split on this package.</p>';
    const revisions = r.entries.some(e => e.revision) ? `<section class="revision-history"><h3>Meeting revisions</h3>${r.entries.filter(e => e.revision).map(e => `<div><strong>${esc(e.grader)} · ${e.originalScore} → ${e.score}</strong><p>${esc(e.revision.reason)}</p><button type="button" class="text-button" data-action="undo-revision" data-grader="${esc(e.grader)}">Undo revision</button></div>`).join('')}</section>` : '';
    return `<div class="detail-head"><span class="eyebrow">MEMBER REVIEW</span><h2>${esc(member)}</h2><small>${esc(r.name)}</small></div>
      <div class="detail-metrics"><div><span>Average</span><strong>${fmt(r.average)}</strong></div><div><span>Spread</span><strong>${fmt(r.spread)}</strong></div><div><span>Current EPB avg</span><strong>${fmt(r.currentAverage)}</strong></div></div>
      <div class="trend"><span>Earlier EPBs: ${r.priorCoverage}/${r.entries.length * 2} narratives available</span></div>
      <section class="decision regrade"><h3>Regrade & resolve splits</h3><p>Open one table to review every grader's final score, change votes, and record a reason for each change. Orange rows show splits as you work.</p><button type="button" class="primary" data-action="regrade" ${r.entries.length ? '' : 'disabled'}>Open editable table ↗</button>${splitSummary}</section>
      ${revisions}<section class="grader-list"><h3>All graders’ full reviews</h3><p>Open a grader to review current EPB scores, both earlier narratives, decorations, and package notes.</p>${r.entries.map(graderCard).join('')}</section>`;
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

  function nextBoardStep(rows, s) {
    if (!s.rosterReady) {
      return `<section class="board-next"><div><h2>Confirm the voter and MEL rosters</h2><p>Compare the imported names and filenames with your expected voters and the MEL. Add anyone missing, then save both lists.</p></div><button class="primary" data-action="confirm-rosters">Review rosters</button></section>`;
    }
    if (!s.complete) {
      const issues = [
        !rows.length && 'Import grader scores',
        s.missing && `Collect ${s.missing} missing vote${s.missing === 1 ? '' : 's'}`,
        s.splits && `Resolve ${s.splits} open split${s.splits === 1 ? '' : 's'}`,
        s.ties && `Resolve ${s.ties} cut-line tie${s.ties === 1 ? '' : 's'}`,
        s.overAllocated && 'Correct the allocation counts'
      ].filter(Boolean);
      return `<section class="board-next"><div><h2>Finish the board recommendation</h2><p>${issues.join(' · ')}</p></div><button class="primary" data-tab="${s.overAllocated ? 'briefing' : 'ranking'}" ${s.overAllocated ? 'hidden' : ''}>Open ranking table</button>${s.overAllocated ? '<button class="primary" data-action="settings">Edit allocations</button>' : ''}</section>`;
    }
    if (state.locked) {
      return `<section class="board-next"><div><h2>${state.commander ? 'Final order recorded' : 'Ready for the Commander'}</h2><p>The board recommendation is saved. The Commander can accept it or set a different order.</p></div><button class="primary" data-tab="command">${state.commander ? 'View final order' : 'Open Commander review'}</button></section>`;
    }
    return '<section class="board-next"><div><h2>Ready for Commander review</h2><p>Record this order as the board’s recommendation. The Commander can then accept it or move candidates to different positions.</p></div><button class="primary" data-action="lock">Record recommendation &amp; continue</button></section>';
  }

  function briefing(rows, s) {
    const status = state.locked ? `Recorded ${date(state.locked.at)}` : s.complete ? 'Ready to record' : 'Provisional — open items remain';
    return `<div class="briefing"><div class="briefing-title"><div><span class="eyebrow">COMMAND BRIEFING · EFDP</span><h1>${esc(state.config.title)}</h1><p>${rows.length} packages · ${Object.keys(state.imports).length} graders · ${state.config.pn} Promote Now / ${state.config.mp} Must Promote</p></div><div class="briefing-actions"><button data-action="print" class="secondary">Print briefing</button></div></div>${nextBoardStep(rows, s)}<div class="briefing-status ${s.complete ? 'ready' : ''}"><strong>${esc(status)}</strong><span>${s.splits} open splits · ${s.ties} cut-line ties${s.overAllocated ? ' · allocations exceed package count' : ''}${s.missing ? ` · ${s.missing} missing scores` : ''}${s.rosterReady ? '' : ' · confirm voter and MEL rosters'}</span></div><section class="table-card"><div class="section-head"><h2>Board order and allocation lines</h2></div><div class="table-scroll"><table><thead><tr><th>Order</th><th>Member</th><th>Grader average</th><th>Spread</th><th>Placement</th><th>Status</th></tr></thead><tbody>${rows.map((r,i) => `${i === Number(state.config.pn) ? '<tr class="cut"><td colspan="6">PROMOTE NOW CUT LINE</td></tr>' : ''}${i === Number(state.config.pn) + Number(state.config.mp) ? '<tr class="cut mp"><td colspan="6">MUST PROMOTE CUT LINE</td></tr>' : ''}<tr><td>${r.rank}</td><td><strong>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</strong></td><td>${fmt(r.average)}</td><td>${fmt(r.spread)}</td><td>${r.placement}</td><td>${r.openSplit ? 'Open grader split' : r.cutTie ? 'Cut-line tie' : r.entries.some(e => e.revision) ? 'Grader votes revised' : 'Aligned'}</td></tr>`).join('')}</tbody></table></div></section><div class="briefing-bottom"><section class="table-card"><div class="section-head"><h2>Items requiring attention</h2></div>${rows.filter(r => r.openSplit || r.cutTie).map(r => `<p class="brief-note"><strong>${esc(r.name)}</strong> · ${r.openSplit ? `grader spread ${fmt(r.spread)}` : 'cut-line tie'}</p>`).join('') || '<p class="pad">No open splits or cut-line ties.</p>'}</section><section class="table-card"><div class="section-head"><h2>Grader revisions</h2></div>${rows.flatMap(r => r.entries.filter(e => e.revision).map(e => `<p class="brief-note"><strong>${esc(r.name)} · ${esc(e.grader)}</strong><br>${e.originalScore} → ${e.score} · ${esc(e.revision.reason)}</p>`)).join('') || '<p class="pad">No grader scores revised in this meeting.</p>'}</section></div><p class="brief-footer">Local board working record · Generated ${esc(date(now()))}. A grader revision changes that grader’s final score; no separate board score is assigned.</p></div>`;
  }

  let feedbackMember;
  window.addEventListener('afterprint', () => document.getElementById('feedback-print')?.replaceChildren());
  const memberName = name => name.replace(/\.pdf$/i, '').replace(/^[0-9]+_/, '').replace(/_/g, ' ');

  function distribution(scores, memberScore, metric = 'Board average') {
    if (memberScore == null) return '<p class="feedback-summary">No ratings were recorded for this area.</p>';
    const higher = scores.filter(score => score > memberScore).length;
    const lower = scores.filter(score => score < memberScore).length;
    const comparison = `<p class="feedback-summary">Your average <strong>${fmt(memberScore)}</strong> · Cohort mean <strong>${fmt(M.mean(scores))}</strong><br>Among ${scores.length - 1} other candidates with ratings: ${lower} lower, ${scores.length - higher - lower - 1} tied, ${higher} higher.</p>`;
    const mean = M.mean(scores);
    const deviation = Math.sqrt(M.mean(scores.map(score => (score - mean) ** 2)));
    if (scores.length < 3 || deviation === 0) {
      return `${comparison}<p class="feedback-summary">${scores.length < 3 ? 'At least three candidates are needed to show a fitted curve.' : 'All available averages in this category are equal.'}</p>`;
    }
    const x = score => 24 + (score - 6) / 4 * 312;
    const points = Array.from({ length: 161 }, (_, index) => {
      const score = 6 + index / 40;
      const height = Math.exp(-0.5 * ((score - mean) / deviation) ** 2) * 82;
      return `${x(score)},${106 - height}`;
    }).join(' ');
    return `<svg class="feedback-curve" viewBox="0 0 360 152" role="img" aria-label="Fitted bell curve. Your ${esc(metric.toLowerCase())} is ${fmt(memberScore)} and the cohort average is ${fmt(mean)}.">
      <polygon points="24,106 ${points} 336,106" fill="#d9efeb"/>
      <polyline points="${points}" fill="none" stroke="#087e83" stroke-width="2"/>
      <path d="M24 106 H336" stroke="#527174"/>
      <path d="M${x(memberScore)} 106 V21" stroke="#80501d" stroke-width="2" stroke-dasharray="4 2"/>
      <text x="${Math.max(54, Math.min(306, x(memberScore)))}" y="15" text-anchor="middle" fill="#80501d">You · ${fmt(memberScore)}</text>
      ${[6,7,8,9,10].map(score => `<text x="${x(score)}" y="125" text-anchor="middle">${score}</text>`).join('')}
      <text x="180" y="145" text-anchor="middle">${esc(metric)}</text>
    </svg>${comparison}`;
  }

  function feedbackAreaAverages(rows) {
    return Object.fromEntries(M.areas.map(area => [area, new Map(rows.map(row => {
      const ratings = row.entries.map(entry => entry.package.epbs?.current?.[area]?.score).filter(M.valid).map(Number);
      return [row.key, ratings.length ? M.round(M.mean(ratings)) : null];
    }))]));
  }

  function memberReport(row, scores, areaAverages) {
    const groups = new Map();
    const add = (topic, value) => {
      if (typeof value !== 'string' || !value.trim()) return;
      if (!groups.has(topic)) groups.set(topic, []);
      groups.get(topic).push(value.trim());
    };
    for (const entry of row.entries) {
      const pkg = entry.package;
      for (const period of M.periods.slice(1)) add(label(period), M.narrative(pkg, period));
      for (const decoration of pkg.decorations || []) add('Decorations', decoration.note ? [decoration.name, decoration.note].filter(Boolean).join(' · ') : '');
      add('Overall package', M.packageNote(pkg));
      add('Regrade feedback', entry.revision?.reason);
    }
    const leadership = state.commander?.comments?.[row.key];
    add('Chief feedback', leadership?.Chief);
    add('Commander feedback', leadership?.Commander);
    const finalIndex = state.commander?.order.indexOf(row.key) ?? -1;
    const ownScore = state.locked.order.find(item => item.key === row.key).score;
    const recordedRank = state.locked.order.findIndex(item => item.key === row.key) + 1;
    const ownDecision = state.commander?.scores?.[row.key];
    const allocation = state.commander?.allocations || state.locked.allocations || state.config;
    const finalPlacement = finalIndex < allocation.pn ? 'Promote Now' : finalIndex < allocation.pn + allocation.mp ? 'Must Promote' : 'Promote';
    const identities = [...new Set([...voters(), state.commander?.name].filter(Boolean))]
      .sort((a, b) => b.length - a.length)
      .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const redact = value => identities.length ? value.replace(new RegExp(identities.join('|'), 'gi'), '[name removed]') : value;
    const commentList = comments => comments.length
      ? `<ul>${comments.map(redact).sort((a, b) => a.localeCompare(b)).map(comment => `<li>${esc(comment)}</li>`).join('')}</ul>`
      : '<p>No written feedback for this area.</p>';
    return `<article class="feedback-report">
      <header><p class="eyebrow">${esc(state.config.title)} · Member feedback</p><h2>${esc(memberName(row.name))}</h2><p>Board recommendation recorded ${esc(date(state.locked.at))}</p></header>
      <div class="feedback-columns">
        <section><h3>Where your score landed</h3>
          <dl class="feedback-stats"><div><dt>Board average</dt><dd>${fmt(ownScore)}</dd></div><div><dt>Board order</dt><dd>${recordedRank} of ${scores.length}</dd></div>${finalIndex < 0 ? '' : `<div><dt>Final FD order</dt><dd>${finalIndex + 1} of ${scores.length} · ${finalPlacement}</dd></div>`}${ownDecision?.Chief ? `<div><dt>Chief score</dt><dd>${esc(ownDecision.Chief)}</dd></div>` : ''}${ownDecision?.Commander ? `<div><dt>Commander score</dt><dd>${esc(ownDecision.Commander)}</dd></div>` : ''}</dl>
          ${distribution(scores, ownScore)}
        </section>
        <section><h3>Overall package feedback</h3>
          ${groups.size ? [...groups].map(([topic, comments]) => `<div class="feedback-topic"><h4>${esc(topic)}</h4><ul>${comments.map(redact).sort((a, b) => a.localeCompare(b)).map(comment => `<li>${esc(comment)}</li>`).join('')}</ul></div>`).join('') : '<p>No written feedback was submitted for this package.</p>'}
        </section>
      </div>
      <h3 class="feedback-area-title">Current EPB · ALQs and HLR</h3>
      <p class="feedback-summary">Each curve is fitted to candidate averages for that area. The counts show the actual comparison among candidates with a recorded rating.</p>
      ${M.areas.map(area => {
        const averages = areaAverages[area];
        const cohort = [...averages.values()].filter(score => score != null);
        const comments = row.entries.map(entry => entry.package.epbs?.current?.[area]?.comment)
          .filter(comment => typeof comment === 'string' && comment.trim()).map(comment => comment.trim());
        return `<section class="feedback-area" data-feedback-area="${area}">
          <h4>${area} · ${esc(label(area))}</h4>
          <div class="feedback-columns"><div>${distribution(cohort, averages.get(row.key), 'Area average')}</div>
          <div class="feedback-topic"><h5>Anonymous grader comments</h5>${commentList(comments)}</div></div>
        </section>`;
      }).join('')}</article>`;
  }

  function feedbackView(rows, status) {
    if (!state.locked || !status.complete) return nextBoardStep(rows, status);
    const row = rows.find(item => item.key === feedbackMember) || rows[0];
    const scores = state.locked.order.map(item => item.score);
    return `<section class="feedback-view">
      <div class="feedback-tools"><div><h2>Member feedback</h2><p>Board comments are grouped by topic without grader names. Read comments before sharing. Free text can still identify its author or mention another member.</p></div>
      <label>Candidate<select id="feedback-member">${rows.map(item => `<option value="${esc(item.key)}" ${item.key === row.key ? 'selected' : ''}>${esc(memberName(item.name))}</option>`).join('')}</select></label>
      <button type="button" class="primary" data-action="print">Print this member</button><button type="button" class="secondary" data-action="print-all-feedback">Print all members</button></div>
      <div id="feedback-preview">${memberReport(row, scores, feedbackAreaAverages(rows))}</div><div id="feedback-print"></div></section>`;
  }

  app.addEventListener('change', event => {
    if (event.target.id !== 'feedback-member') return;
    feedbackMember = event.target.value;
    render();
    document.getElementById('feedback-member')?.focus();
  });

  function commanderReview(rows) {
    const readiness = stats(rows);
    if (!state.locked || !readiness.complete) return nextBoardStep(rows, readiness);
    const board = state.locked.order;
    const decision = state.commander;
    const draft = state.commandDraft || { order: board.map(row => row.key), scores: {}, name: '', note: '' };
    const order = decision?.order || draft.order;
    const { pn, mp } = decision?.allocations || (decision ? state.locked.allocations : null) || state.config;
    const placement = index => index < pn ? 'Promote Now' : index < pn + mp ? 'Must Promote' : 'Promote';
    const cutLine = rank => {
      if (pn > 0 && rank === pn) return '<tr class="cut"><td colspan="7">Promote Now cut line</td></tr>';
      if (mp > 0 && rank === pn + mp) return '<tr class="cut mp"><td colspan="7">Must Promote cut line</td></tr>';
      return '';
    };
    const scoreInput = (key, role, value) => decision ? esc(value || '—') : `<select name="${esc(role + ':' + key)}" aria-label="${esc(role + ' score for ' + key)}"><option value="">—</option>${M.scoreValues.map(score => `<option value="${score}" ${String(score) === value ? 'selected' : ''}>${score}</option>`).join('')}</select>`;
    const commentField = (key, name, role) => {
      const comment = (decision || draft).comments?.[key]?.[role] || '';
      if (decision) return comment ? `<p class="command-comment">${esc(comment)}</p>` : '';
      return `<textarea class="command-comment" rows="2" name="${esc(role + '-comment:' + key)}" aria-label="${esc(role + ' comment for ' + name)}" placeholder="Optional comment">${esc(comment)}</textarea>`;
    };
    return `<section class="table-card command-review${decision ? ' final-order' : ''}"><div class="section-head"><div>${decision ? `<p class="eyebrow">${esc(state.config.title)} · Commander decision</p>` : ''}<h2>${decision ? 'Final force distribution' : 'Commander review'}</h2><p>${decision ? `Recorded for ${esc(decision.name)} · ${esc(date(decision.at))} · ${pn} Promote Now / ${mp} Must Promote` : 'Commander: Use your FD rank dropdown to move any candidate to any position. The other candidates shift automatically. Chief and Commander scores stay separate from the board average.'}</p></div></div>
      <form id="command-form"><div class="table-scroll"><table><thead><tr><th>Member</th><th>Board rank</th><th>Board average</th><th>Chief score &amp; comment</th><th>Commander score &amp; comment</th><th>${decision ? 'Final FD rank' : 'Commander FD rank'}</th><th>Placement</th></tr></thead><tbody>${order.map((key, index) => {
        const boardIndex = board.findIndex(row => row.key === key);
        const name = rows.find(row => row.key === key)?.name || key;
        const scores = (decision || draft).scores[key] || {};
        return `<tr><td><strong>${esc(name)}</strong></td><td>${boardIndex + 1}</td><td>${fmt(board[boardIndex].score)}</td><td>${scoreInput(key, 'Chief', scores.Chief)}${commentField(key, name, 'Chief')}</td><td>${scoreInput(key, 'Commander', scores.Commander)}${commentField(key, name, 'Commander')}</td><td>${decision ? index + 1 : `<select data-move="${esc(key)}" aria-label="Commander FD rank for ${esc(name)}">${order.map((_, position) => `<option value="${position}" ${position === index ? 'selected' : ''}>${position + 1}</option>`).join('')}</select>`}</td><td>${placement(index)}</td></tr>${cutLine(index + 1)}`;
      }).join('')}</tbody></table></div>
      <div class="command-controls">${decision ? `${decision.note ? `<p>Previous decision note: ${esc(decision.note)}</p>` : ''}<button type="button" class="secondary" data-action="print">Print final order</button><button type="button" class="secondary" data-action="edit-command">Revise decision</button>` : `<label>Commander name<input name="commander-name" value="${esc(draft.name)}" required></label>${draft.note ? `<p>Previous decision note: ${esc(draft.note)}</p>` : ''}<button type="submit" class="primary">${order.every((key, i) => key === board[i].key) ? 'Accept board order' : 'Record final FD order'}</button>`}</div></form></section>`;
  }

  function captureCommand(form) {
    const fields = new FormData(form);
    const order = [...(state.commandDraft?.order || state.locked.order.map(row => row.key))];
    const scores = Object.fromEntries(order.map(key => [key, {
      Chief: String(fields.get('Chief:' + key) || ''),
      Commander: String(fields.get('Commander:' + key) || ''),
    }]));
    const comments = Object.fromEntries(order.map(key => [key, {
      Chief: String(fields.get('Chief-comment:' + key) || '').trim(),
      Commander: String(fields.get('Commander-comment:' + key) || '').trim(),
    }]));
    return { order, scores, comments, name: String(fields.get('commander-name') || '').trim(), note: state.commandDraft?.note || '' };
  }

  app.addEventListener('change', async e => {
    const form = e.target.closest('#command-form');
    if (!form || !state.locked || state.commander) return;
    const draft = captureCommand(form);
    if (e.target.dataset.move) {
      const key = e.target.dataset.move;
      draft.order.splice(draft.order.indexOf(key), 1);
      draft.order.splice(Number(e.target.value), 0, key);
      state.commandDraft = draft;
      render();
      [...app.querySelectorAll('[data-move]')].find(control => control.dataset.move === key)?.focus();
    } else state.commandDraft = draft;
    await save();
  });

  async function importReports(reports, source = 'file') {
    let changed = 0, errors = [];
    for (const raw of reports) {
      try {
        const report = M.validate(raw);
        const current = state.imports[report.grader];
        if (current && JSON.stringify(current) === JSON.stringify(report)) continue;
        if (state.config.voters?.length && !state.config.voters.includes(report.grader)) throw Error(`${report.grader} is not on the voter roster.`);
        const candidateKeys = new Set((state.config.candidates || []).map(name => M.keyOf({ name })));
        if (candidateKeys.size && report.packages.some(p => !candidateKeys.has(M.keyOf(p)))) throw Error(`${report.grader}: export includes a PDF outside the MEL roster.`);
        const before = current ? scoreMap(current) : {};
        state.imports[report.grader] = report;
        const scores = scoreMap(report);
        for (const key of Object.keys({ ...before, ...scores })) if (current && before[key] !== scores[key] && state.revisions?.[key]?.[report.grader]) {
          const old = state.revisions[key][report.grader];
          delete state.revisions[key][report.grader];
          event('Meeting revision superseded by grader import', { key, grader: report.grader, before: { [key]: old.score }, score: scores[key] ?? null, reason: 'A new grader export replaced the meeting revision.' });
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
    if (e.target.id === 'command-form' && state.locked && !state.commander) {
      e.preventDefault();
      const decision = captureCommand(e.target);
      if (!decision.name) { e.target.elements['commander-name'].focus(); return; }
      state.commander = { ...decision, at: now(), allocations: { pn: state.config.pn, mp: state.config.mp } };
      event('Final FD order recorded', { commanderDecision: state.commander, reason: decision.note || decision.name });
      await save();
      render();
      return;
    }
    if (e.target.id === 'setup-form') {
      e.preventDefault(); const f = new FormData(e.target);
      state.config = { title: String(f.get('title')).trim(), pn: Number(f.get('pn')), mp: Number(f.get('mp')), voters: lines(f, 'voters'), candidates: lines(f, 'candidates') };
      event('Board configured', { reason: `${state.config.pn} Promote Now; ${state.config.mp} Must Promote` });
      await save(); render(); return;
    }
    if (e.target.id === 'settings-form') {
      e.preventDefault(); const f = new FormData(e.target);
      state.config = { title: String(f.get('title')).trim(), pn: Number(f.get('pn')), mp: Number(f.get('mp')), voters: lines(f, 'voters'), candidates: lines(f, 'candidates') };
      invalidateLock(); event('Allocations changed', { reason: `${state.config.pn} Promote Now; ${state.config.mp} Must Promote` });
      await save(); render(); return;
    }
  });

  app.addEventListener('click', async e => {
    const tabButton = e.target.closest('[data-tab]');
    if (tabButton) { tab = tabButton.dataset.tab; render(); app.querySelector(`[data-tab="${tab}"]`)?.focus(); return; }
    const row = e.target.closest('[data-member]');
    if (row) { selected = row.dataset.member; render(); return; }
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    if (action === 'regrade' && selected) {
      const packageRow = M.rows(state).find(item => item.key === selected);
      if (packageRow) openRegradeWindow(packageRow);
      return;
    }
    if (action === 'import') input.click();
    if (action === 'demo') {
      const demo = window.BOARD_DEMO_REPORTS || [];
      if (!Object.keys(state.imports).length && !state.config.voters?.length && !state.config.candidates?.length && demo.length) {
        state.config.voters = demo.map(report => report.grader);
        state.config.candidates = demo[0].packages.map(pkg => pkg.name);
      }
      await importReports(demo, 'bundled fictional demo');
    }
    if (action === 'briefing') { tab = 'briefing'; render(); }
    if (action === 'settings' || action === 'confirm-rosters') {
      const reviewing = action === 'confirm-rosters';
      const importedCandidates = [...new Map(Object.values(state.imports).flatMap(report => report.packages.map(pkg => [M.keyOf(pkg), pkg.name]))).values()];
      const voterList = state.config.voters?.length || !reviewing ? state.config.voters : Object.keys(state.imports);
      const candidateList = state.config.candidates?.length || !reviewing ? state.config.candidates : importedCandidates;

      app.innerHTML = `<main class="setup"><div class="setup-mark">✦ EFDP BOARD ROOM</div><h1>${reviewing ? 'Review the voter and MEL rosters' : 'Board setup'}</h1><form id="settings-form" class="setup-card"><label>Board title<input name="title" required maxlength="100" value="${esc(state.config.title)}"></label><div class="setup-grid"><label>Promote Now allocations<input name="pn" type="number" min="0" max="999" required value="${state.config.pn}"></label><label>Must Promote allocations<input name="mp" type="number" min="0" max="999" required value="${state.config.mp}"></label></div>${rosterFields(voterList, candidateList)}<button class="primary" type="submit">${reviewing ? 'Confirm rosters' : 'Save board setup'}</button></form><button class="text-button" data-action="cancel-settings">← Return to board</button></main>`;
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
      if (!s.complete) return toast('Confirm the voter and MEL rosters and resolve open splits, ties, and missing scores first.');
      state.locked = { at: now(), allocations: { pn: state.config.pn, mp: state.config.mp }, order: rows.map(r => ({ key: r.key, score: r.rankingScore, placement: r.placement })) };
      event('Board order recorded', { reason: `${rows.length} packages; ${state.config.pn} PN; ${state.config.mp} MP` }); await save(); tab = 'command'; render();
    }
    if (action === 'edit-command' && state.commander) {
      state.commandDraft = state.commander;
      event('Commander decision reopened', { commanderDecision: state.commander, reason: state.commander.name });
      state.commander = null;
      await save();
      render();
    }
    if (action === 'print') window.print();
    if (action === 'print-all-feedback') {
      const rows = M.rows(state);
      if (!state.locked || !stats(rows).complete) return;
      const host = document.getElementById('feedback-print');
      const scores = state.locked.order.map(item => item.score);
      const areaAverages = feedbackAreaAverages(rows);
      host.innerHTML = rows.map(row => memberReport(row, scores, areaAverages)).join('');
      window.print();
    }
    if (action === 'export') {
      const blob = new Blob([JSON.stringify({ format: 'efdp-board-room', version: 3, exportedAt: now(), ...state }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = `efdp-board-record-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  });
  app.addEventListener('keydown', e => {
    if (!e.target.matches('[data-member]')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selected = e.target.dataset.member;
      render();
      app.querySelector('[data-action="regrade"]')?.focus();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const rows = [...app.querySelectorAll('[data-member]')];
    const index = rows.indexOf(e.target);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 :
      Math.max(0, Math.min(rows.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
    rows[next].focus();
  });
  app.addEventListener('mouseover', e => {
    const tr = e.target.closest('[data-member]'); if (!tr || hovered === tr.dataset.member) return;
    hovered = tr.dataset.member;
    const r = M.rows(state).find(x => x.key === hovered), preview = document.getElementById('hover-preview');
    if (!r || !preview) return;
    const visible = r.entries;
    preview.innerHTML = `<strong>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</strong><small>Grader final scores and first comments</small>${visible.map(x => `<p><b>${esc(x.grader)} · ${x.score}</b><br>${esc(x.package.epbs?.current?.EM?.comment || 'No current EPB comment')}</p>`).join('')}<em>Click to see the full reviews</em>`;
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

;
