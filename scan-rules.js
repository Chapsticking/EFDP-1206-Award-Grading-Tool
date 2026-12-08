/* Editable, offline attention flags. A match is evidence to review, not a grade. */
window.EFDPScanner = (() => {
  // Phrases follow publicly available AFPC award-statement guidance and Air Force
  // recognition examples. Keep "nomination" separate from an actual win.
  const BUCKETS = [
    {
      id: 'award', label: 'Award won', color: '#efb54b',
      description: 'Language indicating a completed award or competitive win.',
      patterns: [
        /\b(?:won|earned|received|secured|captured|selected as|named|recognized as)\b.{0,55}\b(?:award|(?:airman|nco|snco|officer|civilian|team|professional) of the (?:month|quarter|qtr|year|yr)|winner|honoree)\b/gi,
        /\b(?:award|(?:airman|nco|snco|officer|civilian|team|professional) of the (?:month|quarter|qtr|year|yr))\b.{0,35}\b(?:winner|recipient|honoree)\b/gi
      ]
    },
    {
      id: 'coin', label: 'Coin', color: '#a990e5',
      description: 'Command or challenge coin recognition mentioned in the record.',
      patterns: [
        /\b(?:coined(?: by)?|received (?:a |the )?(?:commander'?s |challenge )?coin|presented (?:a |the )?(?:commander'?s |challenge )?coin|awarded (?:a |the )?(?:commander'?s |challenge )?coin)\b/gi,
        /\b(?:commander'?s|commanders'|challenge) coin\b/gi
      ]
    },
    {
      id: 'decoration', label: 'Decoration', color: '#ed8d80',
      description: 'Named military medal or decoration; confirm it belongs to this member.',
      patterns: [
        /\b(?:meritorious service|distinguished service|legion of merit|bronze star|silver star|air and space commendation|air force commendation|air and space achievement|air force achievement|aerial achievement) medal\b/gi,
        /\b(?:decorated with|received|awarded)\b.{0,50}\b(?:medal|decoration)\b/gi
      ]
    },
    {
      id: 'recognition', label: 'Other recognition', color: '#78b8e8',
      description: 'Competitive or senior-level recognition beyond a named award.',
      patterns: [
        /\b(?:top performer|distinguished graduate|honor graduate|top \d+(?:\.\d+)?%|(?:number|no\.)\s*1\s+(?:of|out of)\s*\d+)\b/gi,
        /\b(?:recognized by|selected by|praised by)\s+(?:the\s+)?(?:wing|group|squadron|installation|major command|majcom)\s+commander\b/gi
      ]
    },
    {
      id: 'impact', label: 'Measured impact', color: '#57c3a6',
      description: 'Action paired with a measurable result or scope.',
      patterns: [
        /\b(?:saved|reduced|increased|improved|eliminated|cut|generated|recovered|delivered)\b.{0,55}(?:\$\s?\d[\d,.]*\s?[kmb]?\b|\b\d+(?:\.\d+)?\s?%|\b\d[\d,.]*\s?(?:percent|hours?|days?|sorties|missions?|people|airmen|members|students|tasks|events|discrepancies|defects|actions|qualifications|incidents|requests|courses|inspections)\b)/gi,
        /(?:\$\s?\d[\d,.]*\s?[kmb]?\b|\b\d+(?:\.\d+)?\s?%|\b\d[\d,.]*\s?(?:percent|hours?|days?|sorties|missions?|people|airmen|members|students|tasks|events|discrepancies|defects|actions|qualifications|incidents|requests|courses|inspections)\b).{0,38}\b(?:saved|reduced|increased|improved|eliminated|generated|recovered|completed)\b/gi,
        /\b(?:saved|reduced|increased|improved|eliminated|cut|generated|recovered|delivered)\b.{0,40}\b\d[\d,.]*\s+(?:[a-z]+\s+){0,2}(?:discrepancies|defects|actions|qualifications|incidents|requests|courses|inspections|tasks|events)\b/gi
      ]
    },
    {
      id: 'nomination', label: 'Nomination only', color: '#b3a9a2',
      description: 'A nomination or submission is not itself evidence of winning.',
      patterns: [
        /\b(?:nominated for|nominee for|submitted for|put forward for|award nomination|nomination for award)\b/gi
      ]
    }
  ];

  function scanText(text) {
    // Replace whitespace one character at a time to retain highlight offsets.
    text = text.replace(/\s/g, ' ');
    const found = [];
    for (const bucket of BUCKETS) for (const pattern of bucket.patterns) {
      pattern.lastIndex = 0;
      for (const match of text.matchAll(pattern)) {
        const start = match.index, end = start + match[0].length;
        // A nomination near an award phrase should not be reported as a win.
        if (bucket.id === 'award' && /\b(?:nominee|nominated|nomination|submitted)\b/i.test(text.slice(Math.max(0, start - 24), Math.min(text.length, end + 24)))) continue;
        if (found.some(item => item.bucket === bucket.id && start < item.end && end > item.start)) continue;
        found.push({ bucket: bucket.id, label: bucket.label, color: bucket.color, start, end, phrase: match[0], context: text.slice(Math.max(0, start - 55), Math.min(text.length, end + 55)).replace(/\s+/g, ' ').trim() });
      }
    }
    return found.sort((a, b) => a.start - b.start || a.end - b.end);
  }
  return { BUCKETS, scanText };
})();
