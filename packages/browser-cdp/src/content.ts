import { ProtocolError } from '@cutex-desktop/browser-protocol';
import { SENSITIVE_CONTROL_METADATA } from './page-functions.js';

/** Private, transient provider output. Neither the scope identity nor unpaged text is a wire field. */
export interface ContentSource {
  pageGeneration: number;
  snapshotId: number;
  scopeId: string;
  text: string;
  embeddedFrames: boolean;
}

const MAX_UNITS = 2 * 1024 * 1024;
/** Main can admit a one-use service bootstrap for navigation. Never read that intermediate document. */
export function checkContentDocument(raw: string): void {
  const url = new URL(raw);
  if (!url.hostname.endsWith('.svc.localhost')) return;
  let path: string;
  try { path = decodeURIComponent(url.pathname + url.search); }
  catch { throw new ProtocolError('permission_denied', 'Invalid service URL'); }
  if (/^\/__cutex(?:[/?]|$)|cutex_ticket/i.test(path))
    throw new ProtocolError('permission_denied', 'Private service document');
}

export function contentSource(value: Record<string, unknown>, pageGeneration: number, snapshotId: number, continuing: boolean): ContentSource {
  if (value.error === 'too_large') throw new ProtocolError(continuing ? 'stale_ref' : 'message_too_large', 'Narrow the content scope');
  if (value.error === 'stale_ref') throw new ProtocolError('stale_ref', 'Content scope is no longer available');
  if (value.error === 'unsupported_frame') throw new ProtocolError('unsupported_frame', 'Content requires the main document');
  if (value.error === 'no_heading' || value.error === 'ambiguous_heading' || value.error === 'ambiguous_main') {
    if (continuing) throw new ProtocolError('stale_ref', 'Content scope changed');
    throw Object.assign(new ProtocolError('invalid_request', 'A unique visible section is required'), { reason: value.error });
  }
  if (Object.keys(value).length !== 3 || typeof value.text !== 'string' || value.text.length > MAX_UNITS ||
    typeof value.scopeId !== 'string' || !/^[a-f0-9]{32}(?:\.[a-f0-9]{32})?$/.test(value.scopeId) ||
    typeof value.embeddedFrames !== 'boolean') throw new ProtocolError('transport_error', 'Invalid content observation');
  return { pageGeneration, snapshotId, scopeId: value.scopeId, text: value.text, embeddedFrames: value.embeddedFrames };
}

// Fixed program in the private main-frame world. Only literal data arguments cross CDP.
// No selectors from the caller, page JS, input values, frame descent, network or DOM mutations.
export const READ_CONTENT = String.raw`function(format, scope, heading) {
  const doc = window.document, limit = ${MAX_UNITS};
  const omitted = 'script,style,noscript,template,head,iframe,frame,object,embed,canvas,input,textarea,select,option,datalist,' +
    '[role="textbox" i],[role="searchbox" i],[role="combobox" i],[role="spinbutton" i],[hidden],[inert],[aria-hidden="true" i]';
  // A named control can mask a form's firstChild, nextSibling or parentElement,
  // including a control associated via form= that lives entirely outside this subtree.
  const getNode = name => Object.getOwnPropertyDescriptor(Node.prototype, name).get;
  const first = getNode('firstChild'), next = getNode('nextSibling'), parent = getNode('parentElement');
  const sensitive = ${SENSITIVE_CONTROL_METADATA};
  const visible = el => {
    if (el.matches(omitted) || el.isContentEditable || el.matches('[data-sensitive]')) return false;
    for (const key of ['autocomplete','id','name','aria-label','placeholder','class','title','data-testid']) {
      const value = Element.prototype.getAttribute.call(el,key);
      if (value && (value.length > 4096 || sensitive.test(value))) return false;
    }
    const css = getComputedStyle(el);
    if (css.display === 'none' || css.visibility !== 'visible' || css.contentVisibility === 'hidden' ||
        Number(css.opacity) === 0 || css.webkitTextSecurity && css.webkitTextSecurity !== 'none' ||
        css.clip !== 'auto' || css.clipPath !== 'none' || /opacity\(0\)/.test(css.filter)) return false;
    if (css.display === 'contents') return true;
    const box = el.getBoundingClientRect();
    if (box.width <= 1 && /hidden|clip/.test(css.overflowX) || box.height <= 1 && /hidden|clip/.test(css.overflowY)) return false;
    return el.getClientRects().length > 0;
  };
  const admitted = el => {
    if (!(el instanceof Element) || !el.isConnected || el.getRootNode() !== doc) return false;
    for (let at = el; at; at = parent.call(at)) if (!visible(at)) return false;
    return true;
  };
  let root = doc.body || doc.documentElement;
  if (scope === 'within') {
    if (this instanceof Element && this.matches('iframe,frame,object,embed')) return {error:'unsupported_frame'};
    if (!admitted(this instanceof Text ? parent.call(this) : this)) return {error:'stale_ref'};
    root = this;
  } else if (scope === 'main') {
    const walk = doc.createTreeWalker(doc, NodeFilter.SHOW_ELEMENT);
    let main, scanned = 0;
    for (let el = walk.nextNode(); el; el = walk.nextNode()) {
      if (++scanned > 100000) return {error:'too_large'};
      if (!el.matches('main,[role="main" i]') || !admitted(el)) continue;
      if (main) return {error:'ambiguous_main'};
      main = el;
    }
    if (main) root = main;
  }
  if (!root) return {error:'stale_ref'};

  // Each element occupies an interval. This lets a section end inside a wrapper, and
  // keeps inline spans, table cells and nested code in original order without duplication.
  const entries = [], heads = [], range = doc.createRange();
  // Scrollable content remains readable below the viewport. Text clipped away
  // by overflow:hidden/clip must not reappear through a descendant ref.
  const clip = (bounds, el) => {
    const style = getComputedStyle(el);
    const x = /^(hidden|clip)$/.test(style.overflowX), y = /^(hidden|clip)$/.test(style.overflowY);
    if (!x && !y) return bounds;
    const box = el.getBoundingClientRect();
    return {left:x ? Math.max(bounds.left,box.left) : bounds.left, top:y ? Math.max(bounds.top,box.top) : bounds.top,
      right:x ? Math.min(bounds.right,box.right) : bounds.right, bottom:y ? Math.min(bounds.bottom,box.bottom) : bounds.bottom};
  };
  let bounds = {left:-scrollX, top:-scrollY, right:Infinity, bottom:Infinity};
  for (let at = parent.call(root); at; at = parent.call(at)) bounds = clip(bounds, at);
  let count = 0, units = 0, overflow = false;
  const visit = (node, depth, pre, bounds) => {
    if (++count > 100000 || depth > 256) { overflow = true; return; }
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.length) return;
      if ((units += node.length) > limit) { overflow = true; return; }
      const css = getComputedStyle(node.parentElement);
      if (parseFloat(css.fontSize) === 0 || /^(?:transparent|rgba\([^)]*, 0\))$/.test(css.webkitTextFillColor)) return;
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      // An otherwise empty pre line or a whitespace run between spans may have zero width.
      if ((!box.height || !box.width || box.right <= bounds.left || box.bottom <= bounds.top ||
          box.left >= bounds.right || box.top >= bounds.bottom) && /\S/.test(node.data)) return;
      entries.push({text:node.data, pre:pre || ['pre','pre-wrap','break-spaces'].includes(css.whiteSpace)});
      return;
    }
    if (!(node instanceof Element) || !visible(node)) return;
    const tag = node.localName, css = getComputedStyle(node);
    const item = {tag, start:entries.length};
    const level = /^h[1-6]$/.test(tag) ? Number(tag[1]) :
      node.matches('[role="heading" i]') ? Number(node.getAttribute('aria-level')) || 2 : 0;
    if (level > 0) { item.level = level; item.el = node; heads.push(item); }
    item.block = !css.display.startsWith('inline') && css.display !== 'contents';
    entries.push(item);
    if (tag === 'br') entries.push({text:'\n', pre:true});
    const inner = clip(bounds, node);
    for (let child = first.call(node); child && !overflow; child = next.call(child))
      visit(child, depth + 1, pre || tag === 'pre', inner);
    if (item.block) entries.push({line:true});
    item.end = entries.length;
  };
  const context = root instanceof Text ? parent.call(root) : root;
  if (admitted(context)) visit(root, 0, !!context.closest('pre'), bounds);
  if (overflow) return {error:'too_large'};

  function render(start, end, raw = false) {
    const parts = [];
    let space = false, line = false;
    for (let i = start; i < end; i++) {
      const entry = entries[i];
      if (!entry.text) {
        if (!raw && (entry.line || entry.block)) { line = true; space = false; }
        continue;
      }
      const keep = raw || entry.pre;
      let value = entry.text;
      if (!keep) {
        value = value.replace(/[ \t\r\n\f]+/g, ' ');
        if (value.startsWith(' ')) space = true;
        value = value.trim();
        if (!value) continue;
      }
      if (parts.length && !parts[parts.length-1].endsWith('\n')) {
        if (line) parts.push('\n');
        else if (space) parts.push(' ');
      }
      parts.push(value);
      line = false;
      space = !keep && /[ \t\r\n\f]$/.test(entry.text);
    }
    return parts.join('');
  }
  let start = 0, end = entries.length, section;
  const label = item => render(item.start, Math.min(end, item.end)).replace(/\s+/g,' ').trim();
  if (heading !== null) {
    for (const item of heads) {
      if (label(item) !== heading) continue;
      if (section) return {error:'ambiguous_heading'};
      section = item;
    }
    if (!section) return {error:'no_heading'};
    start = format === 'text' ? section.start : section.end;
    const boundary = heads.find(h => h.start >= section.end && h.level <= section.level);
    if (boundary) end = boundary.start;
  }

  let text;
  if (format === 'code' && context.closest('pre,code')) {
    text = render(start, end, true);
  } else if (format === 'code') {
    const blocks = [];
    for (let i = start; i < end; i++) {
      const item = entries[i];
      if (item.tag !== 'pre' && item.tag !== 'code') continue;
      blocks.push(render(i, Math.min(item.end, end), true));
      i = item.end - 1;
    }
    text = blocks.join('\n');
  } else if (format === 'table') {
    const lines = [];
    let title = section ? label(section) : '';
    // A row/group ref is already inside its table. Do not walk back out to
    // fetch surrounding headers, a caption or sibling rows.
    const partial = context.matches('thead,tbody,tfoot,tr,td,th');
    for (let i = start; i < end; i++) {
      const item = entries[i];
      if (item.level) title = label(item);
      if (!partial && item.tag !== 'table') continue;
      const stop = partial ? end : Math.min(end, item.end), rows = [];
      let caption = '', cells;
      for (let j = partial ? i : i + 1; j < stop; j++) {
        const part = entries[j];
        if (part.tag === 'caption') caption = label(part);
        if (part.tag === 'tr') { cells = []; rows.push(cells); }
        if (part.tag === 'td' || part.tag === 'th') {
          if (!cells) { cells = []; rows.push(cells); }
          cells.push(render(j, Math.min(stop, part.end)).replace(/[\t\r\n]+/g,' ').trim());
          j = part.end - 1;
        }
      }
      if (caption || title) lines.push(caption || title);
      for (const row of rows) if (row.length) lines.push(row.join('\t'));
      title = '';
      i = stop - 1;
    }
    text = lines.length ? lines.join('\n') + '\n' : '';
  } else {
    text = render(start, end);
  }
  if (text.length > limit) return {error:'too_large'};
  // Weak keys in this isolated world only. Replacing a main or heading with an
  // identical-looking one must not silently retarget a continuation.
  const key = Symbol.for('cutex.content.scope');
  const ids = globalThis[key] ??= new WeakMap();
  function id(node) {
    if (!ids.has(node)) ids.set(node, Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join(''));
    return ids.get(node);
  }
  return {text:text.toWellFormed(), scopeId:id(root) + (section ? '.' + id(section.el) : ''),
    embeddedFrames:!!doc.querySelector('iframe,frame,object,embed')};
}`;
