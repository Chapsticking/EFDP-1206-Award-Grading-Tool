
/* === award-template.js === */
/* Shared by the grader and awards board so exports carry the exact scorecard. */
window.AwardTemplate = (() => {
  const legacy = { name: 'Standard AF 1206', cycle: 'Local awards', noteRequired: true, groups: [
    { name: 'Duty performance', keys: ['performance'] },
    { name: 'Leadership', keys: ['leadership'] },
    { name: 'Results and impact', keys: ['impact'] },
    { name: 'Whole person', keys: ['wholePerson'] },
  ] };
  const quarterly = { name: 'Quarterly AF 1206', cycle: 'Practice quarter', noteRequired: true, groups: [
    { name: 'Work performance', keys: ['g1s1', 'g1s2', 'g1s3', 'g1s4'] },
  ] };
  const entries = template => template.groups.flatMap(group => group.keys.map((key, index) => [
    key, group.keys.length === 1 ? group.name : `${group.name} · Statement ${index + 1}`, !!group.commentRequired,
  ]));
  function validate(value) {
    const name = value?.name?.trim(), cycle = value?.cycle?.trim();
    if (!name || !cycle || !Array.isArray(value.groups) || !value.groups.length) throw Error('Enter a template name, award cycle, and at least one statement group.');
    const groups = value.groups.map(group => {
      const name = group.name?.trim();
      if (!name || !Array.isArray(group.keys) || !group.keys.length || group.keys.some(key => typeof key !== 'string' || !/^[a-z][a-z0-9]{0,23}$/i.test(key))) {
        throw Error('Each group needs a name and valid statement identifiers.');
      }
      return { name, keys: group.keys, commentRequired: Boolean(group.commentRequired) };
    });
    const keys = groups.flatMap(group => group.keys);
    if (keys.length > 100 || new Set(keys).size !== keys.length || keys.some(key => Object.hasOwn(Object.prototype, key))) throw Error('Use up to 100 distinct statements per award.');
    return { name, cycle, noteRequired: Boolean(value.noteRequired), groups };
  }
  return { legacy, quarterly, entries, validate };
})();

;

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

  const api = { areas, periods, scoreValues, keyOf, round, mean, valid, narrative, packageNote, validate, roster, rows, graderPatterns, splitPairs, checkRegrade };
  root.BoardModel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);

;

/* === board-room/demo.js === */
/* Fictional practice exports using the current scorecard. */
window.BOARD_DEMO_REPORTS = [
  {
    "format": "efdp-board-desk",
    "version": 2,
    "boardType": "efdp",
    "simulated": true,
    "exportedAt": "2026-12-07T18:00:00.000Z",
    "grader": "SMSgt Morgan Ellis",
    "packages": [
      {
        "id": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "path": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "name": "01_MSgt_Avery_Bennett.pdf",
        "finalScore": 8.0,
        "epbs": {
          "current": {
            "EM": {
              "score": 8.5,
              "comment": "The flight reduced repeat maintenance calls by tracking the most common faults. Clarify the baseline so readers can verify the impact."
            },
            "LP": {
              "score": 8.5,
              "comment": "Two new leads took over shift briefings after coached practice. Show how the result held up after you handed it off."
            },
            "MR": {
              "score": 8,
              "comment": "A shared inventory log reduced duplicate requests. Include who benefited and how you measured the result."
            },
            "IU": {
              "score": 9,
              "comment": "The handoff checklist was adopted across two shifts. Describe your own role and the scope of the work."
            },
            "HLR": {
              "score": 9.0,
              "comment": "The reviewer cites sustained performance across the reporting period. Add one example that connects the work to unit readiness."
            }
          },
          "previous1": {
            "narrative": "Expanded from shop execution to coordinating work across shifts. Clarify the baseline so readers can verify the impact."
          },
          "previous2": {
            "narrative": "Established a record of reliable production and began coaching peers. Show how the result held up after you handed it off."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong package overall. Connect the handoff improvements to readiness."
      },
      {
        "id": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "path": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "name": "02_TSgt_Jordan_Rivera.pdf",
        "finalScore": 7.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 7.5,
              "comment": "Training recovery restored three overdue qualifications. Clarify the baseline so readers can verify the impact."
            },
            "LP": {
              "score": 7.5,
              "comment": "Peer coaching is clear, but the record gives little detail on trainee outcomes. Show how the result held up after you handed it off."
            },
            "MR": {
              "score": 9,
              "comment": "The scheduling change cut overtime during a short staffing period. Include who benefited and how you measured the result."
            },
            "IU": {
              "score": 7.5,
              "comment": "The check-in process improved, but adoption outside the shop is unclear. Describe your own role and the scope of the work."
            },
            "HLR": {
              "score": 8.5,
              "comment": "The endorsement supports increased responsibility with more evidence of scope. Add one example that connects the work to unit readiness."
            }
          },
          "previous1": {
            "narrative": "Showed progress in scheduling and training recovery. Clarify the baseline so readers can verify the impact."
          },
          "previous2": {
            "narrative": "Performed well in assigned duties and showed early initiative in training. Show how the result held up after you handed it off."
          }
        },
        "decorations": [],
        "packageNote": "Most persuasive when the impact is quantified. Build out the leadership story."
      },
      {
        "id": "EFDP/03_SrA_Morgan_Lee.pdf",
        "path": "EFDP/03_SrA_Morgan_Lee.pdf",
        "name": "03_SrA_Morgan_Lee.pdf",
        "finalScore": 6.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 6.5,
              "comment": "Completed recurring inspections on time. Show what changed because of the work. Clarify the baseline so readers can verify the impact."
            },
            "LP": {
              "score": 7,
              "comment": "Led a small team. Identify who developed and what they can do independently now. Show how the result held up after you handed it off."
            },
            "MR": {
              "score": 7.5,
              "comment": "Tracked supplies accurately. Add the size of the account or savings. Include who benefited and how you measured the result."
            },
            "IU": {
              "score": 7,
              "comment": "Suggested a checklist. Document adoption and results. Describe your own role and the scope of the work."
            },
            "HLR": {
              "score": 7.5,
              "comment": "The reviewer describes reliable performance. Add a specific example of readiness. Add one example that connects the work to unit readiness."
            }
          },
          "previous1": {
            "narrative": "Built reliability in daily duties and began taking on team tasks. Clarify the baseline so readers can verify the impact."
          },
          "previous2": {
            "narrative": "Built a solid technical foundation and met the shop standard. Show how the result held up after you handed it off."
          }
        },
        "decorations": [],
        "packageNote": "Reliable performance. The next package needs clearer evidence of initiative and results."
      },
      {
        "id": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "path": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "name": "04_SMSgt_Samira_Wells.pdf",
        "finalScore": 9.0,
        "epbs": {
          "current": {
            "EM": {
              "score": 9.0,
              "comment": "A cross-shop repair campaign returned multiple assets to service. Clarify the baseline so readers can verify the impact."
            },
            "LP": {
              "score": 9.5,
              "comment": "Developed supervisors who now lead training independently. Show how the result held up after you handed it off."
            },
            "MR": {
              "score": 8.5,
              "comment": "Balanced on-hand spares across three teams to keep work moving. Include who benefited and how you measured the result."
            },
            "IU": {
              "score": 9.5,
              "comment": "Built a recurring review that caught errors before release. Describe your own role and the scope of the work."
            },
            "HLR": {
              "score": 10.0,
              "comment": "The endorsement connects repeated results to readiness for broader responsibility. Add one example that connects the work to unit readiness."
            }
          },
          "previous1": {
            "narrative": "Sustained results while taking on work beyond the immediate shop. Clarify the baseline so readers can verify the impact."
          },
          "previous2": {
            "narrative": "Demonstrated consistent technical results before expanding into leadership. Show how the result held up after you handed it off."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong record of leading across shops. Show how the changes held up over time."
      }
    ]
  },
  {
    "format": "efdp-board-desk",
    "version": 2,
    "boardType": "efdp",
    "simulated": true,
    "exportedAt": "2026-12-07T18:00:00.000Z",
    "grader": "MSgt Casey Monroe",
    "packages": [
      {
        "id": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "path": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "name": "01_MSgt_Avery_Bennett.pdf",
        "finalScore": 8.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 9,
              "comment": "The flight reduced repeat maintenance calls by tracking the most common faults. Show how the result held up after you handed it off."
            },
            "LP": {
              "score": 8.5,
              "comment": "Two new leads took over shift briefings after coached practice. Include who benefited and how you measured the result."
            },
            "MR": {
              "score": 8,
              "comment": "A shared inventory log reduced duplicate requests. Describe your own role and the scope of the work."
            },
            "IU": {
              "score": 9.5,
              "comment": "The handoff checklist was adopted across two shifts. Add one example that connects the work to unit readiness."
            },
            "HLR": {
              "score": 8.0,
              "comment": "The reviewer cites sustained performance across the reporting period. Clarify the baseline so readers can verify the impact."
            }
          },
          "previous1": {
            "narrative": "Expanded from shop execution to coordinating work across shifts. Show how the result held up after you handed it off."
          },
          "previous2": {
            "narrative": "Established a record of reliable production and began coaching peers. Include who benefited and how you measured the result."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong package overall. Connect the handoff improvements to readiness."
      },
      {
        "id": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "path": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "name": "02_TSgt_Jordan_Rivera.pdf",
        "finalScore": 8,
        "epbs": {
          "current": {
            "EM": {
              "score": 8,
              "comment": "Training recovery restored three overdue qualifications. Show how the result held up after you handed it off."
            },
            "LP": {
              "score": 7.5,
              "comment": "Peer coaching is clear, but the record gives little detail on trainee outcomes. Include who benefited and how you measured the result."
            },
            "MR": {
              "score": 9,
              "comment": "The scheduling change cut overtime during a short staffing period. Describe your own role and the scope of the work."
            },
            "IU": {
              "score": 8.0,
              "comment": "The check-in process improved, but adoption outside the shop is unclear. Add one example that connects the work to unit readiness."
            },
            "HLR": {
              "score": 7.5,
              "comment": "The endorsement supports increased responsibility with more evidence of scope. Clarify the baseline so readers can verify the impact."
            }
          },
          "previous1": {
            "narrative": "Showed progress in scheduling and training recovery. Show how the result held up after you handed it off."
          },
          "previous2": {
            "narrative": "Performed well in assigned duties and showed early initiative in training. Include who benefited and how you measured the result."
          }
        },
        "decorations": [],
        "packageNote": "Most persuasive when the impact is quantified. Build out the leadership story."
      },
      {
        "id": "EFDP/03_SrA_Morgan_Lee.pdf",
        "path": "EFDP/03_SrA_Morgan_Lee.pdf",
        "name": "03_SrA_Morgan_Lee.pdf",
        "finalScore": 7,
        "epbs": {
          "current": {
            "EM": {
              "score": 7,
              "comment": "Completed recurring inspections on time. Show what changed because of the work. Show how the result held up after you handed it off."
            },
            "LP": {
              "score": 7,
              "comment": "Led a small team. Identify who developed and what they can do independently now. Include who benefited and how you measured the result."
            },
            "MR": {
              "score": 7.5,
              "comment": "Tracked supplies accurately. Add the size of the account or savings. Describe your own role and the scope of the work."
            },
            "IU": {
              "score": 7.5,
              "comment": "Suggested a checklist. Document adoption and results. Add one example that connects the work to unit readiness."
            },
            "HLR": {
              "score": 6.5,
              "comment": "The reviewer describes reliable performance. Add a specific example of readiness. Clarify the baseline so readers can verify the impact."
            }
          },
          "previous1": {
            "narrative": "Built reliability in daily duties and began taking on team tasks. Show how the result held up after you handed it off."
          },
          "previous2": {
            "narrative": "Built a solid technical foundation and met the shop standard. Include who benefited and how you measured the result."
          }
        },
        "decorations": [],
        "packageNote": "Reliable performance. The next package needs clearer evidence of initiative and results."
      },
      {
        "id": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "path": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "name": "04_SMSgt_Samira_Wells.pdf",
        "finalScore": 9.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 9.5,
              "comment": "A cross-shop repair campaign returned multiple assets to service. Show how the result held up after you handed it off."
            },
            "LP": {
              "score": 9.5,
              "comment": "Developed supervisors who now lead training independently. Include who benefited and how you measured the result."
            },
            "MR": {
              "score": 8.5,
              "comment": "Balanced on-hand spares across three teams to keep work moving. Describe your own role and the scope of the work."
            },
            "IU": {
              "score": 10.0,
              "comment": "Built a recurring review that caught errors before release. Add one example that connects the work to unit readiness."
            },
            "HLR": {
              "score": 9.0,
              "comment": "The endorsement connects repeated results to readiness for broader responsibility. Clarify the baseline so readers can verify the impact."
            }
          },
          "previous1": {
            "narrative": "Sustained results while taking on work beyond the immediate shop. Show how the result held up after you handed it off."
          },
          "previous2": {
            "narrative": "Demonstrated consistent technical results before expanding into leadership. Include who benefited and how you measured the result."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong record of leading across shops. Show how the changes held up over time."
      }
    ]
  },
  {
    "format": "efdp-board-desk",
    "version": 2,
    "boardType": "efdp",
    "simulated": true,
    "exportedAt": "2026-12-07T18:00:00.000Z",
    "grader": "MSgt Taylor Vaughn",
    "packages": [
      {
        "id": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "path": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "name": "01_MSgt_Avery_Bennett.pdf",
        "finalScore": 8.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 9,
              "comment": "The flight reduced repeat maintenance calls by tracking the most common faults. Include who benefited and how you measured the result."
            },
            "LP": {
              "score": 8.5,
              "comment": "Two new leads took over shift briefings after coached practice. Describe your own role and the scope of the work."
            },
            "MR": {
              "score": 8.5,
              "comment": "A shared inventory log reduced duplicate requests. Add one example that connects the work to unit readiness."
            },
            "IU": {
              "score": 8.5,
              "comment": "The handoff checklist was adopted across two shifts. Clarify the baseline so readers can verify the impact."
            },
            "HLR": {
              "score": 8.5,
              "comment": "The reviewer cites sustained performance across the reporting period. Show how the result held up after you handed it off."
            }
          },
          "previous1": {
            "narrative": "Expanded from shop execution to coordinating work across shifts. Include who benefited and how you measured the result."
          },
          "previous2": {
            "narrative": "Established a record of reliable production and began coaching peers. Describe your own role and the scope of the work."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong package overall. Connect the handoff improvements to readiness."
      },
      {
        "id": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "path": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "name": "02_TSgt_Jordan_Rivera.pdf",
        "finalScore": 8,
        "epbs": {
          "current": {
            "EM": {
              "score": 8,
              "comment": "Training recovery restored three overdue qualifications. Include who benefited and how you measured the result."
            },
            "LP": {
              "score": 7.5,
              "comment": "Peer coaching is clear, but the record gives little detail on trainee outcomes. Describe your own role and the scope of the work."
            },
            "MR": {
              "score": 9.5,
              "comment": "The scheduling change cut overtime during a short staffing period. Add one example that connects the work to unit readiness."
            },
            "IU": {
              "score": 7.0,
              "comment": "The check-in process improved, but adoption outside the shop is unclear. Clarify the baseline so readers can verify the impact."
            },
            "HLR": {
              "score": 8,
              "comment": "The endorsement supports increased responsibility with more evidence of scope. Show how the result held up after you handed it off."
            }
          },
          "previous1": {
            "narrative": "Showed progress in scheduling and training recovery. Include who benefited and how you measured the result."
          },
          "previous2": {
            "narrative": "Performed well in assigned duties and showed early initiative in training. Describe your own role and the scope of the work."
          }
        },
        "decorations": [],
        "packageNote": "Most persuasive when the impact is quantified. Build out the leadership story."
      },
      {
        "id": "EFDP/03_SrA_Morgan_Lee.pdf",
        "path": "EFDP/03_SrA_Morgan_Lee.pdf",
        "name": "03_SrA_Morgan_Lee.pdf",
        "finalScore": 7,
        "epbs": {
          "current": {
            "EM": {
              "score": 7,
              "comment": "Completed recurring inspections on time. Show what changed because of the work. Include who benefited and how you measured the result."
            },
            "LP": {
              "score": 7,
              "comment": "Led a small team. Identify who developed and what they can do independently now. Describe your own role and the scope of the work."
            },
            "MR": {
              "score": 8.0,
              "comment": "Tracked supplies accurately. Add the size of the account or savings. Add one example that connects the work to unit readiness."
            },
            "IU": {
              "score": 6.5,
              "comment": "Suggested a checklist. Document adoption and results. Clarify the baseline so readers can verify the impact."
            },
            "HLR": {
              "score": 7,
              "comment": "The reviewer describes reliable performance. Add a specific example of readiness. Show how the result held up after you handed it off."
            }
          },
          "previous1": {
            "narrative": "Built reliability in daily duties and began taking on team tasks. Include who benefited and how you measured the result."
          },
          "previous2": {
            "narrative": "Built a solid technical foundation and met the shop standard. Describe your own role and the scope of the work."
          }
        },
        "decorations": [],
        "packageNote": "Reliable performance. The next package needs clearer evidence of initiative and results."
      },
      {
        "id": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "path": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "name": "04_SMSgt_Samira_Wells.pdf",
        "finalScore": 9.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 9.5,
              "comment": "A cross-shop repair campaign returned multiple assets to service. Include who benefited and how you measured the result."
            },
            "LP": {
              "score": 9.5,
              "comment": "Developed supervisors who now lead training independently. Describe your own role and the scope of the work."
            },
            "MR": {
              "score": 9.0,
              "comment": "Balanced on-hand spares across three teams to keep work moving. Add one example that connects the work to unit readiness."
            },
            "IU": {
              "score": 9.0,
              "comment": "Built a recurring review that caught errors before release. Clarify the baseline so readers can verify the impact."
            },
            "HLR": {
              "score": 9.5,
              "comment": "The endorsement connects repeated results to readiness for broader responsibility. Show how the result held up after you handed it off."
            }
          },
          "previous1": {
            "narrative": "Sustained results while taking on work beyond the immediate shop. Include who benefited and how you measured the result."
          },
          "previous2": {
            "narrative": "Demonstrated consistent technical results before expanding into leadership. Describe your own role and the scope of the work."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong record of leading across shops. Show how the changes held up over time."
      }
    ]
  },
  {
    "format": "efdp-board-desk",
    "version": 2,
    "boardType": "efdp",
    "simulated": true,
    "exportedAt": "2026-12-07T18:00:00.000Z",
    "grader": "MSgt Devon Riley",
    "packages": [
      {
        "id": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "path": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "name": "01_MSgt_Avery_Bennett.pdf",
        "finalScore": 8.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 9,
              "comment": "The flight reduced repeat maintenance calls by tracking the most common faults. Describe your own role and the scope of the work."
            },
            "LP": {
              "score": 9.0,
              "comment": "Two new leads took over shift briefings after coached practice. Add one example that connects the work to unit readiness."
            },
            "MR": {
              "score": 7.5,
              "comment": "A shared inventory log reduced duplicate requests. Clarify the baseline so readers can verify the impact."
            },
            "IU": {
              "score": 9,
              "comment": "The handoff checklist was adopted across two shifts. Show how the result held up after you handed it off."
            },
            "HLR": {
              "score": 8.5,
              "comment": "The reviewer cites sustained performance across the reporting period. Include who benefited and how you measured the result."
            }
          },
          "previous1": {
            "narrative": "Expanded from shop execution to coordinating work across shifts. Describe your own role and the scope of the work."
          },
          "previous2": {
            "narrative": "Established a record of reliable production and began coaching peers. Add one example that connects the work to unit readiness."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong package overall. Connect the handoff improvements to readiness."
      },
      {
        "id": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "path": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "name": "02_TSgt_Jordan_Rivera.pdf",
        "finalScore": 8,
        "epbs": {
          "current": {
            "EM": {
              "score": 8,
              "comment": "Training recovery restored three overdue qualifications. Describe your own role and the scope of the work."
            },
            "LP": {
              "score": 8.0,
              "comment": "Peer coaching is clear, but the record gives little detail on trainee outcomes. Add one example that connects the work to unit readiness."
            },
            "MR": {
              "score": 8.5,
              "comment": "The scheduling change cut overtime during a short staffing period. Clarify the baseline so readers can verify the impact."
            },
            "IU": {
              "score": 7.5,
              "comment": "The check-in process improved, but adoption outside the shop is unclear. Show how the result held up after you handed it off."
            },
            "HLR": {
              "score": 8,
              "comment": "The endorsement supports increased responsibility with more evidence of scope. Include who benefited and how you measured the result."
            }
          },
          "previous1": {
            "narrative": "Showed progress in scheduling and training recovery. Describe your own role and the scope of the work."
          },
          "previous2": {
            "narrative": "Performed well in assigned duties and showed early initiative in training. Add one example that connects the work to unit readiness."
          }
        },
        "decorations": [],
        "packageNote": "Most persuasive when the impact is quantified. Build out the leadership story."
      },
      {
        "id": "EFDP/03_SrA_Morgan_Lee.pdf",
        "path": "EFDP/03_SrA_Morgan_Lee.pdf",
        "name": "03_SrA_Morgan_Lee.pdf",
        "finalScore": 7,
        "epbs": {
          "current": {
            "EM": {
              "score": 7,
              "comment": "Completed recurring inspections on time. Show what changed because of the work. Describe your own role and the scope of the work."
            },
            "LP": {
              "score": 7.5,
              "comment": "Led a small team. Identify who developed and what they can do independently now. Add one example that connects the work to unit readiness."
            },
            "MR": {
              "score": 7.0,
              "comment": "Tracked supplies accurately. Add the size of the account or savings. Clarify the baseline so readers can verify the impact."
            },
            "IU": {
              "score": 7,
              "comment": "Suggested a checklist. Document adoption and results. Show how the result held up after you handed it off."
            },
            "HLR": {
              "score": 7,
              "comment": "The reviewer describes reliable performance. Add a specific example of readiness. Include who benefited and how you measured the result."
            }
          },
          "previous1": {
            "narrative": "Built reliability in daily duties and began taking on team tasks. Describe your own role and the scope of the work."
          },
          "previous2": {
            "narrative": "Built a solid technical foundation and met the shop standard. Add one example that connects the work to unit readiness."
          }
        },
        "decorations": [],
        "packageNote": "Reliable performance. The next package needs clearer evidence of initiative and results."
      },
      {
        "id": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "path": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "name": "04_SMSgt_Samira_Wells.pdf",
        "finalScore": 9.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 9.5,
              "comment": "A cross-shop repair campaign returned multiple assets to service. Describe your own role and the scope of the work."
            },
            "LP": {
              "score": 10.0,
              "comment": "Developed supervisors who now lead training independently. Add one example that connects the work to unit readiness."
            },
            "MR": {
              "score": 8.0,
              "comment": "Balanced on-hand spares across three teams to keep work moving. Clarify the baseline so readers can verify the impact."
            },
            "IU": {
              "score": 9.5,
              "comment": "Built a recurring review that caught errors before release. Show how the result held up after you handed it off."
            },
            "HLR": {
              "score": 9.5,
              "comment": "The endorsement connects repeated results to readiness for broader responsibility. Include who benefited and how you measured the result."
            }
          },
          "previous1": {
            "narrative": "Sustained results while taking on work beyond the immediate shop. Describe your own role and the scope of the work."
          },
          "previous2": {
            "narrative": "Demonstrated consistent technical results before expanding into leadership. Add one example that connects the work to unit readiness."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong record of leading across shops. Show how the changes held up over time."
      }
    ]
  },
  {
    "format": "efdp-board-desk",
    "version": 2,
    "boardType": "efdp",
    "simulated": true,
    "exportedAt": "2026-12-07T18:00:00.000Z",
    "grader": "TSgt Jordan Lane",
    "packages": [
      {
        "id": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "path": "EFDP/01_MSgt_Avery_Bennett.pdf",
        "name": "01_MSgt_Avery_Bennett.pdf",
        "finalScore": 9.0,
        "epbs": {
          "current": {
            "EM": {
              "score": 9.5,
              "comment": "The flight reduced repeat maintenance calls by tracking the most common faults. Add one example that connects the work to unit readiness."
            },
            "LP": {
              "score": 8.0,
              "comment": "Two new leads took over shift briefings after coached practice. Clarify the baseline so readers can verify the impact."
            },
            "MR": {
              "score": 8,
              "comment": "A shared inventory log reduced duplicate requests. Show how the result held up after you handed it off."
            },
            "IU": {
              "score": 9,
              "comment": "The handoff checklist was adopted across two shifts. Include who benefited and how you measured the result."
            },
            "HLR": {
              "score": 8.5,
              "comment": "The reviewer cites sustained performance across the reporting period. Describe your own role and the scope of the work."
            }
          },
          "previous1": {
            "narrative": "Expanded from shop execution to coordinating work across shifts. Add one example that connects the work to unit readiness."
          },
          "previous2": {
            "narrative": "Established a record of reliable production and began coaching peers. Clarify the baseline so readers can verify the impact."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong package overall. Connect the handoff improvements to readiness."
      },
      {
        "id": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "path": "EFDP/02_TSgt_Jordan_Rivera.pdf",
        "name": "02_TSgt_Jordan_Rivera.pdf",
        "finalScore": 8.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 8.5,
              "comment": "Training recovery restored three overdue qualifications. Add one example that connects the work to unit readiness."
            },
            "LP": {
              "score": 7.0,
              "comment": "Peer coaching is clear, but the record gives little detail on trainee outcomes. Clarify the baseline so readers can verify the impact."
            },
            "MR": {
              "score": 9,
              "comment": "The scheduling change cut overtime during a short staffing period. Show how the result held up after you handed it off."
            },
            "IU": {
              "score": 7.5,
              "comment": "The check-in process improved, but adoption outside the shop is unclear. Include who benefited and how you measured the result."
            },
            "HLR": {
              "score": 8,
              "comment": "The endorsement supports increased responsibility with more evidence of scope. Describe your own role and the scope of the work."
            }
          },
          "previous1": {
            "narrative": "Showed progress in scheduling and training recovery. Add one example that connects the work to unit readiness."
          },
          "previous2": {
            "narrative": "Performed well in assigned duties and showed early initiative in training. Clarify the baseline so readers can verify the impact."
          }
        },
        "decorations": [],
        "packageNote": "Most persuasive when the impact is quantified. Build out the leadership story."
      },
      {
        "id": "EFDP/03_SrA_Morgan_Lee.pdf",
        "path": "EFDP/03_SrA_Morgan_Lee.pdf",
        "name": "03_SrA_Morgan_Lee.pdf",
        "finalScore": 7.5,
        "epbs": {
          "current": {
            "EM": {
              "score": 7.5,
              "comment": "Completed recurring inspections on time. Show what changed because of the work. Add one example that connects the work to unit readiness."
            },
            "LP": {
              "score": 6.5,
              "comment": "Led a small team. Identify who developed and what they can do independently now. Clarify the baseline so readers can verify the impact."
            },
            "MR": {
              "score": 7.5,
              "comment": "Tracked supplies accurately. Add the size of the account or savings. Show how the result held up after you handed it off."
            },
            "IU": {
              "score": 7,
              "comment": "Suggested a checklist. Document adoption and results. Include who benefited and how you measured the result."
            },
            "HLR": {
              "score": 7,
              "comment": "The reviewer describes reliable performance. Add a specific example of readiness. Describe your own role and the scope of the work."
            }
          },
          "previous1": {
            "narrative": "Built reliability in daily duties and began taking on team tasks. Add one example that connects the work to unit readiness."
          },
          "previous2": {
            "narrative": "Built a solid technical foundation and met the shop standard. Clarify the baseline so readers can verify the impact."
          }
        },
        "decorations": [],
        "packageNote": "Reliable performance. The next package needs clearer evidence of initiative and results."
      },
      {
        "id": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "path": "EFDP/04_SMSgt_Samira_Wells.pdf",
        "name": "04_SMSgt_Samira_Wells.pdf",
        "finalScore": 10.0,
        "epbs": {
          "current": {
            "EM": {
              "score": 10.0,
              "comment": "A cross-shop repair campaign returned multiple assets to service. Add one example that connects the work to unit readiness."
            },
            "LP": {
              "score": 9.0,
              "comment": "Developed supervisors who now lead training independently. Clarify the baseline so readers can verify the impact."
            },
            "MR": {
              "score": 8.5,
              "comment": "Balanced on-hand spares across three teams to keep work moving. Show how the result held up after you handed it off."
            },
            "IU": {
              "score": 9.5,
              "comment": "Built a recurring review that caught errors before release. Include who benefited and how you measured the result."
            },
            "HLR": {
              "score": 9.5,
              "comment": "The endorsement connects repeated results to readiness for broader responsibility. Describe your own role and the scope of the work."
            }
          },
          "previous1": {
            "narrative": "Sustained results while taking on work beyond the immediate shop. Add one example that connects the work to unit readiness."
          },
          "previous2": {
            "narrative": "Demonstrated consistent technical results before expanding into leadership. Clarify the baseline so readers can verify the impact."
          }
        },
        "decorations": [
          {
            "name": "Air and Space Achievement Medal",
            "note": "The citation supports the sustained impact described in the package."
          }
        ],
        "packageNote": "Strong record of leading across shops. Show how the changes held up over time."
      }
    ]
  }
];
window.BOARD_DEMO_FEEDBACK = {
  "01_msgt_avery_bennett.pdf": {
    "Chief": "Strong cross-shift coordination. Show who took ownership after the process was established.",
    "Commander": "The record connects shop work to mission outcomes. Quantify the sustained gains."
  },
  "02_tsgt_jordan_rivera.pdf": {
    "Chief": "Resource planning stands out. Document how you developed the next team lead.",
    "Commander": "Continue taking on training problems across shops and show the outcome for each team."
  },
  "03_sra_morgan_lee.pdf": {
    "Chief": "Technically reliable. Take ownership of one recurring problem and document the change.",
    "Commander": "Show measurable impact beyond completing assigned tasks. A clear baseline and result would help."
  },
  "04_smsgt_samira_wells.pdf": {
    "Chief": "Strong example of growing supervisors. Document how many now lead independently.",
    "Commander": "The cross-shop impact stands out. Keep showing how improvements hold up after turnover."
  }
};

window.AWARD_DEMO_REPORTS = (() => {
  const awardTemplate = { ...window.AwardTemplate.quarterly, cycle: 'Fictional quarterly board · All nominees' };
  const nominees = ['01_TSgt_Kai_Brooks_AF1206.pdf', '02_Capt_Elena_Quinn_AF1206.pdf', '03_SrA_Noah_Park_AF1206.pdf'];
  const scorecards = [
    ['MSgt Fictional Avery', [9, 9, 7], [8.5, 9, 8, 8.5]],
    ['TSgt Fictional Blake', [9, 9, 9], [9, 8.5, 8.5, 9]],
    ['SSgt Fictional Casey', [9, 9, 8], [8, 8.5, 9, 8]],
  ];
  const notes = ['State the baseline so the reader can see what changed.', 'Clarify which result you personally led.', 'Explain how the result helped the next shift.', 'Name the measure you used to verify the improvement.'];
  return scorecards.map(([grader, finals, ratings], graderIndex) => ({
    format: 'efdp-board-desk', version: 2, boardType: 'awards', grader, awardTemplate, exportedAt: '2026-12-09T12:00:00Z',
    packages: nominees.map((name, nomineeIndex) => ({
      name, path: name, finalScore: finals[nomineeIndex], awards: Object.fromEntries(awardTemplate.groups[0].keys.map((key, index) => [key, {
        score: ratings[(index + nomineeIndex) % ratings.length],
        comment: notes[(index + graderIndex + nomineeIndex) % notes.length],
      }])),
      packageNote: ['Lead with the strongest result and quantify the impact.', 'Describe what changed and the size of the team that benefited.', 'Show how the work was sustained after the initial rollout.'][graderIndex],
    })),
  }));
})();

;

/* === board-room/awards.js === */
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

;

/* === board-room/app.js === */
/* The president's workspace is deliberately separate from grader storage. */
(() => {
  const M = window.BoardModel;
  const app = document.getElementById('app');
  const input = document.getElementById('imports');
  const archiveInput = document.getElementById('board-archive');
  const archiveButton = '<button type="button" class="secondary" data-action="open-archive" title="Open a JSON file from Export board record in a read-only view. Your active board stays in place.">Open board archive</button>';
  let activeBoard, pendingFirstImport;
  let candidateSearch = '', attentionOnly = false, commandSearch = '';
  const practice = new URLSearchParams(location.search).get('demo') === 'feedback';
  const DB = practice ? 'efdp-board-room-practice' : 'efdp-board-room';
  const initial = () => ({ config: null, imports: {}, revisions: {}, history: [], locked: null });
  let state = initial(), tab = 'ranking', selected = null, notice = '', regradeWindow = null, importErrors = [];

  const preferences = document.getElementById('board-preferences');
  const appearance = document.getElementById('board-appearance');
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const appearanceKey = 'teal-line-board-appearance';
  try { appearance.value = localStorage.getItem(appearanceKey) || 'system'; } catch { /* Settings still work in this tab. */ }
  if (!appearance.value) appearance.value = 'system';

  function applyAppearance() {
    const theme = appearance.value === 'system' ? (systemTheme.matches ? 'dark' : 'light') : appearance.value;
    document.documentElement.dataset.theme = theme;
    if (regradeWindow && !regradeWindow.closed) regradeWindow.document.documentElement.dataset.theme = theme;
  }

  appearance.addEventListener('change', () => {
    applyAppearance();
    try { localStorage.setItem(appearanceKey, appearance.value); } catch { /* Settings still work in this tab. */ }
  });
  systemTheme.addEventListener('change', applyAppearance);
  const boardSetupPreference = document.getElementById('board-setup-preference');
  document.addEventListener('click', event => {
    const opener = event.target.closest('[data-open-board-preferences]');
    if (!opener) return;
    const canEditBoard = state.config && !activeBoard && app.querySelector('.shell')?.contains(opener);
    boardSetupPreference.hidden = !canEditBoard;
    if (canEditBoard) {
      document.getElementById('board-setup-allocation-summary').textContent =
        `${state.config.pn} Promote Now · ${state.config.mp} Must Promote`;
    }
    preferences.showModal();
  });
  document.getElementById('open-board-setup').addEventListener('click', () => {
    if (boardSetupPreference.hidden || activeBoard || !state.config) return;
    preferences.close();
    showBoardSetup();
  });
  applyAppearance();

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
    if (activeBoard) return;
    const snapshot = structuredClone(state);
    try {
      const database = await db();
      await new Promise((resolve, reject) => {
        const tx = database.transaction('state', 'readwrite');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        tx.objectStore('state').put(snapshot, 'board');
      });
    } catch {
      // A board can still be edited and exported in this tab if browser storage is blocked.
    }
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
  const voters = () => M.roster(state).voters;
  function rosterFields() {
    if (!Object.keys(state.imports).length && !state.config?.voters?.length && !state.config?.candidates?.length) {
      return '<p class="hint">Voter names and PDF filenames will appear here after you import score files.</p>';
    }
    const { voters, candidates } = M.roster(state);
    return `<label>Board voters<textarea name="voters" rows="4">${esc(voters.join('\n'))}</textarea></label>
      <label>Candidate PDFs<textarea name="candidates" rows="4">${esc([...candidates.values()].join('\n'))}</textarea></label>
      <p class="hint">Names and filenames are filled from the exports. Compare them with the expected voters and MEL. Add anyone whose export or PDF is missing before confirming.</p>`;
  }
  const lines = (form, key) => [...new Set(String(form.get(key) || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean))];

  const boardGuides = {
    setup: 'Set the Promote Now and Must Promote allocations. Import the grader exports to fill the voter and candidate lists. Review those lists against the expected voters and the MEL before recording the recommendation.',
    ranking: 'Import one JSON export per voter. Use Needs attention to find missing votes, splits, and cut-line ties. Open a candidate to review their votes, feedback, and regrade options.',
    patterns: 'Compare each grader with peers on the same packages. Consistent differences can prompt a discussion. Review the supporting comments before drawing conclusions.',
    history: 'Open a candidate timeline to see imported scores, meeting changes, and their reasons. Export the board record if you need a local copy.',
    briefing: 'Follow the next action at the top. Confirm the rosters, collect every vote, and settle splits and cut-line ties. Record the board recommendation before the Commander reviews it.',
    command: 'Enter optional Chief and Commander scores and one shared leadership comment for each candidate. Only board votes count toward the board average. Use Commander FD rank to reorder candidates. Set a promotion recommendation for any candidate and stay within the configured Promote Now and Must Promote allocations.',
    feedback: 'Select a candidate and read each area’s comments beside its score curve. Review the text for identifying details. Print one member or all members and choose Save as PDF in the print dialog.',
  };
  const boardGuide = section => `<details class="section-guide"><summary>How to use this section</summary><p>${boardGuides[section]}</p></details>`;
  const practiceLink = '<a class="secondary practice-link" title="Open a fictional board in a separate tab to explore the workflow and feedback reports." href="?demo=feedback" target="_blank" rel="noopener">Preview fictional feedback ↗</a>';

  function setup() {
    app.innerHTML = `<main class="setup"><div class="setup-mark">✦ TEAL LINE</div><h1>Board room</h1><p>Import EFDP or awards scorecards to start a board. Open a saved record to review or resume an EFDP board.</p>
      <div class="board-entry-actions"><button type="button" class="primary" data-action="import">Import scorecards</button>${archiveButton}</div>
      <details class="board-entry-practice"><summary>Practice with fictional data</summary><div class="board-entry-actions"><a class="secondary practice-link" href="?demo=feedback" target="_blank" rel="noopener" title="Opens in a new tab">Try fictional EFDP board</a><button type="button" class="secondary" data-action="awards-demo">Try fictional awards board</button></div></details>
      ${pendingFirstImport ? `${boardGuide('setup')}<form id="setup-form" class="setup-card"><h2>Set up your EFDP board</h2><p class="hint">EFDP scorecards detected. Enter the allocations to finish importing them.</p><label>Board title<input name="title" required maxlength="100" value="${esc(state.config?.title || 'EFDP Board')}"></label><div class="setup-grid"><label>Promote Now allocations<input name="pn" type="number" min="0" max="999" required value="${state.config?.pn ?? 1}"></label><label>Must Promote allocations<input name="mp" type="number" min="0" max="999" required value="${state.config?.mp ?? 1}"></label></div>${rosterFields()}<p class="hint">These are planning inputs. The board must still settle open splits and cut-line ties before recording its order.</p><button class="primary" type="submit">Create board room</button></form>` : ''}<div class="board-entry-footer"><a class="back" href="grader.html">← Grader workspace</a><button type="button" class="secondary" data-open-board-preferences>Settings</button></div><div id="notice" class="notice" role="status">${esc(notice)}</div></main>`;
  }

  function showBoardSetup(reviewing = false) {
    app.innerHTML = `<main class="setup"><div class="setup-mark">✦ EFDP BOARD ROOM</div><h1 tabindex="-1">${reviewing ? 'Review the voter and MEL rosters' : 'Board setup'}</h1><form id="settings-form" class="setup-card"><label>Board title<input name="title" required maxlength="100" value="${esc(state.config.title)}"></label><div class="setup-grid"><label>Promote Now allocations<input name="pn" type="number" min="0" max="999" required value="${state.config.pn}"></label><label>Must Promote allocations<input name="mp" type="number" min="0" max="999" required value="${state.config.mp}"></label></div>${rosterFields()}<button class="primary" type="submit">${reviewing ? 'Confirm rosters' : 'Save board setup'}</button></form><button class="text-button" data-action="cancel-settings">← Return to board</button></main>`;
    app.querySelector('h1').focus();
  }

  function stats(rows) {
    const splits = rows.filter(r => r.openSplit).length;
    const boundaries = [Number(state.config.pn), Number(state.config.pn) + Number(state.config.mp)];
    const ties = boundaries.filter((c, i) => c > 0 && c < rows.length && boundaries.indexOf(c) === i && rows[c - 1].rankingScore === rows[c].rankingScore).length;
    const overAllocated = Number(state.config.pn) + Number(state.config.mp) > rows.length;
    const missing = rows.reduce((sum, row) => sum + voters().filter(name => !row.entries.some(entry => entry.grader === name)).length, 0);
    const confirmedVoters = new Set(state.config.voters || []);
    const confirmedCandidates = new Set((state.config.candidates || []).map(name => M.keyOf({ name })));
    const rosterReady = confirmedVoters.size > 0 && confirmedCandidates.size > 0 &&
      voters().every(name => confirmedVoters.has(name)) && rows.every(row => confirmedCandidates.has(row.key));
    const complete = rosterReady && rows.length > 0 && !splits && !ties && !overAllocated && !missing;
    return { splits, ties, overAllocated, missing, rosterReady, complete };
  }
  const analyticsTabs = [['patterns', 'Grader patterns'], ['history', 'Score history'], ['feedback', 'Member feedback']];

  function workflow(status) {
    if (activeBoard) {
      const links = [['ranking', 'Ranked packages'], ['briefing', 'Board recommendation'], ['command', 'Commander decision'], ...analyticsTabs];
      return `<nav class="tabs workflow-tabs archive-tabs" aria-label="Board archive views">${links.map(([id, title]) => `<button type="button" data-tab="${id}" class="${id === tab ? 'active' : ''}" aria-current="${id === tab ? 'page' : 'false'}">${title}</button>`).join('')}</nav>`;
    }
    const issues = [
      !Object.keys(state.imports).length && 'Import grader score files',
      !status.rosterReady && 'Confirm the voter and candidate rosters',
      status.missing && `Collect ${status.missing} missing scores`,
      status.splits && `Resolve ${status.splits} score splits`,
      status.ties && `Resolve ${status.ties} cut-line ties`,
      status.overAllocated && 'Correct the allocation counts',
    ].filter(Boolean);
    const recommendation = state.locked && status.complete;
    const steps = [
      { id: 'ranking', name: '1. Review scores', state: status.complete ? 'done' : 'todo',
        help: issues.length ? issues.join('. ') + '.' : 'All scores are ready. Review the board recommendation.' },
      { id: 'briefing', name: '2. Board recommendation', state: recommendation ? 'done' : status.complete ? 'todo' : 'locked',
        help: recommendation ? 'The board recommendation is recorded.' : status.complete ? 'Review the proposed order and record the recommendation.' : 'Finish reviewing scores before recording the recommendation.' },
      { id: 'command', name: '3. Commander decision', state: recommendation ? (state.commander ? 'done' : 'todo') : 'locked',
        help: recommendation ? (state.commander ? 'The final Commander order is recorded.' : 'Enter leadership feedback and record the Commander’s final order.') : 'Record the board recommendation before entering a Commander decision.' },
    ];
    const analytics = analyticsTabs.some(([id]) => id === tab);
    const symbols = { done: '✓', todo: '!', locked: '›' };
    const statusNames = { done: 'Complete', todo: 'Action needed', locked: 'Waiting' };
    const badge = step => `<span class="workflow-badge ${step.state}" aria-hidden="true">${symbols[step.state]}</span>`;
    const active = steps.find(step => step.id === tab);
    const button = step => `<button type="button" data-tab="${step.id}" class="${tab === step.id ? 'active' : ''}" aria-current="${tab === step.id ? 'step' : 'false'}" title="${esc(step.help)}">${badge(step)}<span>${step.name}<small>${statusNames[step.state]}</small></span></button>`;
    return `<nav class="tabs workflow-tabs" aria-label="Board workflow">${steps.map(button).join('')}<button type="button" data-tab="patterns" class="analytics-tab ${analytics ? 'active' : ''}" aria-current="${analytics ? 'true' : 'false'}">Analytics</button></nav>
      ${analytics ? `<nav class="tabs analytics-tabs" aria-label="Analytics">${analyticsTabs.map(([id, name]) => `<button type="button" data-tab="${id}" class="${tab === id ? 'active' : ''}" aria-current="${tab === id ? 'page' : 'false'}">${name}</button>`).join('')}</nav>` : ''}
      ${active ? `<section class="workflow-step"><span class="workflow-status" tabindex="0" title="${esc(active.help)}">${badge(active)} <strong>${statusNames[active.state]}</strong></span><p>${esc(active.help)}</p>${tab === 'ranking' ? rankingNext(status) : ''}</section>` : ''}`;
  }

  function rankingNext(status) {
    if (!Object.keys(state.imports).length) return '<button class="primary" data-action="import" title="Load individual grader score exports into the active EFDP board.">Import score files</button>';
    if (!status.rosterReady) return '<button class="primary" data-action="confirm-rosters">Review rosters</button>';
    if (status.overAllocated) return '<button class="primary" data-action="settings">Edit allocations</button>';
    if (status.complete) return '<button class="primary" data-tab="briefing">Review recommendation →</button>';
    return '<button type="button" class="secondary" data-action="show-ranking-issues">Show candidates needing attention</button>';
  }

  function render() {
    if (!state.config) return setup();
    const rows = M.rows(state), s = stats(rows);
    if (selected && !rows.some(r => r.key === selected)) selected = null;
    app.innerHTML = `<div class="shell"><header class="topbar"><div class="brand"><span class="brand-icon">✦</span><div><small>${activeBoard ? 'Board archive · Read only' : practice ? 'Fictional practice board' : 'President’s workspace'}</small><strong>${esc(state.config.title)}</strong></div></div><div class="top-actions">${activeBoard ? `<button data-action="close-archive" class="ghost" title="Close this read-only archive and return to your current board.">Return to active board</button>${state.version === 3 ? '<button data-action="resume-archive" class="primary">Resume board from backup</button>' : ''}` : '<span class="saved">Export a backup before closing</span><button data-action="export" class="ghost" title="Download an editable board backup. Use Open board archive and Resume board from backup after a browser reset.">Export board record</button><button data-action="briefing" class="primary" title="Open the printable board recommendation with the ranked order, allocation cut lines, and score revisions.">Colonel briefing</button>'}<button type="button" class="ghost" data-open-board-preferences>Settings</button></div></header><div class="subbar"><a href="grader.html">← Grader workspace</a><span>EFDP · ${Object.keys(state.imports).length} grader exports</span>${activeBoard ? `<span>Exported ${esc(date(state.exportedAt))} · ${esc(activeBoard.filename)}</span>` : ''}</div><main class="main"><section class="board-toolbar" aria-label="Board status and actions"><dl class="board-status">
      <div><dt>Packages</dt><dd>${rows.length}</dd></div><div><dt>Open splits</dt><dd class="${s.splits ? 'status-attention' : ''}">${s.splits}</dd></div><div><dt>Cut-line ties</dt><dd class="${s.ties ? 'status-attention' : ''}">${s.ties}</dd></div><div><dt>Board order</dt><dd>${state.locked ? 'Recorded' : s.complete ? 'Ready to record' : 'Provisional'}</dd></div>
      </dl><div class="board-toolbar-actions">${activeBoard ? '' : '<button data-action="import" class="primary" title="Load individual grader score exports into the active EFDP board.">Import score files</button>'}${archiveButton}${practice || activeBoard ? '' : practiceLink}${activeBoard ? '' : '<button class="secondary" data-action="awards-board">Awards board</button>'}</div></section>${importErrors.length ? `<section class="board-next import-errors" role="alert"><div><h2>Some files could not be imported</h2><ul>${importErrors.map(error => `<li>${esc(error)}</li>`).join('')}</ul></div><button class="secondary" data-action="dismiss-import-errors">Dismiss</button></section>` : ''}${workflow(s)}${activeBoard ? '' : boardGuide(tab)}${tab === 'ranking' ? ranking(rows,s) : tab === 'patterns' ? patterns(rows) : tab === 'history' ? history(rows) : tab === 'command' ? commanderReview(rows) : tab === 'feedback' ? feedbackView(rows, s) : briefing(rows,s)}</main><div id="notice" class="notice" role="status">${esc(notice)}</div><dialog id="member-review" aria-labelledby="member-review-title"></dialog></div>`;
    if (tab === 'ranking') {
      filterRanking();
      if (selected) showMemberReview(selected);
    }
    if (tab === 'command') filterCommandOrder();
  }

  function filterRanking() {
    const table = app.querySelector('.ranking-table');
    if (!table) return;
    const search = candidateSearch.trim().toLowerCase().replace(/_/g, ' ');
    const rows = [...table.querySelectorAll('[data-member]')];
    let shown = 0;
    for (const row of rows) {
      const text = row.dataset.member.toLowerCase().replace(/_/g, ' ');
      row.hidden = Boolean((attentionOnly && !row.classList.contains('ranking-attention')) || !text.includes(search));
      if (!row.hidden) shown++;
    }
    const filtered = Boolean(search || attentionOnly);
    table.querySelectorAll('.cut').forEach(row => { row.hidden = filtered; });
    document.getElementById('ranking-match-count').textContent = filtered ? `${shown} of ${rows.length} shown` : `${rows.length} members`;
    document.getElementById('ranking-no-results').hidden = shown !== 0;
  }

  function ranking(rows, s) {
    if (!rows.length) return `<section class="empty"><div class="empty-icon">▤</div><h2>Bring in the grader exports</h2><p>Import the board members’ JSON score files, or open the fictional feedback preview. Your ${state.config.pn} Promote Now and ${state.config.mp} Must Promote cut lines are already set.</p></section>`;
    const pn = Number(state.config.pn), mp = Number(state.config.mp);
    const names = voters();
    const cut = (label, modifier = '') => `<tr class="cut ${modifier}"><td colspan="4">${label}</td></tr>`;
    const body = rows.map((row, index) => {
      const missing = names.length - row.entries.length;
      const alerts = [
        missing ? `<span class="tag warn">${missing} missing ${missing === 1 ? 'vote' : 'votes'}</span>` : '',
        row.openSplit ? '<span class="tag warn">Open split</span>' : '',
        row.cutTie ? '<span class="tag warn">Cut-line tie</span>' : '',
      ].filter(Boolean);
      const status = alerts.length ? alerts.join(' ') : row.entries.some(entry => entry.revision) ? '<span class="tag good">Revised votes</span>' : '';
      return `<tr class="member-row ${alerts.length ? 'ranking-attention' : ''}" data-member="${esc(row.key)}" tabindex="0" aria-label="Review ${esc(row.name)}"><td class="rank">${row.rank}</td><td><strong>${esc(memberName(row.name))}</strong>${status ? `<div class="ranking-flags">${status}</div>` : ''}</td><td><strong>${fmt(row.rankingScore)}</strong><small>${row.entries.length}/${names.length} votes received</small></td><td><dl class="ranking-snapshot">
        <div><dt>Vote spread</dt><dd class="${row.openSplit ? 'ranking-spread-warning' : ''}">${row.entries.length > 1 ? fmt(row.spread) : '—'}</dd></div>
        <div><dt>Current EPB avg</dt><dd>${fmt(row.currentAverage)}</dd></div>
        <div><dt>Projected placement</dt><dd>${missing ? 'Pending votes' : esc(row.placement)}</dd></div>
      </dl></td></tr>
        ${pn > 0 && index + 1 === Math.min(pn, rows.length) ? cut('Promote Now cut line') : ''}${mp > 0 && index + 1 === Math.min(pn + mp, rows.length) ? cut('Must Promote cut line', 'mp') : ''}`;
    }).join('');
    return `<section class="table-card ranking-card"><div class="section-head"><div><h2>Ranked packages</h2><p>Select a candidate for individual votes and comments. Vote spread is the gap between the highest and lowest final votes.</p></div><span class="table-count" id="ranking-match-count" role="status">${rows.length} members</span></div>
      <div class="ranking-controls"><label class="filter-search">Find a candidate<input id="candidate-search" type="search" value="${esc(candidateSearch)}" placeholder="Search by name"></label><label class="filter-toggle"><input id="ranking-attention-only" type="checkbox" ${attentionOnly ? 'checked' : ''}> Needs attention</label></div><table class="ranking-table"><thead><tr><th scope="col">Rank</th><th scope="col">Candidate</th><th scope="col">Board average</th><th scope="col">Scoring snapshot</th></tr></thead><tbody>${body}</tbody></table><p id="ranking-no-results" class="pad" hidden>No candidates match these filters.</p></section>`;
  }

  function showMemberReview(key, trigger) {
    const row = M.rows(state).find(item => item.key === key);
    const dialog = document.getElementById('member-review');
    if (!row || !dialog) return;
    selected = key;
    dialog.innerHTML = trigger ? commandSnapshot(row) : detail(row);
    if (dialog.open) return;
    const isBackdrop = event => {
      if (event.target !== dialog) return false;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
    };
    let pressedBackdrop = false;
    dialog.onpointerdown = event => { pressedBackdrop = isBackdrop(event); };
    dialog.onclick = event => {
      if (pressedBackdrop && isBackdrop(event)) dialog.close();
      pressedBackdrop = false;
    };
    dialog.showModal();
    dialog.addEventListener('close', () => {
      const closedKey = selected;
      selected = null;
      (trigger || [...app.querySelectorAll('[data-member]')].find(item => item.dataset.member === closedKey))?.focus({ preventScroll: true });
    }, { once: true });
  }

  function commandSnapshot(row) {
    const notes = row.entries.filter(entry => entry.package.packageNote?.trim());
    const votes = M.scoreValues.map(score => row.entries.filter(entry => entry.score === score).length);
    const peak = Math.max(1, ...votes);
    return `<div class="detail-head"><span class="eyebrow">BOARD SNAPSHOT</span><h2 id="member-review-title">${esc(memberName(row.name))}</h2><button type="button" class="secondary review-close" data-action="close-member" autofocus>Close</button></div>
      <div class="command-snapshot">
        <dl class="snapshot-metrics">${[['Board average', fmt(row.rankingScore)], ['Final votes', row.entries.length], ['Vote spread', fmt(row.spread)]].map(([title, value]) => `<div><dt>${title}</dt><dd>${value}</dd></div>`).join('')}</dl>
        <figure class="snapshot-chart">
          <figcaption>Final votes by score</figcaption>
          <ol>${votes.map((count, i) => `<li aria-label="Score ${M.scoreValues[i]}, ${count} votes"><span class="snapshot-bar" aria-hidden="true"><span style="--bar-height:${count / peak * 100}%">${count || ''}</span></span><span aria-hidden="true">${M.scoreValues[i]}</span></li>`).join('')}</ol>
        </figure>
        <section><h3>Overall package notes</h3>${notes.length ? notes.map(entry => `<details class="snapshot-note"><summary>${esc(entry.grader)}</summary><p>${esc(entry.package.packageNote.trim())}</p></details>`).join('') : '<p>No overall package notes recorded.</p>'}</section>
      </div>`;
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
      :root[data-theme=dark]{color-scheme:dark;background:#112426;color:#e0efed}:where(:root[data-theme=dark]) form,:where(:root[data-theme=dark]) select,:where(:root[data-theme=dark]) textarea{background:#172e31;color:#e0efed;border-color:#405b5d}:where(:root[data-theme=dark]) thead th,:where(:root[data-theme=dark]) .member-note p,:where(:root[data-theme=dark]) tr.changed{background:#213d40;color:#e0efed}:where(:root[data-theme=dark]) tr.split,:where(:root[data-theme=dark]) tr.split.changed{background:#47341e}:where(:root[data-theme=dark]) tr.split .split-status,:where(:root[data-theme=dark]) .impact.warn{color:#ffd295}:where(:root[data-theme=dark]) p,:where(:root[data-theme=dark]) .confirm,:where(:root[data-theme=dark]) .impact,:where(:root[data-theme=dark]) td.current,:where(:root[data-theme=dark]) .member-note summary{color:#a7ceca}:where(:root[data-theme=dark]) th,:where(:root[data-theme=dark]) td{border-color:#405b5d}:where(:root[data-theme=dark]) .error{color:#ffab98}
      textarea{font-size:13px;line-height:1.45}textarea::placeholder{color:#526b65;opacity:1}
      :where(:root[data-theme=dark]) textarea::placeholder{color:#b5d3cf}:where(:root[data-theme=dark]) select,:where(:root[data-theme=dark]) textarea{border-color:#78999a}
    </style></head><body><header><small>EFDP BOARD ROOM · REGRADE & SPLIT REVIEW</small><h1>${esc(member)}</h1><p>${esc(row.name)} · ${row.entries.length} board members</p></header><main><p>Edit final package scores below. Orange rows are graders currently in a split; highlights update as you revise scores. Every changed score needs a reason.</p><details class="popup-guide"><summary>How to regrade a package</summary><p>Review the highlighted score differences with the voters. Update the affected scores and write a reason for each change. Confirm the revised votes with their owners before saving. Orange rows show any splits that will remain.</p></details><form id="bulk-regrade"><div class="table-wrap"><table><thead><tr><th>Board member</th><th>Current</th><th>Revised</th><th>Reason for change</th><th>Split</th></tr></thead><tbody>${voteRows}</tbody></table></div><div class="footer"><p class="impact" id="impact"></p><label class="confirm"><input type="checkbox" id="confirmed" required> The named board members confirmed their revised scores.</label><p class="error" id="error" role="alert"></p><div class="actions"><button class="save" type="submit">Save all changes</button><button class="cancel" type="button" id="cancel">Cancel</button></div></div></form></main></body></html>`);
    popup.document.close();
    applyAppearance();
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
    const revisions = r.entries.some(e => e.revision) ? `<section class="revision-history"><h3>Meeting revisions</h3>${r.entries.filter(e => e.revision).map(e => `<div><strong>${esc(e.grader)} · ${e.originalScore} → ${e.score}</strong><p>${esc(e.revision.reason)}</p>${activeBoard ? '' : `<button type="button" class="text-button" data-action="undo-revision" data-grader="${esc(e.grader)}">Undo revision</button>`}</div>`).join('')}</section>` : '';
    return `<div class="detail-head"><span class="eyebrow">MEMBER REVIEW</span><h2 id="member-review-title">${esc(member)}</h2><small>${esc(r.name)}</small><button type="button" class="secondary review-close" data-action="close-member" autofocus>Close</button></div>
      <div class="detail-metrics"><div><span>Average</span><strong>${fmt(r.average)}</strong></div><div><span>Spread</span><strong>${fmt(r.spread)}</strong></div><div><span>Current EPB avg</span><strong>${fmt(r.currentAverage)}</strong></div></div>
      <div class="trend"><span>Earlier EPBs: ${r.priorCoverage}/${r.entries.length * 2} narratives available</span></div>
      <section class="grader-list"><h3>Final votes</h3><ul class="review-votes">${voters().map(name => {
        const vote = r.entries.find(entry => entry.grader === name);
        return `<li><span>${esc(name)}</span><strong class="${vote ? '' : 'missing-vote'}">${vote ? vote.score : 'Missing score'}</strong></li>`;
      }).join('')}</ul></section>
      ${activeBoard ? '' : `<section class="decision regrade"><h3>Regrade & resolve splits</h3><p>Open one table to review every grader's final score, change votes, and record a reason for each change. Orange rows show splits as you work.</p><button type="button" class="primary" data-action="regrade" ${r.entries.length ? '' : 'disabled'}>Open editable table ↗</button>${splitSummary}</section>`}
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
    if (activeBoard) return '<p class="pad">This archive was exported before this stage was recorded.</p>';
    if (!Object.keys(state.imports).length) return '<section class="board-next"><div><h2>Import grader scores</h2><p>The voter and candidate lists fill automatically from the exports.</p></div><button class="primary" data-action="import" title="Load individual grader score exports into the active EFDP board.">Import score files</button></section>';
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
    return `<div class="briefing"><div class="briefing-title"><div><span class="eyebrow">COMMAND BRIEFING · EFDP</span><h1>${esc(state.config.title)}</h1><p>${rows.length} packages · ${Object.keys(state.imports).length} graders · ${state.config.pn} Promote Now / ${state.config.mp} Must Promote</p></div><div class="briefing-actions"><button data-action="print" class="secondary">Print briefing</button></div></div>${activeBoard ? '' : nextBoardStep(rows, s)}<div class="briefing-status ${s.complete ? 'ready' : ''}"><strong>${esc(status)}</strong><span>${s.splits} open splits · ${s.ties} cut-line ties${s.overAllocated ? ' · allocations exceed package count' : ''}${s.missing ? ` · ${s.missing} missing scores` : ''}${activeBoard || s.rosterReady ? '' : ' · confirm voter and MEL rosters'}</span></div><section class="table-card"><div class="section-head"><h2>Board order and allocation lines</h2></div><div class="table-scroll"><table><thead><tr><th>Order</th><th>Member</th><th>Grader average</th><th>Spread</th><th>Placement</th><th>Status</th></tr></thead><tbody>${rows.map((r,i) => `${i === Number(state.config.pn) ? '<tr class="cut"><td colspan="6">PROMOTE NOW CUT LINE</td></tr>' : ''}${i === Number(state.config.pn) + Number(state.config.mp) ? '<tr class="cut mp"><td colspan="6">MUST PROMOTE CUT LINE</td></tr>' : ''}<tr><td>${r.rank}</td><td><strong>${esc(r.name.replace(/\.pdf$/i,'').replace(/^[0-9]+_/, '').replace(/_/g,' '))}</strong></td><td>${fmt(r.average)}</td><td>${fmt(r.spread)}</td><td>${r.placement}</td><td>${r.openSplit ? 'Open grader split' : r.cutTie ? 'Cut-line tie' : r.entries.some(e => e.revision) ? 'Grader votes revised' : 'Aligned'}</td></tr>`).join('')}</tbody></table></div></section><div class="briefing-bottom"><section class="table-card"><div class="section-head"><h2>Items requiring attention</h2></div>${rows.filter(r => r.openSplit || r.cutTie).map(r => `<p class="brief-note"><strong>${esc(r.name)}</strong> · ${r.openSplit ? `grader spread ${fmt(r.spread)}` : 'cut-line tie'}</p>`).join('') || '<p class="pad">No open splits or cut-line ties.</p>'}</section><section class="table-card"><div class="section-head"><h2>Grader revisions</h2></div>${rows.flatMap(r => r.entries.filter(e => e.revision).map(e => `<p class="brief-note"><strong>${esc(r.name)} · ${esc(e.grader)}</strong><br>${e.originalScore} → ${e.score} · ${esc(e.revision.reason)}</p>`)).join('') || '<p class="pad">No grader scores revised in this meeting.</p>'}</section></div><p class="brief-footer">Local board working record · Generated ${esc(date(now()))}. A grader revision changes that grader’s final score; no separate board score is assigned.</p></div>`;
  }

  let feedbackMember;
  window.addEventListener('afterprint', () => document.getElementById('feedback-print')?.replaceChildren());
  const memberName = name => name.replace(/\.pdf$/i, '').replace(/^[0-9]+_/, '').replace(/_/g, ' ');

  function distribution(scores, memberScore, metric = 'Board average') {
    if (memberScore == null) return '<p class="feedback-summary">No ratings were recorded for this area.</p>';
    const comparison = `<p class="feedback-summary">Your score <strong>${fmt(memberScore)}</strong> <span>Group average <strong>${fmt(M.mean(scores))}</strong></span></p>`;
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
    return `<svg class="feedback-curve" viewBox="0 0 360 133" role="img" aria-label="Fitted bell curve. Your ${esc(metric.toLowerCase())} is ${fmt(memberScore)} and the cohort average is ${fmt(mean)}.">
      <polygon points="24,106 ${points} 336,106" fill="#d9efeb"/>
      <polyline points="${points}" fill="none" stroke="#087e83" stroke-width="2"/>
      <path d="M24 106 H336" stroke="#527174"/>
      <path d="M${x(memberScore)} 106 V21" stroke="#80501d" stroke-width="2" stroke-dasharray="4 2"/>
      <circle cx="${x(memberScore)}" cy="21" r="4" fill="#80501d"/>
      ${[6,7,8,9,10].map(score => `<text x="${x(score)}" y="125" text-anchor="middle">${score}</text>`).join('')}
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
    const ownScore = state.locked.order.find(item => item.key === row.key).score;
    const ownDecision = state.commander?.scores?.[row.key];
    const identities = [...new Set([...voters(), state.commander?.name].filter(Boolean))]
      .sort((a, b) => b.length - a.length)
      .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const redact = value => identities.length ? value.replace(new RegExp(identities.join('|'), 'gi'), '[name removed]') : value;
    const commentList = comments => {
      const unique = [...new Set(comments.map(redact))].sort((a, b) => a.localeCompare(b));
      return unique.length
        ? `<ul>${unique.map(comment => `<li>${esc(comment)}</li>`).join('')}</ul>`
        : '<p class="feedback-summary">No written feedback recorded.</p>';
    };
    const leaderCard = role => `<section class="feedback-leader">
      <div class="feedback-role"><h4>${role} feedback</h4>${ownDecision?.[role] ? `<span>Score ${esc(ownDecision[role])}</span>` : ''}</div>
      ${leadership?.[role]?.trim() ? `<p class="feedback-quote">${esc(redact(leadership[role].trim()))}</p>` : '<p class="feedback-summary">No written feedback recorded.</p>'}
    </section>`;
    return `<article class="feedback-report">
      <header><p class="feedback-kicker">Member development report</p><h2>${esc(memberName(row.name))}</h2><p>${esc(state.config.title)} · ${esc(new Date(state.locked.at).toLocaleDateString())}</p></header>
      <section class="feedback-overview">
        <div class="feedback-section-head"><h3>Overall board score</h3><p>The marker shows your score on each chart.</p></div>
        <div>${distribution(scores, ownScore)}</div>
      </section>
      <section class="feedback-leadership">
        <div class="feedback-section-head"><h3>Leadership feedback</h3></div>
        <div class="feedback-leaders">${Object.hasOwn(leadership || {}, 'Leadership') ? `<section class="feedback-leader"><p class="feedback-quote">${esc(redact(leadership.Leadership || 'No written feedback recorded.'))}</p>${['Chief', 'Commander'].filter(role => ownDecision?.[role]).map(role => `<span>${role} score ${esc(ownDecision[role])} </span>`).join('')}</section>` : leaderCard('Chief') + leaderCard('Commander')}</div>
      </section>
      <section class="feedback-board">
      <div class="feedback-section-head"><h3>Current EPB <span class="feedback-section-note">Anonymous board feedback</span></h3></div>
      ${M.areas.map(area => {
        const averages = areaAverages[area];
        const cohort = [...averages.values()].filter(score => score != null);
        const comments = row.entries.map(entry => entry.package.epbs?.current?.[area]?.comment)
          .filter(comment => typeof comment === 'string' && comment.trim()).map(comment => comment.trim());
        return `<section class="feedback-area" data-feedback-area="${area}">
          <h4>${area} · ${esc(label(area))}</h4>
          <div class="feedback-columns"><div>${distribution(cohort, averages.get(row.key), 'Area average')}</div>
          <div class="feedback-topic">${commentList(comments)}</div></div>
        </section>`;
      }).join('')}
      <section class="feedback-package"><div class="feedback-section-head"><h3>Package and earlier EPB feedback</h3></div>
        ${groups.size ? [...groups].map(([topic, comments]) => `<div class="feedback-topic"><h4>${esc(topic)}</h4>${commentList(comments)}</div>`).join('') : '<p class="feedback-summary">No additional written feedback recorded.</p>'}
      </section></section>
      <section class="feedback-next"><h3>Use this in your next feedback conversation</h3><p>Pick one strength to build on and one area to improve. Ask your supervisor what a stronger result would look like and how you can document it on your next EPB.</p></section>
    </article>`;
  }

  const feedbackOrder = rows => [...rows].sort((a, b) => memberName(a.name).localeCompare(memberName(b.name)));

  function feedbackView(rows, status) {
    if (!state.locked || (!activeBoard && !status.complete)) return nextBoardStep(rows, status);
    const members = feedbackOrder(rows);
    const row = members.find(item => item.key === feedbackMember) || members[0];
    const scores = state.locked.order.map(item => item.score);
    return `<section class="feedback-view">
      <div class="feedback-tools"><div><h2>Member feedback</h2><p>Board comments are grouped by topic without grader names. Read comments before sharing. Free text can still identify its author or mention another member.</p></div>
      <label>Candidate<select id="feedback-member">${members.map(item => `<option value="${esc(item.key)}" ${item.key === row.key ? 'selected' : ''}>${esc(memberName(item.name))}</option>`).join('')}</select></label>
      <button type="button" class="primary" data-action="print">Print this member</button><button type="button" class="secondary" data-action="print-all-feedback">Print all members</button></div>
      <div id="feedback-preview">${memberReport(row, scores, feedbackAreaAverages(rows))}</div><div id="feedback-print"></div></section>`;
  }

  app.addEventListener('change', event => {
    if (event.target.id !== 'feedback-member') return;
    feedbackMember = event.target.value;
    render();
    document.getElementById('feedback-member')?.focus();
  });

  const promotionRecommendations = ['Promote Now', 'Must Promote', 'Promote', 'Not Ready Now'];
  const defaultRecommendation = (index, { pn, mp }) =>
    index < pn ? 'Promote Now' : index < pn + mp ? 'Must Promote' : 'Promote';
  const commandRecommendation = (record, key, index, allocations) =>
    record.recommendations?.[key] || defaultRecommendation(index, allocations);

  function commandAllocationSummary(record, allocations) {
    const recommendations = record.order.map((key, index) => commandRecommendation(record, key, index, allocations));
    const pn = recommendations.filter(value => value === 'Promote Now').length;
    const mp = recommendations.filter(value => value === 'Must Promote').length;
    return {
      overAllocated: pn > allocations.pn || mp > allocations.mp,
      label: `Promote Now ${pn}/${allocations.pn} · Must Promote ${mp}/${allocations.mp}`,
    };
  }

  function filterCommandOrder() {
    const form = document.getElementById('command-form');
    if (!form) return;
    const query = commandSearch.trim().toLowerCase().replace(/_/g, ' ');
    const candidates = [...form.querySelectorAll('[data-command-candidate]')];
    let shown = 0;
    for (const row of candidates) {
      row.hidden = !row.dataset.commandCandidate.includes(query);
      if (!row.hidden) shown++;
    }
    form.querySelectorAll('.cut').forEach(row => { row.hidden = Boolean(query); });
    const status = form.querySelector('#command-match-count');
    status.textContent = query ? (shown ? `${shown} of ${candidates.length} shown` : 'No candidates match') : '';
  }

  function commanderReview(rows) {
    const readiness = stats(rows);
    if (!state.locked || (activeBoard ? !state.commander : !readiness.complete)) return nextBoardStep(rows, readiness);
    const board = state.locked.order;
    const decision = state.commander;
    const draft = state.commandDraft || { order: board.map(row => row.key), scores: {}, name: '', note: '' };
    const order = decision?.order || draft.order;
    const allocations = decision?.allocations || state.locked.allocations || state.config;
    const { pn, mp } = allocations;
    const allocationSummary = commandAllocationSummary(decision || draft, allocations);
    const recommendationField = (key, name, index) => {
      if (decision) return esc(commandRecommendation(decision, key, index, allocations));
      const override = draft.recommendations?.[key];
      return `<select name="${esc('recommendation:' + key)}" aria-label="${esc('Promotion recommendation for ' + name)}"><option value="">By FD rank · ${defaultRecommendation(index, allocations)}</option>${promotionRecommendations.map(option => `<option ${option === override ? 'selected' : ''}>${option}</option>`).join('')}</select>`;
    };
    const cutLine = rank => {
      if (pn > 0 && rank === pn) return '<tr class="cut"><td colspan="8">Promote Now cut line (FD rank reference)</td></tr>';
      if (mp > 0 && rank === pn + mp) return '<tr class="cut mp"><td colspan="8">Must Promote cut line (FD rank reference)</td></tr>';
      return '';
    };
    const scoreInput = (key, role, value) => decision ? esc(value || '—') : `<select name="${esc(role + ':' + key)}" aria-label="${esc(role + ' score for ' + key)}"><option value="">—</option>${M.scoreValues.map(score => `<option value="${score}" ${String(score) === value ? 'selected' : ''}>${score}</option>`).join('')}</select>`;
    const commentField = (key, name) => {
      const comments = (decision || draft).comments?.[key] || {};
      const comment = comments.Leadership ?? ['Chief', 'Commander'].filter(role => comments[role]?.trim())
        .map(role => `${role}: ${comments[role].trim()}`).join('\n\n');
      if (decision) return comment ? `<p class="command-comment">${esc(comment)}</p>` : '';
      return `<textarea class="command-comment" rows="2" name="${esc('leadership-comment:' + key)}" aria-label="${esc('Leadership comment for ' + name)}" placeholder="Strengths and next steps">${esc(comment)}</textarea>`;
    };
    return `<section class="table-card command-review${decision ? ' final-order' : ''}"><div class="section-head"><div>${decision ? `<p class="eyebrow">${esc(state.config.title)} · Commander decision</p>` : ''}<h2>${decision ? 'Final force distribution' : 'Commander review'}</h2><p>${decision ? `Recorded for ${esc(decision.name)} · ${esc(date(decision.at))} · ${allocationSummary.label}` : 'Select a member to read the board’s feedback. Use Commander FD rank to reorder. Manual promotion recommendations stay with the member.'}</p></div></div>
      <form id="command-form"><div class="ranking-controls command-filters"><label class="filter-search">Find a candidate<input id="command-search" type="search" value="${esc(commandSearch)}" placeholder="Search by name"></label><span id="command-match-count" class="table-count" role="status"></span></div><div class="table-scroll"><table><thead><tr><th>Member</th><th>Board average</th><th>Chief score</th><th>Commander score</th><th>Board FD rank</th><th>${decision ? 'Final FD rank' : 'Commander FD rank'}</th><th>Promotion recommendation</th><th>Leadership comment</th></tr></thead><tbody>${order.map((key, index) => {
        const boardIndex = board.findIndex(row => row.key === key);
        const name = rows.find(row => row.key === key)?.name || key;
        const scores = (decision || draft).scores[key] || {};
        return `<tr data-command-candidate="${esc(memberName(name).toLowerCase())}" class="${boardIndex !== index ? 'command-rank-revised' : ''}"><td><button type="button" class="command-member" data-snapshot="${esc(key)}" aria-haspopup="dialog">${esc(memberName(name))}</button></td><td>${fmt(board[boardIndex].score)}</td><td>${scoreInput(key, 'Chief', scores.Chief)}</td><td>${scoreInput(key, 'Commander', scores.Commander)}</td><td>${boardIndex + 1}</td><td>${decision ? index + 1 : `<select data-move="${esc(key)}" aria-label="Commander FD rank for ${esc(name)}">${order.map((_, position) => `<option value="${position}" ${position === index ? 'selected' : ''}>${position + 1}</option>`).join('')}</select>`}</td><td>${recommendationField(key, name, index)}</td><td>${commentField(key, memberName(name))}</td></tr>${cutLine(index + 1)}`;
      }).join('')}</tbody></table></div>
      <div class="command-controls${decision ? '' : ' command-draft-controls'}">${decision ? `${decision.note ? `<p>Previous decision note: ${esc(decision.note)}</p>` : ''}<button type="button" class="secondary" data-action="print">Print final order</button>${activeBoard ? '' : '<button type="button" class="secondary" data-action="edit-command">Revise decision</button>'}` : `<p id="command-allocations" role="status" class="${allocationSummary.overAllocated ? 'allocation-warning' : ''}">${allocationSummary.label}${allocationSummary.overAllocated ? ' · Reduce the selected recommendations to fit the allocations before recording.' : ''}</p><label>Commander name<input name="commander-name" value="${esc(draft.name)}" required></label>${draft.note ? `<p>Previous decision note: ${esc(draft.note)}</p>` : ''}<button type="submit" class="primary">Record final FD order</button>`}</div></form></section>`;
  }

  function captureCommand(form) {
    const fields = new FormData(form);
    const order = [...(state.commandDraft?.order || state.locked.order.map(row => row.key))];
    const scores = Object.fromEntries(order.map(key => [key, {
      Chief: String(fields.get('Chief:' + key) || ''),
      Commander: String(fields.get('Commander:' + key) || ''),
    }]));
    const comments = Object.fromEntries(order.map(key => [key, {
      Leadership: String(fields.get('leadership-comment:' + key) || '').trim(),
    }]));
    const recommendations = Object.fromEntries(order
      .map(key => [key, fields.get('recommendation:' + key)])
      .filter(([, value]) => promotionRecommendations.includes(value)));
    return { order, scores, comments, recommendations, name: String(fields.get('commander-name') || '').trim(), note: state.commandDraft?.note || '' };
  }

  app.addEventListener('change', async e => {
    const form = e.target.closest('#command-form');
    if (activeBoard || !form || !state.locked || state.commander) return;
    const draft = captureCommand(form);
    if (e.target.dataset.move) {
      const key = e.target.dataset.move;
      draft.order.splice(draft.order.indexOf(key), 1);
      draft.order.splice(Number(e.target.value), 0, key);
      state.commandDraft = draft;
      render();
      [...app.querySelectorAll('[data-move]')].find(control => control.dataset.move === key)?.focus();
    } else {
      state.commandDraft = draft;
      const summary = commandAllocationSummary(draft, state.locked.allocations || state.config);
      const allocations = form.querySelector('#command-allocations');
      allocations.classList.toggle('allocation-warning', summary.overAllocated);
      allocations.textContent = summary.label +
        (summary.overAllocated ? ' · Reduce the selected recommendations to fit the allocations before recording.' : '');
    }
    await save();
  });

  async function importReports(reports, errors) {
    if (activeBoard) return;
    let changed = 0, duplicates = 0;
    for (const { raw, source } of reports) {
      try {
        const report = M.validate(raw);
        const current = state.imports[report.grader];
        if (current && JSON.stringify(current) === JSON.stringify(report)) { duplicates++; continue; }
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
      } catch (e) { errors.push(`${source}: ${e.message}`); }
    }
    if (changed) await save();
    importErrors = errors;
    if (changed) tab = 'ranking';
    toast(`${changed} grader export${changed === 1 ? '' : 's'} loaded.${duplicates ? ` ${duplicates} already loaded.` : ''}`);
  }

  app.addEventListener('submit', async e => {
    if (activeBoard) { e.preventDefault(); return; }
    if (e.target.id === 'command-form' && state.locked && !state.commander) {
      e.preventDefault();
      const decision = captureCommand(e.target);
      if (!decision.name) { e.target.elements['commander-name'].focus(); return; }
      const { pn, mp } = state.locked.allocations || state.config;
      if (commandAllocationSummary(decision, { pn, mp }).overAllocated) return toast('Reduce the Promote Now or Must Promote recommendations to fit the allocations.');
      state.commander = { ...decision, at: now(), allocations: { pn, mp } };
      event('Final FD order recorded', { commanderDecision: state.commander, reason: decision.note || decision.name });
      await save();
      render();
      return;
    }
    if (e.target.id === 'setup-form') {
      e.preventDefault(); const f = new FormData(e.target);
      state.config = { title: String(f.get('title')).trim(), pn: Number(f.get('pn')), mp: Number(f.get('mp')), voters: [], candidates: [] };
      event('Board configured', { reason: `${state.config.pn} Promote Now; ${state.config.mp} Must Promote` });
      await save();
      if (pendingFirstImport) {
        const { reports, errors } = pendingFirstImport;
        pendingFirstImport = null;
        await importReports(reports, errors);
      } else render();
      return;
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
    if (tabButton) { selected = null; tab = tabButton.dataset.tab; render(); app.querySelector(`[data-tab="${tab}"]`)?.focus(); return; }
    const row = e.target.closest('[data-member]');
    if (row) { showMemberReview(row.dataset.member); return; }
    const snapshot = e.target.closest('[data-snapshot]');
    if (snapshot) { showMemberReview(snapshot.dataset.snapshot, snapshot); return; }
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    if (action === 'open-archive') { archiveInput.click(); return; }
    if (action === 'close-archive' && activeBoard) {
      ({ state, tab, feedbackMember, importErrors, candidateSearch, attentionOnly, commandSearch } = activeBoard);
      activeBoard = null;
      selected = null;
      notice = '';
      render();
      app.querySelector('[data-action="open-archive"]')?.focus();
      return;
    }
    if (action === 'resume-archive' && activeBoard && state.version === 3) {
      if (activeBoard.state.config && !window.confirm('Replace the active board in this workspace with this backup? Cancel and export the current board first if you need to keep it.')) return;
      const { format, version, exportedAt, ...backup } = state;
      state = backup;
      activeBoard = null;
      selected = null;
      tab = state.locked ? 'command' : 'ranking';
      await save();
      toast('Board resumed. Export a fresh board record after making changes.');
      app.querySelector('[data-tab][aria-current="step"]')?.focus();
      return;
    }
    if (activeBoard && !['close-member', 'print', 'print-all-feedback'].includes(action)) return;
    if (action === 'close-member') { document.getElementById('member-review').close(); return; }
    if (action === 'regrade' && selected) {
      const packageRow = M.rows(state).find(item => item.key === selected);
      if (packageRow) openRegradeWindow(packageRow);
      return;
    }
    if (action === 'import') input.click();
    if (action === 'awards-board') window.AwardsBoard.open();
    if (action === 'awards-demo') window.AwardsBoard.open(window.AWARD_DEMO_REPORTS, true);
    if (action === 'show-ranking-issues') {
      attentionOnly = true;
      candidateSearch = '';
      const search = document.getElementById('candidate-search');
      if (search) search.value = '';
      const checkbox = document.getElementById('ranking-attention-only');
      if (checkbox) { checkbox.checked = true; checkbox.focus(); }
      filterRanking();
    }
    if (action === 'dismiss-import-errors') { importErrors = []; render(); }
    if (action === 'briefing') { tab = 'briefing'; render(); }
    if (action === 'settings' || action === 'confirm-rosters') showBoardSetup(action === 'confirm-rosters');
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
      if (!state.locked || (!activeBoard && !stats(rows).complete)) return;
      const host = document.getElementById('feedback-print');
      const scores = state.locked.order.map(item => item.score);
      const areaAverages = feedbackAreaAverages(rows);
      host.innerHTML = feedbackOrder(rows).map(row => memberReport(row, scores, areaAverages)).join('');
      window.print();
    }
    if (action === 'export') {
      const blob = new Blob([JSON.stringify({ format: 'efdp-board-room', version: 3, exportedAt: now(), ...state }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = `efdp-board-record-${new Date().toISOString().slice(0,10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  });
  app.addEventListener('input', e => {
    if (e.target.id === 'candidate-search') {
      candidateSearch = e.target.value;
      filterRanking();
    }
    if (e.target.id === 'command-search') {
      commandSearch = e.target.value;
      filterCommandOrder();
    }
  });
  app.addEventListener('change', e => {
    if (e.target.id !== 'ranking-attention-only') return;
    attentionOnly = e.target.checked;
    filterRanking();
  });
  app.addEventListener('keydown', e => {
    if (e.target.id === 'command-search' && e.key === 'Enter') { e.preventDefault(); return; }
    if (!e.target.matches('[data-member]')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      showMemberReview(e.target.dataset.member);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const rows = [...app.querySelectorAll('[data-member]:not([hidden])')];
    const index = rows.indexOf(e.target);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 :
      Math.max(0, Math.min(rows.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
    rows[next].focus();
  });
  archiveInput.addEventListener('change', async () => {
    const file = archiveInput.files[0];
    archiveInput.value = '';
    if (!file) return;
    const previous = { state, tab, feedbackMember, importErrors, selected, activeBoard, candidateSearch, attentionOnly, commandSearch };
    try {
      const record = JSON.parse(await file.text());
      if (record?.format !== 'efdp-board-room' || ![2, 3].includes(record.version)) {
        throw Error('Choose the JSON from Export board record.');
      }
      const object = value => value && typeof value === 'object' && !Array.isArray(value);
      const allocations = value => object(value) && [value.pn, value.mp].every(number => Number.isInteger(number) && number >= 0);
      if (!allocations(record.config) || typeof record.config.title !== 'string' ||
          !object(record.imports) || !object(record.revisions) ||
          !Array.isArray(record.history) || !record.history.every(entry => typeof entry?.type === 'string') ||
          !['voters', 'candidates'].every(key => record.config[key] == null ||
            (Array.isArray(record.config[key]) && record.config[key].every(name => typeof name === 'string')))) {
        throw Error('The board archive is incomplete or damaged.');
      }
      record.imports = Object.fromEntries(Object.values(record.imports).map(raw => {
        const report = M.validate(raw);
        return [report.grader, report];
      }));
      const keys = new Set(M.rows(record).map(row => row.key));
      const validOrder = order => keys.size > 0 && Array.isArray(order) && order.length === keys.size &&
        new Set(order).size === keys.size && order.every(key => keys.has(key));
      if ((record.locked && (!Array.isArray(record.locked.order) ||
          !validOrder(record.locked.order.map(row => row?.key)) ||
          !record.locked.order.every(row => Number.isFinite(row.score)) ||
          (record.locked.allocations && !allocations(record.locked.allocations)))) ||
          (record.commander && (!record.locked || !validOrder(record.commander.order) || !object(record.commander.scores) ||
          (record.commander.allocations && !allocations(record.commander.allocations)))) ||
          (record.commandDraft && (!record.locked || !validOrder(record.commandDraft.order) || !object(record.commandDraft.scores)))) {
        throw Error('The archive contains an incomplete board order.');
      }
      regradeWindow?.close();
      activeBoard = { ...(activeBoard || { state, tab, feedbackMember, importErrors, candidateSearch, attentionOnly, commandSearch }), filename: file.name };
      state = record;
      candidateSearch = '';
      attentionOnly = false;
      commandSearch = '';
      tab = record.commander ? 'command' : record.locked ? 'briefing' : 'ranking';
      selected = null;
      feedbackMember = null;
      importErrors = [];
      notice = '';
      render();
      app.querySelector('[data-action="close-archive"]')?.focus();
    } catch (error) {
      ({ state, tab, feedbackMember, importErrors, selected, activeBoard, candidateSearch, attentionOnly, commandSearch } = previous);
      toast(`Could not open board archive. ${error.message}`);
    }
  });

  input.addEventListener('change', async () => {
    if (activeBoard) { input.value = ''; return; }
    const reports = [], errors = [];
    for (const file of input.files) {
      try { reports.push({ raw: JSON.parse(await file.text()), source: file.name }); }
      catch { errors.push(`${file.name}: Could not read the file as JSON. Choose the original score export.`); }
    }
    input.value = '';
    const awards = [], promotions = [];
    for (const item of reports) {
      if (item.raw?.format === 'efdp-board-desk' && item.raw.boardType === 'awards') {
        awards.push(item);
        continue;
      }
      try { promotions.push({ ...item, raw: M.validate(item.raw) }); }
      catch (error) { errors.push(`${item.source}: ${error.message}`); }
    }
    const openPromotions = () => {
      if (state.config) return importReports(promotions, errors);
      if (!promotions.length) return toast(errors.join(' ') || 'Choose an EFDP or awards scorecard.');
      pendingFirstImport = { reports: promotions, errors };
      notice = '';
      render();
      app.querySelector('#setup-form input')?.focus();
    };
    if (awards.length) {
      if (promotions.length || errors.length) {
        const dialog = document.createElement('dialog');
        dialog.className = 'board-import-choice';
        dialog.innerHTML = `<div class="pad"><h2>Choose a board to open</h2><p>This selection includes ${awards.length} award file(s) and ${promotions.length} EFDP file(s). Each workspace imports its own scorecards.</p>${errors.length ? `<ul>${errors.map(error => `<li>${esc(error)}</li>`).join('')}</ul>` : ''}<div class="board-toolbar-actions"><button class="primary" data-choice="awards">Open awards</button>${promotions.length ? '<button class="secondary" data-choice="efdp">Continue with EFDP files</button>' : ''}<button class="secondary" data-choice="cancel">Cancel</button></div></div>`;
        app.append(dialog);
        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        dialog.addEventListener('click', event => {
          const choice = event.target.closest('[data-choice]')?.dataset.choice;
          if (!choice) return;
          dialog.close();
          if (choice === 'awards') window.AwardsBoard.open(awards.map(item => item.raw));
          if (choice === 'efdp') openPromotions();
        });
        dialog.showModal();
      } else window.AwardsBoard.open(awards.map(item => item.raw));
      return;
    }
    await openPromotions();
  });
  (async () => {
    try {
      state = await read() || initial();
      if (practice) {
        tab = 'feedback';
        if (!state.config) {
          const reports = window.BOARD_DEMO_REPORTS;
          state.config = { title: 'Fictional EFDP practice board', pn: 1, mp: 1,
            voters: reports.map(report => report.grader), candidates: reports[0].packages.map(pkg => pkg.name) };
          state.imports = Object.fromEntries(reports.map(report => [report.grader, report]));
          const rows = M.rows(state);
          state.locked = { at: reports[0].exportedAt, allocations: { pn: 1, mp: 1 },
            order: rows.map(row => ({ key: row.key, score: row.rankingScore, placement: row.placement })) };
          const order = rows.map(row => row.key);
          [order[0], order[1]] = [order[1], order[0]];
          state.commander = { at: reports[0].exportedAt, name: 'Col Fictional Reese', order,
            allocations: { pn: 1, mp: 1 }, scores: {}, comments: window.BOARD_DEMO_FEEDBACK };
          await save();
        }
      }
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
