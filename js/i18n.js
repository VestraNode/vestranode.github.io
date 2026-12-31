// i18n.js — мова інтерфейсу. Тексти в коді написані українською; для інших мов тут
// підвантажується словник i18n/<мова>.json {український рядок: переклад} і перекладається все,
// що з'являється на сторінці (зокрема повідомлення та назви нод, які присилає сервер).
// Мова — вибрана в налаштуваннях, інакше системна (мова браузера чи пристрою).

export const LANGS = { uk: 'Українська', en: 'English', pl: 'Polski', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', pt: 'Português' };
const LOCALES = { uk: 'uk-UA', en: 'en-GB', pl: 'pl-PL', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', pt: 'pt-PT' };
const STORE_KEY = 'vn:lang';

const preferred = () => (navigator.languages?.length ? navigator.languages : [navigator.language || '']);
const primary = (tag) => String(tag).toLowerCase().split('-')[0];

/** Мова пристрою: перша підтримувана зі списку бажаних; російська й білоруська → українська; інакше англійська. */
export function systemLang() {
  for (const tag of preferred()) {
    const code = primary(tag);
    if (code === 'ru' || code === 'be') return 'uk';
    if (Object.hasOwn(LANGS, code)) return code;
  }
  return 'en';
}

/** Вибрана користувачем мова або '' («як у системі»). */
export function savedLang() {
  try { const v = JSON.parse(localStorage.getItem(STORE_KEY)); return Object.hasOwn(LANGS, v) ? v : ''; } catch { return ''; }
}

export function setLang(code) {
  try {
    if (Object.hasOwn(LANGS, code)) localStorage.setItem(STORE_KEY, JSON.stringify(code));
    else localStorage.removeItem(STORE_KEY);
  } catch { /* сховище недоступне */ }
  const url = new URL(location.href);
  url.searchParams.delete('lang');
  if (url.href === location.href) location.reload(); else location.replace(url.href);
}

function detect() {
  const fromUrl = new URLSearchParams(location.search).get('lang');        // ?lang=de — посилання одразу потрібною мовою
  if (Object.hasOwn(LANGS, fromUrl)) return fromUrl;
  if (savedLang()) return savedLang();
  if (/bot|crawl|spider|slurp|lighthouse/i.test(navigator.userAgent)) return 'uk';    // пошуковики індексують українську версію
  return systemLang();
}

export let LANG = detect();
/** Локаль для чисел і дат. */
export const LOCALE = (LANG !== 'uk' && preferred().find((tag) => primary(tag) === LANG && String(tag).includes('-'))) || LOCALES[LANG];

// ---------------------------------------------------------------- переклад рядка
const CYRILLIC = /[\u0400-\u04FF]/;
const exact = new Map(), patterns = [], cache = new Map();
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const edges = (raw, core) => raw.match(/^\s*/)[0] + core + raw.match(/\s*$/)[0];

function load(table) {
  for (const [uk, translated] of Object.entries(table)) {
    const key = norm(uk);
    if (!/\{\d+\}/.test(key)) { exact.set(key, translated); continue; }
    const parts = key.split(/\{(\d+)\}/), order = [];
    let re = '', anchor = '', weight = 0;
    parts.forEach((p, i) => {
      if (i % 2) { order.push(p); re += '([\\s\\S]*?)'; return; }
      re += escapeRe(p); weight += p.length;
      if (p.length > anchor.length) anchor = p;
    });
    patterns.push({ re: new RegExp(`^${re}$`), order, translated, anchor, weight });
  }
  patterns.sort((a, b) => b.weight - a.weight);                            // спершу найточніші шаблони
}

/** Переклад нормалізованого рядка або null, якщо його немає в словнику. */
function lookup(s, depth) {
  if (!CYRILLIC.test(s)) return s;
  const hit = exact.get(s);
  if (hit !== undefined) return hit;
  if (depth > 4) return null;
  for (const p of patterns) {
    if (!s.includes(p.anchor)) continue;
    const m = p.re.exec(s);
    if (!m) continue;
    const values = {};
    let ok = true;
    p.order.forEach((n, i) => {
      const raw = m[i + 1], core = norm(raw), found = core ? lookup(core, depth + 1) : null;
      if (core && found === null && p.weight < 12) ok = false;             // короткий шаблон не має «з'їдати» чужий текст
      values[n] = found === null ? raw : edges(raw, found);
    });
    if (ok) return p.translated.replace(/\{(\d+)\}/g, (_, n) => values[n] ?? '');
  }
  return pieces(s, depth);
}

/** Рядки, складені в коді з кількох частин: «а · б», «Речення. Речення.», «Заголовок: деталі», «✖ текст». */
function pieces(s, depth) {
  for (const re of [/( · )/, /((?<=[.!?…]) )/, /( — )/]) {
    const bits = s.split(re);
    if (bits.length < 3) continue;
    let ok = true;
    const out = bits.map((b, i) => {
      if (i % 2) return b;
      const found = lookup(b, depth + 1);
      if (found === null) ok = false;
      return found;
    });
    if (ok) return out.join('');
  }
  const colon = s.match(/^(.*?:) (.*)$/);
  if (colon) {
    let head = lookup(colon[1], depth + 1);
    if (head === null) {                                                  // «Метод (симуляція): 56»
      const bare = lookup(colon[1].slice(0, -1), depth + 1);
      if (bare !== null) head = `${bare}:`;
    }
    if (head !== null && head !== colon[1]) return `${head} ${lookup(colon[2], depth + 1) ?? colon[2]}`;
  }
  const arrow = s.match(/^(.*?)( [→←↗↑↓▾▸])$/);
  if (arrow) {
    const rest = lookup(arrow[1], depth + 1);
    if (rest !== null) return rest + arrow[2];
  }
  const wrapped = s.match(/^([[«])(.*)([\]»])$/);                        // «[Імпорт фото]», «„Назва“» у терміналі
  if (wrapped) {
    const inner = lookup(wrapped[2], depth + 1);
    if (inner !== null) return wrapped[1] + inner + wrapped[3];
  }
  if (s.includes(' → ')) {                                                // «„Фото“ → фото 480×360»
    const out = s.split(' → ').map((part) => lookup(part, depth + 1) ?? part).join(' → ');
    if (out !== s) return out;
  }
  const note = s.match(/^(.*?) (\([^()]*\))$/);
  if (note) {
    const rest = lookup(note[1], depth + 1), aside = lookup(note[2], depth + 1);
    if (rest !== null && aside !== null) return `${rest} ${aside}`;
    const inner = lookup(note[2].slice(1, -1), depth + 1);
    if (rest !== null && inner !== null) return `${rest} (${inner})`;
  }
  const mark = s.match(/^([^\p{L}\p{N}«(]+ )(.*)$/u);
  if (mark) {
    const rest = lookup(mark[2], depth + 1);
    if (rest !== null) return mark[1] + rest;
  }
  return null;
}

/** Переклад українського рядка вибраною мовою; невідомі рядки повертаються як є. */
export function t(s) {
  if (LANG === 'uk' || typeof s !== 'string' || !CYRILLIC.test(s)) return s;
  let out = cache.get(s);
  if (out === undefined) {
    const found = lookup(norm(s), 0);
    out = found === null ? s : edges(s, found);
    if (cache.size > 4000) cache.clear();
    cache.set(s, out);
  }
  return out;
}

// ---------------------------------------------------------------- переклад сторінки
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-tip'];
const KEEP = '[data-no-i18n],[translate="no"]';                                     // чужий текст: проєкти, повідомлення, файли
const KEEP_TEXT = `${KEEP},script,style,textarea,pre,code,[contenteditable="true"]`;

function translateText(node) {
  const el = node.parentElement;
  if (!el || !CYRILLIC.test(node.data) || el.closest(KEEP_TEXT)) return;
  const out = t(node.data);
  if (out === node.data) return;
  if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', norm(node.data));   // значення списку лишається тим самим
  node.data = out;
}

function translateAttr(el, name) {
  const value = el.getAttribute(name);
  if (!value || !CYRILLIC.test(value)) return;
  const out = t(value);
  if (out !== value) el.setAttribute(name, out);
}

function translateElement(el) {
  if (el.closest(KEEP)) return;
  ATTRS.forEach((name) => translateAttr(el, name));
  if (el.tagName === 'META') translateAttr(el, 'content');
}

function walk(root) {
  if (root.nodeType === Node.TEXT_NODE) return translateText(root);
  if (root.nodeType !== Node.ELEMENT_NODE) return undefined;
  translateElement(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateText(n); else translateElement(n);
  }
  return undefined;
}

function watch() {
  walk(document.documentElement);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(walk);
      else if (r.type === 'characterData') translateText(r.target);
      else translateElement(r.target);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, 'content'] });
}

if (LANG !== 'uk') {
  try {
    const res = await fetch(new URL(`./i18n/${LANG}.json`, import.meta.url));
    if (!res.ok) throw new Error(String(res.status));
    load(await res.json());
    watch();
  } catch {
    LANG = 'uk';                                                            // словник не завантажився — лишаємо українську
  }
}
document.documentElement.lang = LANG;
