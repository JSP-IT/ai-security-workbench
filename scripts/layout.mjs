/* global document, innerWidth, getComputedStyle */
// Runs in the page: what is cut, outside the screen or on top of something else at this width. The parts are also given a
// red outline, so that a picture shows them. What scrolls inside its own box, such as a wide table, is in order.
export function layoutProblems() {
  const found = new Map();
  const all = (selector, from = document) => [...from.querySelectorAll(selector)];
  const words = (e) => (e.innerText || e.getAttribute('aria-label') || e.placeholder || e.id || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  const tell = (e, what) => found.set(`"${words(e)}" ${what}`, e);
  const style = new Map();
  const css = (e) => style.get(e) ?? style.set(e, getComputedStyle(e)).get(e);
  // The steps on a drawing board are moved and zoomed by hand. A link that skips the menu comes from outside with the keyboard.
  const seen = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && r.bottom > 0 && r.right > 0 && !e.closest('.react-flow__viewport, svg') && e.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true });
  };
  const scrolls = (e) => /auto|scroll/.test(css(e).overflowX);
  const hides = (e) => /hidden|clip/.test(css(e).overflowX);
  const range = document.createRange();
  /** The boxes of the words themselves, line by line, as far as they show. */
  const lines = (e) => {
    const nodes = document.createTreeWalker(e, 4);
    const boxes = [];
    while (nodes.nextNode()) {
      const n = nodes.currentNode;
      if (!n.data.trim() || (n.parentElement !== e && !seen(n.parentElement))) continue;
      range.selectNodeContents(n);
      let [least, most] = [-Infinity, Infinity];
      for (let a = n.parentElement; a !== e; a = a.parentElement) {
        if (!hides(a) || css(a).display === 'inline') continue;
        const r = a.getBoundingClientRect();
        [least, most] = [Math.max(least, r.left), Math.min(most, r.right)];
      }
      for (const r of range.getClientRects()) {
        const [left, right] = [Math.max(r.left, least), Math.min(r.right, most)];
        if (right - left > 1) boxes.push({ left, right, top: r.top, bottom: r.bottom });
      }
    }
    return boxes;
  };
  const px = (e, name) => parseFloat(css(e)[name]) || 0;

  const controls = all('a[href], button, input:not([type=hidden]), select, textarea, summary').filter(seen);
  const titles = all('h1, h2, h3, header span, nav span, aside span').filter((e) => seen(e) && !e.closest('a, button, summary') && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()));

  if (document.documentElement.scrollWidth > innerWidth + 1) {
    // What makes it wide: the innermost part without which the page fits.
    const wide = document.documentElement.scrollWidth;
    const without = (e) => {
      const before = e.style.display;
      e.style.setProperty('display', 'none', 'important');
      const fits = document.documentElement.scrollWidth <= innerWidth + 1;
      e.style.display = before;
      return fits;
    };
    let part = document.body;
    for (let next = part; next; next = [...part.children].find((e) => e.style && without(e))) part = next;
    found.set(`the page is ${wide} px wide, because of <${part.tagName.toLowerCase()}> "${words(part)}"`, part);
  }

  // Behind an edge that nobody can scroll to, or over the edge of a box that has a border or a colour of its own.
  for (const e of [...controls, ...titles]) {
    const boxes = [e.getBoundingClientRect(), ...lines(e)];
    const right = Math.max(...boxes.map((r) => r.right));
    const left = Math.min(...boxes.map((r) => r.left));
    let around = e;
    for (; around && around !== document.documentElement; around = around.parentElement) {
      if (around !== e && css(around).display === 'inline') continue;
      const box = around.getBoundingClientRect();
      if (around !== e && scrolls(around)) break;
      if (box.width < 4 || css(around).display === 'inline') continue;
      if (hides(around) && css(around).textOverflow !== 'ellipsis' && (right > box.right + 2 || left < box.left - 2)) tell(e, 'is cut');
      const drawn = around === e || px(around, 'borderRightWidth') || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(css(around).backgroundColor);
      if (drawn && !hides(around) && right > box.right + 1) tell(e, 'goes over the edge of its box');
      if (css(around).position === 'fixed') break;
    }
    if ((!around || around === document.documentElement) && (right > innerWidth + 1 || left < -1)) tell(e, 'is outside the screen');
    // Shortened with three dots, and no way to see the rest. A summary shows it when it is opened.
    for (const part of e.matches('summary') ? [] : [e, ...all('*', e)]) {
      if (part.matches('select, input, textarea') || !hides(part) || css(part).whiteSpace !== 'nowrap' || part.clientWidth < 4) continue;
      if (part.scrollWidth > part.clientWidth + 1 && !part.closest('[title]')) tell(e, 'is shortened');
    }
    if (e.matches('button, a') && hides(e) && e.scrollHeight > e.clientHeight + 3) tell(e, 'is cut from below');
  }

  // The chosen option or the hint does not fit in its field. A long name that somebody has given may be cut there.
  const pen = document.createElement('canvas').getContext('2d');
  for (const e of controls.filter((x) => x.matches('select, input'))) {
    const text = e.matches('select') ? (e.selectedOptions[0]?.text ?? '') : e.value ? '' : e.placeholder;
    if (!text || (e.matches('select') && text.length > 30)) continue;
    pen.font = css(e).font;
    const room = e.clientWidth - px(e, 'paddingLeft') - px(e, 'paddingRight') - (e.matches('select') && css(e).appearance !== 'none' ? 16 : 0);
    if (pen.measureText(text).width > room + 1) found.set(`the text "${text}" does not fit in its field`, e);
  }

  // On top of each other. Something that stays in place while the page scrolls is on a layer of its own.
  const layer = (e) => {
    for (let a = e; a; a = a.parentElement) if (/fixed|sticky/.test(css(a).position)) return a;
    return null;
  };
  const items = [...controls, ...titles].map((e) => ({
    e, layer: layer(e), boxes: titles.includes(e) ? lines(e) : css(e).display === 'inline' ? [...e.getClientRects()] : [e.getBoundingClientRect()],
    // What has been scrolled away inside its own box is not on top of anything.
    clip: (() => {
      let clip = null;
      for (let a = e.parentElement; a; a = a.parentElement) {
        if (!scrolls(a) && !hides(a) && !/auto|scroll|hidden/.test(css(a).overflowY)) continue;
        const r = a.getBoundingClientRect();
        clip = clip ? { left: Math.max(clip.left, r.left), right: Math.min(clip.right, r.right), top: Math.max(clip.top, r.top), bottom: Math.min(clip.bottom, r.bottom) } : { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }
      return clip;
    })(),
  })).map((i) => ({
    ...i,
    boxes: i.boxes.map((r) => (i.clip ? { left: Math.max(r.left, i.clip.left), right: Math.min(r.right, i.clip.right), top: Math.max(r.top, i.clip.top), bottom: Math.min(r.bottom, i.clip.bottom) } : r)).filter((r) => r.right > r.left && r.bottom > r.top),
  }));
  const over = (x, y) => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 3 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 6;
  const within = (x, y) => x.left >= y.left - 1 && x.right <= y.right + 1 && x.top >= y.top - 1 && x.bottom <= y.bottom + 1;
  for (const [i, a] of items.entries()) {
    for (const b of items.slice(i + 1)) {
      if (a.layer !== b.layer || a.e.contains(b.e) || b.e.contains(a.e)) continue;
      // A small button at the end of a search field belongs there.
      if (a.e.matches('input') && a.boxes[0] && b.boxes.every((r) => within(r, a.boxes[0]))) continue;
      if (a.boxes.some((x) => b.boxes.some((y) => over(x, y)))) tell(a.e, `and "${words(b.e)}" are on top of each other`);
    }
  }
  for (const e of found.values()) if (e) e.style.outline = '3px solid red';
  return [...found.keys()];
}
