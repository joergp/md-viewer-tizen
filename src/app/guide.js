/* Hervorheben-Modus: zerlegt ein Dokument in einzeln ansteuerbare Objekte. */
const BLOCKS = /^(P|H[1-6]|PRE|DL|SUMMARY|IMG|SVG)$/i;
const LISTS = /^(UL|OL)$/;

function listItem(li, out) {
  const nested = Array.from(li.children).filter((c) => LISTS.test(c.tagName));
  if (!nested.length) { out.push(li); return; }
  // Ein Punkt mit Unterpunkten: nur sein eigener Text ist das Objekt, die Unterpunkte folgen einzeln.
  let own = li.firstElementChild;
  if (!own || !own.classList.contains('own')) {
    own = document.createElement('div');
    own.className = 'own';
    while (li.firstChild && !LISTS.test(li.firstChild.tagName)) own.appendChild(li.firstChild);
    li.insertBefore(own, li.firstChild);
  }
  if (own.textContent.trim() || own.querySelector('img')) out.push(own);
  collect(Array.from(li.children).filter((c) => c !== own), out);
}

function collect(elements, out) {
  elements.forEach((el) => {
    if (LISTS.test(el.tagName)) Array.from(el.children).forEach((li) => listItem(li, out));
    else if (el.tagName === 'TABLE') out.push.apply(out, Array.from(el.querySelectorAll('tbody tr')));
    else if (el.classList.contains('diagram') || BLOCKS.test(el.tagName)) {
      if (el.textContent.trim() || el.tagName === 'IMG' || el.querySelector('img,svg')) out.push(el);
    } else collect(Array.from(el.children), out);
  });
  return out;
}

export const objectsIn = (root) => collect(Array.from(root.children), []);
