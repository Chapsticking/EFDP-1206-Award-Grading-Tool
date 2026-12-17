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
    if (report?.format === 'teal-line-grader-backup') {
      throw Error('This is a session backup. Use Restore session backup in the grader, then choose Export completed results.');
    }
    if (report?.format === 'efdp-board-room') {
      throw Error('This is an admin board record. Import the JSON downloaded from Export completed results in the grader.');
    }
    if (report?.format !== 'efdp-board-desk') {
      throw Error('This is not a Teal Line score export. Choose the JSON downloaded from Export completed results in the grader.');
    }
    if (report.boardType === 'awards') {
      throw Error('This file contains AF 1206 award scores. This board room handles EFDP scores only. Keep the award export. For an EFDP board, grade and export in EFDP mode.');
    }
    const legacyEfdp = report.boardType == null && Array.isArray(report.packages) &&
      report.packages.length > 0 && report.packages.every(pkg => pkg?.epbs?.current && !Object.keys(pkg.awards || {}).length);
    if (report.boardType !== 'efdp' && !legacyEfdp) throw Error('The file does not specify an EFDP board type.');
    if (typeof report.grader !== 'string' || !report.grader.trim() || Object.hasOwn(Object.prototype, report.grader)) {
      throw Error('The grader name is missing or invalid. Check the rank and name in grader setup, then export again.');
    }
    if (!Array.isArray(report.packages) || !report.packages.length) {
      throw Error('No packages were included. Open the graded session in the grader, then export again.');
    }
    const seen = new Set();
    for (const p of report.packages) {
      const key = keyOf(p);
      if (!key || seen.has(key)) throw Error('A package is missing a unique PDF name.');
      seen.add(key);

    }
    return legacyEfdp ? { ...report, boardType: 'efdp' } : report;
  }

  function roster(state) {
    const reports = Object.values(state.imports || {});
    const voters = [...new Set([...(state.config?.voters || []), ...reports.map(report => report.grader)])];
    const candidates = new Map();
    for (const name of state.config?.candidates || []) candidates.set(keyOf({ name }), name);
    for (const report of reports) for (const pkg of report.packages) {
      const key = keyOf(pkg);
      if (!candidates.has(key)) candidates.set(key, pkg.name || pkg.path.split('/').pop());
    }
    return { voters, candidates };
  }

  function rows(state) {
    const reports = Object.values(state.imports || {});
    const map = new Map([...roster(state).candidates].map(([key, name]) => [key, { key, name, entries: [] }]));
    for (const report of reports) for (const p of report.packages) {
      const key = keyOf(p);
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
      row.placement = placement(i, { pn, mp });
      row.cutTie = [pn, pn + mp].some(c => c > 0 && c < output.length && (i === c - 1 || i === c) && output[c - 1].rankingScore === output[c].rankingScore);
    }
    return output;
  }

  function placement(index, { pn, mp }) {
    return index < pn ? 'Promote Now' : index < pn + mp ? 'Must Promote' : 'Promote';
  }

  function boardMoveComment(move) {
    if (typeof move?.comment === 'string') return move.comment.trim();
    // Earlier backups stored the reason and talking points separately.
    const legacy = [move?.reason, move?.talkingPoints];
    return legacy.every(value => typeof value === 'string' && value.trim())
      ? legacy.map(value => value.trim()).join('\n\n') : '';
  }

  // Replay deliberation moves against the score order, preserving the original rows.
  function recommendation(rows, moves) {
    if (!Array.isArray(moves)) return null;
    const order = [...rows];
    for (const move of moves) {
      if (!move || typeof move.key !== 'string' || !Number.isInteger(move.from) || !Number.isInteger(move.to) ||
          move.from === move.to || move.to < 1 || move.to > order.length ||
          order[move.from - 1]?.key !== move.key ||
          !boardMoveComment(move)) {
        return null;
      }
      const [row] = order.splice(move.from - 1, 1);
      order.splice(move.to - 1, 0, row);
    }
    return order;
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

  const api = { areas, periods, scoreValues, keyOf, round, mean, valid, narrative, packageNote, validate, roster, rows, placement, recommendation, boardMoveComment, graderPatterns, splitPairs, checkRegrade };
  root.BoardModel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
