import { LOCATOR_POINT } from './locator-hit.js';

// Original fixed code. Every receiver is resolved into the executor's private main-frame
// isolated world. Never run these in the page/default world or accept agent JavaScript.
export const FRAME_IDENTITY = `function(mainWindow) {
  return this.ownerDocument && this.ownerDocument.defaultView === mainWindow;
}`;
const fillKind = `function(node) {
  if (node.tagName === 'TEXTAREA') return 'textarea';
  if (node.tagName === 'INPUT' && ['text','search','tel','url','password','email','number','date','time','datetime-local','month','week'].includes(node.type)) return node.type;
  if (node.isContentEditable && !node.parentElement?.isContentEditable) return 'contenteditable';
  return null;
}`;
// Legacy output still needs an affirmative privacy check before releasing a value.
// Neither a generic cc- fragment nor a container's styling identifies a card field.
export const SENSITIVE_AUTOCOMPLETE = /(?:^|\s)(?:cc-|(?:username|webauthn)(?:\s|$))/i;
export const PAYMENT_FIELD_NAME = /^cc-(?:number|csc|exp(?:-month|-year)?|name|given-name|additional-name|family-name|type)$/i;
const secretLabels = [
  /password|passcode|one.?time.?code|verification.?code|security.?code|密码|验证码|校验码|安全码/,
  /(?:credit|debit).?card|card.?(?:number|no\b|holder|expir)|payment|卡号|支付/,
  /(?:^|[^a-z])(?:otp|cvv|cvc|pwd)|credential|登录/,
  /social.security|\bssn\b|passport|national.?id|\bidentity\b.?(?:number|no|code|card)\b|证件|身份证/,
];
const semanticLabel = new RegExp(secretLabels.map(p => p.source).join('|'), 'i');
const login = /(?:^|[^a-z])(?:log[-_ ]?in|sign[-_ ]?in)(?:[^a-z]|form|field|$)/;
const pattern = (...parts: RegExp[]) => new RegExp(parts.map(p => p.source).join('|'), 'i');
export const FIELD_METADATA = pattern(semanticLabel, /\bidentity\b/);
export const EVIDENCE_FIELD_METADATA = pattern(FIELD_METADATA, login);
// Other readers interpolate this fixed expression for whole subtrees. Keep their
// matching separate from B's field-only rules, especially for ordinary IAM prose.
export const SENSITIVE_CONTROL_METADATA = pattern(semanticLabel, login, /^identity$/,
  /(?:^|[^a-z])cc[-_](?:number|csc|exp|name|given|additional|family|type)/);

const sensitiveField = `function(node, evidence) {
  const direct = evidence ? ${EVIDENCE_FIELD_METADATA} : ${FIELD_METADATA};
  const labelPattern = ${semanticLabel};
  const autocomplete = ${SENSITIVE_AUTOCOMPLETE};
  const paymentField = ${PAYMENT_FIELD_NAME};
  if (typeof node.getAttribute !== 'function') return true;
  // Only the actual control owns these attributes. Never inherit an ancestor's
  // class, title, id, name, placeholder, tag name or test id as a privacy label.
  for (const key of ['id','name','placeholder']) {
    const text = node.getAttribute(key);
    if (text && (text.length > 4096 || direct.test(text) || key !== 'placeholder' && paymentField.test(text))) return true;
  }
  if (evidence) for (const key of ['class','title','data-testid']) {
    const text = node.getAttribute(key);
    if (text && (text.length > 4096 || direct.test(text))) return true;
  }
  for (const label of node.labels || []) if (direct.test(label.textContent)) return true;

  // A credential may be associated by form= outside the form's DOM subtree.
  // Inspect the relationship only for possible user identifiers, never every
  // unrelated field (e.g. a display name or a city in an account settings form).
  const form = node.form;
  const identifier = node.type === 'email' || node.tagName === 'INPUT' && node.type === 'text' &&
    (!node.name && !node.id || /^(?:user(?:[-_ ]?name)?|login|email|account|identifier)$/i.test(node.name || node.id));
  if (form && identifier) {
    const fields = Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'elements').get.call(form);
    if (fields.length > 1024) return true;
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (field.type === 'password' || /(?:current|new)-password/i.test(field.getAttribute('autocomplete'))) return true;
    }
  }
  const pending = [node, form], visited = new Set();
  while (pending.length) {
    const el = pending.pop();
    if (!el || visited.has(el)) continue;
    visited.add(el);
    if (visited.size > 128 || typeof el.getAttribute !== 'function') return true;
    if (el.getAttribute('data-sensitive') != null || el.type === 'password' ||
        el.getAttribute('type')?.toLowerCase() === 'password') return true;
    const pattern = el === node ? direct : labelPattern;
    const token = el.getAttribute('autocomplete');
    if (token && (token.length > 4096 || autocomplete.test(token) || pattern.test(token))) return true;
    const label = el.getAttribute('aria-label');
    if (label && (label.length > 4096 || pattern.test(label))) return true;
    const root = el.getRootNode?.();
    const ids = el.getAttribute('aria-labelledby');
    if (ids && ids.length > 4096) return true;
    // Only resolved label text conveys meaning. IDs themselves may be layout names.
    if (ids) for (const id of ids.trim().split(/\\s+/)) {
      const target = root?.getElementById?.(id);
      if (target ? pattern.test(target.textContent) : evidence && el === node) return true;
    }
    pending.push(el.parentElement || root?.host, el.assignedSlot);
  }
  return false;
}`;

// A rich editor's AX value and innerText flatten nested editors, even when the AX
// tree omits a marked inline wrapper. Never publish the aggregate across a boundary.
const separateChildren = `function(node, fragment) {
  if (!fragment && !node.isContentEditable && !node.hasAttribute?.('contenteditable') &&
      !/^(textbox|searchbox)$/i.test(node.getAttribute?.('role'))) return false;
  if (node.shadowRoot) return true;
  const walker = node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
  let inspected = 0;
  for (let child = walker.nextNode(); child; child = walker.nextNode()) {
    if (++inspected > 4096 || child.shadowRoot || child.matches(
      'input,textarea,select,slot,[contenteditable],[role="textbox" i],[role="searchbox" i],' +
      '[type="password" i],[data-sensitive],[autocomplete],[aria-label],[aria-labelledby]')) return true;
  }
  return false;
}`;
const sensitive = `function(node, evidence) {
  return (${sensitiveField})(node, evidence) || (${separateChildren})(node);
}`;

export const CONTROL_PRIVACY = `function(evidence, fragment) {
  if (!this.isConnected || this.ownerDocument?.defaultView !== window) return { safe:false };
  // Chromium may attach a text node directly to the editor, skipping an inline span.
  const element = fragment && this.nodeType === 3 ? this.parentElement : this;
  if (element?.nodeType !== 1) return { safe:false };
  const safe = !(${sensitiveField})(element, evidence);
  if (element !== this) return { safe };
  const privacy = safe && (${separateChildren})(this, fragment) ? { safe, separate: true } : { safe };
  if (!evidence || fragment) return privacy;
  const disabled = this.matches(':disabled') || !!this.closest('[inert],[aria-disabled="true" i]');
  const editable = !!(${fillKind})(this) && !disabled && !this.readOnly && this.getAttribute('aria-readonly') !== 'true';
  return { ...privacy, disabled, editable };
}`;

export const INSPECT = `function(action, expected, locator) {
  if (!this.isConnected) return { error: 'stale_ref' };
  if (this.nodeType !== 1) return { error: 'not_actionable', reason: 'not_element' };
  if (this.ownerDocument.defaultView !== window) return { error: 'unsupported_frame' };
  if (this.tagName === 'IFRAME' || this.tagName === 'FRAME') return { error: 'unsupported_frame' };
  const style = getComputedStyle(this);
  const rect = this.getBoundingClientRect();
  // A transparent focusable control laid over its own visible rendering (a number picker's
  // opacity-0 <input type=number> over the shown value) still takes keys once focused. Keyboard
  // actions may reach it; a click may not, and aria-hidden / inert / disabled / zero-size stay refused.
  const keyboardReachable = (action === 'press' || action === 'fill') && this.tabIndex >= 0 &&
    !this.closest('[aria-hidden="true"]');
  if (this.matches(':disabled') || this.closest('[inert]') || this.getAttribute('aria-disabled') === 'true' ||
      style.visibility !== 'visible' || style.display === 'none' || (Number(style.opacity) === 0 && !keyboardReachable) ||
      this.getClientRects().length === 0 || rect.width <= 0 || rect.height <= 0)
    return { error: 'not_actionable', reason: 'disabled_or_hidden' };
  const left = Math.max(0, rect.left), top = Math.max(0, rect.top);
  const right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom);
  if (right <= left || bottom <= top) return { error: 'not_actionable', reason: 'outside_viewport' };
  const point = locator && (${LOCATOR_POINT})(this);
  if (point && point.reason) return { error: 'not_actionable', reason: point.reason };
  const x = point ? point.x : (left + right) / 2, y = point ? point.y : (top + bottom) / 2;
  // Hit-test in the element's own tree: the document retargets a point inside a shadow root
  // (open or closed) to its host, which would make every web-component control look covered.
  const root = this.getRootNode();
  const hit = (typeof root.elementFromPoint === 'function' ? root : this.ownerDocument).elementFromPoint(x, y);
  if (!hit || !(hit === this || this.contains(hit))) return { error: 'not_actionable', reason: 'covered' };
  if (action === 'commit') {
    if (expected && (x !== expected.x || y !== expected.y)) return null;
    let leaf = hit;
    while (leaf.shadowRoot) {
      const inner = leaf.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === leaf || inner.getRootNode() !== leaf.shadowRoot) break;
      leaf = inner;
    }
    for (let node = leaf; node; node = node.assignedSlot || node.parentElement || node.getRootNode().host) {
      if (node.matches('iframe,frame')) return null;
      if (node.matches('label') && node.control) return node.control;
      if (node.matches('button,input,a[href],area[href],[role~="button" i],[role~="link" i]')) return node;
    }
    return leaf;
  }
  const kind = action === 'fill' || expected === 'editable' ? (${fillKind})(this) : undefined;
  if (expected === 'editable' && (!kind || this.readOnly || this.getAttribute('aria-readonly') === 'true' ||
      !['text','search','tel','url','password','email','number','textarea','contenteditable'].includes(kind)))
    return { error: 'not_actionable', reason: 'not_editable' };
  if (action === 'fill' && (!kind || this.readOnly)) return { error: 'not_actionable', reason: 'not_editable' };
  if (action === 'select' && this.tagName !== 'SELECT') return { error: 'not_actionable', reason: 'not_select' };
  if ((action === 'check' || action === 'uncheck') && !(this.tagName === 'INPUT' && this.type === 'checkbox')) return { error: 'not_actionable', reason: 'not_checkbox' };
  return { x, y, checked: this.checked, indeterminate: this.indeterminate, fillKind: kind,
    sensitive: ['fill','check','uncheck','select'].includes(action) && (${sensitive})(this, expected?.actionEvidence),
    multiline: this.tagName === 'TEXTAREA' || this.isContentEditable,
    rect: { x:left,y:top,width:right-left,height:bottom-top } };
}`;

// The receipt closure, listener and DOM wrappers stay in the isolated world. Main-world
// prototype/expando overrides cannot forge them. The page still controls its DOM and can
// suppress an event or change its value: this is an input receipt, not a business result.
export const ARM_RECEIPT = `function(action, key, selectModifier, evidence) {
  const node = this;
  const checkable = node.tagName === 'INPUT' && (node.type === 'checkbox' || node.type === 'radio');
  const readControl = () => checkable ? (node.indeterminate ? 'mixed' : node.checked) :
    node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' ? node.value : node.innerText;
  const compare = evidence && (checkable || (action === 'fill' || action === 'press') && (${fillKind})(node));
  const protectedBefore = (action === 'fill' || compare) && (${sensitive})(node, evidence);
  const before = compare && !protectedBefore ? readControl() : undefined;
  const receipt = { seen: false, value: undefined, connected: true, cleanup: null };
  const type = action === 'click' ? 'click' : action === 'fill' || action === 'letter' ? 'input' : 'keydown';
  const listener = event => {
    if (!event.isTrusted || !(event.target === node || node.contains(event.target))) return;
    if (action === 'press' && event.key !== key) return;
    if (selectModifier && (event.ctrlKey !== (selectModifier === 2) || event.metaKey !== (selectModifier === 4)
        || event.altKey || event.shiftKey)) return;
    if (action === 'letter' && (event.target !== node || event.data !== key)) return;
    receipt.seen = true;
  };
  // Listen in the element's own tree: above a shadow root (open or closed) the event's target
  // is retargeted to the host, so a document listener would never see the element itself.
  const root = node.getRootNode();
  root.addEventListener(type, listener, true);
  receipt.read = () => {
    if (action === 'letter') return { seen: receipt.seen };
    const hidden = protectedBefore || (action === 'fill' || compare) && (${sensitive})(node, evidence);
    return { seen: receipt.seen, connected: node.isConnected, sensitive: !!hidden,
      value: action === 'fill' || (compare && !hidden) ? readControl() : undefined,
      before: hidden ? undefined : before };
  };
  receipt.cleanup = () => root.removeEventListener(type, listener, true);
  return receipt;
}`;

export const SELECT_VALUE = `function() {
  if (!this.isConnected) return { error: 'stale_ref' };
  if (this.getRootNode().activeElement !== this) return { error: 'not_actionable', reason: 'not_focused' };
  // Email controls do not implement the text selection API. Choose the native
  // keyboard path BEFORE any attempt; never retry after a setter throws.
  if (this.tagName === 'INPUT' && (this.type === 'email' || this.type === 'number')) return { keyboardSelect: true };
  if (this.isContentEditable) {
    const selection = this.getRootNode().getSelection?.() ?? this.ownerDocument.getSelection();
    const range = this.ownerDocument.createRange();
    range.selectNodeContents(this);
    selection.removeAllRanges();
    selection.addRange(range);
    return { ok: true };
  }
  this.setSelectionRange(0, this.value.length);
  return { ok: true };
}`;

export const SET_TEMPORAL_VALUE = `function(kind, next, apply, evidence) {
  if (!this.isConnected || this.tagName !== 'INPUT' || this.type !== kind || this.readOnly || this.matches(':disabled'))
    return {error:'not_actionable',reason:'not_editable'};
  const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const sample = this.ownerDocument.createElement('input');
  sample.type = kind;
  value.set.call(sample, next);
  if (value.get.call(sample) !== next) return {error:'not_actionable',reason:'invalid_temporal_value'};
  if (!apply) return {ok:true};
  const previous = value.get.call(this);
  const hidden = (${sensitive})(this, evidence);
  value.set.call(this, next);
  this.dispatchEvent(new Event('input', {bubbles:true, composed:true}));
  this.dispatchEvent(new Event('change', {bubbles:true}));
  const actual = value.get.call(this);
  if (actual !== next || !this.isConnected) {
    value.set.call(this, previous);
    return {error:'outcome_unknown',reason:'temporal_value_rolled_back', sensitive:hidden || (${sensitive})(this, evidence),
      before:previous, value:value.get.call(this), connected:this.isConnected};
  }
  return {before:previous,value:actual,sensitive:hidden || (${sensitive})(this, evidence)};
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
export const SELECT_OPTIONS = `function(by, values, apply, evidence) {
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
  const hidden = (${sensitive})(this, evidence);
  const before = hidden ? undefined : options.filter(o=>selected.get.call(o)).map(o=>value.call(o));
  for (const option of options) selected.set.call(option,wanted.has(option));
  // These standard select events are intentionally NOT claimed to be trusted.
  this.dispatchEvent(new Event('input',{bubbles:true})); this.dispatchEvent(new Event('change',{bubbles:true}));
  const current = Array.from(Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'options').get.call(this));
  const picked = current.filter(o=>selected.get.call(o));
  return {before, values:picked.map(o=>value.call(o)), expected, connected:this.isConnected,
    sameOptions:picked.length === wanted.size && picked.every(o=>wanted.has(o)), sensitive:hidden || (${sensitive})(this, evidence)};
}`;
export const CHECKED_STATE = `function(evidence) {
  if (!this.isConnected || this.tagName !== 'INPUT' || this.type !== 'checkbox') return {error:'stale_ref'};
  return {checked:this.tagName==='INPUT'&&Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'checked').get.call(this),indeterminate:this.indeterminate,
    sensitive:(${sensitive})(this, evidence)};
}`;
/** Re-read in a separate task after input/change handlers and their microtasks. No setter
 * or event is reachable from this check, even when the first response was inconclusive. */
export const READ_APPLIED_CONTROL = `function(kind) {
  if (!this.isConnected || this.ownerDocument.defaultView !== window) return {connected:false};
  const sensitive = (${sensitive})(this, true);
  if (kind === 'select' && this.tagName === 'SELECT') {
    const selected = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'selectedOptions').get.call(this);
    const value = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype,'value').get;
    return {values:Array.from(selected, option => value.call(option)), sensitive};
  }
  if (this.tagName !== 'INPUT' || this.type !== kind) return {connected:false};
  return {value:Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').get.call(this), sensitive};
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
export const COMMIT_FACTS = `function describe(cap, click, doubleClick) {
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
  const editable = isTextInput || tag === 'textarea' || this instanceof HTMLElement && get(HTMLElement.prototype, 'isContentEditable', this) === true;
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
  const rect = this.getBoundingClientRect();
  // Chromium may first expose a generic row's AX name when click 1 focuses
  // it. Use the same visible text before focus, without reading field values.
  const name = domRole === 'button' || domRole === 'link'
    ? attr(this, 'aria-label') || (tag === 'input' ? this.value : this.textContent)
    : doubleClick && !editable && !domRole && this instanceof HTMLElement
      ? attr(this, 'aria-label') || this.innerText?.slice(0,1024).replace(/\\s+/g, ' ').trim() : null;
  const ancestors = [];
  if (click) {
    const parent = node => node.assignedSlot || node.parentElement || node.getRootNode().host;
    for (let node = parent(this); node; node = parent(node)) {
      if (!node.matches('button,input,a[href],area[href],[role~="button" i],[role~="link" i]')) continue;
      if (ancestors.length >= 8) return { error: 'stale_ref' };
      const outer = describe.call(node, cap, false);
      ancestors.push({ ...outer, role: outer.domRole });
    }
  }
  return { tag, type, domRole, editable, formOwner: !!form, formHasSubmit, formTextFields,
    name: name?.slice(0,1024) || null, ancestors,
    box: [rect.left, rect.top, rect.right, rect.bottom] };
}`;
