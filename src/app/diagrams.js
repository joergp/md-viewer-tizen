/* Diagrams. Common types are drawn quickly by beautiful-mermaid in a web worker, the rest by the much larger
   Mermaid, which is only loaded when needed. */
import DOMPurify from 'dompurify';
import { t } from './i18n.js';

let counter = 0;

// Mermaid's dark theme draws areas almost black, hence our own colours.
const FILLS = ['#2f6f66', '#5b4a86', '#8a5a2b', '#2f5f8a', '#86405f', '#4f6f2f', '#6f3f3f', '#3f6f7f', '#6a6430', '#4a5560', '#7a4a7a', '#37705a'];
const DARK = {
  darkMode: true, background: '#15191c', mainBkg: '#24403c',
  primaryColor: '#24403c', primaryTextColor: '#ebe8e1', primaryBorderColor: '#78d3c3',
  secondaryColor: '#3b3354', secondaryTextColor: '#ebe8e1', tertiaryColor: '#20272b', tertiaryTextColor: '#ebe8e1',
  lineColor: '#a9b2b7', textColor: '#ebe8e1', edgeLabelBackground: '#20272b',
  noteBkgColor: '#4a4122', noteTextColor: '#ebe8e1', pieStrokeColor: '#15191c', pieOuterStrokeColor: '#15191c', pieOpacity: '1',
};
FILLS.forEach((color, i) => { DARK['pie' + (i + 1)] = color; DARK['cScale' + i] = color; DARK['cScaleLabel' + i] = '#ffffff'; });
const TINTS = ['#a9d8cf', '#cdc0ea', '#f0cfa6', '#b4d3ee', '#eebfd2', '#cbe0ac', '#e8c0bd', '#b7dbe4', '#e2dba2', '#ccd4da', '#e2c3e2', '#b5dcc5'];
const LIGHT = {
  background: '#f4f2ec', mainBkg: '#ffffff',
  primaryColor: '#d5ebe6', primaryTextColor: '#1c2124', primaryBorderColor: '#0b6b5e',
  secondaryColor: '#e4dcf4', secondaryTextColor: '#1c2124', tertiaryColor: '#e6e3da', tertiaryTextColor: '#1c2124',
  lineColor: '#566067', textColor: '#1c2124', edgeLabelBackground: '#e6e3da',
  noteBkgColor: '#f5e9bd', noteTextColor: '#1c2124', pieStrokeColor: '#f4f2ec', pieOuterStrokeColor: '#f4f2ec', pieOpacity: '1',
};
TINTS.forEach((color, i) => { LIGHT['pie' + (i + 1)] = color; LIGHT['cScale' + i] = color; LIGHT['cScaleLabel' + i] = '#1c2124'; });

const PALETTES = {
  dark: { bg: '#15191c', fg: '#ebe8e1', line: '#a9b2b7', accent: '#78d3c3', muted: '#a9b2b7', surface: '#24403c', border: '#78d3c3' },
  light: { bg: '#f4f2ec', fg: '#1c2124', line: '#566067', accent: '#0b6b5e', muted: '#566067', surface: '#ffffff', border: '#0b6b5e' },
};

const scripts = {};
function loadScript(src) {
  if (!scripts[src]) {
    scripts[src] = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = s.onerror = resolve;
      document.body.appendChild(s);
    });
  }
  return scripts[src];
}

/* ---------- Fast path ---------- */

let drawer = null;

/* Can be called ahead of time so everything is warm for the first diagram. */
export function prepareDiagrams() {
  if (!drawer) {
    drawer = loadScript('diagrams.js').then(() => {
      if (!window.diagramSource) return () => Promise.resolve(null);
      // Without a document, the ELK layout library mistakes itself for its own worker.
      const code = 'self.isDiagramWorker=true;self.document=self.document||{};' + window.diagramSource;
      try { return viaWorker(code); } catch (e) { return onPage(); }
    });
  }
  return drawer;
}

function onPage() {
  try { new Function(window.diagramSource)(); } catch (e) { /* browser too old */ }
  return (source) => Promise.resolve(window.fastDiagram ? window.fastDiagram(source) : null);
}

function viaWorker(code) {
  const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  const open = {};
  let id = 0;
  let broken = null;
  const giveUp = () => {
    if (broken) return;
    worker.terminate();
    broken = onPage();
    Object.keys(open).forEach((k) => { broken(open[k].source).then(open[k].resolve); delete open[k]; });
  };
  worker.onmessage = (e) => { if (open[e.data.id]) { open[e.data.id].resolve(e.data.svg); delete open[e.data.id]; } };
  worker.onerror = giveUp;
  return (source) => (broken ? broken(source) : new Promise((resolve) => {
    open[++id] = { source, resolve };
    worker.postMessage({ id, source });
  }));
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16));

/* beautiful-mermaid mixes colours with color-mix(), unknown to TV browsers before 2024, so compute them here. */
function paint(svg, theme) {
  const vars = Object.assign({}, PALETTES[theme]);
  const value = (text) => {
    let last;
    do {
      last = text;
      text = text
        .replace(/var\(--([\w-]+)(?:,\s*(?:[^()]|\([^()]*\))*)?\)/g, (all, name) => vars[name] || all)
        .replace(/color-mix\(in srgb,\s*(#[0-9a-f]{6})\s+(\d+)%,\s*(#[0-9a-f]{6})\)/gi, (all, a, percent, b) => {
          const y = channels(b);
          return '#' + channels(a).map((x, i) => ('0' + Math.round((x * percent + y[i] * (100 - percent)) / 100).toString(16)).slice(-2)).join('');
        });
    } while (text !== last);
    return text;
  };
  svg = svg.replace(/@import[^;]*;/g, '');
  // In order, because derived colours build on each other.
  const defs = /--(_[\w-]+):\s*([^;]+);/g;
  let m;
  while ((m = defs.exec(svg))) vars[m[1]] = value(m[2].trim());
  vars['_text-faint'] = vars.muted; // hardly readable from a distance otherwise
  svg = value(svg.replace(/<style>[\s\S]*?<\/style>/g, ''));
  if (/var\(|color-mix\(/.test(svg)) return null;
  // Make ids unique, otherwise several diagrams share their arrowheads.
  const prefix = 'd' + counter++ + '-';
  svg = svg.replace(/ id="([^"]+)"/g, ' id="' + prefix + '$1"').replace(/url\(#([^)]+)\)/g, 'url(#' + prefix + '$1)');
  return DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true }, FORBID_TAGS: ['style', 'a', 'image'] });
}

/* ---------- Mermaid for all other types ---------- */

async function drawWithMermaid(source, theme) {
  await loadScript('mermaid.js');
  const lib = window.mermaidLib;
  if (!lib) throw new Error(t('doc.diagramOld'));
  lib.initialize({
    startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
    theme: 'base', themeVariables: theme === 'light' ? LIGHT : DARK,
    // Otherwise Mermaid places the text of round mindmap nodes off centre.
    themeCSS: '.mindmap-node circle ~ .label text { text-anchor: middle; }',
    htmlLabels: false, flowchart: { htmlLabels: false }, gantt: { useWidth: 900, fontSize: 15, sectionFontSize: 15 },
  });
  try {
    return (await lib.render('diagram' + counter++, source)).svg;
  } catch (e) { throw new Error(t('doc.diagramBad', String(e.message || e).split('\n')[0])); }
}

/* ---------- Drawing ---------- */

const raw = new Map(); // source -> SVG without colours, null = needs Mermaid
const finished = new Map(); // theme + source -> finished Mermaid SVG
function remember(map, key, svg) {
  if (map.size >= 60) map.delete(map.keys().next().value);
  map.set(key, svg);
  return svg;
}

async function draw(source, theme) {
  if (!raw.has(source)) remember(raw, source, await (await prepareDiagrams())(source));
  const fast = raw.get(source) && paint(raw.get(source), theme);
  if (fast) return { svg: fast, scale: 2.4 };
  const key = theme + source;
  return { svg: finished.get(key) || remember(finished, key, await drawWithMermaid(source, theme)), scale: 2 };
}

function note(box, text) {
  let p = box.querySelector('.diagramNote');
  if (!p) {
    p = document.createElement('p');
    p.className = 'diagramNote';
    box.insertBefore(p, box.firstChild);
  }
  p.textContent = text;
}

/* Draws all Mermaid blocks in `root` (again when the theme changes). If that fails, the source stays visible. */
export async function drawDiagrams(root, theme) {
  Array.from(root.querySelectorAll('pre > code.language-mermaid')).forEach((code) => {
    const box = document.createElement('div');
    box.className = 'diagram';
    box.source = code.textContent;
    const pre = code.parentNode;
    pre.parentNode.replaceChild(box, pre);
    box.appendChild(pre);
    note(box, t('doc.diagramBusy'));
  });
  const boxes = Array.from(root.querySelectorAll('.diagram')).filter((b) => b.source);
  boxes.forEach((box) => { box.wanted = theme; });
  for (const box of boxes) {
    let result = null;
    let problem = '';
    try { result = await draw(box.source, theme); } catch (e) { problem = e.message; }
    if (!root.contains(box)) return false;
    if (box.wanted !== theme) continue; // the theme was changed in the meantime
    if (result) {
      box.innerHTML = result.svg;
      const el = box.querySelector('svg');
      // Diagrams come in desktop size; show them larger on the TV, but within limits.
      el.style.maxWidth = Math.round(el.viewBox.baseVal.width * result.scale) + 'px';
    } else note(box, problem);
  }
  return boxes.length > 0;
}
