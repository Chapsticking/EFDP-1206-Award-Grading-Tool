/* Local print packet: review sheets plus source PDFs, assembled in the browser. */
window.EFDPPrint = (() => {
  const EPB_AREAS = [['EM','Executing the Mission'],['LP','Leading People'],['MR','Managing Resources'],['IU','Improving the Unit'],['HLR','Higher Level Reviewer']];
  const PERIODS = [['current','Current EPB'],['previous1','Previous EPB'],['previous2','Two EPBs ago']];
  const awardTemplate = config => config.awardTemplate || window.AwardTemplate.legacy;
  const awardAreas = config => window.AwardTemplate.entries(awardTemplate(config));
  const awardComplete = (entry, config) => !!entry.finalScore &&
    (!awardTemplate(config).noteRequired || Boolean(entry.packageNote?.trim())) &&
    awardAreas(config).every(([key, , commentRequired]) => Number(entry.awards?.[key]?.score) >= 6 &&
      (!commentRequired || entry.awards?.[key]?.comment?.trim()));
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
  const score = value => value === '' || value == null ? '—' : esc(value);
  const row = (label, value, comment = '') => `<tr><td>${esc(label)}</td><td class="score">${score(value)}</td><td>${comment ? esc(comment) : '<span class="quiet">No comment entered</span>'}</td></tr>`;

  function sheet(pkg, entry, type, config) {
    entry ||= {};
    const required = type === 'awards' ? awardAreas(config).length : EPB_AREAS.length + 2;
    const scored = type === 'awards'
      ? awardAreas(config).filter(([key]) => Number(entry.awards?.[key]?.score) >= 6).length
      : EPB_AREAS.filter(([key]) => Number(entry.epbs?.current?.[key]?.score) >= 6).length + ['previous1', 'previous2'].filter(period => entry.epbs?.[period]?.narrative?.trim()).length;
    const decorations = type === 'efdp' ? (entry.decorations || []).filter(item => item.name?.trim() || item.note?.trim()) : [];
    const complete = type === 'awards' ? awardComplete(entry, config) : !!entry.finalScore && Boolean(entry.packageNote?.trim()) && scored === required;
    const sections = type === 'awards'
      ? `<section><h3>AF 1206 scorecard</h3><table><thead><tr><th>Area</th><th>Score</th><th>Feedback</th></tr></thead><tbody>${awardAreas(config).map(([key, label]) => row(label, entry.awards?.[key]?.score, entry.awards?.[key]?.comment)).join('')}</tbody></table></section>`
      : `<section><h3>Current EPB</h3><table><thead><tr><th>Area</th><th>Score</th><th>Feedback</th></tr></thead><tbody>${EPB_AREAS.map(([key, label]) => row(`${key} · ${label}`, entry.epbs?.current?.[key]?.score, entry.epbs?.current?.[key]?.comment)).join('')}</tbody></table></section>` + PERIODS.slice(1).map(([period, title]) => `<section><h3>${title} · narrative</h3><p>${esc(entry.epbs?.[period]?.narrative || 'No narrative entered')}</p></section>`).join('');
    const decorationSection = decorations.length ? `<section><h3>Decorations</h3>${decorations.map(item => `<p><strong>${esc(item.name || 'Unnamed decoration')}</strong>${item.note ? `<br>${esc(item.note)}` : ''}</p>`).join('')}</section>` : '';
    const packageNoteSection = entry.packageNote?.trim() ? `<section><h3>Package note</h3><p class="package-note">${esc(entry.packageNote.trim())}</p></section>` : '';
    return `<article class="package"><div class="package-top"><div><span class="kicker">${type === 'awards' ? 'AWARD BOARD · AF 1206' : 'EFDP BOARD'} · ${complete ? 'COMPLETE' : 'DRAFT'}</span><h2>${esc(pkg.name)}</h2><p>Grader: ${esc(config.name)} · ${scored + Number(Boolean(entry.packageNote?.trim()))}/${required + 1} required entries complete</p></div><div class="final">FINAL SCORE<strong>${score(complete ? entry.finalScore : null)}</strong></div></div>${sections}${decorationSection}${packageNoteSection}<div class="source-note">Source PDF: ${esc(pkg.name)}. Scores and notes are stored separately from the document.</div></article>`;
  }

  function open({ config, packages, grades }) {
    const type = config.type || 'efdp';
    const completed = packages.filter(pkg => {
      const entry = grades[`${type}:${pkg.id}`] || {};
      const required = type === 'awards' ? awardAreas(config).length : EPB_AREAS.length + 2;
      const scored = type === 'awards' ? awardAreas(config).filter(([key]) => Number(entry.awards?.[key]?.score) >= 6).length : EPB_AREAS.filter(([key]) => Number(entry.epbs?.current?.[key]?.score) >= 6).length + ['previous1', 'previous2'].filter(period => entry.epbs?.[period]?.narrative?.trim()).length;
      return type === 'awards' ? awardComplete(entry, config) : !!entry.finalScore && Boolean(entry.packageNote?.trim()) && scored === required;
    }).length;
    const windowRef = window.open('', '_blank');
    if (!windowRef) return false;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(type.toUpperCase())} review packet</title><style>
      *{box-sizing:border-box}body{font:12px/1.45 Arial,sans-serif;color:#173a3c;margin:0;background:#f4f8f7}.toolbar{position:sticky;top:0;background:#0c5055;color:#fff;padding:12px 22px;display:flex;justify-content:space-between;align-items:center;z-index:1}.toolbar button{background:#fff;color:#075b61;border:0;border-radius:6px;padding:9px 16px;font-weight:bold;cursor:pointer}.packet{width:8.5in;margin:20px auto;background:#fff;padding:.65in;box-shadow:0 4px 24px #1333}.cover{min-height:8.5in;display:flex;flex-direction:column;justify-content:center}.kicker{color:#087b80;font-size:10px;font-weight:bold;letter-spacing:.13em}.cover h1{font-size:35px;margin:12px 0;color:#103c42}.cover p{font-size:14px;color:#516a6b}.cover-box{border-top:4px solid #087b80;background:#eaf7f5;padding:22px;margin-top:22px}.cover-box strong{display:block;font-size:25px}.package{break-before:page;page-break-before:always}.package-top{display:flex;justify-content:space-between;border-bottom:3px solid #087b80;padding-bottom:13px;gap:20px}.package h2{font-size:22px;margin:7px 0}.package-top p{margin:0;color:#526c6d}.final{min-width:105px;text-align:center;background:#eaf7f5;padding:12px;color:#537b7e;font-size:10px;font-weight:bold}.final strong{display:block;color:#087b80;font-size:24px;margin-top:3px}section{margin-top:21px;break-inside:avoid-page}h3{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#087b80;margin:0 0 7px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border-bottom:1px solid #dbe9e7;padding:7px 6px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{font-size:10px;color:#637b7b;background:#f1f8f7;text-transform:uppercase}th:first-child,td:first-child{width:31%}th:nth-child(2),td:nth-child(2){width:9%;text-align:center}.score{font-weight:bold;color:#087b80}.quiet{color:#a0aeae}.package-note{white-space:pre-wrap}.source-note{margin-top:20px;padding-top:9px;border-top:1px solid #dbe9e7;color:#718486;font-size:10px}@page{size:letter;margin:.55in}@media print{body{background:#fff}.toolbar{display:none}.packet{width:auto;margin:0;padding:0;box-shadow:none}.cover{min-height:9in}.package{break-before:page;page-break-before:always}}
    </style></head><body><div class="toolbar"><span>Review packet · ${packages.length} packages</span><button onclick="window.print()">Print all review sheets</button></div><main class="packet"><div class="cover"><span class="kicker">EFDP BOARD DESK · LOCAL REVIEW</span><h1>${type === 'awards' ? 'Award board review packet' : 'EFDP review packet'}</h1><p>Prepared by ${esc(config.name)} on ${esc(new Date().toLocaleDateString())}.</p><div class="cover-box"><strong>${completed} of ${packages.length} complete</strong><span>${packages.length - completed} draft package${packages.length - completed === 1 ? '' : 's'} included for review</span></div><p>This view contains scores, feedback, and package notes. Use the combined PDF meeting packet to print these sheets with all source PDFs in one job.</p></div>${packages.map(pkg => sheet(pkg, grades[`${type}:${pkg.id}`], type, config)).join('')}</main></body></html>`;
    windowRef.document.open(); windowRef.document.write(html); windowRef.document.close();
    return true;
  }
  async function buildCombined({ config, packages, grades, output = 'packet' }) {
    const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib || {};
    if (!PDFDocument) throw new Error('The local PDF library did not load. Refresh the page and try again.');
    const document = await PDFDocument.create();
    const regular = await document.embedFont(StandardFonts.Helvetica);
    const bold = await document.embedFont(StandardFonts.HelveticaBold);
    const teal = rgb(0.03, 0.48, 0.50), dark = rgb(0.09, 0.23, 0.25), gray = rgb(0.37, 0.48, 0.49), pale = rgb(0.90, 0.96, 0.95);
    const type = config.type || 'efdp';
    let page, y, currentName = '';

    function safe(value, font = regular) {
      const replacements = { '\u2013':'-', '\u2014':'-', '\u2018':"'", '\u2019':"'", '\u201c':'"', '\u201d':'"', '\u2026':'...', '\u2022':'*' };
      return Array.from(String(value ?? '').replace(/\r/g, '')).map(char => {
        const next = replacements[char] ?? char;
        try { font.encodeText(next); return next; } catch { return '?'; }
      }).join('');
    }
    function lines(value, width, font, size) {
      const result = [];
      for (const paragraph of safe(value, font).split('\n')) {
        const words = paragraph.split(/\s+/).filter(Boolean);
        if (!words.length) { result.push(''); continue; }
        let line = '';
        for (const word of words) {
          const candidate = line ? `${line} ${word}` : word;
          if (font.widthOfTextAtSize(candidate, size) <= width) { line = candidate; continue; }
          if (line) { result.push(line); line = ''; }
          for (const char of word) {
            if (font.widthOfTextAtSize(line + char, size) > width && line) { result.push(line); line = ''; }
            line += char;
          }
        }
        if (line) result.push(line);
      }
      return result;
    }
    function newPage(title = currentName) {
      page = document.addPage([612, 792]); y = 735;
      page.drawRectangle({ x: 0, y: 781, width: 612, height: 11, color: teal });
      const titleLines = lines(title, 510, bold, 18);
      for (const text of titleLines) { page.drawText(text, { x: 48, y, font: bold, size: 18, color: dark }); y -= 23; }
      page.drawText('EFDP BOARD DESK  |  LOCAL MEETING PACKET', { x: 48, y: 36, font: regular, size: 8, color: gray });
      y -= 10;
    }
    function ensure(height) { if (y - height < 58) newPage(`${currentName} (continued)`); }
    function wrapped(value, { x = 48, width = 516, size = 10, font = regular, color = dark, step = 14 } = {}) {
      for (const text of lines(value, width, font, size)) {
        ensure(step);
        if (text) page.drawText(text, { x, y, font, size, color });
        y -= step;
      }
    }
    function section(title) { ensure(43); y -= 9; wrapped(title.toUpperCase(), { size: 10, font: bold, color: teal, step: 18 }); page.drawLine({ start: { x: 48, y: y + 3 }, end: { x: 564, y: y + 3 }, thickness: 0.6, color: pale }); y -= 6; }
    function scoreRow(label, value, comment) {
      ensure(36);
      wrapped(value === null ? label : `${label}  |  ${value === '' || value === undefined ? 'Unscored' : value}`, { size: 9.5, font: bold, step: 14 });
      if (comment?.trim()) wrapped(comment.trim(), { x: 60, width: 504, size: 9, color: gray, step: 12.5 });
      y -= 5;
    }

    currentName = type === 'awards' ? 'Award board meeting packet' : 'EFDP meeting packet';
    async function appendSource(pkg) {
      if (!pkg.file) throw new Error(`${pkg.name}: source PDF is unavailable.`);
      let source;
      try { source = await PDFDocument.load(await pkg.file.arrayBuffer()); }
      catch (error) { throw new Error(`${pkg.name}: could not read the PDF (${error.message}).`); }
      const copied = await document.copyPages(source, source.getPageIndices());
      const marks = config.pageMarkup?.[`${type}:${pkg.id}`];
      for (const [index, sourcePage] of copied.entries()) {
        const rotation = config.rotations?.[pkg.id]?.[index + 1] || 0;
        if (rotation) sourcePage.setRotation(degrees((sourcePage.getRotation().angle + rotation + 360) % 360));
        for (const mark of marks?.[index + 1] || []) drawMarkup(sourcePage, mark);
        document.addPage(sourcePage);
      }
    }

    function drawMarkup(page, mark) {
      const ink = rgb(13 / 255, 72 / 255, 81 / 255);
      if (mark.type === 'highlight') {
        const [x, y] = mark.start, [ex, ey] = mark.end;
        page.drawRectangle({ x: Math.min(x, ex), y: Math.min(y, ey), width: Math.abs(x - ex), height: Math.abs(y - ey),
          color: rgb(1, 226 / 255, 68 / 255), opacity: .4 });
      } else if (mark.type === 'draw') {
        for (let index = 1; index < mark.points.length; index++) {
          const [x, y] = mark.points[index - 1], [ex, ey] = mark.points[index];
          if (x === ex && y === ey) continue;
          page.drawLine({ start: { x, y }, end: { x: ex, y: ey }, thickness: window.EFDPMarkup.penWidth, color: ink, lineCap: window.PDFLib.LineCapStyle.Round });
        }
      } else if (mark.type === 'text') {
        const { fontSize, lineHeight, padding, noteOpacity } = window.EFDPMarkup;
        const angle = mark.angle * Math.PI / 180;
        const offset = (right, down) => ({
          x: mark.start[0] + right * Math.cos(angle) + down * Math.sin(angle),
          y: mark.start[1] + right * Math.sin(angle) - down * Math.cos(angle),
        });
        const height = mark.lines.length * lineHeight + padding * 2;
        page.drawRectangle({ ...offset(0, height), width: mark.width, height, rotate: degrees(mark.angle), color: rgb(1, 247 / 255, 205 / 255), opacity: noteOpacity });
        for (const [index, line] of mark.lines.entries()) {
          page.drawText(safe(line), { ...offset(padding, padding + fontSize + index * lineHeight), size: fontSize,
            font: regular, color: ink, rotate: degrees(mark.angle) });
        }
      }
    }

    if (output === 'packet') {
      newPage(currentName);
      y -= 8;
      wrapped(`Prepared by ${config.name}  |  ${new Date().toLocaleDateString()}`, { size: 11, color: gray, step: 17 });
      y -= 20;
      page.drawRectangle({ x: 48, y: y - 60, width: 516, height: 72, color: pale });
      wrapped(`${packages.length} packages`, { x: 62, width: 480, size: 18, font: bold, color: teal, step: 25 });
      wrapped('Each package has a review sheet followed by its source PDF pages.', { x: 62, width: 480, size: 10, color: dark, step: 16 });
      y -= 55;
      section('Package order');
      for (const [index, pkg] of packages.entries()) wrapped(`${index + 1}. ${pkg.name}`, { size: 10, step: 17 });

    }

    for (const [index, pkg] of packages.entries()) {
      if (output === 'marked') { await appendSource(pkg); continue; }
      const entry = grades[`${type}:${pkg.id}`] || {};
      currentName = pkg.name;
      newPage(`${index + 1}. ${pkg.name}`);
      wrapped(`${type === 'awards' ? 'AWARD BOARD - AF 1206' : 'EFDP BOARD'}  |  Grader: ${config.name}`, { size: 9, color: teal, step: 16 });
      wrapped(`Final package score: ${(type === 'awards' ? awardComplete(entry, config) : entry.packageNote?.trim() && entry.finalScore) ? entry.finalScore : 'Not finalized'}`, { size: 12, font: bold, step: 20 });
      if (type === 'awards') {
        section('AF 1206 scorecard');
        for (const [key, label] of awardAreas(config)) scoreRow(label, entry.awards?.[key]?.score, entry.awards?.[key]?.comment);
      } else {
        section('Current EPB');
        for (const [key, label] of EPB_AREAS) scoreRow(`${key} - ${label}`, entry.epbs?.current?.[key]?.score, entry.epbs?.current?.[key]?.comment);
        for (const [period, title] of PERIODS.slice(1)) {
          section(`${title} - narrative`);
          wrapped(entry.epbs?.[period]?.narrative || 'No narrative entered', { size: 9.5, step: 13 });
        }
        const decorations = (entry.decorations || []).filter(item => item.name?.trim() || item.note?.trim());
        if (decorations.length) {
          section('Decorations');
          for (const item of decorations) scoreRow(item.name || 'Unnamed decoration', null, item.note);
        }
      }
      if (entry.packageNote?.trim()) {
        section('Package note');
        wrapped(entry.packageNote.trim(), { size: 9.5, step: 13 });
      }
      if (output === 'packet') {
        y -= 8;
        wrapped('SOURCE PDF FOLLOWS', { size: 9, font: bold, color: teal, step: 14 });
        await appendSource(pkg);
      }
    }
    document.setTitle(`${type.toUpperCase()} ${output === 'packet' ? 'meeting packet' : output === 'marked' ? 'annotated PDF' : 'grading summaries'}`);
    document.setAuthor(config.name);
    const bytes = await document.save();
    return new Blob([bytes], { type: 'application/pdf' });
  }
  return { open, buildCombined };
})();
