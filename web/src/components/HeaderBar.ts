import { s } from '../state/store';
import { t } from '../ui/labels';
import { el, save } from '../ui/dom';
import { isTerm } from '../i18n';

export function applyTheme() {
  document.documentElement.dataset.theme = s.theme;
  el('theme').setAttribute('aria-pressed', String(s.theme === 'light'));
  el('theme-label').textContent = t(s.theme === 'light' ? 'dark' : 'light');
}
export function applyLanguage() {
  document.documentElement.lang = s.language;
  document.title = 'ICERX | ' + (s.language === 'en' ? 'Aviation Research Terminal' : '航空价值链研究终端');
  for (const elem of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = elem.dataset.i18n;
    if (key && isTerm(key)) elem.textContent = t(key);
  }
  for (const elem of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
    const key = elem.dataset.i18nAria;
    if (key && isTerm(key)) elem.setAttribute('aria-label', t(key));
  }
  for (const elem of document.querySelectorAll<HTMLElement>('[data-i18n-placeholder]')) {
    const key = elem.dataset.i18nPlaceholder;
    if (key && isTerm(key)) elem.setAttribute('placeholder', t(key));
  }
  const toggle = el('language');
  toggle.textContent = s.language === 'en' ? '中文' : 'EN';
  toggle.lang = s.language === 'en' ? 'zh-CN' : 'en';
  toggle.setAttribute('aria-label', s.language === 'en' ? '切换至中文' : 'Switch to English');
  applyTheme();
}

export function bindHeader(onLocale: () => void, onTheme: () => void) {
el('language').addEventListener('click', () => {
  s.language = s.language === 'en' ? 'zh-CN' : 'en';
  save('icerx.aviation.lang', s.language); onLocale();
});
el('theme').addEventListener('click', () => {
  s.theme = s.theme === 'dark' ? 'light' : 'dark';
  save('icerx.aviation.theme', s.theme); applyTheme(); onTheme();
});
}
