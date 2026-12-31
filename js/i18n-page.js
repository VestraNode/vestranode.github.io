// i18n-page.js — статичні сторінки. Стаття (main data-page="…") береться цілою з i18n/articles/<мова>.html,
// решта тексту (шапка, підвал) перекладається словником із i18n.js.
import { LANG } from './i18n.js';

const main = document.querySelector('main[data-page]');
if (main && LANG !== 'uk') {
  try {
    const res = await fetch(new URL(`./i18n/articles/${LANG}.html`, import.meta.url));
    if (!res.ok) throw new Error(String(res.status));
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const page = doc.querySelector(`template[data-page="${main.dataset.page}"]`);
    if (page) {
      main.innerHTML = page.innerHTML;
      main.lang = LANG;
      document.title = page.dataset.title;
      document.querySelector('meta[name="description"]')?.setAttribute('content', page.dataset.desc);
    }
  } catch { /* лишається українська стаття */ }
}
