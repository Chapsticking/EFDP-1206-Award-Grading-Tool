/* Store markup in PDF page coordinates so screen size and rotation do not change its location. */
window.EFDPMarkup = (() => {
  const ink = '#0d4851', highlight = '#ffe244', paper = '#fff7cd';
  const fontSize = 12, lineHeight = 16, padding = 4, penWidth = 2;
  const noteOpacity = .55, noteLimit = 300;
  const canvases = new WeakMap();

  function textAxes(mark) {
    const angle = mark.angle * Math.PI / 180;
    return [Math.cos(angle), Math.sin(angle)];
  }

  function hit(mark, [x, y], tolerance) {
    if (mark.type === 'draw') {
      return mark.points.slice(1).some(([ex, ey], index) => {
        const [sx, sy] = mark.points[index];
        const dx = ex - sx, dy = ey - sy;
        const lengthSquared = dx * dx + dy * dy;
        const fraction = lengthSquared ? Math.max(0, Math.min(1, ((x - sx) * dx + (y - sy) * dy) / lengthSquared)) : 0;
        return Math.hypot(x - sx - fraction * dx, y - sy - fraction * dy) <= tolerance;
      });
    }
    const [sx, sy] = mark.start;
    if (mark.type === 'highlight') {
      const [ex, ey] = mark.end;
      return x >= Math.min(sx, ex) && x <= Math.max(sx, ex) && y >= Math.min(sy, ey) && y <= Math.max(sy, ey);
    }
    const [cos, sin] = textAxes(mark);
    const right = (x - sx) * cos + (y - sy) * sin;
    const down = (x - sx) * sin - (y - sy) * cos;
    return right >= 0 && right <= mark.width && down >= 0 && down <= mark.lines.length * lineHeight + padding * 2;
  }

  function moveMark(mark, start, end, viewport) {
    let dx = end[0] - start[0], dy = end[1] - start[1];
    let points = mark.type === 'draw' ? mark.points : [mark.start, mark.end];
    if (mark.type === 'text') {
      const [cos, sin] = textAxes(mark);
      const height = mark.lines.length * lineHeight + padding * 2;
      points = [[0, 0], [mark.width, 0], [0, height], [mark.width, height]].map(([right, down]) => [
        mark.start[0] + right * cos + down * sin, mark.start[1] + right * sin - down * cos,
      ]);
    }
    const [x1, y1, x2, y2] = viewport.viewBox;
    const clamp = (delta, low, high) => low <= high ? Math.max(low, Math.min(high, delta)) : delta;
    const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
    dx = clamp(dx, x1 - Math.min(...xs), x2 - Math.max(...xs));
    dy = clamp(dy, y1 - Math.min(...ys), y2 - Math.max(...ys));
    const shift = ([x, y]) => [x + dx, y + dy];
    if (mark.type === 'draw') return { ...mark, points: mark.points.map(shift) };
    if (mark.type === 'highlight') return { ...mark, start: shift(mark.start), end: shift(mark.end) };
    return { ...mark, start: shift(mark.start) };
  }

  function paint(canvas, viewport, marks) {
    const ctx = canvas.getContext('2d');
    const ratio = canvas.width / viewport.width;
    ctx.setTransform(ratio, 0, 0, canvas.height / viewport.height, 0, 0);
    ctx.clearRect(0, 0, viewport.width, viewport.height);
    const point = pair => viewport.convertToViewportPoint(...pair);
    for (const mark of marks) {
      if (mark.type === 'highlight') {
        const [x, y] = point(mark.start), [otherX, otherY] = point(mark.end);
        ctx.fillStyle = highlight;
        ctx.globalAlpha = .4;
        ctx.fillRect(x, y, otherX - x, otherY - y);
        ctx.globalAlpha = 1;
      } else if (mark.type === 'draw') {
        const [first, ...rest] = mark.points;
        ctx.beginPath();
        ctx.moveTo(...point(first));
        for (const pair of rest) ctx.lineTo(...point(pair));
        ctx.strokeStyle = ink;
        ctx.lineWidth = penWidth * viewport.scale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      } else if (mark.type === 'text') {
        ctx.save();
        const [x, y] = point(mark.start);
        const angle = mark.angle * Math.PI / 180;
        const [ux, uy] = point([mark.start[0] + Math.cos(angle), mark.start[1] + Math.sin(angle)]);
        ctx.translate(x, y);
        ctx.rotate(Math.atan2(uy - y, ux - x));
        ctx.scale(viewport.scale, viewport.scale);
        ctx.fillStyle = paper;
        ctx.globalAlpha = noteOpacity;
        ctx.fillRect(0, 0, mark.width, mark.lines.length * lineHeight + padding * 2);
        ctx.globalAlpha = 1;
        ctx.fillStyle = ink;
        ctx.font = `${fontSize}px Arial, sans-serif`;
        mark.lines.forEach((line, i) => ctx.fillText(line, padding, padding + fontSize + i * lineHeight));
        ctx.restore();
      }
    }
  }

  function connect(card, viewport, { mode, read, add, replace, text }) {
    const body = card.querySelector('.scanned-page-body');
    const source = body.querySelector('canvas');
    const canvas = document.createElement('canvas');
    canvas.className = 'pdf-markup-layer';
    canvas.width = canvas.height = 1;
    canvas.setAttribute('aria-hidden', 'true');
    body.append(canvas);
    let gesture;
    const redraw = (draft, original) => {
      const marks = read();
      const display = original ? marks.map(mark => mark === original ? draft : mark) : draft ? [...marks, draft] : marks;
      if (!display.length) {
        if (canvas.width !== 1 || canvas.height !== 1) canvas.width = canvas.height = 1;
        return;
      }
      if (canvas.width !== source.width || canvas.height !== source.height) { canvas.width = source.width; canvas.height = source.height; }
      paint(canvas, viewport, display);
    };
    canvases.set(card, redraw);
    redraw();

    function point(event) {
      const rect = canvas.getBoundingClientRect();
      const rotation = Number(body.dataset.previewRotation) || 0;
      const radians = rotation * Math.PI / 180;
      const cosine = Math.cos(radians), sine = Math.sin(radians);
      const rx = event.clientX - (rect.left + rect.width / 2);
      const ry = event.clientY - (rect.top + rect.height / 2);
      const swapped = rotation % 180 !== 0;
      const width = swapped ? rect.height : rect.width;
      const height = swapped ? rect.width : rect.height;
      const clamp = ratio => Math.min(1, Math.max(0, ratio));
      const x = clamp(0.5 + (cosine * rx + sine * ry) / width) * viewport.width;
      const y = clamp(0.5 + (-sine * rx + cosine * ry) / height) * viewport.height;
      return viewport.convertToPdfPoint(x, y);
    }
    canvas.addEventListener('pointerdown', async event => {
      const tool = mode();
      if (gesture || !tool || event.button !== 0) return;
      event.preventDefault();
      const start = point(event);
      if (tool === 'move') {
        const original = read().findLast(mark => hit(mark, start, 7 / viewport.scale));
        if (!original) return;
        gesture = { id: event.pointerId, start, original };
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (tool === 'delete') {
        const original = read().findLast(mark => hit(mark, start, 7 / viewport.scale));
        if (original && window.confirm('Delete this mark from the page?')) {
          replace(original, null);
          redraw();
        }
        return;
      }
      if (tool === 'text' || tool === 'edit') {
        const original = tool === 'edit' ? read().findLast(mark => mark.type === 'text' && hit(mark, start, 0)) : null;
        if (tool === 'edit' && !original) return;
        const [[x, y], [xx, yy]] = [viewport.convertToPdfPoint(0, 0), viewport.convertToPdfPoint(1, 0)];
        const angle = Math.round(Math.atan2(yy - y, xx - x) * 180 / Math.PI) - (Number(body.dataset.previewRotation) || 0);
        const value = await text(original ? (original.text ?? original.lines.join('\n')) : null);
        if (!value) return;
        const ctx = canvas.getContext('2d');
        ctx.font = `${fontSize}px Arial, sans-serif`;
        const lines = value.split(/\r?\n/).flatMap(paragraph => {
          const wrapped = [];
          let line = '';
          for (const word of paragraph.split(/\s+/)) {
            if (line && ctx.measureText(`${line} ${word}`).width > 235) {
              wrapped.push(line);
              line = '';
            }
            line = line ? `${line} ${word}` : word;
          }
          return [...wrapped, line];
        });
        const width = Math.max(...lines.map(line => ctx.measureText(line).width)) + padding * 2;
        const note = { type: 'text', start: original?.start ?? start, angle: original?.angle ?? angle, text: value, lines, width };
        if (original) replace(original, note);
        else add(note);
        redraw();
        return;
      }
      const draft = tool === 'draw' ? { type: tool, points: [start] } : { type: tool, start, end: start };
      gesture = { id: event.pointerId, draft };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (event.pointerId !== gesture?.id) return;
      const { draft, start, original } = gesture;
      const next = point(event);
      if (original) { redraw(moveMark(original, start, next, viewport), original); return; }
      if (draft.type === 'draw') draft.points.push(next);
      else draft.end = next;
      redraw(draft);
    });
    canvas.addEventListener('pointerup', event => {
      if (event.pointerId !== gesture?.id) return;
      const { draft, start, original } = gesture;
      gesture = null;
      const end = point(event);
      if (original) {
        if (Math.hypot(end[0] - start[0], end[1] - start[1]) > 0.5) replace(original, moveMark(original, start, end, viewport));
        redraw();
        return;
      }
      if (draft.type === 'draw') {
        if (draft.points.length > 1 || Math.hypot(end[0] - draft.points[0][0], end[1] - draft.points[0][1]) > 1) {
          draft.points.push(end);
          add(draft);
        }
      } else if (Math.abs(end[0] - draft.start[0]) > 1 && Math.abs(end[1] - draft.start[1]) > 1) {
        draft.end = end;
        add(draft);
      }
      redraw();
    });
    canvas.addEventListener('lostpointercapture', () => {
      if (gesture) { gesture = null; redraw(); }
    });
  }

  return { connect, redraw: card => canvases.get(card)?.(), fontSize, lineHeight, padding, penWidth, noteOpacity, noteLimit };
})();
