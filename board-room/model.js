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
  function checkRevision(row, grader, nextScore) {
    const basicError = checkRegrade(row, grader, nextScore);
    if (basicError) return basicError;
    const before = splitPairs(row.entries);
    if (!before.some(p => p.a.grader === grader || p.b.grader === grader)) return 'Only a grader involved in the split can revise a score here.';
    const after = splitPairs(row.entries.map(e => ({ ...e, score: e.grader === grader ? Number(nextScore) : e.score })));
    const oldPairs = new Set(before.map(p => p.key));
    if (after.some(p => !oldPairs.has(p.key))) return 'This score would create a new split between graders.';
    const oldGaps = new Map(before.map(p => [p.key, Math.abs(p.a.score - p.b.score)]));
    if (after.some(p => Math.abs(p.a.score - p.b.score) > oldGaps.get(p.key))) return 'This score would widen an existing split.';
    if (after.length >= before.length) return 'This score must reduce the number of conflicting grader pairs.';
    return '';
  }

  function validate(report) {
    if (report?.format !== 'efdp-board-desk' || report?.boardType !== 'efdp' || !String(report.grader || '').trim() || !Array.isArray(report.packages) || !report.packages.length) throw Error('Choose a complete EFDP grader export.');
    const seen = new Set();
    for (const p of report.packages) {
      const key = keyOf(p);
      if (!key || seen.has(key)) throw Error('A package is missing a unique PDF name.');
      seen.add(key);
      if (!valid(p.finalScore)) throw Error(`${p.name}: final score is missing or invalid.`);
      for (const area of areas) if (!valid(p.epbs?.current?.[area]?.score)) throw Error(`${p.name}: current ${area} is missing or invalid.`);
      if (Number(report.version || 1) >= 2) {
        for (const period of periods.slice(1)) if (!p.epbs?.[period]?.narrative?.trim()) throw Error(`${p.name}: ${period} narrative is missing.`);
      } else {
        for (const period of periods.slice(1)) for (const area of areas) if (!valid(p.epbs?.[period]?.[area]?.score)) throw Error(`${p.name}: ${period} ${area} is missing or invalid.`);
      }
      for (const d of p.decorations || []) if (!valid(d.score)) throw Error(`${p.name}: a decoration score is missing or invalid.`);
    }
    return report;
  }

  function rows(state) {
    const reports = Object.values(state.imports || {});
    const map = new Map();
    for (const report of reports) for (const p of report.packages) {
      const key = keyOf(p);
      if (!map.has(key)) map.set(key, { key, name: p.name, entries: [] });
      const revision = state.revisions?.[key]?.[report.grader];
      map.get(key).entries.push({ grader: report.grader, package: p, originalScore: Number(p.finalScore), score: revision ? Number(revision.score) : Number(p.finalScore), revision, exportedAt: report.exportedAt });
    }
    const output = [...map.values()].map(row => {
      const scores = row.entries.map(e => e.score);
      const average = round(mean(scores));
      const spread = round(Math.max(...scores) - Math.min(...scores));
      const pairs = splitPairs(row.entries);
      const currentAverage = round(mean(row.entries.flatMap(e => areas.map(a => Number(e.package.epbs.current[a].score)))));
      const priorCoverage = row.entries.reduce((count, e) => count + periods.slice(1).filter(period => narrative(e.package, period)).length, 0);
      return { ...row, average, spread, splitPairs: pairs, splitGraders: [...new Set(pairs.flatMap(p => [p.a.grader, p.b.grader]))], rankingScore: average, currentAverage, priorCoverage, openSplit: pairs.length > 0 };
    });
    output.sort((a, b) => b.rankingScore - a.rankingScore || a.name.localeCompare(b.name));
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

  const api = { areas, periods, scoreValues, keyOf, round, mean, valid, narrative, validate, rows, graderPatterns, splitPairs, checkRegrade, checkRevision };
  root.BoardModel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
