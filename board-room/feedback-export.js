/* Build searchable member PDFs and package them in a single local download. */
window.FeedbackExport = (() => {
  async function pdfFor(report) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const ink = rgb(.08, .19, .20), teal = rgb(.03, .45, .45), muted = rgb(.31, .42, .43);
    const rule = rgb(.82, .88, .88), amber = rgb(.64, .32, .11);
    const name = report.querySelector('header h2').textContent;
    const subtitle = report.querySelector('header p:last-child').textContent;
    const margin = 34, right = 758;
    pdf.setTitle(name + ' | Member feedback');
    let page, y;

    function safe(value, font) {
      return [...value].map(character => {
        if (/\s/u.test(character)) return ' ';
        try { font.encodeText(character); return character; } catch { return '?'; }
      }).join('');
    }
    function wrap(value, width, size = 10, font = regular) {
      return value.split(/\r?\n/).flatMap(paragraph => {
        const lines = [];
        let line = '';
        for (const word of safe(paragraph, font).split(/ +/).filter(Boolean)) {
          const next = line ? line + ' ' + word : word;
          if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
          if (line) lines.push(line);
          line = '';
          for (const character of word) {
            if (font.widthOfTextAtSize(line + character, size) > width) { lines.push(line); line = ''; }
            line += character;
          }
        }
        return [...lines, line];
      });
    }
    function text(value, x, baseline, size = 10, font = regular, color = ink) {
      page.drawText(safe(value, font), { x, y: baseline, size, font, color });
    }
    function line(x1, y1, x2, y2, color = rule, thickness = .6) {
      page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, color, thickness });
    }
    function newPage() {
      page = pdf.addPage([792, 612]);
      y = 576;
      text('MEMBER DEVELOPMENT REPORT', margin, y, 9, bold, teal);
      y -= 25;
      for (const part of wrap(name, right - margin, 22, bold)) { text(part, margin, y, 22, bold); y -= 24; }
      for (const part of wrap(subtitle, right - margin, 9)) { text(part, margin, y + 7, 9, regular, muted); y -= 12; }
      line(margin, y, right, y);
      y -= 21;
      text(String(pdf.getPageCount()), right - 10, 22, 8, regular, muted);
    }
    function ensure(height) { if (y - height < 34) newPage(); }
    function paragraph(value, x = margin, size = 10) {
      for (const part of wrap(value, right - x, size)) { ensure(13); text(part, x, y, size); y -= 13; }
    }
    function heading(label, detail = '') {
      ensure(42);
      text(label, margin, y, 12, bold);
      if (detail) text(detail, right - regular.widthOfTextAtSize(safe(detail, regular), 9), y, 9, regular, muted);
      y -= 19;
    }
    function chart(figure, top) {
      const width = 164, height = 46, base = top - height;
      const bins = [...figure.querySelectorAll('ol li')];
      const step = width / bins.length;
      line(margin, base, margin + width, base);
      for (const [index, bin] of bins.entries()) {
        const center = margin + (index + .5) * step;
        const bar = bin.querySelector('.snapshot-bar span');
        const barHeight = height * parseFloat(bar.style.getPropertyValue('--bar-height')) / 100;
        if (barHeight) page.drawRectangle({ x: center - 6, y: base, width: 12, height: barHeight, color: teal });
        text(bin.lastElementChild.textContent, center - 5, base - 11, 8);
      }
      const points = figure.querySelector('polyline')?.getAttribute('points').split(' ').map(point => point.split(',').map(Number)) || [];
      const x = value => margin + value / 900 * width;
      const py = value => top - value / 100 * height;
      for (let i = 1; i < points.length; i++) {
        if (i % 4 >= 2) continue;
        const [[x1, y1], [x2, y2]] = [points[i - 1], points[i]];
        line(x(x1), py(y1), x(x2), py(y2), ink, 1);
      }
      const marker = figure.querySelector('.snapshot-member-line');
      if (marker) {
        const position = x(Number(marker.getAttribute('x1')));
        line(position, base, position, top, amber, 1.4);
      }
      for (const [index, bin] of bins.entries()) {
        const bar = bin.querySelector('.snapshot-bar span');
        if (!bar.textContent) continue;
        const center = margin + (index + .5) * step;
        const barHeight = height * parseFloat(bar.style.getPropertyValue('--bar-height')) / 100;
        text(bar.textContent, center - 2, base + barHeight + 3, 7, bold);
      }
      let keyY = base - 23;
      for (const key of figure.querySelectorAll('p')) {
        for (const part of wrap(key.textContent.trim(), width, 8)) { text(part, margin, keyY, 8, regular, muted); keyY -= 10; }
      }
    }

    newPage();
    for (const section of report.querySelectorAll('.feedback-votes')) {
      const figure = section.querySelector('.snapshot-chart');
      ensure(figure ? 135 : 42);
      heading(section.querySelector('h4').textContent, section.querySelector('.feedback-vote-heading span').textContent);
      const chartBottom = y - 95;
      if (figure) chart(figure, y - 7);
      const chartPage = page;
      const scoreX = margin + (figure ? 184 : 0);
      for (const row of section.querySelectorAll('.feedback-vote-list > li')) {
        const comment = [...row.querySelectorAll('p')].map(p => p.textContent.trim()).join('\n');
        ensure(17);
        line(scoreX, y + 9, right, y + 9);
        text(row.querySelector('.feedback-vote-score').textContent, scoreX, y, 10, bold, teal);
        paragraph(comment, scoreX + 33);
        y -= 3;
      }
      if (figure && page === chartPage) y = Math.min(y, chartBottom);
      y -= 9;
    }
    for (const card of report.querySelectorAll('.feedback-leader, .feedback-archive-notes .feedback-topic, .feedback-next')) {
      const label = card.querySelector('h3,h4')?.textContent || 'Leadership feedback';
      heading(label);
      for (const item of card.querySelectorAll('p,li')) paragraph(item.textContent.trim());
      y -= 10;
    }
    return pdf.save();
  }

  function archive(files) {
    const encoder = new TextEncoder();
    const chunks = [], directory = [];
    let offset = 0;
    const table = Uint32Array.from({ length: 256 }, (_, value) => {
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
      return value;
    });
    for (const { name, bytes } of files) {
      const filename = encoder.encode(name);
      let crc = 0xffffffff;
      for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
      crc = (crc ^ 0xffffffff) >>> 0;
      if (offset + bytes.length + 30 + filename.length > 0xffffffff) throw Error('The feedback ZIP exceeds the standard ZIP size limit.');
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(12, 33, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, bytes.length, true);
      local.setUint32(22, bytes.length, true);
      local.setUint16(26, filename.length, true);
      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4, 26));
      central.setUint32(42, offset, true);
      chunks.push(local.buffer, filename, bytes);
      directory.push(central.buffer, filename);
      offset += 30 + filename.length + bytes.length;
    }
    const size = directory.reduce((sum, item) => sum + item.byteLength, 0);
    if (files.length >= 65535 || offset + size > 0xffffffff) throw Error('The feedback ZIP exceeds the standard ZIP size limit.');
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, offset, true);
    return new Blob([...chunks, ...directory, end.buffer], { type: 'application/zip' });
  }

  return { pdfFor, archive };
})();
