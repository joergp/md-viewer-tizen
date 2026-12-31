import languages from '../i18n/languages.js';
import helpDe from '../i18n/help.de.md';
import helpEn from '../i18n/help.en.md';

const help = { de: helpDe, en: helpEn };
let lang = 'en';

function detect() {
  const wanted = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'])
    .map((l) => l.slice(0, 2).toLowerCase());
  return wanted.filter((l) => languages[l])[0] || 'en';
}

export function t(key, value) {
  const text = languages[lang][key] || languages.en[key] || key;
  return text.replace('{0}', () => (value === undefined ? '' : value));
}

export function useLanguage(choice) { lang = languages[choice] ? choice : detect(); }

/* 'auto' or a language code; also relabels the fixed texts of the page. */
export function setLanguage(choice) {
  useLanguage(choice);
  document.documentElement.lang = lang;
  Array.from(document.querySelectorAll('[data-t]')).forEach((el) => { el.textContent = t(el.getAttribute('data-t')); });
}

export const languageChoices = ['auto'].concat(Object.keys(languages));
export const languageLabel = (choice) => (languages[choice] ? languages[choice].name : t('menu.languageAuto', languages[detect()].name));
export const currentLanguage = () => lang;
export const helpText = () => help[lang] || help.en;

/* Error with a code so that TV and web form can each show it in their own language. */
export function fail(code, detail) {
  const e = new Error(code);
  e.code = code;
  e.detail = detail;
  return e;
}
export const explain = (e) => (typeof e.code === 'string' && languages.en['error.' + e.code]
  ? t('error.' + e.code, e.detail) : e.message || e.name || String(e));
