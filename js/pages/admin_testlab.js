// admin_testlab.js — вкладка «Тестування» в адмін-панелі: стан і керування випробуваннями, підсумки, графіки, усі прогони, фото, детектори
import { h, api, toast, modal, confirmDialog, fmtInt, fmtNum, authUrl, debounce } from '../core.js';
import { triggerDownload } from '../parts.js';


if (!document.querySelector('link[data-testlab]')) document.head.append(h('link', { rel: 'stylesheet', href: new URL('../../css/testlab.css', import.meta.url).href, 'data-testlab': '' }));

const COLORS = { chunky11: '#7c9cff', schunky: '#c58bff', lsb_seq: '#ff6b6b', lsb_rand: '#ff9f5a', lsb_match: '#ffd166', hugo: '#5fd68a', suniward: '#2ec4b6', hill: '#5ab8ff', mipod: '#ff6bb5' };
const GROUP_OPTIONS = [['none', 'Без групування'], ['category', 'За категорією фото'], ['size_class', 'За розміром фото'], ['noise_class', 'За рівнем шуму'], ['texture_class', 'За текстурою'], ['brightness_class', 'За яскравістю'],
  ['contrast_class', 'За контрастом'], ['fmt', 'За форматом (JPEG/PNG)'], ['text_kind', 'За видом тексту'], ['length', 'За довжиною тексту'], ['frac', 'За заповненням місткості'], ['rate', 'За щільністю вбудовування']];
const KEY_COLS = ['decode_ok', 'psnr', 'ssim', 'changed_pct', 'bits_per_change', 'noise_delta_pct', 'rs_est', 'chi_p', 'saved_pct', 'enc_s', 'dec_s', 'jpeg95_ok'];
const DIGITS = { psnr: 1, ssim: 4, mse: 4, changed_pct: 2, changed_pixels_pct: 2, bits_per_change: 2, rate: 3, bpp: 3, noise_delta_pct: 2, rs_est: 3, rs_delta: 3, chi_p: 3, enc_s: 2, dec_s: 2, total_s: 2, ratio: 3, saved_pct: 1, capacity_used_pct: 1, chunks_used_pct: 1, jpeg95_ok: 2, jpeg85_ok: 2, peak_mb: 0 };
const SHORT = { decode_ok: 'Декод. ✔', psnr: 'PSNR, дБ', ssim: 'SSIM', changed_pct: 'Змінено, %', bits_per_change: 'Біт/зміну', noise_delta_pct: 'Δ шуму, %', rs_est: 'RS', chi_p: 'χ² p', saved_pct: 'Стиск, %', enc_s: 'Кодув., с', dec_s: 'Декодув., с', jpeg95_ok: 'JPEG q95 ✔' };
const CLASS_TITLES = { low: 'низький', mid: 'середній', high: 'високий', dark: 'темне', normal: 'звичайне', bright: 'світле' };
const PAGE = 100;

const S = { sub: sessionStorage.getItem('tl-sub') || 'overview', filters: {}, by: 'none', metric: 'psnr', cx: 'rate', cy: 'psnr', runs: { sort: 'id', dir: 'desc', offset: 0, filters: {} }, imgs: { sort: 'id', dir: 'asc', offset: 0, filters: {}, q: '' }, off: new Set(), meta: null };

const qs = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null && v !== 'all').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const val = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? '—' : fmtNum(v, d));
const fmtDur = (s) => { if (s == null) return '—'; if (s < 90) return `${Math.round(s)} с`; if (s < 5400) return `${Math.round(s / 60)} хв`; const hh = Math.floor(s / 3600); return `${hh} год ${Math.round((s - hh * 3600) / 60)} хв`; };
const methodTitle = (id) => S.meta?.methods.find((m) => m.id === id)?.title || id;
const el = (tag, cls, ...kids) => h(tag, { class: cls }, ...kids);
const select = (opts, value, onchange, cls = '') => { const s = h('select', { class: `input ${cls}`, onchange: (e) => onchange(e.target.value) }, opts.map(([v, t]) => h('option', { value: v, selected: v === value }, t))); return s; };
const table = (head, rows, empty = 'Даних поки немає.') => (rows.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, head)), h('tbody', {}, rows))) : h('p', { class: 'fine-note' }, empty));
const kvList = (pairs) => h('div', { class: 'tl-kv' }, pairs.map(([k, v]) => h('div', {}, h('span', {}, k), h('b', {}, v == null || v === '' ? '—' : String(v)))));

async function meta() { if (!S.meta) S.meta = await api('/api/admin/testlab/status'); return S.meta; }
const classOpts = (facet, titles = CLASS_TITLES) => [['all', 'Усі'], ...Object.keys(facet || {}).sort().map((k) => [k, `${titles[k] || k} (${facet[k]})`])];

// ============================================================================ головна функція

export default async function testlabView() {
  const root = el('div', 'tl');
  const body = el('div', 'tl');
  const subs = [['overview', 'Огляд і керування'], ['results', 'Результати'], ['runs', 'Усі тести'], ['images', 'Набір фото'], ['detect', 'Детектори'], ['errors', 'Збої']];
  const seg = el('div', 'seg');
  let timer = null;
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  const show = async (id) => {
    stop(); S.sub = id; sessionStorage.setItem('tl-sub', id);
    seg.replaceChildren(...subs.map(([k, l]) => h('button', { class: k === id ? 'on' : '', onclick: () => show(k) }, l)));
    body.replaceChildren(h('p', { class: 'fine-note' }, 'Завантаження…'));
    try {
      S.meta = await api('/api/admin/testlab/status');
      const view = await VIEWS[id](() => (timer = setInterval(() => { if (!root.isConnected) return stop(); VIEWS.__refresh?.(); }, 4000)));
      body.replaceChildren(view);
    } catch (e) { body.replaceChildren(h('p', { class: 'fine-note' }, 'Помилка: ' + e.message)); }
  };
  root.append(el('div', 'tl-sub', seg), body);
  show(VIEWS[S.sub] ? S.sub : 'overview');
  return root;
}

// ============================================================================ огляд і керування

async function overview(startPolling) {
  const m = S.meta;
  const live = el('div', 'tl');
  const act = async (action, config, okText) => {
    try { await api('/api/admin/testlab/control', { method: 'POST', json: { action, config } }); if (okText) toast(okText, 'ok'); await refresh(); } catch (e) { toast(e.message, 'error'); }
  };
  const cfg = m.control.config;
  const inTexts = h('input', { class: 'input num', type: 'number', min: 4, max: 30, value: cfg.texts_per_image, style: { width: '5rem' } });
  const inMp = h('input', { class: 'input num', type: 'number', min: 0.5, max: 40, step: 0.5, value: cfg.max_mp, style: { width: '5rem' } });
  const inSize = h('input', { class: 'input num', type: 'number', min: 10, max: 2000, value: cfg.dataset_size || 120, style: { width: '5.5rem' } });
  const autoDet = h('input', { type: 'checkbox', checked: cfg.auto_detect !== false });
  const mChecks = m.methods.map((x) => h('label', {}, h('input', { type: 'checkbox', value: x.id, checked: cfg.methods.includes(x.id) }), x.title));
  const saveCfg = () => act('config', { texts_per_image: +inTexts.value, max_mp: +inMp.value, auto_detect: autoDet.checked, methods: mChecks.map((l) => l.firstChild).filter((c) => c.checked).map((c) => c.value) }, 'Налаштування збережено.');

  async function refresh() {
    const s = await api('/api/admin/testlab/status'); S.meta = s;
    const c = s.control, n = s.counts, running = c.state === 'run';
    const label = { run: { run: 'Випробування виконуються', fetch: 'Завантаження набору фото', detect: 'Навчання детекторів' }[c.job] || 'Працює', pause: 'На паузі', stop: 'Зупинено', idle: 'Очікує' }[c.state] || c.state;
    const pct = n.expected_runs ? Math.min(100, (100 * n.runs) / n.expected_runs) : 0;
    const sys = s.system;
    live.replaceChildren(
      el('div', 'card', el('div', 'tl-row', el('span', 'tl-state', el('i', `tl-dot ${c.state}`), running ? label : label), !c.supervisor_alive && el('span', 'tag bad', 'службу виконавця не запущено на сервері'),
        running && !c.worker_alive && c.supervisor_alive && el('span', 'tag gold', 'запуск виконавця…')),
      c.message && el('p', 'tl-note', c.message), (running || c.current) && c.current && el('div', 'tl-cur', c.current),
      el('div', 'tl-row', h('button', { class: 'btn small', disabled: running, onclick: () => act('start', {}, 'Випробування запущено.') }, '▶ Запустити / продовжити'),
        h('button', { class: 'btn ghost small', disabled: !running, onclick: () => act('pause') }, '⏸ Пауза'), h('button', { class: 'btn ghost small', disabled: !running, onclick: () => act('stop') }, '⏹ Зупинити')),
      el('div', 'tl-bar', h('i', { style: { width: pct + '%' } })),
      el('div', 'tl-row', el('b', '', `${fmtInt(n.runs)} із ${fmtInt(n.expected_runs)} прогонів · ${val(pct, 1)} %`), el('span', 'tl-note', `фото готово: ${n.done} із ${n.images}`),
        el('span', 'tl-note', s.eta.seconds != null ? `лишилось ≈ ${fmtDur(s.eta.seconds)}` : 'час, що лишився, з\'явиться після перших прогонів'), el('span', 'tl-note', `швидкість: ${s.runs_per_min} прогонів/хв`))),
      el('div', 'card', el('div', 'tl-kpis',
        ...[['Фото', n.images], ['Готові до тестів', n.ready], ['Тексти', n.texts], ['Успішні прогони', n.runs_ok], ['Не вмістилось', n.runs_too_large], ['Помилки прогонів', n.runs_error], ['Не декодовано', n.decode_fail],
          ['Фото зі збоєм', n.failed], ['Рядків детекторів', n.detect_rows], ['Фото на диску, МБ', n.photos_mb]].map(([t, v]) => el('div', 'tl-kpi', el('small', '', t), el('b', '', fmtInt(v))))),
        el('div', 'tl-sys', sys.mem_total_mb && el('span', '', 'Пам\'ять сервера: ', el('b', '', `${fmtInt(sys.mem_total_mb - sys.mem_available_mb)} із ${fmtInt(sys.mem_total_mb)} МБ`)),
          sys.swap_total_mb != null && el('span', '', 'Swap: ', el('b', '', `${fmtInt(sys.swap_used_mb)} МБ`)), sys.load1 != null && el('span', '', 'Навантаження: ', el('b', '', val(sys.load1, 2))),
          sys.disk_free_gb != null && el('span', '', 'Вільно на диску: ', el('b', '', `${sys.disk_free_gb} ГБ`)), c.worker_rss_mb && el('span', '', 'Виконавець: ', el('b', '', `${c.worker_rss_mb} МБ`)),
          c.current_image && el('span', '', 'Фото: ', el('b', '', `#${c.current_image.id} · ${c.current_image.category_title} · ${val(c.current_image.mp, 2)} Мп`)))));
  }
  VIEWS.__refresh = refresh;
  await refresh();
  startPolling();

  const facets = (await api('/api/admin/testlab/images?limit=1')).facets;
  const facCard = (title, data, titles = {}) => { const mx = Math.max(1, ...Object.values(data || {})); return el('div', 'tl-fac', el('h4', '', title), ...Object.entries(data || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => el('div', 'r', el('span', '', titles[k] || CLASS_TITLES[k] || k), el('span', 'b', h('i', { style: { width: (100 * v / mx) + '%' } })), el('em', '', v)))); };
  const sizeT = { XS: 'до 0.1 Мп', S: '0.1–0.5 Мп', M: '0.5–2 Мп', L: '2–5 Мп', XL: 'понад 5 Мп' };
  const controls = el('div', 'card tl', h('h3', {}, 'Налаштування і дії'),
    el('div', 'tl-row', 'Текстів на фото:', inTexts, 'Макс. розмір, Мп:', inMp, h('label', { class: 'tl-checks' }, autoDet, 'після завершення навчати детектори'), h('button', { class: 'btn ghost small', onclick: saveCfg }, 'Зберегти налаштування')),
    el('div', 'tl-checks', ...mChecks), el('p', 'tl-note', 'Зміни методів і кількості текстів діють на фото, які ще не опрацьовано. Симульовані методи (HUGO-подібна, S-UNIWARD, HILL, MiPOD) — «ідеальний вбудовувач»: повідомлення не записується, рахуються лише зміни та помітність.'),
    el('div', 'tl-row', 'Набір даних — кількість фото:', inSize, h('button', { class: 'btn small', onclick: async () => { if (await confirmDialog('Завантажити набір фото?', `Сервер завантажить із Wikimedia Commons до ${inSize.value} фото з вільними ліцензіями (кілька сотень МБ) і збереже їх на диску. Це займе до години.`, 'Завантажити')) act('fetch', { dataset_size: +inSize.value }, 'Завантаження набору запущено.'); } }, '🖼 Завантажити набір фото')),
    el('div', 'tl-row', h('button', { class: 'btn ghost small', onclick: () => act('detect', {}, 'Навчання детекторів запущено.') }, '🧬 Навчити детектори'), h('button', { class: 'btn ghost small', onclick: () => act('reset_failed', {}, 'Фото зі збоєм повернено в чергу.') }, '↩ Повторити фото зі збоєм'),
      h('button', { class: 'btn danger small', onclick: async () => { if (await confirmDialog('Очистити результати?', 'Усі прогони й результати детекторів буде видалено; фото й тексти залишаться, і випробування можна запустити заново.', 'Очистити', true)) act('clear_results', {}, 'Результати очищено.'); } }, '🗑 Очистити результати')));
  const dataset = el('div', 'card', h('h3', {}, 'Набір фото'), el('div', 'tl-facets', facCard('Категорії', facets.category, m.categories), facCard('Розмір', facets.size_class, sizeT), facCard('Шум', facets.noise_class), facCard('Текстура', facets.texture_class),
    facCard('Яскравість', facets.brightness_class), facCard('Контраст', facets.contrast_class), facCard('Формат', facets.fmt)));
  return el('div', 'tl', live, controls, dataset);
}

// ============================================================================ результати

function filterBar(m, facets, onChange, current) {
  const mk = (key, title, facet, titles) => el('label', 'tl-note', title + ' ', select(classOpts(facet, titles), current[key] || 'all', (v) => { current[key] = v === 'all' ? '' : v; onChange(); }));
  const cats = Object.fromEntries(Object.entries(m.categories));
  return el('div', 'tl-row', mk('category', 'Категорія', facets.category, cats), mk('size_class', 'Розмір', facets.size_class, { XS: 'XS · до 0.1 Мп', S: 'S · 0.1–0.5', M: 'M · 0.5–2', L: 'L · 2–5', XL: 'XL · 5+' }),
    mk('noise_class', 'Шум', facets.noise_class), mk('texture_class', 'Текстура', facets.texture_class), mk('brightness_class', 'Яскравість', facets.brightness_class), mk('fmt', 'Формат', facets.fmt));
}

async function results() {
  const m = S.meta, facets = (await api('/api/admin/testlab/images?limit=1')).facets, out = el('div', 'tl'), box = el('div', 'tl'), chartBox = el('div', 'card');
  const draw = async () => {
    const q = qs({ ...S.filters, by: S.by });
    const d = await api('/api/admin/testlab/summary?' + q);
    box.replaceChildren(summaryView(d, m));
    const cur = await api('/api/admin/testlab/curve?' + qs({ ...S.filters, x: S.cx, y: S.cy }));
    chartBox.replaceChildren(chartView(cur, m));
  };
  const redraw = debounce(() => draw().catch((e) => toast(e.message, 'error')), 150);
  const exportBtn = (label, what, format) => h('button', { class: 'btn ghost small', onclick: () => triggerDownload(`/api/admin/testlab/export?${qs({ ...S.filters, by: S.by, what, format })}`) }, label);
  out.append(el('div', 'card tl', el('div', 'tl-row', el('label', 'tl-note', 'Групувати: ', select(GROUP_OPTIONS, S.by, (v) => { S.by = v; redraw(); })),
    el('label', 'tl-note', 'Метрика в таблиці: ', select(m.metrics.filter((x) => x.id !== 'decode_ok' || true).map((x) => [x.id, x.title + (x.unit ? `, ${x.unit}` : '')]), S.metric, (v) => { S.metric = v; redraw(); }))),
  filterBar(m, facets, redraw, S.filters), el('div', 'tl-row', exportBtn('Підсумок CSV', 'summary', 'csv'), exportBtn('Усі прогони CSV', 'runs', 'csv'), exportBtn('Усі прогони JSON', 'runs', 'json'), exportBtn('Фото CSV', 'images', 'csv'))), box, chartBox);
  await draw();
  return out;
}

function summaryView(d, m) {
  const better = Object.fromEntries(m.metrics.map((x) => [x.id, x.better]));
  const fmt = (c, v) => (c === 'decode_ok' || c.endsWith('_ok') ? val(v * 100, 1) + ' %' : val(v, DIGITS[c] ?? 2));
  const note = h('p', { class: 'tl-note' }, 'Смуга ліворуч: синя — справжній кодер і декодер (результат перевірено декодуванням), жовта — симуляція «ідеального» вбудовувача (повідомлення не записується). Зеленим — найкраще значення в стовпці, червоним — найгірше (за напрямком метрики); число — середнє, у підказці — медіана, 10–90 %.');
  if (d.by === 'none') {
    const cells = d.cells.all || {};
    const methodsList = d.methods.filter((x) => cells[x.id]);
    const best = {};
    for (const c of KEY_COLS) { const vs = methodsList.map((x) => cells[x.id].metrics[c]?.mean).filter((v) => v != null); if (vs.length) best[c] = { hi: Math.max(...vs), lo: Math.min(...vs) }; }
    const rows = methodsList.map((x) => { const c = cells[x.id]; return h('tr', { class: x.real ? 'real' : 'sim' }, h('td', { class: 'm-name' }, x.title), h('td', { class: 'num' }, fmtInt(c.ok)), h('td', { class: 'num dim' }, `${c.too_large}/${c.error}`),
      KEY_COLS.map((k) => { const s = c.metrics[k] || {}; const b = best[k]; const dir = better[k]; let cls = 'num'; if (s.mean != null && b && b.hi !== b.lo && dir !== null && dir !== undefined) { if (s.mean === (dir ? b.hi : b.lo)) cls += ' best'; else if (s.mean === (dir ? b.lo : b.hi)) cls += ' worst'; } if (s.mean == null) cls += ' dim';
        return h('td', { class: cls, title: s.mean == null ? '' : `медіана ${fmt(k, s.median)} · 10–90 %: ${fmt(k, s.p10)} … ${fmt(k, s.p90)} · n=${s.n}` }, s.mean == null ? '—' : fmt(k, s.mean)); })); });
    return el('div', 'card', h('h3', {}, 'Підсумкова таблиця методів'), note, table([h('th', {}, 'Метод'), h('th', { class: 'num' }, 'Успішних'), h('th', { class: 'num', title: 'не вмістилось / помилок' }, 'Збоїв'), KEY_COLS.map((k) => h('th', { class: 'num', title: m.metrics.find((x) => x.id === k)?.title }, SHORT[k]))], rows, 'Прогонів із такими фільтрами ще немає.'));
  }
  const metric = S.metric, info = m.metrics.find((x) => x.id === metric);
  const groups = d.groups.filter((g) => d.cells[g.key]);
  const methodsList = d.methods.filter((x) => groups.some((g) => d.cells[g.key]?.[x.id]));
  const rows = methodsList.map((x) => h('tr', { class: x.real ? 'real' : 'sim' }, h('td', { class: 'm-name' }, x.title), groups.map((g) => {
    const c = d.cells[g.key]?.[x.id]; const s = c?.metrics[metric] || {};
    const vals = methodsList.map((y) => d.cells[g.key]?.[y.id]?.metrics[metric]?.mean).filter((v) => v != null); const dir = better[metric];
    let cls = 'num'; if (s.mean != null && vals.length > 1 && dir !== null && dir !== undefined) { if (s.mean === (dir ? Math.max(...vals) : Math.min(...vals))) cls += ' best'; else if (s.mean === (dir ? Math.min(...vals) : Math.max(...vals))) cls += ' worst'; } if (s.mean == null) cls += ' dim';
    return h('td', { class: cls, title: s.mean == null ? '' : `n=${s.n} · медіана ${fmt(metric, s.median)} · 10–90 %: ${fmt(metric, s.p10)} … ${fmt(metric, s.p90)}` }, s.mean == null ? '—' : fmt(metric, s.mean));
  })));
  const counts = h('tr', {}, h('td', { class: 'dim' }, 'прогонів (успішних)'), groups.map((g) => h('td', { class: 'num dim' }, fmtInt(Math.max(...Object.values(d.cells[g.key]).map((c) => c.ok))))));
  return el('div', 'card', h('h3', {}, `${info.title}${info.unit ? ', ' + info.unit : ''} — за групами`), note, table([h('th', {}, 'Метод'), groups.map((g) => h('th', { class: 'num' }, g.title))], [...rows, counts]));
}

function chartView(cur, m) {
  const xs = [['rate', 'щільності вбудовування', 'Щільність вбудовування, біт на значення каналу'], ['frac', 'заповнення місткості Chunky', 'Заповнення місткості Chunky, частка (1 = повна)'],
    ['text_bytes', 'розміру тексту', 'Розмір тексту, байт (логарифмічна шкала)'], ['mp', 'розміру фото', 'Розмір фото, Мп']];
  const yInfo = m.metrics.find((x) => x.id === (cur.y || S.cy));
  const yTitle = yInfo ? yInfo.title + (yInfo.unit ? `, ${yInfo.unit}` : '') : '';
  const header = el('div', 'tl-row', h('h3', { style: { margin: 0 } }, 'Графік'), el('label', 'tl-note', 'Показник: ', select(m.metrics.map((x) => [x.id, x.title]), S.cy, (v) => { S.cy = v; S.refreshChart(); })), el('label', 'tl-note', 'залежно від ', select(xs, S.cx, (v) => { S.cx = v; S.refreshChart(); })));
  S.refreshChart = async () => { const c = await api('/api/admin/testlab/curve?' + qs({ ...S.filters, x: S.cx, y: S.cy })); header.parentElement.replaceChildren(chartView(c, m)); };
  const ids = Object.keys(cur.series).filter((k) => cur.series[k].length);
  if (!ids.length) return el('div', 'tl', header, h('p', { class: 'fine-note' }, 'Для графіка поки замало даних.'));
  const W = 820, H = 350, P = { l: 80, r: 22, t: 14, b: 52 };
  const allPts = ids.flatMap((k) => (S.off.has(k) ? [] : cur.series[k]));
  const logX = cur.x === 'text_bytes';
  const tx = (v) => (logX ? Math.log10(Math.max(v, 1)) : v);
  const xsv = (allPts.length ? allPts : ids.flatMap((k) => cur.series[k])).map((p) => tx(p[0])), ysv = (allPts.length ? allPts : ids.flatMap((k) => cur.series[k])).map((p) => p[1]);
  let x0 = Math.min(...xsv), x1 = Math.max(...xsv), y0 = Math.min(...ysv), y1 = Math.max(...ysv); if (x1 === x0) { x1 += 1; x0 -= 1; } const padY = (y1 - y0) * 0.08 || 1; y0 -= padY; y1 += padY;
  const X = (v) => P.l + ((tx(v) - x0) / (x1 - x0)) * (W - P.l - P.r), Y = (v) => H - P.b - ((v - y0) / (y1 - y0)) * (H - P.t - P.b);
  const sv = (t, a = {}, ...k) => h('svg:' + t, a, ...k);
  const svg = sv('svg', { class: 'tl-chart', viewBox: `0 0 ${W} ${H}` });
  for (let i = 0; i <= 5; i++) { const v = y0 + ((y1 - y0) * i) / 5, y = Y(v); svg.append(sv('line', { class: 'grid', x1: P.l, x2: W - P.r, y1: y, y2: y }), sv('text', { x: P.l - 8, y: y + 4, 'text-anchor': 'end' }, fmtNum(v, Math.abs(v) < 10 ? 2 : 0))); }
  const ticks = [...new Set(ids.flatMap((k) => cur.series[k].map((p) => p[0])))].sort((a, b) => a - b); let lastX = -1e9;
  ticks.forEach((t) => { if (X(t) - lastX >= 62) { lastX = X(t); svg.append(sv('text', { x: X(t), y: H - P.b + 16, 'text-anchor': 'middle' }, fmtNum(t, t < 1 ? 3 : t < 100 ? 1 : 0))); } });
  svg.append(sv('line', { class: 'ax', x1: P.l, x2: W - P.r, y1: H - P.b, y2: H - P.b }), sv('line', { class: 'ax', x1: P.l, x2: P.l, y1: P.t, y2: H - P.b }),
    sv('text', { class: 'axis', x: (P.l + W - P.r) / 2, y: H - 8, 'text-anchor': 'middle' }, xs.find((x) => x[0] === cur.x)[2]),
    sv('text', { class: 'axis', x: 16, y: (P.t + H - P.b) / 2, 'text-anchor': 'middle', transform: `rotate(-90 16 ${(P.t + H - P.b) / 2})` }, yTitle));
  for (const k of ids) {
    if (S.off.has(k)) continue; const pts = cur.series[k], col = COLORS[k] || '#aaa', dash = m.methods.find((x) => x.id === k)?.real ? '' : '6 4';
    svg.append(sv('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' '), fill: 'none', stroke: col, 'stroke-width': 2.2, 'stroke-dasharray': dash }),
      ...pts.map((p) => sv('circle', { cx: X(p[0]), cy: Y(p[1]), r: 3.2, fill: col }, sv('title', {}, `${methodTitle(k)}: ${fmtNum(p[1], 3)} (n=${p[3]})`))));
  }
  const legend = el('div', 'tl-legend', ...ids.map((k) => h('span', { class: S.off.has(k) ? 'off' : '', onclick: () => { S.off.has(k) ? S.off.delete(k) : S.off.add(k); header.parentElement.replaceChildren(chartView(cur, m)); } }, h('i', { style: { background: COLORS[k] || '#aaa' } }), methodTitle(k))));
  return el('div', 'tl', header, svg, legend, el('p', 'tl-note', 'Середнє значення в діапазонах осі X (не менше 3 прогонів у діапазоні). Пунктир — симульовані методи. Клік по назві в легенді вмикає/вимикає лінію.'));
}

// ============================================================================ усі тести

const RUN_COLS = [['id', '№'], ['image_id', 'Фото'], ['category_title', 'Категорія'], ['mp', 'Мп'], ['method', 'Метод'], ['status', 'Статус'], ['text_kind', 'Вид тексту'], ['text_bytes', 'Байт'], ['text_frac', 'Частка місткості'],
  ['stored_bytes', 'Після стиснення'], ['saved_pct', 'Стиск, %'], ['rate', 'Щільність'], ['changed_pct', 'Змінено, %'], ['psnr', 'PSNR'], ['ssim', 'SSIM'], ['bits_per_change', 'Біт/зміну'], ['noise_delta_pct', 'Δ шуму, %'],
  ['rs_est', 'RS'], ['enc_s', 'Кодув., с'], ['dec_s', 'Декодув., с'], ['decode_ok', 'Декод.']];
const SORTABLE = new Set(['id', 'image_id', 'method', 'status', 'text_bytes', 'text_frac', 'stored_bytes', 'saved_pct', 'rate', 'changed_pct', 'psnr', 'ssim', 'bits_per_change', 'noise_delta_pct', 'rs_est', 'enc_s', 'dec_s', 'decode_ok']);
const STATUS = { ok: ['успішно', ''], too_large: ['не вмістилось', 'gold'], error: ['помилка', 'bad'] };

async function runsView() {
  const m = S.meta, st = S.runs, facets = (await api('/api/admin/testlab/images?limit=1')).facets, out = el('div', 'tl'), box = el('div', 'tl');
  const load = async () => {
    const d = await api('/api/admin/testlab/runs?' + qs({ ...st.filters, sort: st.sort, dir: st.dir, limit: PAGE, offset: st.offset }));
    const fmtCell = (k, r) => { const v = r[k]; if (v == null) return '—'; if (k === 'method') return methodTitle(v); if (k === 'status') return h('span', { class: `tag ${STATUS[v]?.[1] || ''}` }, STATUS[v]?.[0] || v); if (k === 'decode_ok') return v ? '✔' : '✖'; if (k === 'text_frac') return val(v * 100, 1) + ' %'; if (k === 'mp') return val(v, 2);
      if (typeof v === 'number') return val(v, DIGITS[k] ?? (Number.isInteger(v) ? 0 : 2)); return String(v); };
    const head = RUN_COLS.map(([k, t]) => h('th', { class: `${SORTABLE.has(k) ? 'sort' : ''} ${st.sort === k ? 'sorted' : ''}`, onclick: SORTABLE.has(k) ? () => { st.dir = st.sort === k && st.dir === 'desc' ? 'asc' : 'desc'; st.sort = k; st.offset = 0; load(); } : null }, t + (st.sort === k ? (st.dir === 'desc' ? ' ▾' : ' ▴') : '')));
    const rows = d.items.map((r) => h('tr', { class: `clickable ${r.simulated ? 'sim' : 'real'}`, onclick: () => runModal(r.id) }, RUN_COLS.map(([k]) => h('td', { class: typeof r[k] === 'number' ? 'num' : '' }, fmtCell(k, r)))));
    box.replaceChildren(table(head, rows, 'Прогонів із такими фільтрами немає.'), el('div', 'tl-pager', h('button', { class: 'btn ghost small', disabled: st.offset === 0, onclick: () => { st.offset = Math.max(0, st.offset - PAGE); load(); } }, '← Назад'),
      `${fmtInt(Math.min(d.total, st.offset + 1))}–${fmtInt(Math.min(d.total, st.offset + PAGE))} із ${fmtInt(d.total)}`, h('button', { class: 'btn ghost small', disabled: st.offset + PAGE >= d.total, onclick: () => { st.offset += PAGE; load(); } }, 'Далі →')));
  };
  const reload = debounce(() => { st.offset = 0; load(); }, 200);
  const f = st.filters, kinds = ['uk', 'uk_gen', 'en', 'en_gen', 'ascii', 'b64', 'digits', 'repeat', 'json'];
  const bytes = (key, ph) => h('input', { class: 'input num', type: 'number', min: 0, placeholder: ph, value: f[key] || '', style: { width: '7rem' }, oninput: (e) => { f[key] = e.target.value; reload(); } });
  out.append(el('div', 'card tl', el('div', 'tl-row', el('label', 'tl-note', 'Метод ', select([['all', 'Усі'], ...m.methods.map((x) => [x.id, x.title])], f.method || 'all', (v) => { f.method = v === 'all' ? '' : v; reload(); })),
    el('label', 'tl-note', 'Статус ', select([['all', 'Усі'], ['ok', 'успішно'], ['too_large', 'не вмістилось'], ['error', 'помилка']], f.status || 'all', (v) => { f.status = v === 'all' ? '' : v; reload(); })),
    el('label', 'tl-note', 'Вид тексту ', select([['all', 'Усі'], ...kinds.map((k) => [k, k])], f.text_kind || 'all', (v) => { f.text_kind = v === 'all' ? '' : v; reload(); })), el('label', 'tl-note', 'Розмір тексту, Б: ', bytes('bytes_min', 'від'), bytes('bytes_max', 'до'))),
    filterBar(m, facets, reload, f), el('div', 'tl-row', h('button', { class: 'btn ghost small', onclick: () => triggerDownload(`/api/admin/testlab/export?${qs({ ...f, what: 'runs', format: 'csv' })}`) }, '📥 CSV за поточним фільтром'),
      h('button', { class: 'btn ghost small', onclick: () => triggerDownload(`/api/admin/testlab/export?${qs({ ...f, what: 'runs', format: 'json' })}`) }, '📥 JSON'))), box);
  await load();
  return out;
}

async function runModal(id) {
  const full = (await api(`/api/admin/testlab/runs?run_id=${id}&limit=1`)).items[0];
  if (!full) return toast('Прогін не знайдено.', 'error');
  const pairs = Object.entries(full).filter(([k]) => k !== 'error').map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? fmtNum(v, 5) : v]);
  modal({ title: `Прогін №${id} · ${methodTitle(full.method)}`, content: h('div', {}, full.error ? h('p', { class: 'tl-warn' }, full.error) : null, kvList(pairs)) });
}

// ============================================================================ фото

async function imagesView() {
  const m = S.meta, st = S.imgs, out = el('div', 'tl'), box = el('div', 'tl');
  const first = await api('/api/admin/testlab/images?limit=1'), facets = first.facets;
  const load = async () => {
    const d = await api('/api/admin/testlab/images?' + qs({ ...st.filters, q: st.q, sort: st.sort, dir: st.dir, limit: 60, offset: st.offset }));
    const cols = [['id', '№'], ['thumb', ''], ['category', 'Категорія'], ['mp', 'Мп'], ['size', 'Розмір'], ['fmt', 'Формат'], ['noise_pct', 'Шум, %'], ['entropy', 'Ентропія'], ['edge_density', 'Краї'], ['smooth_frac', 'Гладких блоків'], ['brightness', 'Яскравість'], ['contrast', 'Контраст'],
      ['capacity_bytes', 'Місткість, Б'], ['classes', 'Класи'], ['runs', 'Прогонів'], ['license', 'Ліцензія']];
    const head = cols.map(([k, t]) => h('th', { class: `${['id', 'mp', 'noise_pct', 'entropy', 'edge_density', 'smooth_frac', 'brightness', 'contrast', 'capacity_bytes', 'category'].includes(k) ? 'sort' : ''} ${st.sort === k ? 'sorted' : ''}`,
      onclick: ['id', 'mp', 'noise_pct', 'entropy', 'edge_density', 'smooth_frac', 'brightness', 'contrast', 'capacity_bytes', 'category'].includes(k) ? () => { st.dir = st.sort === k && st.dir === 'asc' ? 'desc' : 'asc'; st.sort = k; st.offset = 0; load(); } : null }, t + (st.sort === k ? (st.dir === 'desc' ? ' ▾' : ' ▴') : '')));
    const rows = d.items.map((r) => h('tr', { class: 'clickable', onclick: () => imageModal(r.id) }, h('td', { class: 'num' }, r.id), h('td', {}, r.status === 'ready' ? h('img', { class: 'tl-thumb', loading: 'lazy', src: authUrl(`/api/admin/testlab/thumb/${r.id}`), alt: '' }) : '—'),
      h('td', {}, r.category_title), h('td', { class: 'num' }, val(r.mp, 2)), h('td', {}, `${r.width}×${r.height}`), h('td', {}, r.fmt), h('td', { class: 'num' }, val(r.noise_pct, 1)), h('td', { class: 'num' }, val(r.entropy, 2)), h('td', { class: 'num' }, val(r.edge_density, 3)),
      h('td', { class: 'num' }, val(r.smooth_frac, 2)), h('td', { class: 'num' }, val(r.brightness, 2)), h('td', { class: 'num' }, val(r.contrast, 2)), h('td', { class: 'num' }, r.capacity_bytes != null ? fmtInt(r.capacity_bytes) : '—'),
      h('td', {}, [r.size_class, r.noise_class && 'шум: ' + (CLASS_TITLES[r.noise_class] || ''), r.texture_class && 'текстура: ' + (CLASS_TITLES[r.texture_class] || '')].filter(Boolean).map((t) => h('span', { class: 'tag dim' }, t))),
      h('td', { class: 'num' }, `${r.n_runs}${r.done ? ' ✔' : ''}`), h('td', {}, r.status === 'failed' ? h('span', { class: 'tag bad', title: r.error }, 'збій') : r.license)));
    box.replaceChildren(table(head, rows, 'Фото ще немає — завантажте набір у розділі «Огляд і керування».'), el('div', 'tl-pager', h('button', { class: 'btn ghost small', disabled: st.offset === 0, onclick: () => { st.offset = Math.max(0, st.offset - 60); load(); } }, '← Назад'),
      `${fmtInt(Math.min(d.total, st.offset + 1))}–${fmtInt(Math.min(d.total, st.offset + 60))} із ${fmtInt(d.total)}`, h('button', { class: 'btn ghost small', disabled: st.offset + 60 >= d.total, onclick: () => { st.offset += 60; load(); } }, 'Далі →')));
  };
  const reload = debounce(() => { st.offset = 0; load(); }, 200);
  const search = h('input', { class: 'input', placeholder: 'Пошук за назвою чи автором…', value: st.q, oninput: (e) => { st.q = e.target.value; reload(); } });
  out.append(el('div', 'card tl', el('div', 'tl-row', search, h('button', { class: 'btn ghost small', onclick: () => triggerDownload('/api/admin/testlab/export?what=images&format=csv') }, '📥 CSV усіх фото')), filterBar(m, facets, reload, st.filters)), box);
  await load();
  return out;
}

async function imageModal(id) {
  const d = await api(`/api/admin/testlab/image/${id}`), i = d.image;
  const lic = i.page_url ? h('a', { href: i.page_url, target: '_blank', rel: 'noopener' }, i.license || 'джерело') : i.license;
  const runs = {}; d.runs.forEach((r) => { (runs[r.method] ||= {})[r.status] = r; });
  const tr = Object.entries(runs).map(([k, v]) => { const ok = v.ok || {}; return h('tr', {}, h('td', {}, methodTitle(k)), h('td', { class: 'num' }, ok.n || 0), h('td', { class: 'num' }, val(ok.psnr, 1)), h('td', { class: 'num' }, val(ok.ssim, 4)), h('td', { class: 'num' }, val(ok.changed_pct, 2)), h('td', { class: 'num' }, val(ok.bits_per_change, 2)), h('td', { class: 'num' }, val(ok.total_s, 1))); });
  modal({ title: `Фото №${id} · ${i.category_title || ''}`, content: h('div', {}, h('img', { class: 'tl-photo', src: authUrl(`/api/admin/testlab/photo/${id}`), alt: '' }),
    el('p', 'tl-note', `${i.title || ''} · автор: ${i.author || '—'} · ліцензія: `, lic),
    kvList([['Розмір', `${i.width}×${i.height} (${val(i.mp, 2)} Мп)`], ['Формат / файл', `${i.fmt} · ${fmtInt(i.file_bytes || 0)} Б`], ['Шумних каналів', `${fmtInt(i.noise_channels || 0)} (${val(i.noise_pct, 1)} %)`], ['Індекс забрудненості', val(i.pollution_index, 2)],
      ['Чанків (8×8)', fmtInt(i.chunks_total || 0)], ['Середній шум чанка', val(i.chunk_noise_mean, 2)], ['Макс. шум чанка', i.chunk_noise_max], ['Чанків із шумом', val(i.chunks_noisy_pct, 1) + ' %'], ['Місткість (x=8, y=40)', fmtInt(i.capacity_bytes || 0) + ' Б'],
      ['Ентропія', val(i.entropy, 3)], ['Густина країв', val(i.edge_density, 4)], ['Різкість (дисперсія Лапласіана)', val(i.sharpness, 1)], ['Шум σ (Іммеркер)', val(i.noise_sigma, 2)], ['Гладких блоків 8×8', val(i.smooth_frac, 3)],
      ['Яскравість', val(i.brightness, 3)], ['Контраст', val(i.contrast, 3)], ['Барвистість', val(i.colorfulness, 1)], ['Насиченість', val(i.saturation, 3)], ['Пікселів 0/255', val(i.saturated_frac * 100, 2) + ' %'], ['Унікальних кольорів', val(i.unique_colors, 3)],
      ['RS чистого фото', val(i.cover_rs, 4)], ['Клас розміру / шуму / текстури', `${i.size_class} / ${CLASS_TITLES[i.noise_class] || '—'} / ${CLASS_TITLES[i.texture_class] || '—'}`], ['Текстів', d.texts.length]]),
    runs && tr.length ? h('div', {}, h('h4', {}, 'Результати за методами (середнє)'), table(['Метод', 'Прогонів', 'PSNR', 'SSIM', 'Змінено, %', 'Біт/зміну', 'Час, с'].map((t) => h('th', {}, t)), tr)) : null,
    d.texts.length ? h('div', {}, h('h4', {}, 'Тексти'), el('p', 'tl-note', d.texts.map((t) => `${t.kind} · ${fmtInt(t.target_bytes)} Б`).join(' | '))) : null) });
}

// ============================================================================ детектори і збої

async function detectView() {
  const m = S.meta, d = await api('/api/admin/testlab/detect');
  const byM = {}; d.items.forEach((r) => { (byM[r.method] ||= {})[r.bucket] = r; });
  const methodsList = d.methods.filter((x) => byM[x.id]);
  const heat = (acc) => { const t = Math.max(0, Math.min(1, (acc - 0.5) / 0.5)); return `color-mix(in srgb, #ff6b6b ${Math.round(t * 55)}%, transparent)`; };
  const rows = methodsList.map((x) => h('tr', { class: m.methods.find((y) => y.id === x.id)?.real ? 'real' : 'sim' }, h('td', { class: 'm-name' }, x.title), d.buckets.map((b) => { const r = byM[x.id][b]; return r ? h('td', { class: 'num', style: { background: heat(r.acc) }, title: `P_E ${val(r.pe, 3)} · AUC ${val(r.auc, 3)} · ±${val(r.acc_std, 3)} · фото: ${r.n_cover}, стего: ${r.n_stego}` }, val(r.acc * 100, 1) + ' %') : h('td', { class: 'dim' }, '—'); })));
  return el('div', 'tl', el('div', 'card', h('h3', {}, 'Помітність для простого детектора'),
    el('p', 'tl-note', 'Точність лінійного детектора на SPAM-ознаках (162 числа, перший порядок) = 1 − P_E, де P_E — мінімальна середня помилка за оптимального порогу (стандартна міра в стегоаналізі): 50 % — не відрізняє від чистого фото, 100 % — завжди помічає. Стовпці — щільність вбудовування (біт на значення каналу), розбиття навчання/перевірки — по фото, 10 повторів. Це лабораторна оцінка для порівняння методів, а не абсолютна міра стійкості: сильніші детектори (SRM + ансамбль) помічають більше.'),
    table([h('th', {}, 'Метод'), d.buckets.map((b) => h('th', { class: 'num' }, b))], rows, 'Детектори ще не навчено: вони рахуються після завершення прогонів або за кнопкою «Навчити детектори» в розділі «Огляд і керування».'),
    h('div', { class: 'tl-row' }, h('button', { class: 'btn ghost small', onclick: () => triggerDownload('/api/admin/testlab/export?what=detect&format=csv') }, '📥 CSV'))));
}

async function errorsView() {
  const d = await api('/api/admin/testlab/errors');
  return el('div', 'tl', el('div', 'card', h('h3', {}, `Фото зі збоєм (${d.images.length})`), table(['№', 'Файл', 'Категорія', 'Мп', 'Спроб', 'Причина'].map((t) => h('th', {}, t)), d.images.map((r) => h('tr', {}, h('td', {}, r.id), h('td', {}, r.file), h('td', {}, r.category), h('td', {}, val(r.mp, 1)), h('td', {}, r.fail_count), h('td', { class: 'ellip wide' }, r.error || ''))), 'Збоїв немає.')),
    el('div', 'card', h('h3', {}, `Прогони, що не вдались (${d.runs.length})`), table(['№', 'Фото', 'Метод', 'Статус', 'Текст', 'Повідомлення'].map((t) => h('th', {}, t)), d.runs.map((r) => h('tr', {}, h('td', {}, r.id), h('td', {}, r.file), h('td', {}, methodTitle(r.method)), h('td', {}, STATUS[r.status]?.[0] || r.status), h('td', {}, `${r.text_kind} · ${fmtInt(r.text_bytes)} Б`), h('td', { class: 'ellip wide' }, r.error || ''))), 'Таких прогонів немає.')),
    el('div', 'card', h('h3', {}, `Прогони, де повідомлення не декодувалось (${d.decode_fail.length})`), table(['№', 'Фото', 'Метод', 'Текст'].map((t) => h('th', {}, t)), d.decode_fail.map((r) => h('tr', {}, h('td', {}, r.id), h('td', {}, r.file), h('td', {}, methodTitle(r.method)), h('td', {}, `${r.text_kind} · ${fmtInt(r.text_bytes)} Б`))), 'Усе, що кодувалось справжніми методами, декодується правильно.')));
}

const VIEWS = { overview, results, runs: runsView, images: imagesView, detect: detectView, errors: errorsView };
