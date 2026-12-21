// Rendering helpers: redraw only what changed, grow long lists as they scroll.
import { Component, html, useEffect, useRef, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
// ---------- rendering helpers ----------
// <Keep deps=[...] render=${() => ...}/> redraws its part only when one of deps changes (compared by identity), so the
// app's once-a-second clock doesn't rebuild long lists whose rows can't have changed. Inside, call actions through ACT
// (always the newest set) rather than a captured A.
class Keep extends Component {
  shouldComponentUpdate(n) { const a = this.props.deps, b = n.deps; return a.length !== b.length || a.some((x, i) => x !== b[i]); }
  render() { return this.props.render(); }
}
let ACT = null;
const setAct = a => { ACT = a; };          // App hands over the newest actions on every redraw
// The minute shown by rel() ("3 min ago") changes once a minute; lists depend on this instead of the 1 s clock
const minuteOf = now => Math.floor(now / 60000);
// Long lists render their first rows at once and the rest as the customer scrolls towards them, so opening a screen
// with hundreds of entries costs the same as one with forty. Returns [rows to draw, element to put after them].
function useGrowing(items, first = 40, step = 60) {
  const [n, setN] = useState(first);
  const ref = useRef(null);
  const more = items.length > n;
  useEffect(() => {
    if (!more || !ref.current || !window.IntersectionObserver) { if (more && !window.IntersectionObserver) setN(items.length); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setN(x => x + step); }, { rootMargin: '800px 0px' });
    io.observe(ref.current); return () => io.disconnect();
  }, [more, n]);
  return [more ? items.slice(0, n) : items, more ? html`<div ref=${ref} aria-hidden="true" style="height:1px"></div>` : null];
}

export { Keep, ACT, setAct, minuteOf, useGrowing };
