/* `<!-- column -->` on a line of its own splits one document into columns. */
const MARKER = /^<!--\s*column\s*-->$/i;

export const mayHaveColumns = (text) => /<!--\s*column\s*-->/i.test(text);

/* `tokens` come from markdown-it, so markers inside code blocks do not count.
   Returns the parts with their first line; blank ones are dropped. From the last allowed part on, nothing is split. */
export function splitColumns(text, tokens, max) {
  const lines = text.split(/\r\n?|\n/);
  const cuts = tokens
    .filter((k) => k.type === 'html_block' && k.level === 0 && MARKER.test(k.content.trim()))
    .map((k) => k.map[0]);
  const parts = [];
  let start = 0;
  cuts.concat(lines.length).forEach((end) => {
    const last = parts.length === max - 1;
    const part = lines.slice(start, last ? lines.length : end).join('\n');
    if (parts.length < max && part.trim()) parts.push({ text: part, firstLine: start });
    start = end + 1;
  });
  return parts.length ? parts : [{ text, firstLine: 0 }];
}
