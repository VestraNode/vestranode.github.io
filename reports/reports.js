// reports.js — публічні звіти тестування: список тестів, огляд, графіки, таблиці, дані набору та всі прогони.
// Маршрути: #/  ·  #/<тест>/<розділ>.  Дані — статичні файли в data/ (готує tools/build_reports.py).

import { LOCALE } from '/js/i18n.js';

const app = document.getElementById('app');
const COLORS = { chunky11: '#7c9cff', schunky: '#c58bff', lsb_seq: '#ff6b6b', lsb_rand: '#ff9f5a', lsb_match: '#ffd166', hugo: '#5fd68a', suniward: '#2ec4b6', hill: '#5ab8ff', mipod: '#ff6bb5' };
const TABS = [['', 'Огляд'], ['charts', 'Графіки'], ['tables', 'Таблиці'], ['data', 'Дані'], ['runs', 'Усі прогони']];
const PAGE = 100;
const cache = new Map();
const state = { group: 'category', metric: 'psnr', off: new Set(), photo: { category: '', size_class: '', noise_class: '', q: '', offset: 0 }, runs: { method: 'chunky11', category: '', size_class: '', kind: '', sort: 0, dir: 1, offset: 0 } };

// ------------------------------------------------------------------ допоміжне
function h(tag, attrs = {}, ...kids) {
  const svg = tag.startsWith('svg:');
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((c) => c != null && c !== false).map((c) => (c instanceof Node ? c : document.createTextNode(String(c)))));
  return el;
}
const fmtInt = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString(LOCALE));
const fmt = (v, d = 2) => (v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString(LOCALE, { maximumFractionDigits: d ?? 6, minimumFractionDigits: 0 }) : String(v));
const fixed = (v, d = 2) => (v == null ? '—' : v.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }));
const dateUk = (s) => new Date(s + 'T12:00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });

async function json(url) {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error('Не вдалося завантажити дані.'); return r.json(); }));
  try { return await cache.get(url); } catch (e) { cache.delete(url); throw e; }
}

const select = (label, options, value, onchange) => h('label', { class: 'f' }, label,
  h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t))));
const card = (title, ...kids) => h('section', { class: 'card' }, title && h('h2', {}, title), ...kids);
const table = (head, rows) => h('div', { class: 'tbl-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, head)), h('tbody', {}, rows)));
const kpis = (list) => h('div', { class: 'kpis' }, list.map(([t, v]) => h('div', { class: 'kpi' }, h('small', {}, t), h('b', {}, v))));
const download = (href, label) => h('a', { class: 'btn-s', href, download: '' }, label);
const methodTitle = (s, id) => s.methodList.find((m) => m.id === id)?.title || id;

function dialog(title, ...content) {
  const d = h('dialog', {}, h('div', { class: 'stack' }, h('div', { class: 'row end' }, h('h2', {}, title), h('button', { class: 'btn-s', onclick: () => d.close() }, 'Закрити')), ...content));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal();
}

// ------------------------------------------------------------------ графіки
function bars(items, { digits = 2, unit = '' } = {}) {
  const max = Math.max(...items.map((i) => Math.abs(i.value ?? 0)), 1e-12);
  return h('div', { class: 'bars' }, items.map((i) => [
    h('span', { class: i.hl ? 'hl' : '' }, i.label),
    h('span', { class: 'b' }, h('i', { class: i.hl ? 'hl' : '', style: { width: `${(100 * Math.max(0, i.value ?? 0)) / max}%` } })),
    h('em', {}, i.value == null ? '—' : fixed(i.value, digits) + unit)]));
}

/** Лінійний графік. series: [{id, title, dashed, points: [[x, y, n]]}] */
function lineChart(series, { xTitle, yTitle, xDigits = 3, yDigits, yMin, xLabels }) {
  const box = h('div', { class: 'stack' });
  const draw = () => {
    const W = 760, H = 360, P = { l: 70, r: xLabels ? 46 : 20, t: 12, b: 52 };
    const visible = series.filter((s) => !state.off.has(s.id) && s.points.length);
    const all = (visible.length ? visible : series).flatMap((s) => s.points);
    if (!all.length) { box.replaceChildren(h('p', { class: 'muted small' }, 'Для цього графіка замало даних.')); return; }
    let x0 = Math.min(...all.map((p) => p[0])), x1 = Math.max(...all.map((p) => p[0])), y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
    if (x1 === x0) { x0 -= 1; x1 += 1; }
    const pad = (y1 - y0) * 0.08 || Math.abs(y1) * 0.1 || 1; y0 = yMin != null ? yMin : y0 - pad; y1 += pad;
    const X = (v) => P.l + ((v - x0) / (x1 - x0)) * (W - P.l - P.r), Y = (v) => H - P.b - ((v - y0) / (y1 - y0)) * (H - P.t - P.b);
    const d = yDigits ?? (y1 - y0 < 0.05 ? 4 : y1 - y0 < 2 ? 3 : y1 - y0 < 20 ? 1 : 0);
    const svg = h('svg:svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${yTitle} залежно від: ${xTitle}` });
    for (let i = 0; i <= 5; i++) { const v = y0 + ((y1 - y0) * i) / 5; svg.append(h('svg:line', { class: 'grid', x1: P.l, x2: W - P.r, y1: Y(v), y2: Y(v) }), h('svg:text', { x: P.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, fixed(v, d))); }
    if (xLabels) xLabels.forEach(([v, t]) => svg.append(h('svg:text', { x: X(v), y: H - P.b + 17, 'text-anchor': 'middle' }, t)));
    else for (let i = 0; i <= 6; i++) { const v = x0 + ((x1 - x0) * i) / 6; svg.append(h('svg:text', { x: X(v), y: H - P.b + 17, 'text-anchor': 'middle' }, fixed(v, xDigits))); }
    const cy = (P.t + H - P.b) / 2;
    svg.append(h('svg:line', { class: 'ax', x1: P.l, x2: W - P.r, y1: H - P.b, y2: H - P.b }), h('svg:line', { class: 'ax', x1: P.l, x2: P.l, y1: P.t, y2: H - P.b }),
      h('svg:text', { class: 'axis', x: (P.l + W - P.r) / 2, y: H - 8, 'text-anchor': 'middle' }, xTitle),
      h('svg:text', { class: 'axis', x: 14, y: cy, 'text-anchor': 'middle', transform: `rotate(-90 14 ${cy})` }, yTitle));
    for (const s of visible) {
      const col = COLORS[s.id] || '#aaa';
      svg.append(h('svg:path', { d: s.points.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(''), fill: 'none', stroke: col, 'stroke-width': s.id === 'chunky11' ? 3.2 : 1.8, 'stroke-dasharray': s.dashed ? '6 4' : null }));
      for (const p of s.points) svg.append(h('svg:circle', { cx: X(p[0]), cy: Y(p[1]), r: 3, fill: col }, h('svg:title', {}, `${s.title}: ${fixed(p[1], d)}${p[2] ? ` (прогонів: ${fmtInt(p[2])})` : ''}`)));
    }
    const legend = h('div', { class: 'legend' }, series.filter((s) => s.points.length).map((s) => h('button', { class: state.off.has(s.id) ? 'off' : '', 'aria-pressed': !state.off.has(s.id),
      onclick: () => { state.off.has(s.id) ? state.off.delete(s.id) : state.off.add(s.id); app.querySelectorAll('[data-line]').forEach((n) => n.redraw()); } },
      h('i', { class: s.dashed ? 'dash' : '', style: { backgroundColor: COLORS[s.id] || '#aaa' } }), s.title)));
    box.replaceChildren(svg, legend);
  };
  box.setAttribute('data-line', ''); box.redraw = draw; draw();
  return box;
}

const methodBars = (s, metric, opts) => bars(s.methodList.filter((m) => s.overall[m.id][metric] != null).map((m) => ({ label: m.title, value: s.overall[m.id][metric], hl: m.id === 'chunky11' })), opts);

function detectorChart(s, key, yTitle, scale) {
  const buckets = [...new Map(s.detect.map((d) => [d.bucket, d.rate_lo])).entries()].sort((a, b) => a[1] - b[1]).map((e) => e[0]);
  const series = s.methodList.map((m) => ({ id: m.id, title: m.title, dashed: !m.real, points: buckets.map((b, i) => { const d = s.detect.find((x) => x.method === m.id && x.bucket === b); return d ? [i, d[key] * scale, d.n_stego] : null; }).filter(Boolean) }));
  return lineChart(series, { xTitle: 'Щільність вбудовування, біт на значення каналу', yTitle, yDigits: scale === 1 ? 2 : 0, xLabels: buckets.map((b, i) => [i, b.replace(/\./g, ',')]) });
}

// ------------------------------------------------------------------ список тестів
async function listView() {
  const tests = await json('data/index.json');
  return [
    h('div', { class: 'stack' }, h('h1', {}, 'Звіти тестування'), h('p', { class: 'muted' }, 'Вимірювання методу стеганографії Chunky у порівнянні з LSB та симуляціями адаптивних методів.')),
    ...tests.map((t) => h('a', { class: 'card test', href: `#/${t.id}` },
      h('div', { class: 'row end' }, h('h2', {}, t.title), h('span', { class: 'tag' }, dateUk(t.date))),
      kpis([['Фото', fmtInt(t.photos)], ['Тексти', fmtInt(t.texts)], ['Методи', fmtInt(t.methods)], ['Прогони', fmtInt(t.runs)], ['Декодовано ChunkyV1.1', t.decoded == null ? '—' : `${fmt(t.decoded)} %`]]))),
  ];
}

// ------------------------------------------------------------------ огляд
function overviewView(s) {
  const c = s.overall.chunky11;
  const at = (m, b) => s.detect.find((d) => d.method === m && d.bucket === b)?.acc;
  const buckets = [...new Set(s.detect.map((d) => d.bucket))];
  return [
    card(null, kpis([['Фото', fmtInt(s.photos)], ['Категорій фото', fmtInt(s.categories && Object.keys(s.categories).length)], ['Тексти', fmtInt(s.texts)], ['Прогони', fmtInt(s.runs)],
      ['Декодовано ChunkyV1.1', `${fmt(s.decoded)} %`], ['PSNR ChunkyV1.1', `${fixed(c.psnr, 1)} дБ`], ['SSIM ChunkyV1.1', fixed(c.ssim, 4)], ['Економія від стиснення', `${fixed(mean(s.kinds.map((k) => [k.saved, k.count])), 1)} %`]])),
    h('div', { class: 'grid2' },
      card('Помітність для детектора', h('p', { class: 'muted small' }, 'Точність лінійного детектора на SPAM-ознаках за щільності вбудовування. 50 % означає, що стего не відрізняється від чистого фото; що нижче, то краще.'),
        table([h('th', {}, 'Біт на значення'), ['chunky11', 'schunky', 'lsb_seq', 'lsb_match'].map((m) => h('th', { class: 'num' }, methodTitle(s, m)))],
          buckets.filter((b) => at('chunky11', b) != null).map((b) => h('tr', {}, h('td', {}, b.replace(/\./g, ',')), ['chunky11', 'schunky', 'lsb_seq', 'lsb_match'].map((m) => h('td', { class: 'num' }, at(m, b) == null ? '—' : `${fixed(at(m, b) * 100, 1)} %`)))))),
      card('Приріст RS-оцінки', h('p', { class: 'muted small' }, 'Наскільки RS-аналіз «бачить» повідомлення. Значення біля нуля означає, що не бачить.'),
        methodBars(s, 'rs_delta', { digits: 4 }))),
    card('Як проведено тест',
      h('p', {}, `${fmtInt(s.photos)} фото з Wikimedia Commons із відкритими ліцензіями (${Object.keys(s.categories).length} категорій, у середньому ${fixed(s.mp, 2)} Мп). Кожне повідомлення стискалося один раз і тим самим набором байтів вбудовувалося всіма методами.`),
      h('p', {}, 'ChunkyV1.1, SChunky та LSB — справжні кодери: повідомлення записується у фото й перевіряється декодуванням. HUGO-подібна, S-UNIWARD, HILL і MiPOD — симуляції ідеального вбудовувача за картою вартості: вони задають теоретичну межу й не записують повідомлення.'),
      h('p', { class: 'muted small' }, 'Обмеження: детектор простий, сильніші (SRM, нейромережі) виявляють більше, тому його точність варто порівнювати між методами. Фото — зменшені копії з Wikimedia Commons, а не оригінали з камер. Стего-фото Chunky слід передавати файлом, без повторного стиснення.')),
  ];
}
function mean(pairs) { const n = pairs.reduce((a, [, c]) => a + c, 0); return pairs.reduce((a, [v, c]) => a + v * c, 0) / n; }

// ------------------------------------------------------------------ графіки
function chartsView(s) {
  const curve = (key, yTitle, extra = {}) => lineChart(s.methodList.map((m) => ({ id: m.id, title: m.title, dashed: !m.real, points: s.curves[key][m.id] })), { xTitle: 'Щільність вбудовування, біт на значення каналу', yTitle, ...extra });
  const groupBars = (gid, metric, digits) => {
    const g = s.groups.find((x) => x.id === gid);
    return h('div', { class: 'stack' }, ['chunky11', 'lsb_seq'].map((m) => h('div', { class: 'stack' }, h('h3', {}, methodTitle(s, m)), bars(g.values.map(([v, t]) => ({ label: t, value: g.cells[v]?.[m]?.[metric], hl: m === 'chunky11' })), { digits }))));
  };
  const algs = Object.entries(s.algorithms).sort((a, b) => b[1] - a[1]);
  const total = algs.reduce((a, [, n]) => a + n, 0);
  return [
    card('Детектор: точність за щільністю', detectorChart(s, 'acc', 'Точність детектора, %', 100)),
    card('Детектор: AUC за щільністю', detectorChart(s, 'auc', 'AUC', 1)),
    h('div', { class: 'grid2' },
      card('PSNR', curve('psnr', 'PSNR, дБ')), card('SSIM', curve('ssim', 'SSIM', { yDigits: 4 })),
      card('Змінені значення', curve('changed_pct', 'Змінено значень, %', { yMin: 0 })), card('Біт на одну зміну', curve('bits_per_change', 'Біт на одну зміну')),
      card('RS: приріст оцінки', curve('rs_delta', 'RS: приріст', { yDigits: 3 })), card('χ²: p', curve('chi_p', 'χ²: p', { yDigits: 3 })),
      card('Зміна шуму', curve('noise_delta_pct', 'Зміна шуму, %')), card('Місткість', methodBars(s, 'capacity_kb', { digits: 0, unit: ' КБ' }))),
    h('div', { class: 'grid2' },
      card('PSNR за методами', methodBars(s, 'psnr', { digits: 1, unit: ' дБ' })), card('Змінено значень за методами', methodBars(s, 'changed_pct', { digits: 2, unit: ' %' })),
      card('Біт на одну зміну за методами', methodBars(s, 'bits_per_change', { digits: 2 })), card('MSE за методами', methodBars(s, 'mse', { digits: 4 }))),
    h('div', { class: 'grid2' },
      card('Стиснення за видом тексту', h('p', { class: 'muted small' }, 'Середня економія місця, %.'), bars(s.kinds.map((k) => ({ label: k.title, value: k.saved, hl: true })), { digits: 1, unit: ' %' })),
      card('Який алгоритм обирався', bars(algs.map(([k, n]) => ({ label: k, value: (100 * n) / total, hl: true })), { digits: 1, unit: ' %' }))),
    card('Алгоритми стиснення за видом тексту', table([h('th', {}, 'Вид тексту'), ['zlib', 'bz2', 'lzma'].map((a) => h('th', { class: 'num' }, `${a}: економія, %`))],
      s.kinds.map((k) => h('tr', {}, h('td', {}, k.title), ['zlib', 'bz2', 'lzma'].map((a) => h('td', { class: 'num' }, k.alg[a] == null ? '—' : fixed(k.alg[a], 1))))))),
    h('div', { class: 'grid2' },
      card('PSNR за категоріями фото, дБ', groupBars('category', 'psnr', 1)), card('Місткість за розміром фото, КБ', groupBars('size_class', 'capacity_kb', 0)),
      card('PSNR за рівнем шуму, дБ', groupBars('noise_class', 'psnr', 1)), card('PSNR за текстурою, дБ', groupBars('texture_class', 'psnr', 1))),
  ];
}

// ------------------------------------------------------------------ таблиці
function tablesView(s) {
  const out = h('div', { class: 'stack' });
  const draw = () => {
    const g = s.groups.find((x) => x.id === state.group), metric = s.metrics.find((x) => x.id === state.metric);
    const shown = s.methodList.filter((m) => g.values.some(([v]) => g.cells[v]?.[m.id]?.[metric.id] != null));
    out.replaceChildren(table([h('th', { class: 'name' }, 'Метод'), g.values.map(([, t]) => h('th', { class: 'num' }, t))],
      [...shown.map((m) => h('tr', {}, h('td', { class: 'name' }, m.title), g.values.map(([v]) => h('td', { class: 'num' }, fmt(g.cells[v]?.[m.id]?.[metric.id], metric.digits))))),
        h('tr', {}, h('td', { class: 'name muted' }, 'Прогонів на метод'), g.values.map(([v]) => h('td', { class: 'num muted' }, fmtInt(Math.max(...Object.values(g.cells[v]).map((c) => c.n))))))]));
  };
  draw();
  const det = [...new Map(s.detect.map((d) => [d.bucket, d.rate_lo])).entries()].sort((a, b) => a[1] - b[1]).map((e) => e[0]);
  const summaryCsv = () => {
    const rows = [['Метод', ...s.metrics.map((m) => m.title)], ...s.methodList.map((m) => [m.title, ...s.metrics.map((x) => s.overall[m.id][x.id] ?? '')])];
    const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.join(';')).join('\n')], { type: 'text/csv' })), download: `${s.id}_summary.csv` });
    a.click(); URL.revokeObjectURL(a.href);
  };
  return [
    card('Підсумкова таблиця', h('p', { class: 'muted small' }, 'Середні значення за всіма прогонами.'),
      table([h('th', { class: 'name' }, 'Метод'), h('th', {}, 'Тип'), h('th', { class: 'num' }, 'Прогонів'), s.metrics.map((m) => h('th', { class: 'num' }, m.title))],
        s.methodList.map((m) => h('tr', {}, h('td', { class: 'name' }, m.title), h('td', {}, m.real ? 'кодер' : 'симуляція'), h('td', { class: 'num' }, fmtInt(s.overall[m.id].n)), s.metrics.map((x) => h('td', { class: 'num' }, fmt(s.overall[m.id][x.id], x.digits)))))),
      h('div', { class: 'row' }, h('button', { class: 'btn-s', onclick: summaryCsv }, 'Завантажити CSV'))),
    card('За групами', h('div', { class: 'row' },
      select('Групувати', s.groups.map((g) => [g.id, g.title]), state.group, (v) => { state.group = v; draw(); }),
      select('Показник', s.metrics.map((m) => [m.id, m.title]), state.metric, (v) => { state.metric = v; draw(); })), out),
    card('Детектор за щільністю вбудовування', h('p', { class: 'muted small' }, 'Точність детектора, % (у дужках AUC). Щільність — біт на значення каналу.'),
      table([h('th', { class: 'name' }, 'Метод'), det.map((b) => h('th', { class: 'num' }, b.replace(/\./g, ',')))],
        s.methodList.map((m) => h('tr', {}, h('td', { class: 'name' }, m.title), det.map((b) => { const d = s.detect.find((x) => x.method === m.id && x.bucket === b); return h('td', { class: 'num' }, d ? `${fixed(d.acc * 100, 1)} (${fixed(d.auc, 3)})` : '—'); }))))),
  ];
}

// ------------------------------------------------------------------ дані
async function loadPhotos(s) {
  if (!cache.has(`photos:${s.id}`)) {
    const d = await json(`data/${s.id}/photos.json`);
    cache.set(`photos:${s.id}`, d.rows.map((r) => Object.fromEntries(d.keys.map((k, i) => [k, r[i]]))));
  }
  return cache.get(`photos:${s.id}`);
}
const thumb = (s, id) => `data/${s.id}/thumbs/${id}.jpg`;

function photoDialog(s, p) {
  const cls = (k) => s.classes[k]?.[p[k]] ?? p[k] ?? '—';
  dialog(`Фото №${p.id} · ${s.categories[p.category]}`, h('img', { src: thumb(s, p.id), alt: p.title }),
    h('p', { class: 'small' }, `${p.title} · автор: ${p.author || '—'} · `, p.license_url ? h('a', { href: p.license_url, target: '_blank', rel: 'noopener' }, p.license) : p.license, ' · ', h('a', { href: p.page_url, target: '_blank', rel: 'noopener' }, 'джерело')),
    h('div', { class: 'kv' }, [['Розмір', `${p.width} × ${p.height} (${fixed(p.mp, 2)} Мп)`], ['Формат', p.fmt], ['Файл, байт', fmtInt(p.file_bytes)], ['Шум', cls('noise_class')], ['Текстура', cls('texture_class')], ['Яскравість', cls('brightness_class')], ['Контраст', cls('contrast_class')],
      ['Ентропія', fmt(p.entropy, 3)], ['Густина країв', fmt(p.edge_density, 4)], ['Різкість', fmt(p.sharpness, 1)], ['Шум σ', fmt(p.noise_sigma, 2)], ['Шумних каналів, %', fmt(p.noise_pct, 1)], ['Гладких блоків', fmt(p.smooth_frac, 3)],
      ['Барвистість', fmt(p.colorfulness, 1)], ['Насиченість', fmt(p.saturation, 3)], ['Унікальних кольорів', fmt(p.unique_colors, 0)], ['Чанків', fmtInt(p.chunks_total)], ['Місткість Chunky, байт', fmtInt(p.capacity_bytes)], ['RS чистого фото', fmt(p.cover_rs, 4)]]
      .map(([k, v]) => h('div', {}, h('span', {}, k), h('b', {}, v)))));
}

async function dataView(s) {
  const photos = await loadPhotos(s), f = state.photo, grid = h('div', { class: 'stack' });
  const count = (key, titles) => { const m = new Map(); photos.forEach((p) => m.set(p[key], (m.get(p[key]) || 0) + 1)); return (titles ? Object.keys(titles) : [...m.keys()].sort()).filter((k) => m.has(k)).map((k) => ({ label: titles?.[k] || k, value: m.get(k), hl: true })); };
  const hist = (key, step, digits) => { const m = new Map(); photos.forEach((p) => { if (p[key] != null) { const b = Math.floor(p[key] / step); m.set(b, (m.get(b) || 0) + 1); } }); return [...m.keys()].sort((a, b) => a - b).map((b) => ({ label: `${fixed(b * step, digits)}–${fixed((b + 1) * step, digits)}`, value: m.get(b), hl: true })); };
  const draw = () => {
    const q = f.q.trim().toLowerCase();
    const list = photos.filter((p) => (!f.category || p.category === f.category) && (!f.size_class || p.size_class === f.size_class) && (!f.noise_class || p.noise_class === f.noise_class) && (!q || `${p.title} ${p.author}`.toLowerCase().includes(q)));
    f.offset = Math.min(f.offset, Math.max(0, Math.floor((list.length - 1) / 48) * 48));
    grid.replaceChildren(h('div', { class: 'photos' }, list.slice(f.offset, f.offset + 48).map((p) => h('button', { class: 'photo', onclick: () => photoDialog(s, p) },
      h('img', { src: thumb(s, p.id), loading: 'lazy', alt: p.title }), h('div', {}, h('b', {}, s.categories[p.category]), h('span', { class: 'muted' }, `${p.width}×${p.height} · ${p.license}`), h('span', { class: 'muted' }, p.author || ''))))),
    pager(list.length, f, 48, draw));
  };
  draw();
  const opts = (titles) => [['', 'Усі'], ...Object.entries(titles)];
  const set = (k) => (v) => { f[k] = v; f.offset = 0; draw(); };
  return [
    h('div', { class: 'grid2' },
      card('Категорії фото', bars(count('category', s.categories), { digits: 0 })),
      card('Розмір', bars(count('size_class', s.classes.size_class), { digits: 0 }), h('h2', {}, 'Ліцензії'), bars(count('license').sort((a, b) => b.value - a.value), { digits: 0 })),
      card('Ентропія', bars(hist('entropy', 0.5, 1), { digits: 0 })), card('Густина країв', bars(hist('edge_density', 0.05, 2), { digits: 0 })),
      card('Рівень шуму', bars(count('noise_class', s.classes.noise_class), { digits: 0 })), card('Яскравість', bars(count('brightness_class', s.classes.brightness_class), { digits: 0 }))),
    card('Тексти', table([h('th', {}, 'Вид'), h('th', { class: 'num' }, 'Кількість'), h('th', { class: 'num' }, 'Найменший, байт'), h('th', { class: 'num' }, 'Середній, байт'), h('th', { class: 'num' }, 'Найбільший, байт')],
      s.kinds.map((k) => h('tr', { class: 'click', onclick: () => dialog(k.title, h('p', { class: 'muted small' }, 'Приклад повідомлення з тесту (фрагмент).'), h('div', { class: 'sample' }, k.sample)) }, h('td', {}, k.title), h('td', { class: 'num' }, fmtInt(k.count)), h('td', { class: 'num' }, fmtInt(k.min)), h('td', { class: 'num' }, fmtInt(k.avg)), h('td', { class: 'num' }, fmtInt(k.max))))),
      h('p', { class: 'muted small' }, 'Джерела прози: «Кобзар», «Тіні забутих предків», «Захар Беркут», «Alice’s Adventures in Wonderland», «Pride and Prejudice» (суспільне надбання). Натисніть на вид, щоб побачити приклад.'),
      h('div', { class: 'row' }, download(`data/${s.id}/texts.csv`, 'Список текстів CSV'))),
    card('Фото', h('div', { class: 'row' },
      select('Категорія', opts(s.categories), f.category, set('category')), select('Розмір', opts(s.classes.size_class), f.size_class, set('size_class')), select('Шум', opts(s.classes.noise_class), f.noise_class, set('noise_class')),
      h('input', { type: 'search', placeholder: 'Пошук за назвою чи автором', value: f.q, oninput: (e) => { f.q = e.target.value; f.offset = 0; draw(); } }),
      download(`data/${s.id}/photos.csv`, 'Список фото CSV')), grid),
  ];
}

function pager(total, st, size, redraw) {
  const go = (d) => { st.offset = Math.max(0, st.offset + d); redraw(); };
  return h('div', { class: 'row' }, h('button', { class: 'btn-s', disabled: st.offset === 0, onclick: () => go(-size) }, 'Назад'),
    h('span', { class: 'muted small' }, total ? `${fmtInt(st.offset + 1)}–${fmtInt(Math.min(total, st.offset + size))} з ${fmtInt(total)}` : 'Нічого не знайдено'),
    h('button', { class: 'btn-s', disabled: st.offset + size >= total, onclick: () => go(size) }, 'Далі'));
}

// ------------------------------------------------------------------ усі прогони
async function loadRuns(s, method) {
  const key = `runs:${s.id}:${method}`;
  if (!cache.has(key)) {
    const res = await fetch(`data/${s.id}/runs/${method}.csv.gz`);
    if (!res.ok) throw new Error('Не вдалося завантажити прогони.');
    let buf = await res.arrayBuffer();
    const head = new Uint8Array(buf, 0, 2);
    if (head[0] === 0x1f && head[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const lines = new TextDecoder('utf-8').decode(buf).split('\n').slice(1).filter(Boolean);
    cache.set(key, lines.map((l) => l.split(';').map((v, i) => (v === '' ? null : s.runCols[i].digits == null ? v : Number(v)))));
  }
  return cache.get(key);
}

async function runsView(s) {
  const st = state.runs, photos = await loadPhotos(s), byId = new Map(photos.map((p) => [p.id, p]));
  const out = h('div', { class: 'stack' });
  const cols = s.runCols;
  const idx = Object.fromEntries(cols.map((c, i) => [c.id, i]));
  const text = (c, v) => (v == null ? '—' : c.id === 'decode_ok' ? (v ? 'так' : 'ні') : c.id === 'text_kind' ? s.kinds.find((k) => k.id === v)?.title || v : c.id === 'image_id' || c.id === 'text_no' ? String(v) : fmt(v, c.digits));
  const openRun = (r) => {
    const p = byId.get(r[idx.image_id]);
    dialog(`${methodTitle(s, st.method)} · фото №${p.id}, текст №${r[idx.text_no]}`, h('img', { src: thumb(s, p.id), alt: p.title }),
      h('p', { class: 'small' }, `${s.categories[p.category]} · ${p.width}×${p.height} · `, h('a', { href: p.page_url, target: '_blank', rel: 'noopener' }, p.license), ` · ${p.author || ''}`),
      h('div', { class: 'kv' }, cols.map((c, i) => h('div', {}, h('span', {}, c.title), h('b', {}, text(c, r[i]))))));
  };
  const draw = async () => {
    out.replaceChildren(h('p', { class: 'muted' }, 'Завантаження прогонів…'));
    let rows;
    try { rows = await loadRuns(s, st.method); } catch (e) { out.replaceChildren(h('p', { class: 'muted' }, e.message)); return; }
    let list = rows.filter((r) => { const p = byId.get(r[idx.image_id]); return (!st.category || p.category === st.category) && (!st.size_class || p.size_class === st.size_class) && (!st.kind || r[idx.text_kind] === st.kind); });
    list = [...list].sort((a, b) => { const x = a[st.sort], y = b[st.sort]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * st.dir; });
    st.offset = Math.min(st.offset, Math.max(0, Math.floor((list.length - 1) / PAGE) * PAGE));
    const head = cols.map((c, i) => h('th', { class: `sort ${c.digits == null ? '' : 'num'} ${st.sort === i ? 'on' : ''}`, onclick: () => { st.dir = st.sort === i ? -st.dir : 1; st.sort = i; st.offset = 0; draw(); } }, c.title + (st.sort === i ? (st.dir > 0 ? ' ↑' : ' ↓') : '')));
    out.replaceChildren(table(head, list.slice(st.offset, st.offset + PAGE).map((r) => h('tr', { class: 'click', onclick: () => openRun(r) }, cols.map((c, i) => h('td', { class: c.digits == null ? '' : 'num' }, text(c, r[i])))))),
      pager(list.length, st, PAGE, draw));
  };
  draw();
  const set = (k) => (v) => { st[k] = v; st.offset = 0; if (k === 'method') { link.setAttribute('href', `data/${s.id}/runs/${v}.csv.gz`); } draw(); };
  const link = download(`data/${s.id}/runs/${st.method}.csv.gz`, 'Завантажити CSV методу (.gz)');
  return [card('Усі прогони', h('p', { class: 'muted small' }, `${fmtInt(s.runs)} прогонів: ${fmtInt(s.texts)} повідомлень × ${s.methods} методів. Натисніть на рядок, щоб побачити всі показники й фото.`),
    h('div', { class: 'row' },
      select('Метод', s.methodList.map((m) => [m.id, m.title]), st.method, set('method')),
      select('Категорія', [['', 'Усі'], ...Object.entries(s.categories)], st.category, set('category')),
      select('Розмір фото', [['', 'Усі'], ...Object.entries(s.classes.size_class)], st.size_class, set('size_class')),
      select('Вид тексту', [['', 'Усі'], ...s.kinds.map((k) => [k.id, k.title])], st.kind, set('kind')), link), out)];
}

// ------------------------------------------------------------------ маршрути
let seq = 0;
async function route() {
  const mine = ++seq;
  const [id, tab = ''] = location.hash.replace(/^#\/?/, '').split('/');
  document.querySelectorAll('dialog').forEach((d) => d.close());
  try {
    let content;
    if (!id) content = await listView();
    else {
      const tests = await json('data/index.json');
      if (!tests.some((t) => t.id === id)) { location.hash = '#/'; return; }
      const s = await json(`data/${id}/summary.json`);
      const views = { '': overviewView, charts: chartsView, tables: tablesView, data: dataView, runs: runsView };
      const body = await (views[tab] || overviewView)(s);
      content = [
        h('div', { class: 'stack' }, h('p', { class: 'small' }, h('a', { href: '#/' }, 'Усі звіти'), h('span', { class: 'muted' }, ` · ${dateUk(s.date)}`)), h('h1', {}, s.title)),
        h('nav', { class: 'tabs' }, TABS.map(([k, t]) => h('a', { href: `#/${id}${k ? `/${k}` : ''}`, class: k === tab ? 'on' : '' }, t))),
        ...body,
      ];
    }
    if (mine !== seq) return;
    app.replaceChildren(...content);
  } catch (e) {
    if (mine === seq) app.replaceChildren(h('p', { class: 'muted' }, e.message));
  }
}
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });
route();
