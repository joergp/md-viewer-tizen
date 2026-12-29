/* Runs as a web worker so the remote control stays responsive while drawing. */
import 'core-js/actual/array/at';
import 'core-js/actual/array/flat';
import 'core-js/actual/array/flat-map';
import 'core-js/actual/object/from-entries';
import 'core-js/actual/string/match-all';
import 'core-js/actual/string/replace-all';
import { renderMermaidSVG } from 'beautiful-mermaid';
import { simplify } from './simple.js';

/* Returns SVG, or null if this diagram needs Mermaid. */
export function draw(source) {
  try {
    const simple = simplify(source);
    return simple && renderMermaidSVG(simple, { bg: 'var(--bg)', fg: 'var(--fg)', transparent: true, line: 'var(--line)', accent: 'var(--accent)', muted: 'var(--muted)', surface: 'var(--surface)', border: 'var(--border)' });
  } catch (e) { return null; }
}

self.fastDiagram = draw;
if (self.isDiagramWorker) {
  self.addEventListener('message', (e) => self.postMessage({ id: e.data.id, svg: draw(e.data.source) }));
  draw('graph LR\n  A --> B'); // warm-up: the first diagram is by far the slowest
}
