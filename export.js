// Tablo modelini (başlık, sütunlar, satırlar) bir tuvale çizer; PNG / PDF / yazdırma çıktısı buradan üretilir.
// Böylece üç çıktı da ekrandaki tabloyla aynı görünür ve dışarıdan hiçbir kütüphane gerekmez.

const FONT = 'Arial, Helvetica, sans-serif';
const PAD = 6;
const ROW_H = 30;
const HEAD_H = 40;

export function renderCanvas(model, scale = 2) {
  const meas = document.createElement('canvas').getContext('2d');
  const widths = model.columns.map((col, ci) => {
    meas.font = `bold 12px ${FONT}`;
    let w = Math.max(meas.measureText(col.label).width, col.sub ? (meas.font = `10px ${FONT}`, meas.measureText(col.sub).width) : 0);
    for (const row of model.rows) {
      const c = row.cells[ci];
      if (!c) continue;
      meas.font = `${c.bold ? 'bold ' : ''}12px ${FONT}`;
      w = Math.max(w, meas.measureText(c.t || '').width);
      meas.font = `10px ${FONT}`;
      w = Math.max(w, meas.measureText(c.s || '').width);
    }
    return Math.ceil(Math.min(w, col.max || 400)) + PAD * 2;
  });
  const titleH = 46;
  const footH = model.legend?.length ? 34 : 18;
  const W = widths.reduce((a, b) => a + b, 0) + 2;
  const H = titleH + HEAD_H + model.rows.length * ROW_H + footH + 2;

  const cv = document.createElement('canvas');
  cv.width = Math.ceil(W * scale);
  cv.height = Math.ceil(H * scale);
  const g = cv.getContext('2d');
  g.scale(scale, scale);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'middle';

  g.fillStyle = '#111';
  g.font = `bold 18px ${FONT}`;
  g.fillText(model.title, 1, 18);
  if (model.subtitle) {
    g.font = `11px ${FONT}`;
    g.fillStyle = '#555';
    g.fillText(model.subtitle, 1, 36);
  }

  const fit = (txt, w) => {
    if (!txt) return '';
    if (g.measureText(txt).width <= w) return txt;
    while (txt.length > 1 && g.measureText(txt + '…').width > w) txt = txt.slice(0, -1);
    return txt + '…';
  };

  let y = titleH;
  let x = 1;
  model.columns.forEach((col, ci) => {
    g.fillStyle = col.bg || '#1f3a5f';
    g.fillRect(x, y, widths[ci], HEAD_H);
    g.fillStyle = col.fg || '#fff';
    g.font = `bold 12px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(fit(col.label, widths[ci] - PAD), x + widths[ci] / 2, y + (col.sub ? 14 : HEAD_H / 2));
    if (col.sub) {
      g.font = `10px ${FONT}`;
      g.fillText(fit(col.sub, widths[ci] - PAD), x + widths[ci] / 2, y + 29);
    }
    x += widths[ci];
  });
  y += HEAD_H;

  for (const row of model.rows) {
    x = 1;
    row.cells.forEach((c, ci) => {
      const w = widths[ci];
      g.fillStyle = c?.bg || row.bg || '#fff';
      g.fillRect(x, y, w, ROW_H);
      if (c?.warn) {
        g.strokeStyle = '#d00';
        g.lineWidth = 2;
        g.strokeRect(x + 1.5, y + 1.5, w - 3, ROW_H - 3);
      }
      if (c) {
        g.fillStyle = c.fg || '#111';
        g.textAlign = model.columns[ci].align === 'left' ? 'left' : 'center';
        const tx = g.textAlign === 'left' ? x + PAD : x + w / 2;
        g.font = `${c.bold ? 'bold ' : ''}12px ${FONT}`;
        g.fillText(fit(c.t, w - PAD * 2), tx, y + (c.s ? 11 : ROW_H / 2));
        if (c.s) {
          g.font = `10px ${FONT}`;
          g.fillStyle = c.sfg || '#444';
          g.fillText(fit(c.s, w - PAD * 2), tx, y + 23);
        }
      }
      x += w;
    });
    y += ROW_H;
  }

  // Izgara çizgileri
  g.strokeStyle = '#9aa5b1';
  g.lineWidth = 0.6;
  x = 1;
  for (let ci = 0; ci <= widths.length; ci++) {
    g.beginPath();
    g.moveTo(x, titleH);
    g.lineTo(x, y);
    g.stroke();
    x += widths[ci] || 0;
  }
  for (let yy = titleH; yy <= y; yy += yy === titleH ? HEAD_H : ROW_H) {
    g.beginPath();
    g.moveTo(1, yy);
    g.lineTo(W - 1, yy);
    g.stroke();
  }

  // Lejant
  g.textAlign = 'left';
  let lx = 1;
  const ly = y + 16;
  for (const l of model.legend || []) {
    g.font = `11px ${FONT}`;
    const tw = g.measureText(l.t).width;
    g.fillStyle = l.bg;
    g.fillRect(lx, ly - 7, 14, 14);
    g.strokeStyle = '#9aa5b1';
    g.strokeRect(lx, ly - 7, 14, 14);
    g.fillStyle = '#222';
    g.fillText(l.t, lx + 18, ly);
    lx += tw + 34;
  }
  return cv;
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export function downloadPng(model, filename) {
  renderCanvas(model).toBlob((b) => download(b, filename + '.png'), 'image/png');
}

// Tek sayfalık PDF: tuvalin JPEG görüntüsü A4 sayfaya sığdırılır (yatay ya da dikey, hangisi uygunsa).
export async function downloadPdf(model, filename) {
  const cv = renderCanvas(model, 2.5);
  const jpg = new Uint8Array(await (await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.92))).arrayBuffer());
  const land = cv.width >= cv.height;
  const pw = land ? 842 : 595;
  const ph = land ? 595 : 842;
  const m = 20;
  const s = Math.min((pw - 2 * m) / cv.width, (ph - 2 * m) / cv.height);
  const w = cv.width * s;
  const h = cv.height * s;
  const x = (pw - w) / 2;
  const y = ph - m - h;

  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let len = 0;
  const push = (p) => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); len += b.length; };
  const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  const content = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im0 Do Q`;

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  obj(3, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
  obj(4, () => {
    push(`<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
    push(jpg);
    push('\nendstream');
  });
  obj(5, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  const xref = len;
  push(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  download(new Blob(parts, { type: 'application/pdf' }), filename + '.pdf');
}

export function printModel(model) {
  const cv = renderCanvas(model, 2.5);
  const land = cv.width >= cv.height;
  const box = document.getElementById('print-area');
  box.innerHTML = '';
  const img = new Image();
  img.src = cv.toDataURL('image/png');
  box.appendChild(img);
  let st = document.getElementById('print-page-style');
  if (!st) {
    st = document.createElement('style');
    st.id = 'print-page-style';
    document.head.appendChild(st);
  }
  st.textContent = `@page { size: A4 ${land ? 'landscape' : 'portrait'}; margin: 8mm; }`;
  img.onload = () => setTimeout(() => window.print(), 50);
}
