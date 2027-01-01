import { LOCATOR_POINT } from './locator-hit.js';
import { SENSITIVE_CONTROL_METADATA } from './page-functions.js';

// Fixed CDP declaration, never assembled from selector strings. AX results arrive as DOM
// handles in this private world, not page-owned IDs. The returned handle is short-lived.
export const LOCATE = String.raw`function(query, roles, ...elements) {
  const limit = { summary: { limit:true } };
  const sensitive = ${SENSITIVE_CONTROL_METADATA};
  const attr = (el, key) => {
    const value = Element.prototype.getAttribute.call(el,key) || '';
    charge(value.length);
    return value;
  };
  const matches = (el, selector) => Element.prototype.matches.call(el,selector);
  // Named form controls may shadow properties such as parentElement and firstChild.
  const getter = key => Object.getOwnPropertyDescriptor(Node.prototype,key).get;
  const parentOf = getter('parentElement'), first = getter('firstChild'), next = getter('nextSibling');
  const blocked = 'script,style,template,noscript,input,textarea,select,[contenteditable],[role=textbox],[role=searchbox],iframe,frame';
  const normalize = s => s.replace(/\s+/gu,' ').trim();
  const clip = (s,n) => Array.from(s.slice(0,n*2)).slice(0,n).join('');
  const compare = (s, value, exact) => {
    const wanted = normalize(value);
    return !!wanted && (exact ? normalize(s) === wanted : normalize(s).toLowerCase().includes(wanted.toLowerCase()));
  };
  const rendered = el => Element.prototype.checkVisibility.call(el,{opacityProperty:true,visibilityProperty:true});
  const visible = el => {
    const box = Element.prototype.getBoundingClientRect.call(el);
    return box.width > 0 && box.height > 0 && rendered(el);
  };
  const enabled = el => !matches(el,':disabled') &&
    !Element.prototype.closest.call(el,'[inert],[aria-disabled=true i]');
  const protectedNode = el => matches(el,'input[type=password i],input[type=hidden i],[data-sensitive]') ||
    sensitive.test(['autocomplete','id','name','aria-label','placeholder','class','title','data-testid'].map(key=>attr(el,key)).join(' '));
  function protectedTree(el) {
    for (let p=el;p;p=parentOf.call(p)) {
      charge(1);
      if (protectedNode(p)) return true;
    }
    return false;
  }
  let work = 0;
  const charge = amount => { if ((work += amount) > 4000000) throw limit; };
  // Exclude form values (including initial textarea markup), editing hosts, hidden subtrees
  // and protected metadata from *matching* too. Do not turn hasText into a value oracle.
  const cache = new Map();
  function content(el, depth = 0) {
    if (cache.has(el)) return cache.get(el);
    if (depth >= 128) throw limit;
    let text = '';
    if (!matches(el,blocked) && !protectedNode(el) && rendered(el)) {
      for (let child=first.call(el); child; child=next.call(child)) {
        charge(10);
        if (child.nodeType === Node.TEXT_NODE) {
          charge(child.length);
          text += child.data;
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const part = content(child,depth+1);
          charge(part.length);
          text += getComputedStyle(child).display === 'inline' && child.localName !== 'br' ? part : ' '+part+' ';
        }
      }
    }
    cache.set(el,text);
    return text;
  }
  const safeText = el => {
    for (let p=parentOf.call(el); p; p=parentOf.call(p)) {
      charge(1);
      if (matches(p,blocked) || protectedNode(p)) return '';
    }
    return normalize(content(el));
  };
  const labels = el => {
    const parts = [];
    const refs = attr(el,'aria-labelledby');
    if (refs) {
      if (refs.length > 4096) throw limit;
      const names = refs.trim().split(/\s+/);
      if (names.length > 32) throw limit;
      parts.push(names.map(id=>document.getElementById(id)).filter(Boolean).map(safeText).join(' '));
    }
    if (attr(el,'aria-label')) parts.push(attr(el,'aria-label'));
    if (matches(el,'button,input,meter,output,progress,select,textarea') && el.labels) {
      if (el.labels.length > 32) throw limit;
      for (const label of el.labels) parts.push(safeText(label));
    }
    return parts.filter(Boolean);
  };
  const roleOf = el => {
    const role = attr(el,'role').split(/\s+/,1)[0];
    if (/^(?:alert|alertdialog|button|checkbox|combobox|dialog|grid|group|heading|link|list|listitem|menu|menuitem|option|radio|region|row|searchbox|status|switch|tab|table|textbox|tooltip)$/.test(role)) return role;
    if (matches(el,'input')) return ({checkbox:'checkbox',radio:'radio',button:'button',submit:'button',search:'searchbox',number:'spinbutton'})[el.type] || 'textbox';
    if (matches(el,'a[href]')) return 'link';
    const tags = {button:'button',select:'combobox',textarea:'textbox',dialog:'dialog',li:'listitem',tr:'row',td:'cell',
      h1:'heading',h2:'heading',h3:'heading',h4:'heading',h5:'heading',h6:'heading',img:'image'};
    return Object.hasOwn(tags,el.localName) ? tags[el.localName] : 'generic';
  };
  // Collect only typed properties on the exact DOM candidates in this sample.
  // Reading a second AX snapshot here would replace the caller's locator refs.
  function controlProperties(el) {
    const props = [];
    const set = (name, value) => props.push({name, value:{value}});
    if (matches(el,'input,button,select,option,textarea,[aria-disabled],[role]')) set('disabled', !enabled(el));
    if (matches(el,'input,textarea,[contenteditable]')) {
      const editable = el.isContentEditable || matches(el,'textarea') ||
        ['text','search','tel','url','password','email','number','date','time','datetime-local','month','week'].includes(el.type);
      set('editable', !!(editable && enabled(el) && !el.readOnly && attr(el,'aria-readonly') !== 'true'));
    }
    for (const key of ['checked','selected','expanded']) {
      const value = attr(el,'aria-'+key).toLowerCase();
      if (value === 'true' || value === 'false') set(key,value === 'true');
      else if (key === 'checked' && value === 'mixed') set(key,value);
    }
    if (matches(el,'input[type=checkbox i],input[type=radio i]')) set('checked',el.indeterminate ? 'mixed' : el.checked);
    if (matches(el,'option')) set('selected',el.selected);
    if (matches(el,'details')) set('expanded',el.open);
    const level = attr(el,'aria-level');
    if (/^[1-9][0-9]?$/.test(level)) set('level',Number(level));
    else if (matches(el,'h1,h2,h3,h4,h5,h6')) set('level',Number(el.localName[1]));
    return props;
  }
  function describe(el, ax, blocker = false, nameMax = 256) {
    const role = ax?.role || roleOf(el);
    const omit = !visible(el) || protectedTree(el) || sensitive.test(role);
    // Diagnostics never expose an overlay's arbitrary subtree, field contents or attributes.
    const name = omit ? '' : blocker ? (matches(el,'button,[role=button],[role=dialog],dialog') ? attr(el,'aria-label') : '') :
      labels(el)[0] || attr(el,'alt') || safeText(el) || attr(el,'placeholder');
    const safe = sensitive.test(name) || blocker && (/[0-9@:/\\]|secret|token|credential|authorization|密钥|口令/i.test(name) ||
      !/^[\p{L}\p{Zs}]+$/u.test(name)) ? '' : name;
    const nameOut = clip(safe,blocker ? 128 : nameMax);
    return {role, name:nameOut, ...(!blocker && safe !== nameOut && {truncated:true}),
      ...(!blocker && query.includeState && {properties:controlProperties(el)})};
  }
  try {
    const walker = document.createTreeWalker(document,NodeFilter.SHOW_ELEMENT);
    const all = [];
    let frames = false;
    while (walker.nextNode()) {
      if (all.length >= 20000) return limit;
      const el = walker.currentNode;
      if (matches(el,'iframe,frame,object,embed')) frames = true;
      else all.push(el);
    }
    let scope = null, ax = new Map();
    for (const [index,step] of query.locator.entries()) {
      ax = new Map();
      for (let i=0;i<roles.length;i++) {
        if (roles[i].steps.includes(index)) ax.set(elements[i],roles[i]);
      }
      // Evaluate one compound at a time; even ancestors of the first term must
      // stay inside the preceding step. No selector is ever evaluated on a child frame.
      const terms = step.by === 'css' ? step.value.match(/(?:[^ "']+|"[^"]*"|'[^']*')+/g) : [null];
      for (const [k,term] of terms.entries()) {
        const inside = new Set(), found = new Set();
        for (const el of all) {
          charge(1);
          if (scope) {
            const parent = parentOf.call(el);
            if (!scope.has(parent) && !inside.has(parent)) continue;
            inside.add(el);
          }
          let ok;
          switch (step.by) {
            case 'role': ok = ax.has(el); break;
            case 'css': ok = matches(el,term); break;
            case 'placeholder': ok = !!attr(el,'placeholder') && compare(attr(el,'placeholder'),step.value,step.exact); break;
            case 'label': ok = labels(el).some(s=>compare(s,step.value,step.exact)); break;
            case 'text': {
              const text = safeText(el);
              ok = !!text && compare(text,step.value,step.exact);
              break;
            }
          }
          if (ok && step.hasText && k === terms.length-1) ok = compare(safeText(el),step.hasText,false);
          if (ok) {
            if (step.by === 'text') for (let p=parentOf.call(el);p;p=parentOf.call(p)) found.delete(p);
            found.add(el);
          }
        }
        scope = found;
      }
      if (step.nth !== undefined) {
        const chosen = [...scope].at(step.nth);
        scope = new Set(chosen ? [chosen] : []);
      }
      if (!scope.size) break;
    }
    const list = [...scope];
    const summary = {count:list.length, frames, nodes:list.slice(0,100).map(el=>describe(el,ax.get(el),false,list.length === 1 ? 4096 : 256))};
    if (list.length !== 1) {
      if (query.strict === false && list.length > 1 && list.length <= 100) {
        summary.anyVisible = list.some(visible);
        summary.anyEnabled = list.some(enabled);
      }
      return {summary};
    }
    const target = list[0];
    summary.visible = visible(target);
    summary.enabled = enabled(target);
    // A styled upload button often delegates to a hidden, enabled file input.
    // Keep this fact inside the executor, never forward paths or selected names.
    summary.fileInput = matches(target,'input[type="file"]') && !target.hasAttribute('webkitdirectory');
    if (summary.visible && !protectedNode(target)) {
      const text = safeText(target);
      if (text && !sensitive.test(text)) summary.text = clip(text,4096);
    }
    if (query.state === 'actionable' && summary.visible && summary.enabled) {
      const point = (${LOCATOR_POINT})(target);
      if (point.reason) {
        summary.reason = point.reason;
        if (point.blocker) summary.blocker = describe(point.blocker,null,true);
      } else {
        const box = target.getBoundingClientRect();
        summary.position = [box.x,box.y,box.width,box.height,point.x,point.y];
      }
    }
    return {summary,target};
  } catch(e) {
    if (e === limit) return limit;
    throw e;
  }
}`;
