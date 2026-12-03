// Original fixed code. Every receiver is resolved into the executor's private main-frame
// isolated world. Never run these in the page/default world or accept agent JavaScript.
export const FRAME_IDENTITY = `function(mainWindow) {
  return this.ownerDocument && this.ownerDocument.defaultView === mainWindow;
}`;

export const INSPECT = `function(action) {
  if (!this.isConnected) return { error: 'stale_ref' };
  if (this.nodeType !== 1) return { error: 'not_actionable', reason: 'not_element' };
  if (this.ownerDocument.defaultView !== window) return { error: 'unsupported_frame' };
  if (this.tagName === 'IFRAME' || this.tagName === 'FRAME') return { error: 'unsupported_frame' };
  const style = getComputedStyle(this);
  const rect = this.getBoundingClientRect();
  if (this.matches(':disabled') || this.closest('[inert]') || this.getAttribute('aria-disabled') === 'true' ||
      style.visibility !== 'visible' || style.display === 'none' || Number(style.opacity) === 0 ||
      this.getClientRects().length === 0 || rect.width <= 0 || rect.height <= 0)
    return { error: 'not_actionable', reason: 'disabled_or_hidden' };
  const left = Math.max(0, rect.left), top = Math.max(0, rect.top);
  const right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom);
  if (right <= left || bottom <= top) return { error: 'not_actionable', reason: 'outside_viewport' };
  const x = (left + right) / 2, y = (top + bottom) / 2;
  // Hit-test in the element's own tree: the document retargets a point inside a shadow root
  // (open or closed) to its host, which would make every web-component control look covered.
  const root = this.getRootNode();
  const hit = (typeof root.elementFromPoint === 'function' ? root : this.ownerDocument).elementFromPoint(x, y);
  if (!hit || !(hit === this || this.contains(hit))) return { error: 'not_actionable', reason: 'covered' };
  if (action === 'fill') {
    const editable = this.tagName === 'TEXTAREA' || (this.tagName === 'INPUT' &&
      ['text','search','tel','url','password','email'].includes(this.type));
    if (!editable || this.readOnly) return { error: 'not_actionable', reason: 'not_editable' };
  }
  if (action === 'select' && this.tagName !== 'SELECT') return { error: 'not_actionable', reason: 'not_select' };
  if ((action === 'check' || action === 'uncheck') && !(this.tagName === 'INPUT' && this.type === 'checkbox')) return { error: 'not_actionable', reason: 'not_checkbox' };
  return { x, y, checked: this.checked, rect: { x:left,y:top,width:right-left,height:bottom-top } };
}`;

// The receipt closure, listener and DOM wrappers stay in the isolated world. Main-world
// prototype/expando overrides cannot forge them. The page still controls its DOM and can
// suppress an event or change its value: this is an input receipt, not a business result.
export const ARM_RECEIPT = `function(action, key) {
  const node = this;
  const receipt = { seen: false, value: undefined, connected: true, cleanup: null };
  const type = action === 'click' ? 'click' : action === 'fill' ? 'input' : 'keydown';
  const listener = event => {
    if (!event.isTrusted || !(event.target === node || node.contains(event.target))) return;
    if (action === 'press' && event.key !== key) return;
    receipt.seen = true;
  };
  // Listen in the element's own tree: above a shadow root (open or closed) the event's target
  // is retargeted to the host, so a document listener would never see the element itself.
  const root = node.getRootNode();
  root.addEventListener(type, listener, true);
  receipt.read = () => ({ seen: receipt.seen, value: node.value, connected: node.isConnected });
  receipt.cleanup = () => root.removeEventListener(type, listener, true);
  return receipt;
}`;

export const SELECT_VALUE = `function() {
  if (!this.isConnected) return { error: 'stale_ref' };
  if (this.getRootNode().activeElement !== this) return { error: 'not_actionable', reason: 'not_focused' };
  // Email controls do not implement the text selection API. Choose the native
  // keyboard path BEFORE any attempt; never retry after a setter throws.
  if (this.tagName === 'INPUT' && this.type === 'email') return { keyboardSelect: true };
  this.setSelectionRange(0, this.value.length);
  return { ok: true };
}`;

export const CHECK_FOCUS = `function() {
  return { focused: this.isConnected && this.getRootNode().activeElement === this };
}`;

export const SCROLL_INTO_VIEW = `function() {
  if (!this.isConnected) return {error:'stale_ref'};
  if (this.ownerDocument.defaultView !== window || this.tagName === 'IFRAME' || this.tagName === 'FRAME') return {error:'unsupported_frame'};
  this.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
  return {ok:true};
}`;
export const SELECT_OPTIONS = `function(by, values, apply) {
  if (!this.isConnected) return {error:'stale_ref'};
  if (this.tagName !== 'SELECT' || this.matches(':disabled') || this.closest('[inert]')) return {error:'not_actionable'};
  const options = Array.from(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'options').get.call(this));
  const value = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype,'value').get;
  const label = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype,'label').get;
  const disabled = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype,'disabled').get;
  const selected = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype,'selected');
  const multiple = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'multiple').get.call(this);
  if (!multiple && values.length !== 1) return {error:'not_actionable'};
  const chosen = values.map(want => options.filter(o => (by === 'value' ? value : label).call(o) === want));
  if (chosen.some(matches => matches.length !== 1 || disabled.call(matches[0]) || matches[0].closest('optgroup:disabled'))) return {error:'not_actionable'};
  const wanted = new Set(chosen.flat());
  const expected = chosen.flat().map(o=>value.call(o));
  if (!apply) return {ok:true};
  for (const option of options) selected.set.call(option,wanted.has(option));
  // These standard select events are intentionally NOT claimed to be trusted.
  this.dispatchEvent(new Event('input',{bubbles:true})); this.dispatchEvent(new Event('change',{bubbles:true}));
  return {values:options.filter(o=>selected.get.call(o)).map(o=>value.call(o)), expected};
}`;
export const CHECKED_STATE = `function() {
  return {checked:this.tagName==='INPUT'&&Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'checked').get.call(this)};
}`;
/** Motion receipt. Wheel listeners on a document are passive, so Chromium may acknowledge
 * Input.dispatchMouseEvent before the trusted event reaches this listener: the executor polls
 * read(). For scroll it also records the scroll chain under the wheel point (viewport/client
 * coordinates) and reports the moved container's delta and whether it is at the requested edge. */
export const ARM_MOTION = `function(kind, x, y, direction) {
  const node=this, doc=this.ownerDocument||this.document, win=doc.defaultView;
  let seen=false; const type=kind==='hover'?'mousemove':'wheel';
  const listener=e=>{if(e.isTrusted&&(node===win||e.target===node||node.contains(e.target)))seen=true};
  const tree=node===win?doc:node.getRootNode();
  tree.addEventListener(type,listener,true);
  const chain=[], starts=[], vertical=direction==='up'||direction==='down', forward=direction==='down'||direction==='right';
  if(kind==='scroll'){
    const root=doc.scrollingElement||doc.documentElement;
    let el=Number.isFinite(x)&&Number.isFinite(y)?doc.elementFromPoint(x,y):null;
    for(let i=0;el&&i<512;i++){
      if(el.nodeType===1&&el!==root)chain.push(el);
      el=el.parentElement||(el.parentNode&&el.parentNode.host)||null;
    }
    if(root)chain.push(root);
    for(const el of chain)starts.push([el.scrollLeft,el.scrollTop]);
  }
  const scrollable=el=>{
    const size=vertical?el.scrollHeight-el.clientHeight:el.scrollWidth-el.clientWidth;
    if(!(size>0))return false;
    if(el===chain[chain.length-1])return true;
    const style=win.getComputedStyle(el), overflow=vertical?style.overflowY:style.overflowX;
    return overflow==='auto'||overflow==='scroll'||overflow==='overlay';
  };
  const read=()=>{
    if(kind!=='scroll')return {seen};
    let index=-1, fallback=-1;
    for(let i=0;i<chain.length;i++){
      const el=chain[i];
      if(el.scrollLeft!==starts[i][0]||el.scrollTop!==starts[i][1]){index=i;break;}
      if(fallback<0&&scrollable(el))fallback=i;
    }
    const i=index>=0?index:fallback;
    if(i<0)return {seen,moved:false,position:'none',dx:0,dy:0,atEdge:true};
    const el=chain[i], left=el.scrollLeft, top=el.scrollTop, dx=Math.round(left-starts[i][0]), dy=Math.round(top-starts[i][1]);
    const pos=Math.abs(vertical?top:left), max=vertical?el.scrollHeight-el.clientHeight:el.scrollWidth-el.clientWidth;
    const delta=vertical?dy:dx;
    return {seen,moved:index>=0&&(forward?delta>0:delta<0),position:i+':'+left+','+top,dx,dy,atEdge:forward?pos>=max-1:pos<=1};
  };
  return {read,cleanup:()=>tree.removeEventListener(type,listener,true)};
}`;
/** Structural facts for the send gate, read through this world's own prototype accessors (a form
 * control named e.g. "elements" or "querySelector" cannot shadow them). Bounded by `cap`. */
export const COMMIT_FACTS = `function(cap) {
  if (!this.isConnected) return { error: 'stale_ref' };
  if (this.nodeType !== 1) return { tag: null, type: null, domRole: null, editable: false, formOwner: false, formHasSubmit: false, formTextFields: 0 };
  const get = (proto, name, target) => { const d = Object.getOwnPropertyDescriptor(proto, name); return d && d.get ? d.get.call(target) : undefined; };
  const tagOf = el => String(get(Element.prototype, 'localName', el) || '');
  const attr = (el, name) => Element.prototype.getAttribute.call(el, name);
  const TEXT = ['text','search','email','url','tel','password','number'];
  const typeOf = el => { const tag = tagOf(el);
    if (tag === 'input') return String(get(HTMLInputElement.prototype, 'type', el) || 'text');
    if (tag === 'button') return String(get(HTMLButtonElement.prototype, 'type', el) || 'submit');
    return null; };
  const isSubmit = el => { const tag = tagOf(el), type = typeOf(el);
    return tag === 'button' && type === 'submit' || tag === 'input' && (type === 'submit' || type === 'image'); };
  const tag = tagOf(this), type = typeOf(this);
  const isTextInput = tag === 'input' && TEXT.includes(type);
  const editable = isTextInput || tag === 'textarea' || get(HTMLElement.prototype, 'isContentEditable', this) === true;
  const explicitRole = (attr(this, 'role') || '').trim().toLowerCase().split(/\\s+/)[0] || null;
  const domRole = explicitRole || (tag === 'button' || tag === 'input' && ['submit','image','button','reset'].includes(type) ? 'button'
    : (tag === 'a' || tag === 'area') && Element.prototype.hasAttribute.call(this, 'href') ? 'link' : null);
  let form = null;
  if (tag === 'input') form = get(HTMLInputElement.prototype, 'form', this);
  else if (tag === 'button') form = get(HTMLButtonElement.prototype, 'form', this);
  else if (tag === 'textarea') form = get(HTMLTextAreaElement.prototype, 'form', this);
  else if (tag === 'select') form = get(HTMLSelectElement.prototype, 'form', this);
  let formHasSubmit = false, formTextFields = 0;
  if (form) {
    const elements = get(HTMLFormElement.prototype, 'elements', form);
    const length = Math.min(Number(get(HTMLCollection.prototype, 'length', elements)) || 0, cap);
    for (let i = 0; i < length; i++) {
      const el = HTMLCollection.prototype.item.call(elements, i);
      if (!el) continue;
      if (isSubmit(el)) formHasSubmit = true;
      else if (tagOf(el) === 'input' && TEXT.includes(typeOf(el))) formTextFields++;
    }
    // Image buttons are submit buttons but are not listed in form.elements.
    if (!formHasSubmit) {
      const root = Node.prototype.getRootNode.call(form);
      const images = (get(Node.prototype, 'nodeType', root) === 9 ? Document : DocumentFragment).prototype.querySelectorAll.call(root, 'input[type="image" i]');
      const count = Math.min(get(NodeList.prototype, 'length', images) || 0, cap);
      for (let i = 0; i < count && !formHasSubmit; i++) if (get(HTMLInputElement.prototype, 'form', NodeList.prototype.item.call(images, i)) === form) formHasSubmit = true;
    }
  }
  return { tag, type, domRole, editable, formOwner: !!form, formHasSubmit, formTextFields };
}`;
