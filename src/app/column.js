/* One document, or one part of it, in the reading view: heading, scrolling and highlight of its own. */
import { render } from './markdown.js';
import { drawDiagrams } from './diagrams.js';
import { objectsIn } from './guide.js';
import { lookOf } from './colors.js';
import { toggleTask } from './tasks.js';

const BROWSE_MS = 10000;

const div = (className, parent, tag) => {
  const el = document.createElement(tag || 'div');
  el.className = className;
  parent.appendChild(el);
  return el;
};

export class Column {
  /* `busy` tells whether something covers the document, so it must not scroll by itself. */
  constructor(parent, busy) {
    this.busy = busy;
    this.el = div('column', parent, 'section');
    this.titleBar = div('columnTitle', this.el);
    this.title = div('', this.titleBar, 'span');
    const view = div('view', this.el);
    this.scroll = div('scroll', view);
    this.content = div('content', this.scroll, 'article');
    this.bar = div('progressBar', div('progress', view));
    this.doc = null;
    this.part = 0;
    this.parts = 1;
    this.headings = [];
    this.titled = false;
    this.lead = null; // the # heading at the start of the document, if any
    this.objects = [];
    this.current = 0;
    this.target = 0;
    this.frame = 0;
    this.browsing = 0;
    this.restore = null;
  }

  load(doc, settings, parts, part) {
    this.stopBrowsing();
    this.doc = doc;
    this.part = part;
    this.parts = parts.length;
    const saved = this.saved();
    this.headings = render(parts[part], this.content, doc.url);
    const first = this.content.firstElementChild;
    this.lead = first && first.tagName === 'H1' && first.textContent.trim() ? first : null;
    this.title.textContent = this.lead ? this.lead.textContent.trim()
      : ((doc.name || '').replace(/(.)\.[a-z]\w{0,9}$/i, '$1') || doc.title) + (part ? ' (' + (part + 1) + ')' : '');
    this.showTitle(this.titled);
    this.fitTables();
    // Diagrams change the height; keep returning to the saved position until somebody scrolls.
    this.restore = () => this.scrollTo((saved.position || 0) * this.maxScroll(), true);
    this.restore();
    this.setGuide(settings.guide, saved.current || 0);
    this.draw(settings).then(() => { if (this.doc === doc) this.restore = null; });
  }

  /* With a title above the column, the same heading is not repeated in the text. */
  showTitle(on) {
    this.titled = on;
    if (this.lead) this.lead.classList.toggle('lifted', on);
  }

  async draw(settings) {
    const { doc } = this;
    const drawn = await drawDiagrams(this.content, lookOf(settings));
    if (!drawn || this.doc !== doc) return;
    if (this.objects.length && this.browsing) this.mark(this.current);
    else if (this.objects.length) this.setGuide(true, this.current);
    else if (this.restore) this.restore();
  }

  /* Where the document keeps the reading position of this column */
  saved() {
    if (this.parts === 1) return this.doc;
    const places = this.doc.places = this.doc.places || [];
    return places[this.part] = places[this.part] || {};
  }

  /* Writes the reading position to the document. */
  remember() {
    const saved = this.saved();
    const max = this.maxScroll();
    saved.position = max > 0 ? this.scroll.scrollTop / max : 0;
    if (this.objects.length) saved.current = this.current;
  }

  remove() {
    this.stopBrowsing();
    cancelAnimationFrame(this.frame);
    this.doc = null;
    this.el.parentNode.removeChild(this.el);
  }

  /* ---------- Scrolling ---------- */

  maxScroll() { return this.scroll.scrollHeight - this.scroll.clientHeight; }

  /* Position within the visible area */
  boxOf(el) {
    const box = el.getBoundingClientRect();
    const { top } = this.scroll.getBoundingClientRect();
    return { top: box.top - top, bottom: box.bottom - top, height: box.height };
  }

  drawProgress() {
    const max = this.maxScroll();
    this.bar.style.height = (max > 0 ? 100 * this.scroll.scrollTop / max : 0) + '%';
  }

  step() {
    const now = this.scroll.scrollTop;
    const diff = this.target - now;
    if (Math.abs(diff) < 2) {
      this.scroll.scrollTop = this.target;
      this.frame = 0;
    } else {
      this.scroll.scrollTop = now + (diff > 0 ? Math.ceil(diff * 0.22) : Math.floor(diff * 0.22));
      this.frame = requestAnimationFrame(() => this.step());
    }
    this.drawProgress();
  }

  scrollTo(y, instant) {
    this.target = Math.round(Math.max(0, Math.min(this.maxScroll(), y)));
    if (instant) this.scroll.scrollTop = this.target;
    if (!this.frame) this.frame = requestAnimationFrame(() => this.step());
  }

  scrollBy(dy) {
    this.restore = null;
    this.scrollTo((this.frame ? this.target : this.scroll.scrollTop) + dy);
  }

  jump(el) {
    this.restore = null;
    const index = this.objects.indexOf(el);
    if (el === this.lead && this.titled) { this.stopBrowsing(); this.scrollTo(0); } else if (index >= 0) this.select(index); else this.scrollTo(this.boxOf(el).top + this.scroll.scrollTop - 48);
  }

  /* ---------- Changes of width or text size ---------- */

  /* The block at the top of the visible area, to return to with `refit`. */
  place() {
    const el = Array.from(this.content.children).find((c) => this.boxOf(c).bottom > 0);
    if (!el || !this.scroll.scrollTop) return null;
    const { top, height } = this.boxOf(el);
    return top < 0 ? { el, part: -top / height, gap: 0 } : { el, part: 0, gap: top };
  }

  refit(place) {
    this.fitTables();
    if (this.objects.length && !this.browsing) this.select(this.current, true);
    else if (this.restore) this.restore();
    else if (place && place.el.offsetHeight) {
      const { top, height } = this.boxOf(place.el);
      this.scrollTo(this.scroll.scrollTop + top + place.part * height - place.gap, true);
    } else this.scrollTo(0, true);
  }

  /* Tables that would be cut off are squeezed step by step, breaking within words only when nothing else helps. */
  fitTables() {
    const steps = ['tight', 'broken', 'crushed'];
    Array.from(this.content.querySelectorAll('table')).forEach((table) => {
      table.classList.remove(...steps);
      steps.forEach((step) => {
        if (table.offsetWidth > table.parentNode.clientWidth) table.classList.add(step);
      });
    });
  }

  /* ---------- Highlight mode ---------- */

  setGuide(on, index) {
    this.objects.forEach((el) => el.classList.remove('object', 'current'));
    this.objects = on ? objectsIn(this.content) : [];
    this.objects.forEach((el) => el.classList.add('object'));
    this.content.classList.toggle('guided', this.objects.length > 0);
    if (!on) this.stopBrowsing();
    if (this.objects.length) this.select(index === undefined ? this.firstVisible() : index, true);
  }

  firstVisible() {
    const i = this.objects.findIndex((el) => this.boxOf(el).bottom > 60);
    return i < 0 ? 0 : i;
  }

  mark(index) {
    if (this.objects[this.current]) this.objects[this.current].classList.remove('current');
    const first = this.lead && this.titled ? 1 : 0; // not the heading that moved into the title
    this.current = Math.min(this.objects.length - 1, Math.max(first, index));
    this.objects[this.current].classList.add('current');
  }

  select(index, instant) {
    if (!this.objects.length) return;
    this.stopBrowsing();
    this.mark(index);
    const box = this.boxOf(this.objects[this.current]);
    // Show it centred; anything taller than the screen starts at the top.
    this.scrollTo(box.top + this.scroll.scrollTop - Math.max(48, (this.scroll.clientHeight - box.height) / 2), instant);
  }

  stopBrowsing() {
    clearTimeout(this.browsing);
    this.browsing = 0;
  }

  page(by) {
    this.scrollBy(by * this.scroll.clientHeight * 0.85);
    this.returnLater();
  }

  /* To the start or end of the document; the highlight stays at or goes back to `index`. */
  toEnd(by, index) {
    if (this.objects.length) this.mark(index);
    this.restore = null;
    this.scrollTo(by < 0 ? 0 : this.maxScroll());
    this.returnLater();
  }

  /* Looking around leaves the highlight in place. If nobody presses up or down afterwards, the view returns to it. */
  returnLater() {
    if (!this.objects.length) return;
    clearTimeout(this.browsing);
    const back = () => {
      if (this.busy()) this.browsing = setTimeout(back, BROWSE_MS);
      else this.select(this.current);
    };
    this.browsing = setTimeout(back, BROWSE_MS);
  }

  /* ---------- Checkboxes ---------- */

  /* The list item with a checkbox that is highlighted, if any */
  task() {
    if (!this.objects.length || this.browsing) return null;
    const li = this.objects[this.current].closest('li');
    return li && li.classList.contains('task') ? li : null;
  }

  /* Switches the checkbox on screen and in the text; false if the text has none there. */
  toggle(li) {
    const result = toggleTask(this.doc.text, Number(li.getAttribute('data-line')));
    if (!result) return false;
    this.doc.text = result.text;
    li.querySelector('.box').textContent = result.done ? '\u2611' : '\u2610';
    return true;
  }

  /* Position once the current scrolling has finished */
  placeOf(el) {
    const box = this.boxOf(el);
    const ahead = this.target - this.scroll.scrollTop;
    return { top: box.top - ahead, bottom: box.bottom - ahead };
  }

  /* Moves the highlight onto the page being shown, without scrolling it. */
  takeShownPage() {
    this.stopBrowsing();
    const view = this.scroll.clientHeight;
    const places = this.objects.map((el) => this.placeOf(el));
    let i = places.findIndex((p) => p.top >= 0 && p.bottom <= view);
    if (i < 0) i = places.findIndex((p) => p.bottom > 60);
    this.mark(i < 0 ? this.objects.length - 1 : i);
  }

  /* Up and down: scroll, or go to the next object. For objects taller than the screen, scroll within them first. */
  go(by) {
    if (!this.objects.length) return this.scrollBy(by * 180);
    if (this.browsing) return this.takeShownPage();
    const view = this.scroll.clientHeight;
    const box = this.placeOf(this.objects[this.current]);
    if (box.bottom - box.top > view - 96) {
      if (by > 0 && box.bottom > view) return this.scrollBy(view * 0.7);
      if (by < 0 && box.top < 0) return this.scrollBy(-view * 0.7);
    }
    return this.select(this.current + by);
  }
}
