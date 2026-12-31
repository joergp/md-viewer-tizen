/*
 * Brings checkboxes ticked on the TV into a text that was edited meanwhile.
 * `base` is what the editor started from, `current` is on the TV now, `mine` is the edited text.
 * Returns the merged text, or null if more than checkboxes changed on the TV.
 * Self-contained ES5: the function is also embedded in the upload page as source text.
 */
'use strict';

module.exports = function mergeTicks(base, current, mine) {
  var task = /^((?:\s|>)*(?:(?:[-*+]|\d+[.)])\s+)+\[)[ xX](\]\s.*)$/;
  function lines(text) { return text.split(/\r\n?|\n/); }
  function plain(line) { return line.replace(task, '$1 $2'); }
  var before = lines(base);
  var now = lines(current);
  var out = lines(mine);
  if (before.length !== now.length) return null;
  var seen = {};
  var ticked = [];
  for (var i = 0; i < now.length; i++) {
    var key = '$' + plain(now[i]);
    if ('$' + plain(before[i]) !== key) return null;
    seen[key] = (seen[key] || 0) + 1;
    if (before[i] !== now[i]) ticked.push({ key: key, nth: seen[key], line: now[i] });
  }
  // The same line is looked up by its text; if it was reworded or removed, the edited text wins.
  ticked.forEach(function (t) {
    var n = 0;
    for (var j = 0; j < out.length; j++) {
      if ('$' + plain(out[j]) === t.key && ++n === t.nth) { out[j] = t.line; return; }
    }
  });
  return out.join('\n');
};
