/* Läuft als Web Worker, damit die Fernbedienung beim Zeichnen nicht stockt. */
import 'core-js/actual/array/at';
import 'core-js/actual/array/flat';
import 'core-js/actual/array/flat-map';
import 'core-js/actual/object/from-entries';
import 'core-js/actual/string/match-all';
import 'core-js/actual/string/replace-all';
import { renderMermaidSVG } from 'beautiful-mermaid';
import { simplify } from './simple.js';

/* Liefert SVG oder null, wenn dieses Diagramm das große Mermaid braucht. */
export function draw(source) {
  try {
    const simple = simplify(source);
    return simple && renderMermaidSVG(simple, { bg: 'var(--bg)', fg: 'var(--fg)', transparent: true, line: 'var(--line)', accent: 'var(--accent)', muted: 'var(--muted)', surface: 'var(--surface)', border: 'var(--border)' });
  } catch (e) { return null; }
}

self.fastDiagram = draw;
if (self.isDiagramWorker) {
  self.addEventListener('message', (e) => self.postMessage({ id: e.data.id, svg: draw(e.data.source) }));
  draw('graph LR\n  A --> B'); // Aufwärmen: das erste Diagramm ist mit Abstand das langsamste
}
