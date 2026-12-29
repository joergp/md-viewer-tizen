/* Mermaid-Diagramme. Die Bibliothek wird erst beim ersten Diagramm geladen. */
import { t } from './i18n.js';

let library = null;
let counter = 0;

// Das dunkle Schema von Mermaid zeichnet Flächen fast schwarz, deshalb eigene Farben.
const FILLS = ['#2f6f66', '#5b4a86', '#8a5a2b', '#2f5f8a', '#86405f', '#4f6f2f', '#6f3f3f', '#3f6f7f', '#6a6430', '#4a5560', '#7a4a7a', '#37705a'];
const DARK = {
  darkMode: true, background: '#15191c', mainBkg: '#24403c',
  primaryColor: '#24403c', primaryTextColor: '#ebe8e1', primaryBorderColor: '#78d3c3',
  secondaryColor: '#3b3354', secondaryTextColor: '#ebe8e1', tertiaryColor: '#20272b', tertiaryTextColor: '#ebe8e1',
  lineColor: '#a9b2b7', textColor: '#ebe8e1', edgeLabelBackground: '#20272b',
  noteBkgColor: '#4a4122', noteTextColor: '#ebe8e1', pieStrokeColor: '#15191c', pieOuterStrokeColor: '#15191c', pieOpacity: '1',
};
FILLS.forEach((color, i) => { DARK['pie' + (i + 1)] = color; DARK['cScale' + i] = color; DARK['cScaleLabel' + i] = '#ffffff'; });

function loadLibrary() {
  if (!library) {
    library = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'mermaid.js';
      s.onload = s.onerror = () => resolve(window.mermaidLib || null);
      document.body.appendChild(s);
    });
  }
  return library;
}

/* Zeichnet alle Mermaid-Blöcke in `root` (beim Farbwechsel erneut). Klappt es nicht, bleibt der Quelltext stehen. */
export async function drawDiagrams(root, theme) {
  Array.from(root.querySelectorAll('pre > code.language-mermaid')).forEach((code) => {
    const box = document.createElement('div');
    box.className = 'diagram';
    box.source = code.textContent;
    const pre = code.parentNode;
    pre.parentNode.replaceChild(box, pre);
    box.appendChild(pre);
  });
  const boxes = Array.from(root.querySelectorAll('.diagram')).filter((b) => b.source);
  if (!boxes.length) return false;
  const lib = await loadLibrary();
  for (const box of boxes) {
    if (!root.contains(box)) return false;
    box.wanted = theme;
    let problem = lib ? '' : t('doc.diagramOld');
    let svg = '';
    if (lib) {
      try {
        lib.initialize({
          startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
          theme: theme === 'light' ? 'default' : 'base', themeVariables: theme === 'light' ? {} : DARK, htmlLabels: false, flowchart: { htmlLabels: false },
          gantt: { useWidth: 900, fontSize: 15, sectionFontSize: 15 },
        });
        svg = (await lib.render('diagram' + counter++, box.source)).svg;
      } catch (e) { problem = t('doc.diagramBad', String(e.message || e).split('\n')[0]); }
    }
    if (box.wanted !== theme) continue; // inzwischen wurde das Farbschema gewechselt
    if (svg) {
      box.innerHTML = svg;
      const el = box.querySelector('svg');
      // Mermaid rechnet in Schreibtischgröße; auf dem TV größer zeigen, aber nicht grenzenlos.
      const width = el.viewBox.baseVal.width;
      el.style.maxWidth = Math.round(width * 2) + 'px';
    } else if (!box.querySelector('.diagramError')) {
      const p = document.createElement('p');
      p.className = 'diagramError';
      p.textContent = problem;
      box.insertBefore(p, box.firstChild);
    }
  }
  return true;
}
