/* Checkboxes: `- [ ] item` in the Markdown source. */
const TASK = /^((?:\s|>)*(?:(?:[-*+]|\d+[.)])\s+)+\[)([ xX])(\](?=\s))/;

/* Returns the text with the checkbox in the given line (from 0) switched, or null if there is none. */
export function toggleTask(text, line) {
  const parts = text.split(/(\r\n?|\n)/); // keeps the line breaks at odd positions
  const m = TASK.exec(parts[line * 2] || '');
  if (!m) return null;
  const done = m[2] === ' ';
  parts[line * 2] = m[1] + (done ? 'x' : ' ') + parts[line * 2].slice(m[1].length + 1);
  return { text: parts.join(''), done };
}
