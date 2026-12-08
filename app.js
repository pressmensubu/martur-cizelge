import { downloadPng, downloadPdf, printModel } from './export.js';

const TR = 'tr-TR';
const up = (s) => String(s).toLocaleUpperCase(TR);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const PALETTE = ['#cfe3ff', '#ffe0bd', '#d2f0cd', '#f6d1e6', '#fff0a8', '#ddd6f8', '#c6eeee', '#f3d4c6', '#e3e9bd', '#e4e4e4'];
const YAT_BG = '#e3e8ee';
const CANCEL_BG = '#fde3e0';
const lighten = (hex, f = 0.55) => '#' + [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16);
  return Math.round(c + (255 - c) * f).toString(16).padStart(2, '0');
}).join('');

const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const VIEWS = ['genel', 'duzenle', 'seferler', 'araclar'];
// eff: Seferler/Araçlar sayfasında değişikliklerin geçerli olacağı tarih (varsayılan bugün)
const st = { month: TODAY.slice(0, 7), view: 'genel', mode: 'arac', d: null, from: null, to: null, eff: TODAY };
const usesEff = () => ['seferler', 'araclar'].includes(st.view);

// ---------- Yardımcılar ----------
const dt = (s) => new Date(s + 'T00:00:00Z');
const monthName = (m) => up(dt(m + '-01').toLocaleDateString(TR, { month: 'long', timeZone: 'UTC' }));
const year = (m) => m.slice(0, 4);
const dayName = (s) => up(dt(s).toLocaleDateString(TR, { weekday: 'long', timeZone: 'UTC' }));
const fmtDate = (s) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
const isWeekend = (s) => [0, 6].includes(dt(s).getUTCDay());
const dayLabel = (n) => (n === 0 ? 'aynı gün' : n === 1 ? 'ertesi gün' : `${n} gün sonra`);
const dayTime = (n, t) => (t ? (n === 0 ? t : `${dayLabel(n)} ${t}`) : (n === 0 ? '—' : dayLabel(n)));
const roadDays = (r) => r.ret_arr_day + 1;
const MODE_LABEL = { tur: 'Turda', sabit: 'Sabit', pasif: 'Pasif' };
const MODE_BG = { tur: undefined, sabit: '#2f6b4a', pasif: '#7c8794' };
const modeSel = (attr, val) => `<select ${attr}>${Object.entries(MODE_LABEL)
  .map(([k, l]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
const dateCell = (date) => ({ t: fmtDate(date), s: date === TODAY ? 'bugün' : '', sfg: '#b36b00', bold: true });
function vehicleSub(v) {
  if (v.mode === 'tur') return '';
  if (v.mode === 'pasif') return 'pasif';
  const r = v.route_id && st.d.rById.get(v.route_id);
  return r ? `sabit · ${r.name}` : 'sabit';
}
const restLabel = (n) => (n === 0 ? 'Yok — vardığı gün çıkar' : n === 1 ? 'Var — ertesi gün çıkar' : `${n} gün yat`);
const shiftMonth = (m, k) => {
  const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1));
  return d.toISOString().slice(0, 7);
};
const monthEnd = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = err ? 'err' : '';
  t.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.hidden = true), err ? 6000 : 2500);
}

// Bu sayfanın kimliği: kendi yaptığımız değişikliğin bildirimini ayırt etmek için
const CLIENT_ID = Math.random().toString(36).slice(2, 12);

// İnternet yayını (GitHub Pages): yalnız okunur kopya. Veri sunucu yerine veri/<ay>.json dosyalarından okunur.
const STATIC = !!window.STATIK;

async function api(path, method = 'GET', body) {
  if (STATIC) {
    const m = /[?&]m=(\d{4}-\d{2})/.exec(path)?.[1];
    const r = await fetch(`veri/${m}.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${m ? monthName(m) + ' ' + year(m) : 'Bu ay'} için yayınlanmış çizelge yok.`);
    return r.json();
  }
  const r = await fetch(path, {
    method,
    headers: { 'X-Client-Id': CLIENT_ID, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'İşlem başarısız.');
  return j;
}
async function act(fn, okMsg) {
  try {
    const r = await fn();
    if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg);
    await load();
    return r;
  } catch (e) {
    toast(e.message, true);
    await load();
  }
}

// ---------- Yükleme ve yönlendirme ----------
function readHash() {
  const [m, v] = location.hash.slice(1).split('/');
  if (/^\d{4}-\d{2}$/.test(m || '')) st.month = m;
  if (VIEWS.includes(v)) st.view = v;
}
function writeHash() {
  const h = `#${st.month}/${st.view}`;
  if (location.hash !== h) history.pushState(null, '', h);
}

async function load() {
  st.pending = false;
  try {
    const d = await api('/api/month?m=' + st.month + (usesEff() ? '&at=' + st.eff : ''));
    d.viewKey = usesEff();
    d.rById = new Map(d.routes.map((r) => [r.id, r]));
    d.vById = new Map(d.vehicles.map((v) => [v.id, v]));
    // Renk seferin kimliğine bağlı: sıra değişse de aynı sefer aynı renkte kalır
    d.color = new Map([...d.routes].sort((a, b) => a.id - b.id).map((r, i) => [r.id, PALETTE[i % PALETTE.length]]));
    d.vis = d.visibleRoutes.map((id) => d.rById.get(id));
    d.warnKey = new Set(d.warnings.map((w) => w.date + '|' + w.vehicle));
    d.hasOther = d.days.some((x) => x.yat.other?.length);
    st.d = d;
  } catch (e) {
    toast(e.message, true);
  }
  render();
}

// ---------- Tablo modelleri (ekran, PNG, PDF ve yazıcı aynı modeli kullanır) ----------
function routeGridModel(edit) {
  const d = st.d;
  const cols = [{ label: 'TARİH' }, { label: 'GÜN' }];
  const spec = [];
  for (const r of d.vis) {
    // Ay içinde başlayan / biten seferde başlıkta tarih yazılır
    const act = d.days.filter((x) => !x.off[r.id]).map((x) => x.date);
    const span = !act.length ? 'pasif'
      : act[0] > d.days[0].date ? `${fmtDate(act[0]).slice(0, 5)} itibarıyla`
        : act.at(-1) < d.days.at(-1).date ? `${fmtDate(act.at(-1)).slice(0, 5)} tarihine kadar` : '';
    const modeTxt = act.length && r.mode === 'sabit' ? 'sabit' : '';
    const sub = [span, modeTxt, r.dep_time ? r.dep_time + ' kalkış' : ''].filter(Boolean).join(' · ');
    cols.push({ label: r.name, sub, bg: !act.length ? MODE_BG.pasif : modeTxt ? MODE_BG.sabit : undefined });
    spec.push({ type: 'route', r });
    if (r.rest > 0 || d.days.some((x) => x.yat[r.id]?.length)) {
      cols.push({ label: 'YAT', sub: r.name + ' sonrası', bg: '#5f6b7a', cls: 'yat', max: 260 });
      spec.push({ type: 'yat', r });
    }
  }
  if (d.hasOther) {
    cols.push({ label: 'BEKLEYEN', sub: 'sırası gelmeyen', bg: '#5f6b7a', cls: 'yat', max: 260 });
    spec.push({ type: 'other' });
  }
  const rows = d.days.map((day) => {
    const cells = [dateCell(day.date), { t: dayName(day.date) }];
    for (const sp of spec) {
      if (sp.type === 'route') {
        const vid = day.cells[sp.r.id];
        const v = vid ? d.vById.get(vid) : null;
        const ov = day.rest[sp.r.id];
        const cancel = day.cancel[sp.r.id];
        // O gün bu sefer yok (henüz başlamamış, kaldırılmış ya da pasif)
        if (!v && cancel === undefined && day.off[sp.r.id]) {
          cells.push({ t: '—', fg: '#9aa5b1', bg: '#f1f3f5', cls: 'off', edit: edit ? { routeId: sp.r.id, vid: null } : null });
          continue;
        }
        if (!v && cancel !== undefined) {
          const cv = d.vById.get(day.cancelVehicle?.[sp.r.id]);
          cells.push({ t: cv?.plate || 'İPTAL', s: cv ? 'İPTAL' + (cancel ? ': ' + cancel : '') : cancel, fg: '#b3261e', sfg: '#b3261e', bg: CANCEL_BG, bold: true,
            edit: edit ? { routeId: sp.r.id, vid: null } : null });
          continue;
        }
        cells.push({
          t: v ? v.plate : '',
          s: v && ov != null && ov !== sp.r.rest ? (ov === 0 ? 'yat yok' : ov === 1 ? 'yat var' : `${ov} gün yat`) : '',
          sfg: '#8a1c14',
          cls: edit && v && day.manual[sp.r.id] ? 'manual' : '',
          bg: v ? d.color.get(sp.r.id) : undefined,
          warn: !!v && d.warnKey.has(day.date + '|' + vid),
          empty: !v && !day.off[sp.r.id],
          edit: edit ? { routeId: sp.r.id, vid } : null,
          bold: true,
        });
      } else {
        const ids = (sp.type === 'other' ? day.yat.other : day.yat[sp.r.id]) || [];
        cells.push({ t: ids.map((id) => d.vById.get(id).plate).join(', '), cls: 'yat', fg: '#3d4a5a' });
      }
    }
    return { date: day.date, cells };
  });
  return {
    title: `${monthName(st.month)} ${year(st.month)} — SEFER ÇİZELGESİ`,
    subtitle: `Oluşturma: ${new Date().toLocaleString(TR)}`,
    columns: cols,
    rows,
    legend: [...d.vis.map((r) => ({ t: r.name, bg: d.color.get(r.id) })),
      ...(d.days.some((x) => Object.keys(x.cancel).length) ? [{ t: 'İPTAL (sefer yapılmadı)', bg: CANCEL_BG }] : [])],
  };
}

function vehicleModel() {
  const d = st.d;
  const vs = d.vehicles.filter((v) => v.inMonth || d.status[v.id].some(Boolean));
  const cols = [{ label: 'TARİH' }, { label: 'GÜN' }, ...vs.map((v) => ({
    label: v.plate, sub: vehicleSub(v), bg: MODE_BG[v.mode],
  }))];
  const rows = d.days.map((day, i) => ({
    date: day.date,
    cells: [dateCell(day.date), { t: dayName(day.date) }, ...vs.map((v) => {
      const s = d.status[v.id][i];
      if (!s) return { t: '' };
      if (s.t === 'yat') return { t: 'YAT', bg: YAT_BG, fg: '#3d4a5a' };
      const r = d.rById.get(s.r);
      if (s.t === 'cancel') {
        return { t: r.name, s: 'İPTAL' + (s.reason ? ': ' + s.reason : ''), bg: CANCEL_BG, fg: '#b3261e', sfg: '#b3261e', bold: true };
      }
      if (s.t === 'trip') {
        return { t: r.name, s: s.tm ? s.tm + ' kalkış' : '', bg: d.color.get(r.id), bold: true,
          warn: d.warnKey.has(day.date + '|' + v.id) };
      }
      // Aşama ve saat o günkü sefer ayarından (sunucu hesaplar)
      let sub = { back: `${s.at || ''} varış ${s.tm || ''}`.trim(), go: 'gidiş yolunda', at: 'varış durağında', ret: 'dönüş yolunda' }[s.ph];
      if (s.y) sub += ' · yat';
      return { t: '↩ ' + r.name, s: sub, bg: lighten(d.color.get(r.id)), fg: '#3d4a5a' };
    })],
  }));
  return {
    title: `${monthName(st.month)} ${year(st.month)} — GENEL (ARAÇ BAZLI)`,
    subtitle: `Oluşturma: ${new Date().toLocaleString(TR)}   ·   ↩ açık renk: araç yolda / dönüşte   ·   YAT: araç dinleniyor`,
    columns: cols,
    rows,
    legend: [...d.vis.filter((r) => r.inMonth).map((r) => ({ t: r.name, bg: d.color.get(r.id) })), { t: 'YAT', bg: YAT_BG },
      ...(d.days.some((x) => Object.keys(x.cancel).length) ? [{ t: 'İPTAL (sefer yapılmadı)', bg: CANCEL_BG }] : [])],
  };
}

function routesModel() {
  const d = st.d;
  const cols = ['SIRA', 'SEFER', 'KALKIŞ DURAĞI', 'VARIŞ DURAĞI', 'KALKIŞ', 'VARIŞ', 'DÖNÜŞ KALKIŞ', 'DÖNÜŞ VARIŞ', 'YOLDA', 'YAT', 'DURUM']
    .map((label) => ({ label }));
  const rows = d.routes.map((r, i) => ({
    cells: [{ t: String(i + 1) }, { t: r.name, bold: true, bg: d.color.get(r.id) }, { t: r.origin }, { t: r.destination },
      { t: r.dep_time || '—' }, { t: dayTime(r.arr_day, r.arr_time) }, { t: dayTime(r.ret_dep_day, r.ret_dep_time) },
      { t: dayTime(r.ret_arr_day, r.ret_arr_time) }, { t: `${roadDays(r)} gün` }, { t: restLabel(r.rest) },
      { t: MODE_LABEL[r.mode], fg: r.mode === 'tur' ? undefined : MODE_BG[r.mode], bold: r.mode !== 'tur' }],
  }));
  return { title: 'SEFERLER VE SAATLER', subtitle: `Tur süresi: ${d.cycle} gün`, columns: cols, rows };
}

// ---------- HTML çizimi ----------
function tableHtml(model) {
  const head = model.columns.map((c, i) => `<th class="${i === 0 ? 'date' : ''} ${c.cls || ''}" ${c.bg ? `style="background:${c.bg}"` : ''}>${esc(c.label)}${c.sub ? `<small>${esc(c.sub)}</small>` : ''}</th>`).join('');
  const body = model.rows.map((row) => {
    const trc = [row.date === TODAY ? 'today' : '', row.date && isWeekend(row.date) ? 'weekend' : ''].join(' ');
    return `<tr class="${trc}" data-date="${row.date || ''}">${row.cells.map((c, i) => {
      const cls = [i === 0 ? 'date' : '', c.cls || '', c.warn ? 'warn' : '', c.empty && c.edit ? 'empty' : '', c.edit ? 'edit' : ''].join(' ');
      const style = [c.bg ? `background:${c.bg}` : '', c.fg ? `color:${c.fg}` : '', c.bold && i > 1 ? 'font-weight:bold' : ''].filter(Boolean).join(';');
      const data = c.edit ? ` data-route="${c.edit.routeId}"` : '';
      return `<td class="${cls}"${style ? ` style="${style}"` : ''}${data}>${esc(c.t)}${c.s ? `<small${c.sfg ? ` style="color:${c.sfg}"` : ''}>${esc(c.s)}</small>` : ''}</td>`;
    }).join('')}</tr>`;
  }).join('');
  return `<div class="tbl-wrap"><table class="grid"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

const exportButtons = () => `
  <button data-x="print">🖨 Yazdır</button>
  <button data-x="pdf">PDF indir</button>
  <button data-x="png">PNG indir</button>`;
function bindExport(modelFn, fname) {
  $$('[data-x]').forEach((b) => b.addEventListener('click', () => {
    const m = modelFn();
    if (b.dataset.x === 'print') printModel(m);
    if (b.dataset.x === 'pdf') downloadPdf(m, fname);
    if (b.dataset.x === 'png') downloadPng(m, fname);
  }));
}

function legendHtml(model) {
  return model.legend ? `<div class="legend">${model.legend.map((l) => `<span><i style="background:${l.bg}"></i>${esc(l.t)}</span>`).join('')}</div>` : '';
}

function render() {
  closePicker();
  // Yeniden çizimde kaydırma konumu korunur (aynı sayfa ve ay ise)
  const key = st.view + '|' + st.month + '|' + st.mode;
  const wrap = $('.tbl-wrap');
  const keep = render.key === key ? { x: wrap?.scrollLeft, y: wrap?.scrollTop, win: window.scrollY } : null;
  render.key = key;
  st.dirty = false;
  renderView();
  if (keep) {
    const w = $('.tbl-wrap');
    if (w) { w.scrollLeft = keep.x || 0; w.scrollTop = keep.y || 0; }
    window.scrollTo(0, keep.win);
  }
}

function renderView() {
  const d = st.d;
  const mn = monthName(st.month);
  $('#month').value = st.month;
  if (STATIC && st.view === 'duzenle') st.view = 'genel';
  $('#tabs').innerHTML = [
    ['genel', `${mn} GENEL`], ...(STATIC ? [] : [['duzenle', `${mn}${d?.admin ? '' : ' 🔒'}`]]), ['seferler', 'SEFERLER & SAATLER'], ['araclar', 'ARAÇLAR'],
  ].map(([v, t]) => `<a href="#${st.month}/${v}" class="${st.view === v ? 'on' : ''}">${esc(t)}</a>`).join('');
  $('#auth').innerHTML = STATIC ? '' : d?.admin ? '<button id="logout">Çıkış</button>' : '<button id="loginBtn">Düzenleme girişi</button>';
  $('#logout')?.addEventListener('click', () => act(() => api('/api/logout', 'POST', {}), 'Çıkış yapıldı.'));
  renderHistory();
  $('#loginBtn')?.addEventListener('click', () => { st.view = 'duzenle'; writeHash(); render(); });
  if (!d) return;
  ({ genel: viewGenel, duzenle: viewEdit, seferler: viewRoutes, araclar: viewVehicles })[st.view]();
}

// ---------- GENEL (personel) ----------
function viewGenel() {
  const mn = monthName(st.month);
  const modelFn = () => (st.mode === 'arac' ? vehicleModel() : routeGridModel(false));
  const model = modelFn();
  $('#main').innerHTML = `
    <div class="bar">
      <h1>${esc(mn)} ${year(st.month)} GENEL</h1>
      <div class="seg">
        <button data-mode="arac" class="${st.mode === 'arac' ? 'on' : ''}">Araç bazlı</button>
        <button data-mode="sefer" class="${st.mode === 'sefer' ? 'on' : ''}">Sefer bazlı</button>
      </div>
      <span class="sp"></span>${exportButtons()}
    </div>
    ${st.d.days.some((x) => Object.keys(x.cells).length) ? tableHtml(model) : `<div class="panel">Bu ay için henüz sefer girilmemiş.</div>`}
    ${legendHtml(model)}`;
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => { st.mode = b.dataset.mode; render(); }));
  bindExport(modelFn, `${mn}_${year(st.month)}_GENEL${st.mode === 'arac' ? '' : '_SEFER'}`);
}

// ---------- Düzenleme ----------
function loginHtml() {
  return `<div class="panel login"><h2>Düzenleme girişi</h2>
    <p class="muted">Çizelgeyi değiştirmek için düzenleme şifresini girin.</p>
    <form id="loginForm"><input type="password" id="pw" autocomplete="current-password" placeholder="Şifre" autofocus>
    <button class="primary" style="width:100%">Giriş</button></form></div>`;
}
function bindLogin() {
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/login', 'POST', { password: $('#pw').value });
      toast('Giriş yapıldı.');
      await load();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

function viewEdit() {
  const d = st.d;
  if (!d.admin) {
    $('#main').innerHTML = loginHtml();
    bindLogin();
    return;
  }
  const mn = monthName(st.month);
  const firstEmpty = d.days.find((day) => d.vis.some((r) => !day.off[r.id] && !day.cells[r.id] && day.cancel[r.id] === undefined))?.date;
  if (!st.from || st.from.slice(0, 7) !== st.month) st.from = firstEmpty || st.month + '-01';
  if (!st.to || st.to.slice(0, 7) !== st.month) st.to = monthEnd(st.month);
  const model = routeGridModel(true);
  const warn = d.warnings.length
    ? `<ul class="warn-list">${d.warnings.map((w) => `<li><b>${fmtDate(w.date)}</b> — ${esc(d.vById.get(w.vehicle).plate)}: ${esc(w.msg)}</li>`).join('')}</ul>`
    : '<span class="ok">Çakışma yok.</span>';
  $('#main').innerHTML = `
    <div class="bar"><h1>${esc(mn)} ${year(st.month)} — Düzenleme</h1><span class="sp"></span>${exportButtons()}</div>
    <div class="panel">
      <h2>Otomatik planlama</h2>
      <div class="row">
        <label>Başlangıç <input type="date" id="pfrom" value="${st.from}"></label>
        <label>Bitiş <input type="date" id="pto" value="${st.to}"></label>
        <button class="primary" id="fill">Boş hücreleri doldur</button>
        <button id="regen" title="Programın yazdığı hücreleri yeniden hesaplar; sizin elle girdiğiniz hücreler korunur">Yeniden planla</button>
        <button class="danger" id="clear">Bu aralığı temizle</button>
      </div>
      <p class="muted"><b>Turda</b> olan araçlar tablodaki sırayı izler: bir seferden sonra sağdaki <b>turdaki</b> sefere geçer, sondan sonra başa döner.
        <b>Sabit</b> seferlere yalnız o sefere bağlı sabit araçlar sırayla yazılır. <b>Pasif</b> araç ve seferler otomatik planlamaya girmez.
        Sefer sırası ve yatlar <a href="#${st.month}/seferler">Seferler & Saatler</a> sayfasından ayarlanır.
        Hücreye tıklayınca plaka listesi açılır; araç o gün başka seferdeyse yerleri değiştirilir. Aynı listeden <b>yalnız o sefer için</b> yat konup kaldırılabilir.
        <br>Sol kenarı <span style="border-left:4px solid #1f3a5f;padding-left:4px">koyu çizgili</span> hücreler elle girilmiştir.
        Bir değişiklikten sonra <b>Yeniden planla</b>ya basarsanız program sonraki günleri buna göre yeniden hesaplar, elle girdiklerinize dokunmaz.</p>
    </div>
    ${capacityHtml()}
    <div class="panel"><h2>Uyarılar (${d.warnings.length})</h2>${warn}${emptyListHtml()}</div>
    ${tableHtml(model)}
    ${legendHtml(model)}`;

  $('#pfrom').addEventListener('change', (e) => (st.from = e.target.value));
  $('#pto').addEventListener('change', (e) => (st.to = e.target.value));
  const range = () => ({ from: st.from, to: st.to, label: `${fmtDate(st.from)} – ${fmtDate(st.to)}` });
  $('#fill').addEventListener('click', () => {
    const r = range();
    act(() => api('/api/generate', 'POST', { from: r.from, to: r.to, mode: 'fill' }),
      (x) => `${x.added} sefer yazıldı${x.empty ? `, ${x.empty} hücre boş kaldı` : ''}.`);
  });
  $('#regen').addEventListener('click', () => {
    const r = range();
    previewThen('POST', '/api/generate', { from: r.from, to: r.to, mode: 'replan' },
      `Yeniden planla: ${r.label}`, (x) => `${x.added} sefer yeniden yazıldı${x.empty ? `, ${x.empty} hücre boş kaldı` : ''}.`,
      'Programın yazdığı hücreler sıraya göre yeniden hesaplanır; elle girdiğiniz hücreler korunur.');
  });
  $('#clear').addEventListener('click', () => {
    const r = range();
    previewThen('POST', '/api/clear', { from: r.from, to: r.to }, `Temizle: ${r.label}`, (x) => `${x.removed} atama silindi.`,
      'Bu aralıktaki tüm sefer atamaları ve iptaller silinir.');
  });
  // Denge önerileri: bir seferin yatını bir tarihten itibaren artır / azalt
  $$('[data-cap-route]').forEach((b) => b.addEventListener('click', () => {
    const id = +b.dataset.capRoute;
    const rest = +b.dataset.rest;
    const from = b.dataset.from;
    const name = d.rById.get(id).name;
    previewThen('PUT', '/api/routes/' + id, { rest, from },
      `${name}: yat ${restLabel(rest).toLocaleLowerCase(TR)} — ${fmtDate(from)} tarihinden itibaren`, 'Yat değiştirildi.');
  }));
  bindExport(() => routeGridModel(false), `${mn}_${year(st.month)}`);

  $$('td.edit').forEach((td) => td.addEventListener('click', () => openCell(td)));
}

// Planlanmış günlerin arasında kalan boş seferler (ay sonundaki henüz planlanmamış günler hariç)
function emptyListHtml() {
  const d = st.d;
  const lastFilled = d.days.findLastIndex((x) => Object.keys(x.cells).length);
  const list = [];
  d.days.slice(0, lastFilled + 1).forEach((day) => d.vis.forEach((r) => {
    if (!day.off[r.id] && !day.cells[r.id] && day.cancel[r.id] === undefined) list.push(`${fmtDate(day.date).slice(0, 5)} ${r.name}`);
  }));
  if (!list.length) return '';
  return `<p style="margin:8px 0 0;color:#8a1c14"><b>Boş seferler (${list.length}):</b> ${esc(list.join(' · '))}
    <br><span class="muted">Bu günlerde sırası gelen araç yok (yat, sıra değişikliği ya da sabit araç eksikliği yüzünden). Hücreye tıklayıp boştaki ya da pasif bir aracı yazabilirsiniz.</span></p>`;
}

// ---------- Araç / sefer dengesi ----------
// Tur süresi (bir aracın bütün tur seferlerini ve yatlarını bitirdiği gün sayısı) = her gün her tur seferinin dolması
// için gereken araç sayısı. Turdaki araç fazlaysa fazlası ek yat olur; azsa boş sefer çıkar.
function balanceText(c) {
  const diff = c.tur - c.cycle;
  if (!c.cycle) return { cls: 'muted', t: 'Turda sefer yok.' };
  if (diff === 0) return { cls: 'ok', t: 'Denge tam: her gün her sefer dolar, ek yat yok.' };
  if (diff > 0) return { cls: 'info', t: `${diff} araç fazla: turda toplam ${diff} gün ek yat düşer.` };
  return { cls: 'bad', t: `${-diff} araç eksik: her ${c.cycle} günde ${-diff} sefer boş kalır.` };
}
function capacityHtml() {
  const d = st.d;
  const segs = d.capacity;
  const items = segs.map((c) => {
    const span = segs.length > 1 ? `<b>${fmtDate(c.from).slice(0, 5)} – ${fmtDate(c.to).slice(0, 5)}</b> · ` : '';
    const b = balanceText(c);
    const diff = c.tur - c.cycle;
    // Öneri düğmeleri yalnız bugün ve sonrası için (geçmiş günler değiştirilmez)
    const from = c.from > TODAY ? c.from : TODAY;
    let tips = '';
    if (c.to > TODAY && diff > 0) {
      tips = `<div class="cap-tips">Ek yatı nereye verelim? (${fmtDate(from)} tarihinden itibaren)
        ${c.routes.map((r) => `<button class="small" data-cap-route="${r.id}" data-rest="${r.rest + 1}" data-from="${from}">${esc(r.name)} +1 yat</button>`).join('')}
        <span class="muted">Seçmezseniz program ek günü sırası gelen araca kendisi verir.</span></div>`;
    } else if (c.to > TODAY && diff < 0) {
      const withRest = c.routes.filter((r) => r.rest > 0);
      tips = `<div class="cap-tips">${withRest.length ? `Yat kaldırın (${fmtDate(from)} tarihinden itibaren):
        ${withRest.map((r) => `<button class="small" data-cap-route="${r.id}" data-rest="${r.rest - 1}" data-from="${from}">${esc(r.name)} −1 yat</button>`).join('')} ya da` : ''}
        <a href="#${st.month}/araclar">Araçlar</a> sayfasından tura araç ekleyin.</div>`;
    }
    const sabit = c.sabitNeed || c.sabit ? ` · Sabit seferler ${c.sabitNeed} araç ister, sabit araç ${c.sabit}` : '';
    return `<div class="cap-item">${span}Tur süresi <b>${c.cycle} gün</b> · Turdaki araç <b>${c.tur}</b>${sabit}
      — <span class="${b.cls}">${b.t}</span>${tips}</div>`;
  }).join('');
  return `<div class="panel cap"><h2>Araç / sefer dengesi</h2>${items}
    <p class="muted" style="margin:6px 0 0">Boş hücre: <b>${d.emptyCells}</b>${d.emptyCells ? ` — denge tam olsa da bir değişiklikten (yeni araç, yeni sefer, yat
    değişikliği, iptal) sonra sıra oturana kadar boş sefer çıkabilir; bunları hücreye tıklayıp pasif bir araçla doldurabilirsiniz` : ''}. Tur süresi = her seferin yolda + yatta geçen günlerinin toplamı;
    her gün bütün seferlerin dolması için turda bu kadar araç gerekir.</p></div>`;
}

// ---------- Önizleme ----------
// Seferler, araçlar ve planlama değişiklikleri kaydedilmeden önce çizelgeye etkisi gösterilir.
async function previewThen(method, path, body, title, okMsg, note = '') {
  let pv;
  try {
    pv = await api('/api/preview', 'POST', { method, path, body });
  } catch (e) {
    toast(e.message, true);
    return;
  }
  openModal(title, previewHtml(pv, note), () => act(() => api(path, method, body), okMsg));
}
function previewHtml(pv, note) {
  const row = (label, a, b, goodDown = true) => {
    const cls = a === b ? '' : (b < a) === goodDown ? 'ok' : 'bad';
    return `<tr><td>${label}</td><td>${a}</td><td class="${cls}"><b>${b}</b></td></tr>`;
  };
  const cb = pv.capBefore;
  const ca = pv.capAfter;
  const bal = balanceText(ca);
  const dates = pv.dates.slice(0, 8).map((x) => fmtDate(x).slice(0, 5)).join(', ') + (pv.dates.length > 8 ? ' …' : '');
  return `${note ? `<p>${esc(note)}</p>` : ''}
    <p><b>${fmtDate(pv.from)}</b> tarihinden itibaren geçerli. Önceki günler ve geçmiş aylar değişmez.</p>
    <p>${pv.changed ? `Çizelgede <b>${pv.changed}</b> hücre değişecek (${fmtDate(pv.from)} – ${fmtDate(pv.to)}).<br><span class="muted">Değişen günler: ${dates}</span>`
      : 'Çizelgede hiçbir hücre değişmiyor.'}</p>
    <table class="pv"><thead><tr><th>${fmtDate(pv.from).slice(0, 5)} – ${fmtDate(pv.to).slice(0, 5)}</th><th>Şimdi</th><th>Sonra</th></tr></thead><tbody>
      ${row('Boş sefer', pv.before.empty, pv.after.empty)}
      ${row('Yat (araç-gün)', pv.before.yat, pv.after.yat, false)}
      ${row('Uyarı', pv.before.warnings, pv.after.warnings)}
      ${row('Tur süresi (gün)', cb.cycle, ca.cycle, false)}
      ${row('Turdaki araç', cb.tur, ca.tur, false)}
    </tbody></table>
    <p class="${bal.cls}" style="margin-bottom:0">${esc(bal.t)}</p>`;
}
function openModal(title, html, onOk) {
  closeModal();
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" role="dialog"><h2>${esc(title)}</h2><div class="modal-body">${html}</div>
    <div class="modal-btns"><button data-m="no">Vazgeç</button><button class="primary" data-m="ok">Uygula</button></div></div>`;
  document.body.appendChild(bg);
  const done = (ok) => { closeModal(); if (ok) onOk(); };
  bg.addEventListener('click', (e) => {
    if (e.target === bg || e.target.dataset.m === 'no') done(false);
    if (e.target.dataset.m === 'ok') done(true);
  });
  const key = (e) => {
    if (e.key === 'Escape') done(false);
    if (e.key === 'Enter') { e.preventDefault(); done(true); }
  };
  document.addEventListener('keydown', key);
  closeModal.fn = () => { document.removeEventListener('keydown', key); bg.remove(); };
  bg.querySelector('[data-m=ok]').focus();
}
function closeModal() {
  const was = !!closeModal.fn;
  closeModal.fn?.();
  closeModal.fn = null;
  if (was && st.pending) setTimeout(liveReload, 0);
}

// Bir aracın / seferin verilen gündeki durumu (tarihli ayarlardan)
const modeAt = (x, date) => {
  let cur = null;
  for (const v of x.versions || []) if (v.valid_from <= date) cur = v;
  return cur ? cur.mode : 'pasif';
};
// Seferler/Araçlar tablosunda: bu ayarın ne zamandan beri geçerli olduğu ve sonraki planlı değişiklik
function versionNote(x) {
  const vs = x.versions || [];
  const cur = vs.filter((v) => v.valid_from <= st.eff).at(-1);
  const next = vs.find((v) => v.valid_from > st.eff);
  const parts = [];
  if (cur && cur.valid_from !== '0000-01-01') parts.push(`${fmtDate(cur.valid_from)} tarihinden beri`);
  if (next) parts.push(`${fmtDate(next.valid_from)} tarihinde değişiyor${next.mode !== cur?.mode ? ` (${MODE_LABEL[next.mode]})` : ''}`);
  return parts.length ? `<small class="vnote">${esc(parts.join(' · '))}</small>` : '';
}
function effBarHtml(what) {
  return `<div class="panel effbar"><label><b>Değişiklik tarihi</b> <input type="date" id="eff" value="${st.eff}"></label>
    <span class="muted">Tablo bu tarihteki ${what} gösterir. Kaydettiğiniz değişiklikler <b>bu tarihten itibaren</b> geçerli olur;
    önceki günler ve geçmiş aylar değişmez. Kaydetmeden önce çizelgeye etkisi gösterilir, onaylarsanız uygulanır
    ve o tarihten sonrası kendiliğinden yeniden planlanır (elle girdiğiniz hücreler korunur).</span></div>`;
}
function bindEffBar() {
  $('#eff').addEventListener('change', (e) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) return;
    st.eff = e.target.value;
    st.dirty = false;
    load();
  });
}

function openCell(td) {
  if (td.classList.contains('picking')) return closePicker();
  const d = st.d;
  const date = td.parentElement.dataset.date;
  const routeId = +td.dataset.route;
  const dayIdx = d.days.findIndex((x) => x.date === date);
  const day = d.days[dayIdx];
  const cur = day.cells[routeId] ?? null;
  const note = (v) => {
    const s = d.status[v.id][dayIdx];
    if (!s) return '';
    const r = d.rById.get(s.r);
    if (s.t === 'trip') return s.r === routeId ? '' : ` (${r.name} seferinde)`;
    if (s.t === 'road') return ` (${r.name} dönüşünde)`;
    if (s.t === 'cancel') return ` (${r.name} iptal)`;
    return ' (yatta)';
  };
  const item = (v) => `<div class="pk-item ${v.id === cur ? 'cur' : ''}" data-v="${v.id}" data-q="${esc(v.plate.replace(/\s/g, ''))}">
    <b>${esc(v.plate)}</b><span>${esc(note(v).replace(/^ \(|\)$/g, ''))}</span></div>`;
  const route = d.rById.get(routeId);
  // Gruplar o günkü araç durumuna göre
  const group = (mode, title) => {
    const list = d.vehicles.filter((v) => modeAt(v, date) === mode);
    return list.length ? `<div class="pk-grp">${title}</div>${list.map(item).join('')}` : '';
  };
  const groups = modeAt(route, date) === 'sabit'
    ? [group('sabit', 'Sabit araçlar'), group('tur', 'Turdaki araçlar'), group('pasif', 'Pasif araçlar')]
    : [group('tur', 'Turdaki araçlar'), group('sabit', 'Sabit araçlar'), group('pasif', 'Pasif araçlar')];

  // Tek tıklamada açılan plaka listesi
  closePicker();
  const pk = document.createElement('div');
  pk.className = 'picker';
  const cancelled = day.cancel[routeId];
  pk.innerHTML = `<div class="pk-head">${esc(fmtDate(date))} · ${esc(route.name)}${cancelled !== undefined ? ' · İPTAL' : ''}</div>
    <input class="pk-search" placeholder="Plaka ara…">
    <div class="pk-list">
      <div class="pk-item" data-v="">— boş bırak —</div>
      <div class="pk-item pk-cancel ${cancelled !== undefined ? 'cur' : ''}" data-cancel>
        <b>✖ ${cancelled !== undefined ? 'İptal nedenini değiştir' : 'Seferi iptal et'}</b><span>${esc(cancelled || 'arıza vb.')}</span></div>
      ${groups.join('')}
    </div>
    ${cur ? (() => {
      const r = d.rById.get(routeId);
      const ov = day.rest[routeId] ?? null;
      const btn = (val, label) => `<button class="small ${ov === val ? 'on' : ''}" data-rest="${val ?? ''}">${label}</button>`;
      return `<div class="pk-rest"><div class="pk-grp">Yalnız bu sefer için yat</div>
        ${btn(null, `Sefer ayarı (${r.rest ? 'var' : 'yok'})`)}${btn(0, 'Yat yok')}${btn(1, 'Yat var')}${btn(2, '2 gün')}</div>`;
    })() : ''}`;
  document.body.appendChild(pk);
  td.classList.add('picking');
  const rc = td.getBoundingClientRect();
  const h = Math.min(pk.offsetHeight, window.innerHeight - 20);
  pk.style.left = Math.max(8, Math.min(rc.left, window.innerWidth - pk.offsetWidth - 8)) + 'px';
  pk.style.top = (rc.bottom + h + 8 < window.innerHeight ? rc.bottom + 2 : Math.max(8, rc.top - h - 2)) + 'px';
  const search = pk.querySelector('.pk-search');
  search.focus();
  pk.querySelector('.pk-item.cur')?.scrollIntoView({ block: 'center' });
  search.addEventListener('input', () => {
    const q = up(search.value).replace(/\s/g, '');
    $$('.pk-item[data-q]', pk).forEach((el) => (el.hidden = !!q && !el.dataset.q.includes(q)));
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePicker();
    if (e.key === 'Enter') $$('.pk-item[data-q]', pk).find((el) => !el.hidden)?.click();
  });
  pk.addEventListener('click', (e) => {
    const rb = e.target.closest('[data-rest]');
    if (rb) {
      closePicker();
      const rest = rb.dataset.rest === '' ? null : +rb.dataset.rest;
      act(() => api('/api/cell-rest', 'POST', { date, routeId, rest }), 'Yat değiştirildi. Sonraki günler için "Yeniden planla"ya basın.');
      return;
    }
    if (e.target.closest('[data-cancel]')) {
      closePicker();
      const who = cur ? `\n${d.vById.get(cur).plate} bu seferden çıkarılacak.` : '';
      const reason = prompt(`${fmtDate(date)} ${route.name} seferi iptal edilecek.${who}\n\nİptal nedeni (isteğe bağlı, ör. arıza):`, cancelled || '');
      if (reason === null) return;
      act(() => api('/api/cell-cancel', 'POST', { date, routeId, reason }),
        'Sefer iptal edildi. Sonraki günleri güncellemek için "Yeniden planla"ya basın.');
      return;
    }
    const el = e.target.closest('.pk-item');
    if (!el) return;
    closePicker();
    choose(el.dataset.v ? +el.dataset.v : null);
  });
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
  function outside(e) {
    if (!pk.contains(e.target)) closePicker();
  }
  closePicker.fn = () => {
    document.removeEventListener('mousedown', outside);
    td.classList.remove('picking');
    pk.remove();
  };

  function choose(vid) {
    if (vid === cur && cancelled === undefined) return;
    let swap = false;
    if (vid) {
      const other = d.routes.find((r) => r.id !== routeId && day.cells[r.id] === vid);
      if (other) {
        const plate = d.vById.get(vid).plate;
        const back = cur ? d.vById.get(cur).plate : 'boş';
        if (!confirm(`${plate} bu gün ${other.name} seferinde.\n\nYerleri değiştirilsin mi?\n${plate} → ${d.rById.get(routeId).name}\n${back} → ${other.name}`)) return;
        swap = true;
      }
    }
    act(() => api('/api/cell', 'POST', { date, routeId, vehicleId: vid, swap }),
      'Kaydedildi. Sonraki günleri buna göre güncellemek için "Yeniden planla"ya basın.');
  }
}

function closePicker() {
  const wasOpen = !!closePicker.fn;
  closePicker.fn?.();
  closePicker.fn = null;
  // Liste açıkken gelen güncelleme varsa şimdi uygula
  if (wasOpen && st.pending) setTimeout(liveReload, 0);
}

// ---------- Anlık güncelleme ----------
// Sunucu bir değişiklik olduğunu bildirince veri yeniden çekilir. Kullanıcı o an bir şey düzenliyorsa
// (plaka listesi açık ya da formda kaydedilmemiş değişiklik varsa) güncelleme bekletilir.
function busy() {
  return !!closePicker.fn || !!closeModal.fn || (st.dirty && ['seferler', 'araclar'].includes(st.view));
}
function liveReload() {
  if (busy()) {
    if (!st.pending && st.dirty) toast('Başka bir yerde değişiklik yapıldı. Kaydettiğinizde sayfa güncellenecek.');
    st.pending = true;
    return;
  }
  st.pending = false;
  load();
}
function setLive(on) {
  const el = $('#live');
  el.className = on ? 'on' : 'off';
  el.textContent = on ? '● Canlı' : '● Bağlantı yok';
  el.title = on ? 'Değişiklikler bu sayfaya anında yansır' : 'Sunucuya bağlanılamıyor; yeniden deneniyor…';
}
// İnternet yayınında canlı bağlantı yok: dakikada bir yeni yayın var mı diye bakılır
async function pollStatic() {
  try {
    const v = await (await fetch(`veri/surum.json?t=${Date.now()}`, { cache: 'no-store' })).json();
    const el = $('#live');
    el.className = 'on';
    const t = new Date(v.at);
    el.textContent = `● Güncelleme: ${t.toLocaleDateString(TR, { day: '2-digit', month: '2-digit' })} ${t.toLocaleTimeString(TR, { hour: '2-digit', minute: '2-digit' })}`;
    el.title = 'Çizelge, düzenleme yapıldıkça birkaç dakika içinde güncellenir. Sayfa kendini yeniler.';
    if (pollStatic.v && pollStatic.v !== v.hash) liveReload();
    pollStatic.v = v.hash;
  } catch {
    setLive(false);
  }
}
function connectLive() {
  if (STATIC) {
    pollStatic();
    setInterval(pollStatic, 60e3);
    return;
  }
  const es = new EventSource('/api/events');
  let wasDown = false;
  es.addEventListener('open', () => {
    setLive(true);
    if (wasDown) liveReload(); // bağlantı koptuğu sırada kaçırılan değişiklikleri al
    wasDown = false;
  });
  es.addEventListener('error', () => { setLive(false); wasDown = true; });
  es.addEventListener('change', (e) => {
    const { src } = JSON.parse(e.data);
    if (src !== CLIENT_ID) liveReload();
  });
}
document.addEventListener('input', (e) => { if (e.target.closest('main')) st.dirty = true; });

// ---------- Geri al / ileri al ----------
// Tüm düzenlemeler (plaka, iptal, yat, planlama, temizleme, araç ve sefer değişiklikleri) sunucuda geçmişe yazılır.
// Başlıktaki ↶ ↷ düğmeleri ya da Ctrl+Z / Ctrl+Shift+Z (Ctrl+Y) ile geri ve ileri alınır.
function renderHistory() {
  const h = st.d?.admin ? st.d.history : null;
  const el = $('#hist');
  if (!h) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <button data-hist="undo" ${h.undo ? '' : 'disabled'} title="${esc(h.undo ? 'Geri al: ' + h.undo : 'Geri alınacak işlem yok')} (Ctrl+Z)">↶</button>
    <button data-hist="redo" ${h.redo ? '' : 'disabled'} title="${esc(h.redo ? 'İleri al: ' + h.redo : 'İleri alınacak işlem yok')} (Ctrl+Shift+Z)">↷</button>`;
  $$('[data-hist]', el).forEach((b) => b.addEventListener('click', () => historyStep(b.dataset.hist)));
}
let historyBusy = false;
async function historyStep(kind) {
  if (historyBusy || !st.d?.admin) return;
  if (!st.d.history?.[kind]) {
    toast(kind === 'undo' ? 'Geri alınacak işlem yok.' : 'İleri alınacak işlem yok.');
    return;
  }
  historyBusy = true;
  closePicker();
  st.dirty = false;
  try {
    await act(() => api('/api/' + kind, 'POST', {}), (r) => (kind === 'undo' ? 'Geri alındı: ' : 'İleri alındı: ') + r.label);
  } finally {
    historyBusy = false;
  }
}
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || closeModal.fn) return;
  const k = e.key.toLowerCase();
  const kind = k === 'z' ? (e.shiftKey ? 'redo' : 'undo') : k === 'y' && !e.shiftKey ? 'redo' : null;
  if (!kind) return;
  // Yazı kutusunda (plaka, saat, arama…) Ctrl+Z yazılan metni geri alır, çizelgeyi değil
  const t = e.target;
  if (t.closest?.('input, textarea, [contenteditable="true"]') && t.type !== 'checkbox') return;
  if (!st.d?.admin) return;
  e.preventDefault();
  historyStep(kind);
});

// ---------- Seferler & saatler ----------
// Saat kutusu: yalnız rakam yazılır, iki nokta kendiliğinden eklenir (1845 → 18:45, 0700 → 07:00, 700 → 07:00).
function normTime(v) {
  const s = String(v).replace(/\D/g, '').slice(0, 4);
  if (!s) return '';
  if (s.length <= 2) return s.padStart(2, '0') + ':00';
  const p = s.padStart(4, '0');
  return p.slice(0, 2) + ':' + p.slice(2);
}
function bindTimeInput(el) {
  el.setAttribute('inputmode', 'numeric');
  el.setAttribute('maxlength', '5');
  el.addEventListener('input', () => {
    const s = el.value.replace(/\D/g, '').slice(0, 4);
    el.value = s.length > 2 ? s.slice(0, 2) + ':' + s.slice(2) : s;
  });
  el.addEventListener('blur', () => {
    el.value = normTime(el.value);
    const ok = el.value === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(el.value);
    el.style.borderColor = ok ? '' : '#b3261e';
    el.title = ok ? '' : 'Geçersiz saat (00:00 – 23:59)';
  });
}

function daySel(f, v) {
  return `<select data-f="${f}">${Array.from({ length: 8 }, (_, n) => `<option value="${n}" ${n === v ? 'selected' : ''}>${dayLabel(n)}</option>`).join('')}</select>`;
}
function routeRow(r, i, n) {
  const isNew = !r.id;
  return `<tr data-id="${r.id || ''}" class="${r.mode === 'pasif' ? 'off' : ''}">
    <td>${isNew ? 'Yeni' : `<button class="small" data-up ${i === 0 ? 'disabled' : ''}>↑</button><button class="small" data-down ${i === n - 1 ? 'disabled' : ''}>↓</button>`}</td>
    <td><input class="n" data-f="name" value="${esc(r.name)}" placeholder="ör. MERSİN 1">${isNew ? '' : versionNote(r)}</td>
    <td><input class="n" data-f="origin" value="${esc(r.origin)}" placeholder="ör. MİDYAT"></td>
    <td><input class="n" data-f="destination" value="${esc(r.destination)}" placeholder="ör. MERSİN"></td>
    <td><input class="t" data-f="dep_time" value="${esc(r.dep_time)}" placeholder="07:00"></td>
    <td><span class="dt">${daySel('arr_day', r.arr_day)}<input class="t" data-f="arr_time" value="${esc(r.arr_time)}" placeholder="19:00"></span></td>
    <td><span class="dt">${daySel('ret_dep_day', r.ret_dep_day)}<input class="t" data-f="ret_dep_time" value="${esc(r.ret_dep_time)}" placeholder="22:00"></span></td>
    <td><span class="dt">${daySel('ret_arr_day', r.ret_arr_day)}<input class="t" data-f="ret_arr_time" value="${esc(r.ret_arr_time)}" placeholder="07:00"></span></td>
    <td>${isNew ? '' : `${roadDays(r)} gün`}</td>
    <td><select data-f="rest">${[0, 1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${n === r.rest ? 'selected' : ''}>${restLabel(n)}</option>`).join('')}</select></td>
    <td>${modeSel('data-f="mode"', r.mode)}</td>
    <td>${isNew ? '<button class="primary small" data-add>Ekle</button>' : '<button class="primary small" data-save>Kaydet</button> <button class="danger small" data-del>Sil</button>'}</td>
  </tr>`;
}
function readRow(tr) {
  const o = {};
  $$('[data-f]', tr).forEach((el) => {
    const f = el.dataset.f;
    o[f] = ['arr_day', 'ret_dep_day', 'ret_arr_day', 'rest'].includes(f) ? Number(el.value) : el.value;
  });
  return o;
}

function viewRoutes() {
  const d = st.d;
  const model = routesModel();
  if (!d.admin) {
    $('#main').innerHTML = `<div class="bar"><h1>Seferler ve saatler</h1><span class="sp"></span>${exportButtons()}</div>
      ${tableHtml(model)}<p class="muted">Değişiklik yapmak için düzenleme girişi gerekir.</p>`;
    bindExport(routesModel, 'SEFERLER_VE_SAATLER');
    return;
  }
  const n = d.routes.length;
  $('#main').innerHTML = `
    <div class="bar"><h1>Seferler ve saatler</h1><span class="sp"></span>${exportButtons()}</div>
    ${effBarHtml('sefer ayarlarını (sıra, saatler, yat, durum)')}
    <div class="panel muted">
      Sıra, çizelgedeki sütun sırası ve araçların dönüş sırasıdır (↑ ↓ ile değiştirin).
      <b>Dönüş varışı</b> aracın kalkış durağına (Midyat) geri vardığı andır.<br>
      <b>Yat yok:</b> araç Midyat'a vardığı gün sıradaki sefere çıkar (ör. MERSİN 1 ertesi sabah 07:00'de varır, aynı gün İZMİR'e çıkar).<br>
      <b>Yat var:</b> araç Midyat'a vardığı gün sefere çıkmaz, yatar; <b>bir sonraki gün</b> sıradaki sefere çıkar (ör. İZMİR, İSTANBUL).
      Yat girilen seferlerin yanında çizelgede YAT sütunu çıkar.<br>
      <b>Durum:</b> <b>Turda</b> seferleri turdaki araçlar sırayla döner. <b>Sabit</b> seferlere yalnız o sefere bağlı sabit araçlar yazılır
      (Araçlar sayfasından bağlanır). <b>Pasif</b> seferler çizelgede çıkmaz; geçmiş aylarda kayıtları görünmeye devam eder.
    </div>
    <div class="tbl-wrap" style="max-height:none"><table class="form">
      <thead><tr><th>Sıra</th><th>Sefer adı</th><th>Kalkış durağı</th><th>Varış durağı</th><th>Kalkış</th><th>Varış</th>
        <th>Dönüş kalkışı</th><th>Dönüş varışı</th><th>Yolda</th><th>Yat</th><th>Durum</th><th></th></tr></thead>
      <tbody>${d.routes.map((r, i) => routeRow(r, i, n)).join('')}
        ${routeRow({ name: '', origin: d.routes[0]?.origin || '', destination: '', dep_time: '', arr_day: 0, arr_time: '', ret_dep_day: 0, ret_dep_time: '', ret_arr_day: 1, ret_arr_time: '', rest: 0, mode: 'tur' }, n, n + 1)}
      </tbody></table></div>
    <p class="muted">${fmtDate(st.eff)} itibarıyla tur süresi: <b>${d.cycle} gün</b> (yalnız turdaki seferler). Her gün her tur seferinin dolu olması için turda bu kadar araç olmalıdır.
      Silme yalnız hiç kaydı olmayan seferler içindir; kullanılmayacak bir seferi <b>Pasif</b> yapın.</p>`;
  bindExport(routesModel, 'SEFERLER_VE_SAATLER');
  bindEffBar();
  $$('input.t').forEach(bindTimeInput);
  const ids = d.routes.map((r) => r.id);
  const since = `${fmtDate(st.eff)} tarihinden itibaren`;
  $$('tbody tr', $('table.form')).forEach((tr) => {
    const id = +tr.dataset.id;
    const i = ids.indexOf(id);
    tr.querySelector('[data-save]')?.addEventListener('click', () => previewThen('PUT', '/api/routes/' + id, { ...readRow(tr), from: st.eff },
      `${d.rById.get(id).name} — ${since}`, 'Sefer kaydedildi.'));
    tr.querySelector('[data-add]')?.addEventListener('click', () => previewThen('POST', '/api/routes', { ...readRow(tr), from: st.eff },
      `Yeni sefer: ${up(readRow(tr).name || '')} — ${since}`, 'Sefer eklendi. Sırasını ↑ ↓ ile ayarlayın.',
      'Yeni sefer sıranın sonuna eklenir; çizelgede yerini ↑ ↓ ile aynı tarihten itibaren değiştirebilirsiniz.'));
    tr.querySelector('[data-del]')?.addEventListener('click', () => {
      if (confirm(`${d.rById.get(id).name} seferi silinsin mi?`)) act(() => api('/api/routes/' + id, 'DELETE'), 'Sefer silindi.');
    });
    const move = (k) => {
      const o = [...ids];
      [o[i], o[i + k]] = [o[i + k], o[i]];
      previewThen('POST', '/api/routes/order', { ids: o, from: st.eff },
        `Sefer sırası — ${since}`, 'Sefer sırası değişti.', o.map((x) => d.rById.get(x).name).join(' → '));
    };
    tr.querySelector('[data-up]')?.addEventListener('click', () => move(-1));
    tr.querySelector('[data-down]')?.addEventListener('click', () => move(1));
  });
}

// ---------- Araçlar ----------
function viewVehicles() {
  const d = st.d;
  if (!d.admin) {
    $('#main').innerHTML = `<div class="bar"><h1>Araçlar</h1></div>
      <table class="form"><thead><tr><th>No</th><th>Plaka</th><th>Durum</th><th>Sabit sefer</th></tr></thead><tbody>
      ${d.vehicles.map((v, i) => `<tr class="${v.mode === 'pasif' ? 'off' : ''}"><td>${i + 1}</td><td><b>${esc(v.plate)}</b></td>
        <td>${MODE_LABEL[v.mode]}</td><td>${v.mode === 'sabit' ? esc(d.rById.get(v.route_id)?.name || 'Herhangi bir sabit sefer') : ''}</td></tr>`).join('')}
      </tbody></table><p class="muted">Değişiklik yapmak için düzenleme girişi gerekir.</p>`;
    return;
  }
  const n = d.vehicles.length;
  const fixedRoutes = d.routes.filter((r) => r.mode === 'sabit');
  const routeSel = (attr, v) => `<select ${attr} ${v.mode === 'sabit' ? '' : 'disabled'}>
    <option value="">Herhangi bir sabit sefer</option>
    ${fixedRoutes.map((r) => `<option value="${r.id}" ${r.id === v.route_id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
    ${v.route_id && !fixedRoutes.some((r) => r.id === v.route_id) ? `<option value="${v.route_id}" selected>${esc(d.rById.get(v.route_id)?.name || '')} (sabit değil)</option>` : ''}
  </select>`;
  $('#main').innerHTML = `
    <div class="bar"><h1>Araçlar</h1></div>
    ${effBarHtml('araç durumlarını')}
    <div class="panel muted">Sıra, GENEL sayfasındaki sütun sırasıdır (tarihsizdir).<br>
      <b>Turda:</b> araç otomatik planlamada tura girer. Yeni eklenen ya da tura alınan araç, değişiklik tarihinden itibaren sırası gelen ilk
      ${esc(d.routes.find((r) => r.mode === 'tur')?.name || '')} seferinden tura katılır; o tarihten önce pasif sayılır.
      Başka bir seferden başlamasını isterseniz düzenleme sayfasında ilk seferine elle yazın, program sırasını oradan sürdürür.<br>
      <b>Sabit:</b> araç tura girmez, yalnız seçilen sabit seferde çalışır (aynı sefere bağlı sabit araçlar sırayla yazılır).
      ${fixedRoutes.length ? '' : '<span style="color:#b3261e">Henüz "Sabit" durumunda sefer yok; önce Seferler sayfasından bir seferi Sabit yapın.</span>'}<br>
      <b>Pasif:</b> araç otomatik planlamaya girmez ama elle herhangi bir sefere yazılabilir.</div>
    <table class="form"><thead><tr><th>Sıra</th><th>No</th><th>Plaka</th><th>Durum</th><th>Sabit sefer</th><th></th></tr></thead><tbody>
    ${d.vehicles.map((v, i) => `<tr data-id="${v.id}" class="${v.mode === 'pasif' ? 'off' : ''}">
      <td><button class="small" data-up ${i === 0 ? 'disabled' : ''}>↑</button><button class="small" data-down ${i === n - 1 ? 'disabled' : ''}>↓</button></td>
      <td>${i + 1}</td>
      <td><input class="n" data-f="plate" value="${esc(v.plate)}">${versionNote(v)}</td>
      <td>${modeSel('data-f="mode"', v.mode)}</td>
      <td>${routeSel('data-f="route"', v)}</td>
      <td><button class="primary small" data-save>Kaydet</button> <button class="danger small" data-del>Sil</button></td></tr>`).join('')}
    <tr id="newRow"><td>Yeni</td><td></td><td><input class="n" id="newPlate" placeholder="ör. 47 ABC 123"></td>
      <td>${modeSel('id="newMode" data-f="mode"', 'tur')}</td>
      <td>${routeSel('id="newRoute" data-f="route"', { mode: 'tur' })}</td>
      <td><button class="primary small" id="addV">Ekle</button></td></tr>
    </tbody></table>
    <div class="panel" style="max-width:420px;margin-top:20px"><h2>Düzenleme şifresini değiştir</h2>
      <form id="pwForm" class="row">
        <input type="password" id="pwCur" placeholder="Mevcut şifre" autocomplete="current-password">
        <input type="password" id="pwNew" placeholder="Yeni şifre" autocomplete="new-password">
        <button class="primary">Değiştir</button></form></div>`;
  const ids = d.vehicles.map((v) => v.id);
  $$('tr[data-id]').forEach((tr) => {
    const id = +tr.dataset.id;
    const i = ids.indexOf(id);
    tr.querySelector('[data-save]').addEventListener('click', () => previewThen('PUT', '/api/vehicles/' + id, {
      plate: $('[data-f=plate]', tr).value, mode: $('[data-f=mode]', tr).value, routeId: $('[data-f=route]', tr).value || null, from: st.eff,
    }, `${d.vById.get(id).plate} — ${fmtDate(st.eff)} tarihinden itibaren`, 'Araç kaydedildi.'));
    tr.querySelector('[data-del]').addEventListener('click', () => {
      if (confirm(`${d.vById.get(id).plate} silinsin mi?`)) act(() => api('/api/vehicles/' + id, 'DELETE'), 'Araç silindi.');
    });
    const move = (k) => {
      const o = [...ids];
      [o[i], o[i + k]] = [o[i + k], o[i]];
      act(() => api('/api/vehicles/order', 'POST', { ids: o }));
    };
    tr.querySelector('[data-up]').addEventListener('click', () => move(-1));
    tr.querySelector('[data-down]').addEventListener('click', () => move(1));
  });
  // Durum "Sabit" değilken sabit sefer seçimi kapalı
  $$('[data-f=mode]').forEach((sel) => sel.addEventListener('change', () => {
    $('[data-f=route]', sel.closest('tr')).disabled = sel.value !== 'sabit';
  }));
  $('#addV').addEventListener('click', () => previewThen('POST', '/api/vehicles', {
    plate: $('#newPlate').value, mode: $('#newMode').value, routeId: $('#newRoute').value || null, from: st.eff,
  }, `Yeni araç: ${up($('#newPlate').value)} — ${fmtDate(st.eff)} tarihinden itibaren`, 'Araç eklendi.'));
  bindEffBar();
  $('#pwForm').addEventListener('submit', (e) => {
    e.preventDefault();
    act(() => api('/api/password', 'POST', { current: $('#pwCur').value, next: $('#pwNew').value }), 'Şifre değiştirildi.');
  });
}

// ---------- Başlat ----------
$('#prev').addEventListener('click', () => { st.month = shiftMonth(st.month, -1); writeHash(); load(); });
$('#next').addEventListener('click', () => { st.month = shiftMonth(st.month, 1); writeHash(); load(); });
$('#month').addEventListener('change', (e) => { if (e.target.value) { st.month = e.target.value; writeHash(); load(); } });
// Ay ya da (Seferler/Araçlar ↔ çizelge) görünüm türü değişince veri yeniden çekilir
const onNav = () => { const m = st.month; readHash(); m === st.month && st.d?.viewKey === usesEff() ? render() : load(); };
window.addEventListener('popstate', onNav);
window.addEventListener('hashchange', onNav);
readHash();
writeHash();
load();
connectLive();
