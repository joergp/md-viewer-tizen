import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import { t } from './i18n.js';
import { mayHaveColumns, splitColumns } from './segments.js';

function highlight(code, lang) {
  if (lang && hljs.getLanguage(lang)) {
    try { return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value; } catch (e) { /* without colours */ }
  }
  return '';
}

// Embedded HTML is common in READMEs. It always goes through DOMPurify
// because the app has access to TV APIs.
const md = new MarkdownIt({ html: DOMPurify.isSupported, linkify: true, highlight }).use(footnote);

// style attributes are removed, so output column alignment as align.
md.renderer.rules.th_open = md.renderer.rules.td_open = (tokens, i, options, env, self) => {
  const m = /text-align:\s*(\w+)/.exec(tokens[i].attrGet('style') || '');
  if (m) tokens[i].attrs = [['align', m[1]]];
  return self.renderToken(tokens, i, options);
};

// Remember the source line so that checkboxes can be switched in the text.
md.renderer.rules.list_item_open = (tokens, i, options, env, self) => {
  tokens[i].attrSet('data-line', String(env.firstLine + tokens[i].map[0]));
  return self.renderToken(tokens, i, options);
};

function splitFrontMatter(text) {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m || !/^[\w-]+[ \t]*:/m.test(m[1])) return { body: text, title: '' };
  const found = /^title[ \t]*:[ \t]*(.+)$/m.exec(m[1]);
  return { body: text.slice(m[0].length), title: found ? found[1].trim().replace(/^(["'])(.*)\1$/, '$2') : '' };
}

export function titleOf(text, fallback) {
  const front = splitFrontMatter(text);
  if (front.title) return front.title;
  const tokens = md.parse(front.body, {});
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type === 'heading_open') {
      const plain = tokens[i + 1].children
        .filter((c) => c.type === 'text' || c.type === 'code_inline').map((c) => c.content).join('').trim();
      if (plain) return plain;
    }
  }
  if (fallback) return fallback;
  const line = front.body.split('\n').filter((l) => l.trim())[0] || t('doc.untitled');
  return line.trim().slice(0, 60);
}

function slug(text) {
  return text.trim().toLowerCase().replace(/[\s]+/g, '-').replace(/[!-,./:-@[-^`{-~]/g, '');
}

function resolveUrl(src, base) {
  if (/^(https?:|data:image\/)/i.test(src)) return src;
  if (/^\/\//.test(src)) return 'https:' + src;
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || !base) return '';
  try { return new URL(src, base).href; } catch (e) { return ''; }
}

/* The parts of a document that get a column each; usually just one. */
export function partsOf(text, max) {
  const { body } = splitFrontMatter(text);
  const offset = text.slice(0, text.length - body.length).split(/\r\n?|\n/).length - 1;
  if (!mayHaveColumns(body)) return [{ text: body, firstLine: offset }];
  const env = {};
  // Link targets may be defined in another part.
  return splitColumns(body, md.parse(body, env), max)
    .map((p) => ({ text: p.text, firstLine: p.firstLine + offset, references: env.references }));
}

/* Writes a part to `target` and returns the headings for the table of contents. */
export function render({ text, firstLine, references }, target, base) {
  const html = md.render(text, { firstLine, references: Object.assign({}, references) });
  const clean = DOMPurify.isSupported
    ? DOMPurify.sanitize(html, {
        RETURN_DOM_FRAGMENT: true,
        FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea', 'video', 'audio', 'source', 'dialog'],
        FORBID_ATTR: ['style', 'srcset', 'autofocus', 'tabindex'],
      })
    : document.createRange().createContextualFragment(html);

  Array.from(clean.querySelectorAll('img')).forEach((img) => {
    const placeholder = () => {
      const span = document.createElement('span');
      span.className = 'noimg';
      span.textContent = t('doc.image', img.getAttribute('alt') || img.getAttribute('data-src') || t('doc.noImage'));
      if (img.parentNode) img.parentNode.replaceChild(span, img);
    };
    const original = img.getAttribute('src') || '';
    img.setAttribute('data-src', original.slice(0, 80));
    const src = resolveUrl(original, base);
    if (!src) return placeholder();
    img.onerror = placeholder;
    img.src = src;
    return undefined;
  });

  Array.from(clean.querySelectorAll('li')).forEach((li) => {
    const holder = li.firstElementChild && li.firstElementChild.tagName === 'P' ? li.firstElementChild : li;
    const first = holder.firstChild;
    const m = first && first.nodeType === 3 && /^\s*\[([ xX])\]\s+/.exec(first.data);
    if (!m) return;
    first.data = first.data.slice(m[0].length);
    const box = document.createElement('span');
    box.className = 'box';
    box.textContent = m[1] === ' ' ? '☐' : '☑';
    holder.insertBefore(box, first);
    li.className = 'task';
  });

  Array.from(clean.querySelectorAll('details')).forEach((d) => { d.open = true; });

  const seen = {};
  const headings = Array.from(clean.querySelectorAll('h1,h2,h3')).map((el) => {
    const key = slug(el.textContent);
    const n = seen['$' + key] || 0;
    seen['$' + key] = n + 1;
    el.setAttribute('data-anchor', n ? key + '-' + n : key);
    return { el, level: Number(el.tagName[1]), text: el.textContent.trim() };
  }).filter((h) => h.text);

  target.textContent = '';
  target.appendChild(clean);
  return headings;
}
