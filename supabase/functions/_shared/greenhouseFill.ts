// Greenhouse autofill, part 2: the script the app injects into the real job-boards.greenhouse.io form
// (inside the in-app browser). It types the planned answers the way a person would, attaches the tailored
// resume, reports what it filled, and notices the confirmation page. It never clicks Submit.
//
// Kept as plain ES2017 source in a string: it runs in the web page, not in the app's bundle, so it must not
// depend on any bundler helper.

import type { FillItem } from './greenhouse.ts';

export interface FillFile {
  base64: string;
  name: string;
  type: string;
}

/** Messages the page posts back to the app. */
export type FillMessage =
  | { type: 'filled'; filled: string[]; missed: string[] }
  | { type: 'submitted' }
  | { type: 'error'; message: string };

const PAGE_SCRIPT = String.raw`
(function (items, file) {
  if (window.__swipeApplyFill) return; // once per page
  window.__swipeApplyFill = true;
  var post = function (m) {
    var s = JSON.stringify(m);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
    else if (window.parent !== window) window.parent.postMessage(s, '*');
    window.__swipeApplyLast = m;
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var byId = function (id) { return document.getElementById(id); };
  var setValue = function (el, v) {
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  var key = function (el, k) {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true }));
  };
  // Greenhouse selects are react-select comboboxes. Their menus only open on real focus, which an embedded
  // browser doesn't always have, so pick through the component itself: the same selectOption call a tap on
  // an option makes. Falls back to opening the menu and tapping the option.
  var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); };
  var selectOf = function (el) {
    var fk = Object.keys(el).find(function (k) { return k.indexOf('__reactFiber') === 0; });
    for (var f = fk && el[fk]; f; f = f.return) {
      if (f.stateNode && typeof f.stateNode.selectOption === 'function') return f.stateNode;
    }
    return null;
  };
  var best = function (opts, text, label) {
    var want = norm(text);
    var lab = function (o) { return norm(label(o)); };
    return opts.find(function (o) { return lab(o) === want; })
      || opts.find(function (o) { return lab(o).indexOf(want) === 0; })
      || opts.find(function (o) { return lab(o).indexOf(want) >= 0; })
      || null;
  };
  var pick = async function (el, text, search, waitMs) {
    var sel = selectOf(el);
    if (sel) {
      var label = function (o) { return sel.props.getOptionLabel ? sel.props.getOptionLabel(o) : o.label; };
      if (search && sel.props.onInputChange) sel.props.onInputChange(search, { action: 'input-change', prevInputValue: '' });
      var deadline = Date.now() + (waitMs || 1500), hit = null;
      do {
        sel = selectOf(el) || sel;
        hit = best(sel.props.options || [], text, label);
        if (hit) break;
        await sleep(150);
      } while (Date.now() < deadline);
      if (hit) { sel.selectOption(hit); await sleep(80); return true; }
      if (search && sel.props.onInputChange) sel.props.onInputChange('', { action: 'input-change', prevInputValue: search });
      return false;
    }
    el.focus();
    key(el, 'ArrowDown');
    var end = Date.now() + (waitMs || 1500), opts = [];
    while (Date.now() < end) {
      opts = Array.prototype.slice.call(document.querySelectorAll('[id^="react-select-' + el.id + '-option-"]'));
      if (opts.length) break;
      await sleep(100);
    }
    var o = best(opts, text, function (x) { return x.textContent; });
    if (!o) { el.blur(); return false; }
    o.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    o.click();
    await sleep(120);
    el.blur();
    return true;
  };
  var attach = function (el) {
    var bin = atob(file.base64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var dt = new DataTransfer();
    dt.items.add(new File([bytes], file.name, { type: file.type }));
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  };

  var run = async function () {
    // Wait for the form to render and hydrate.
    for (var t = 0; t < 100 && !byId('first_name') && !confirmed(); t++) await sleep(150);
    if (confirmed()) return; // landed on the thank-you page: nothing to fill
    if (!byId('first_name')) return post({ type: 'error', message: 'The application form did not load.' });
    await sleep(400);
    var filled = [], missed = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.value == null && it.kind !== 'file') continue;
      var el = byId(it.kind === 'location' ? 'candidate-location' : it.name);
      if (!el) { missed.push(it.name); continue; }
      var ok = false;
      try {
        if (it.kind === 'file') ok = !!file && attach(el);
        else if (it.kind === 'select' || it.kind === 'multiselect') ok = await pick(el, it.value);
        else if (it.kind === 'location') {
          var city = it.value.split(',')[0].trim();
          ok = await pick(el, city, city, 5000);
        } else if (it.name === 'phone' && /^\+91[\s-]?/.test(it.value) && byId('country')) {
          await pick(byId('country'), 'India +91');
          setValue(el, it.value.replace(/^\+91[\s-]?/, '').replace(/[\s-]/g, ''));
          ok = true;
        } else { setValue(el, it.value); el.blur(); ok = true; }
      } catch (e) { ok = false; }
      (ok ? filled : missed).push(it.name);
      await sleep(60);
    }
    // Bring the student to the form: the first field left for them, else the top of the form.
    var focusEl = (missed[0] && byId(missed[0] === 'location' ? 'candidate-location' : missed[0])) || byId('first_name');
    if (focusEl && focusEl.scrollIntoView) focusEl.scrollIntoView({ block: 'center' });
    post({ type: 'filled', filled: filled, missed: missed });
  };

  // Greenhouse shows a confirmation page (or message) after a successful submit.
  var confirmed = function () {
    return /\/confirmation\b/.test(location.pathname)
      || /thank you for applying|application (has been )?(submitted|received)/i.test(document.body ? document.body.innerText.slice(0, 4000) : '');
  };
  var seen = false;
  setInterval(function () {
    if (seen) return;
    if (confirmed()) {
      seen = true;
      post({ type: 'submitted' });
    }
  }, 800);

  run().catch(function (e) { post({ type: 'error', message: String(e && e.message || e) }); });
})`;

/** The script to inject: the page function called with this application's plan and resume file. */
export function buildFillScript(items: FillItem[], file: FillFile | null): string {
  const slim = items.map((i) => ({ name: i.name, kind: i.kind, value: i.value }));
  return `${PAGE_SCRIPT}(${JSON.stringify(slim)}, ${JSON.stringify(file)});\ntrue;`;
}
