// Fixed isolated-world helper shared by locator sampling, commit classification and input.
// A point is valid only in the intersection with clipping ancestors and the main viewport.
export const LOCATOR_POINT = `function(node) {
  const rect = node.getBoundingClientRect();
  let l = Math.max(0, rect.left), t = Math.max(0, rect.top);
  let r = Math.min(innerWidth, rect.right), b = Math.min(innerHeight, rect.bottom);
  const parentOf = Object.getOwnPropertyDescriptor(Node.prototype,'parentElement').get;
  for (let p = parentOf.call(node); p; p = parentOf.call(p)) {
    const style = getComputedStyle(p);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const box = p.getBoundingClientRect();
    const x = box.left + p.clientLeft, y = box.top + p.clientTop;
    if (style.overflowX !== 'visible') { l = Math.max(l, x); r = Math.min(r, x + p.clientWidth); }
    if (style.overflowY !== 'visible') { t = Math.max(t, y); b = Math.min(b, y + p.clientHeight); }
  }
  if (!(r > l && b > t)) return {reason:'outside_viewport'};
  let blocker;
  for (const [dx, dy] of [[.5,.5],[.15,.5],[.85,.5],[.5,.15],[.5,.85],[.15,.15],[.85,.15],[.15,.85],[.85,.85]]) {
    const x = l + (r-l)*dx, y = t + (b-t)*dy;
    const hit = document.elementFromPoint(x, y);
    if (!hit) continue;
    // A nested interactive control is a different target, even if it covers its parent.
    const control = hit.closest('button,input,textarea,select,iframe,frame,object,embed,a[href],label,[contenteditable],[role=button],[role=link]');
    if ((hit === node || node.contains(hit)) && (!control || control === node || !node.contains(control)))
      return {x, y, hit};
    blocker ??= hit;
  }
  return {reason:'covered', blocker};
}`;
