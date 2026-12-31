/* beautiful-mermaid is fast, but skips lines it does not understand and, for example, misreads
   "B-->|yes|C" without spaces. So every line is checked and normalised here.
   A null result means: not reliably understood, leave it to Mermaid. */
const W = '[\\w\\u00C0-\\u024F]+';
const TEXT = '(?:"[^"`]*"|[^"`()\\[\\]{}|]+?)';
const rx = (s, flags) => new RegExp(s, flags);

const plain = (s) => !/#\w+;|fa:|<(?!br\s*\/?>)|\\n|\$\$/.test(s);
const unquote = (s) => s.trim().replace(/^"(.*)"$/, '$1').trim();

const ID = rx('^(\\w+(?:-\\w+)*)');
const SHAPES = [['(((', ')))'], ['([', '])'], ['((', '))'], ['[[', ']]'], ['[(', ')]'], ['{{', '}}'], ['[', ']'], ['(', ')'], ['{', '}']]
  .map(([open, close]) => {
    const esc = (s) => s.replace(/[[\](){}]/g, '\\$&');
    return { open, close, re: rx('^' + esc(open) + '\\s*(' + TEXT + ')\\s*' + esc(close) + '(?![\\])}])') };
  });
const ARROW = /^(<?(?:-->|-\.->|==>|---|-\.-|===))(?![-=.>ox])\s*(?:\|([^|"`]*|"[^"`]*")\|)?/;
const TEXT_ARROW = /^(--|-\.|==)\s*([^-=.|<>"`]+?|"[^"`]*")\s*(-->|---|\.->|-\.-|==>|===)(?![-=.>])/;
const STYLE = /^(\s*(fill|stroke|stroke-width|color)\s*:[^,:;]+,?)+;?$/;

/* Nodes become { id, cls } because their label may only follow later; `labels` collects those. */
function flowLine(line, labels) {
  let rest = line;
  const out = [];
  const node = () => {
    const id = ID.exec(rest);
    if (!id) return false;
    rest = rest.slice(id[0].length);
    const found = { id: id[1], cls: '' };
    if (!labels.has(id[1])) labels.set(id[1], '');
    for (const { open, close, re } of SHAPES) {
      const m = re.exec(rest);
      if (m) {
        const label = unquote(m[1]);
        // Parentheses are only unambiguous inside square boxes: A["Oven (hot)"]
        if (!label || !plain(label) || (open === '[' ? /^[(/\\]|[[\]{}]/ : /[()[\]{}]/).test(label)) return false;
        labels.set(id[1], open + label + close);
        rest = rest.slice(m[0].length);
        break;
      }
    }
    const cls = /^:::(\w+)/.exec(rest);
    if (cls) { found.cls = cls[0]; rest = rest.slice(cls[0].length); }
    out.push(found);
    rest = rest.trim();
    return true;
  };
  const group = () => {
    if (!node()) return false;
    while (rest[0] === '&') {
      out.push('&');
      rest = rest.slice(1).trim();
      if (!node()) return false;
    }
    return true;
  };
  if (!group()) return null;
  while (rest) {
    const a = ARROW.exec(rest);
    const b = a ? null : TEXT_ARROW.exec(rest);
    if (!a && !b) return null;
    const label = a ? a[2] : b[2];
    if (label && !plain(label)) return null;
    out.push(a ? a[1] + (label ? '|' + unquote(label) + '|' : '') : b[1] + ' ' + unquote(label) + ' ' + b[3]);
    rest = rest.slice((a || b)[0].length).trim();
    if (!group()) return null;
  }
  return out;
}

function flowchart(lines) {
  if (!/^(graph|flowchart)\s+(TD|TB|LR|BT|RL)$/i.test(lines[0])) return null;
  const out = [lines[0]];
  const labels = new Map();
  const groups = [];
  let depth = 0;
  for (const line of lines.slice(1)) {
    let m;
    if (line === 'end') { if (--depth < 0) return null; out.push(line); }
    else if ((m = /^subgraph\s+(?:([\w-]+)\s*\[\s*(.+?)\s*\]|(.+))$/.exec(line))) {
      const label = unquote(m[2] || m[3]);
      if (!label || !plain(label) || /["`[\](){}]/.test(label)) return null;
      const id = m[1] || (/^[\w-]+$/.test(label) ? label : 'group' + groups.length);
      groups.push(id);
      depth++;
      out.push('subgraph ' + id + ' [' + label + ']');
    } else if (/^direction\s+(TD|TB|LR|BT|RL)$/.test(line)) { if (!depth) return null; out.push(line); }
    else if ((m = /^(classDef\s+\w+|style\s+[\w,-]+|linkStyle\s+(?:default|[\d,\s]+))\s+(.+)$/.exec(line))) {
      if (!STYLE.test(m[2])) return null;
      out.push(line);
    } else if (/^class\s+[\w,-]+\s+\w+$/.test(line)) out.push(line);
    else {
      const flow = flowLine(line, labels);
      if (!flow) return null;
      out.push(flow);
    }
  }
  // beautiful-mermaid draws arrows to whole groups as an extra box.
  if (depth || groups.some((g) => labels.has(g))) return null;
  // beautiful-mermaid only accepts a label where the node is mentioned first.
  const named = {};
  return out.map((line) => (typeof line === 'string' ? line : line.map((part) => {
    if (typeof part === 'string') return part;
    const label = named['$' + part.id] ? '' : labels.get(part.id);
    named['$' + part.id] = true;
    return part.id + label + part.cls;
  }).join(' ')));
}

function state(lines) {
  const S = '(?:\\[\\*\\]|' + W + ')';
  const step = rx('^(' + S + ')\\s*-->\\s*(' + S + ')(?:\\s*:\\s*(.+))?$');
  const named = rx('^(?:state\\s+"([^"]+)"\\s+as\\s+(' + W + ')|(' + W + ')\\s*:\\s*(.+))$');
  const names = [];
  const out = [];
  let depth = 0;
  for (const line of lines.slice(1)) {
    let m;
    if ((m = step.exec(line))) out.push(m[1] + ' --> ' + m[2] + (m[3] ? ' : ' + m[3] : ''));
    else if ((m = named.exec(line))) {
      if (depth) return null;
      // Labels must come before their first use, otherwise they are lost.
      names.push('state "' + (m[1] || m[4]).replace(/"/g, '') + '" as ' + (m[2] || m[3]));
    } else if (rx('^state\\s+(?:"[^"]+"\\s+as\\s+)?' + W + '\\s*\\{$').test(line)) { depth++; out.push(line); }
    else if (line === '}') { if (--depth < 0) return null; out.push(line); }
    else if (/^direction\s+(TD|TB|LR|BT|RL)$/.test(line)) out.push(line);
    else return null;
  }
  return depth ? null : [lines[0]].concat(names, out);
}

function sequence(lines) {
  const message = rx('^(' + W + ')\\s*(-->>|->>|-->|->|--x|-x|--\\)|-\\))\\s*([+-]?)\\s*(' + W + ')\\s*:\\s*(.+)$');
  const out = [lines[0]];
  let depth = 0;
  for (const line of lines.slice(1)) {
    const m = message.exec(line);
    if (m) out.push(m[1] + m[2] + m[3] + m[4] + ': ' + m[5]);
    else if (rx('^(participant|actor)\\s+' + W + '(\\s+as\\s+.+)?$').test(line)) out.push(line);
    else if (rx('^note\\s+(left of|right of|over)\\s+' + W + '(\\s*,\\s*' + W + ')?\\s*:\\s*.+$', 'i').test(line)) out.push(line);
    else if (/^(loop|alt|opt|par)\b/.test(line)) { depth++; out.push(line); }
    else if (/^(else|and)\b/.test(line) && depth) out.push(line);
    else if (line === 'end') { if (--depth < 0) return null; out.push(line); }
    else return null;
  }
  return depth ? null : out;
}

function classes(lines) {
  const relation = rx('^(' + W + ')\\s*("[^"]*")?\\s*(<\\|--|<\\|\\.\\.|\\*--|o--|-->|--\\*|--o|--\\|>|\\.\\.>|\\.\\.\\|>|<--|<\\.\\.|--)\\s*("[^"]*")?\\s*(' + W + ')(?:\\s*:\\s*(.+))?$');
  const out = [lines[0]];
  let inside = false;
  for (const line of lines.slice(1)) {
    const m = relation.exec(line);
    if (inside) {
      if (line === '}') inside = false;
      else if (!/^<<\w+>>$/.test(line) && /[~{}<>"]/.test(line.slice(1))) return null;
      out.push(line);
    } else if (rx('^class\\s+' + W + '\\s*\\{$').test(line)) { inside = true; out.push(line); }
    else if (rx('^class\\s+' + W + '$').test(line)) out.push(line);
    else if (m) out.push([m[1], m[2], m[3], m[4], m[5]].filter(Boolean).join(' ') + (m[6] ? ' : ' + m[6] : ''));
    else if (rx('^' + W + '\\s*:\\s*[^~<>{}"]+$').test(line.replace(/:\s*~/, ': '))) out.push(line);
    else return null;
  }
  return inside ? null : out;
}

function er(lines) {
  const N = '[\\w\\u00C0-\\u024F-]+';
  const relation = rx('^(' + N + ')\\s+((?:\\|\\||\\|o|o\\||\\}o|\\}\\|)(?:--|\\.\\.)(?:\\|\\||\\|o|o\\||o\\{|\\|\\{))\\s+(' + N + ')\\s*:\\s*("[^"]+"|[^"]+)$');
  const out = [lines[0]];
  let inside = false;
  for (const line of lines.slice(1)) {
    if (inside) {
      if (line === '}') inside = false;
      else if (!/^[\w()-]+\s+[\w\u00C0-\u024F-]+(\s+(PK|FK|UK)(\s*,\s*(PK|FK|UK))*)?(\s+"[^"]*")?$/.test(line)) return null;
      out.push(line.replace(/\s*,\s*/g, ' '));
    } else if (rx('^' + N + '\\s*\\{$').test(line)) { inside = true; out.push(line); }
    else if (relation.test(line)) out.push(line);
    else return null;
  }
  return inside ? null : out;
}

const TYPES = [
  [/^(graph|flowchart)\s/i, flowchart], [/^stateDiagram(-v2)?$/, state], [/^sequenceDiagram$/, sequence],
  [/^classDiagram$/, classes], [/^erDiagram$/, er],
];

export function simplify(source) {
  if (/^\s*---|%%\{/.test(source)) return null; // only Mermaid supports custom settings
  const lines = source.split('\n').map((l) => l.trim().replace(/;$/, '').trim()).filter((l) => l && l.slice(0, 2) !== '%%');
  if (lines.length < 2 || !lines.every((l) => plain(l.replace(/^<<\w+>>$/, '').replace(/^\S+\s*("[^"]*")?\s*<(\|?(--|\.\.)).*/, '').replace(/<--|<-\.|<==/g, '')))) return null;
  const type = TYPES.filter(([re]) => re.test(lines[0]))[0];
  const result = type && type[1](lines);
  return result ? result.join('\n') : null;
}
