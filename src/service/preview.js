/* Preview next to the web form's text fields, with the same renderer as on the TV. Bundled separately and served as /preview.js. */
import { partsOf, render } from '../app/markdown.js';
import { t, useLanguage } from '../app/i18n.js';
import css from './preview.css';

/* A shadow root keeps styles and ids of the document apart from the form. */
window.createPreview = (host, lang) => {
  useLanguage(lang);
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css;
  const body = document.createElement('div');
  root.appendChild(style);
  root.appendChild(body);

  // Links must not leave the page with unsaved changes.
  root.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') || '';
    if (/^(https?|mailto):/i.test(href)) { window.open(href, '_blank', 'noopener'); return; }
    let id = href.replace(/^#/, '');
    try { id = decodeURIComponent(id); } catch (err) { /* leave as is */ }
    const goal = Array.from(body.querySelectorAll('[id],[data-anchor]')).find((el) => el.id === id || el.getAttribute('data-anchor') === id);
    if (goal) goal.scrollIntoView();
  });

  return (text, url, max) => {
    const parts = partsOf(text, max);
    const nodes = parts.map((part, i) => {
      const article = document.createElement('article');
      render(part, article, url);
      Array.from(article.querySelectorAll('pre > code.language-mermaid')).forEach((code) => {
        const note = document.createElement('p');
        note.className = 'note';
        note.textContent = t('web.diagram');
        code.parentNode.parentNode.insertBefore(note, code.parentNode);
      });
      if (parts.length > 1) {
        const label = document.createElement('p');
        label.className = 'column';
        label.textContent = t('web.column', i + 1);
        article.insertBefore(label, article.firstChild);
      }
      return article;
    });
    body.textContent = '';
    nodes.forEach((n) => body.appendChild(n));
  };
};
