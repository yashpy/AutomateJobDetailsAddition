// Auto Apply agent: page tools (started from the extension popup; no button on the page).
// Runs in every frame. Guards from Self Apply Agent Pro live here, in code:
// never clicks Submit/Finish, never ticks T&C/consent, never types secrets.
if (!window.__jpAgent) {
  window.__jpAgent = true;

  const BLOCK_CLICK = /\b(submit|finish|send application|confirm and submit|complete application)\b/i;
  const BLOCK_CHECK = /terms|conditions|consent|certify|attest|agree|signature|acknowledge|privacy notice/i;
  const SECRET_LABEL = /password|passcode|verification code|one[- ]time|ssn|social security|card number|routing/i;
  let nextId = Number(sessionStorage.getItem("__jpNext") || 1);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const norm = (s) => clean(s).replace(/\*/g, "").toLowerCase();

  function jpId(el) {
    if (!el.dataset.jpId) { el.dataset.jpId = String(nextId++); sessionStorage.setItem("__jpNext", nextId); }
    return el.dataset.jpId;
  }
  // Shadow DOM aware queries (SmartRecruiters "spl-" web components, Salesforce, etc. hide inputs in shadow roots).
  function deepAll(sel, root = document) {
    const out = [...root.querySelectorAll(sel)];
    const walk = (r) => { for (const el of r.querySelectorAll("*")) if (el.shadowRoot) { out.push(...el.shadowRoot.querySelectorAll(sel)); walk(el.shadowRoot); } };
    walk(root);
    return out;
  }
  const hostOf = (el) => { let n = el; while (n && n.getRootNode && n.getRootNode() !== document && n.getRootNode().host) n = n.getRootNode().host; return n; };
  function closestDeep(el, sel) { let n = el; while (n) { const c = n.closest && n.closest(sel); if (c) return c; const r = n.getRootNode && n.getRootNode(); n = r && r.host ? r.host : null; } return null; }
  const byId = (id) => { const q = `[data-jp-id="${CSS.escape(String(id))}"]`; return document.querySelector(q) || deepAll(q)[0] || null; };

  function visible(el) {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return (r.width > 0 || r.height > 0) && s.visibility !== "hidden" && s.display !== "none";
  }

  // Workday & co. label their controls "Select One Required" / "Required": find the real question instead.
  const GENERIC = /^(select one|select|choose|choose one|required|select one required|please select|optional)?[\W_]*$/i;
  function questionText(el) {
    const box = el.closest('[data-automation-id^="formField"], [data-automation-id*="questionnaire"], [data-automation-id*="Question"], fieldset, [role="group"], .field, .form-group, li');
    if (box) {
      const q = box.querySelector('label, legend, [data-automation-id*="formLabel"], [data-automation-id*="richText"], [data-automation-id*="promptQuestion"], [id*="label"], p, h3, h4');
      const t = q && clean(q.innerText).replace(/\*$/, "*");
      if (t && !GENERIC.test(t.replace(/\*|required/gi, "").trim())) return t;
    }
    // Fallback: nearest text before the control.
    let n = el;
    for (let up = 0; up < 5 && n; up++, n = n.parentElement) {
      let p = n.previousElementSibling;
      for (let k = 0; k < 3 && p; k++, p = p.previousElementSibling) {
        const t = clean(p.innerText);
        if (t && t.length > 3 && t.length < 300 && !GENERIC.test(t) && !/^error/i.test(t)) return t;
      }
    }
    return "";
  }

  function labelFor(el) {
    // Workday: the label inside the field's own formField-* box (never a neighbour's label).
    const ff = closestDeep(el, '[data-automation-id^="formField-"]');
    if (ff) {
      const l = [...ff.querySelectorAll("label, legend")].find((x) => clean(x.innerText) && !GENERIC.test(clean(x.innerText).replace(/\*|required/gi, "").trim()));
      if (l) return clean(l.innerText).slice(0, 200);
    }
    const raw = labelForRaw(el);
    if (!raw || GENERIC.test(raw.replace(/\*|required/gi, "").trim()) || /^select one/i.test(raw)) {
      const q = questionText(el);
      if (q) return q.slice(0, 200);
    }
    return raw;
  }

  function labelForRaw(el) {
    const parts = [];
    const lb = el.getAttribute("aria-labelledby");
    const root = el.getRootNode && el.getRootNode().getElementById ? el.getRootNode() : document;
    if (lb) lb.split(/\s+/).forEach((i) => { const n = root.getElementById(i) || document.getElementById(i); if (n) parts.push(n.innerText); });
    if (el.id) { const l = root.querySelector(`label[for="${CSS.escape(el.id)}"]`) || document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) parts.push(l.innerText); }
    if (!parts.length) { const l = closestDeep(el, "label"); if (l) parts.push(l.innerText); }
    if (!parts.length && root !== document && root.host) { const h = root.host; const t = h.getAttribute("label") || h.getAttribute("aria-label") || h.getAttribute("placeholder"); if (t) parts.push(t); }
    if (!parts.length && el.getAttribute("aria-label")) parts.push(el.getAttribute("aria-label"));
    if (!parts.length) { const fs = el.closest("fieldset"); const lg = fs && fs.querySelector("legend"); if (lg) parts.push(lg.innerText); }
    if (!parts.length) {
      let p = el.parentElement || (el.getRootNode() && el.getRootNode().host);
      const box = el.closest('[class*="control" i]') || el.closest('[class*="select" i]');
      for (let i = 0; i < 6 && p && !parts.length; i++, p = p.parentElement || (p.getRootNode() && p.getRootNode().host)) {
        if (box && box !== el && box.contains(p)) continue; // inside the dropdown itself: its text is the picked value, not the question
        // A label-like node next to the control beats the raw text (which would include the picked value, e.g. "Yes").
        const lab = [...p.querySelectorAll('label, legend, [class*="label" i], [id$="-label"], [id$="_label"]')].find((x) => !x.contains(el) && clean(x.innerText) && !GENERIC.test(clean(x.innerText).replace(/\*|required/gi, "").trim()));
        if (lab) { parts.push(lab.innerText); break; }
        const own = clean(box && p.contains(box) ? box.innerText : "");
        let t = clean(p.innerText);
        if (own && t.startsWith(own)) t = clean(t.slice(own.length));
        if (own && t.endsWith(own)) t = clean(t.slice(0, -own.length));
        if (t && t.length < 300 && t !== own && !GENERIC.test(t.replace(/\*|required/gi, "").trim())) parts.push(t); // skip "Select..." / the picked value, keep climbing to the question
      }
    }
    if (!parts.length && el.placeholder) parts.push(el.placeholder);
    if (!parts.length && el.name) parts.push(el.name);
    return clean(parts.join(" ")).slice(0, 200);
  }

  // Next vs Submit, like a person reads it: visible text, then accessible name, then automation ids / classes, then the step counter.
  const NEXT_WORDS = /^(next|continue|proceed|save (and|&) (continue|next)|save & next|next step|go to next|review( (and|&) submit| application| my application)?|continue to (next|review|step)|start|begin|›|→|»|>)\b|\bnext\b|(›|→|»)\s*$/i;
  const SUBMIT_WORDS = /\b(submit|send (my )?application|finish( application)?|complete (my )?application|confirm (and|&) submit|apply now|submit application)\b/i;
  function buttonKind(b) {
    const text = clean(b.innerText || b.value || "");
    const name = clean([b.getAttribute("aria-label"), b.title, b.getAttribute("data-automation-id"), b.getAttribute("data-testid"), b.id, typeof b.className === "string" ? b.className : ""].filter(Boolean).join(" "));
    if (text && NEXT_WORDS.test(text) && !SUBMIT_WORDS.test(text)) return "next";
    if (text && SUBMIT_WORDS.test(text)) return "submit";
    if (!text && /next|continue|forward|pagefooternext|bottom-navigation-next/i.test(name)) return "next";
    if (!text && /submit|finish/i.test(name)) return "submit";
    if (/back|previous|prev\b|cancel|close|withdraw/i.test(text + " " + name)) return "back";
    return "other";
  }
  // "Step 2 of 5", "2/5", progress bars: tells whether more pages are left.
  function progress() {
    const t = clean(document.body ? document.body.innerText : "").slice(0, 6000);
    let m = t.match(/step\s*(\d+)\s*(?:of|\/)\s*(\d+)/i) || t.match(/page\s*(\d+)\s*(?:of|\/)\s*(\d+)/i) || t.match(/current step (\d+) of (\d+)/i);
    if (m) return { cur: +m[1], total: +m[2] };
    const pb = deepAll('[role="progressbar"][aria-valuenow][aria-valuemax]').find(visible);
    if (pb) { const cur = +pb.getAttribute("aria-valuenow"), total = +pb.getAttribute("aria-valuemax"); if (total > 1 && total <= 20) return { cur, total }; }
    return null;
  }

  const isRequired = (el, label) => el.required || el.getAttribute("aria-required") === "true" || /\*/.test(label);

  function groupLabel(el) {
    const fs = el.closest("fieldset");
    const lg = fs && fs.querySelector("legend");
    if (lg) return clean(lg.innerText).slice(0, 200);
    const grp = el.closest('[role="radiogroup"], [role="group"]');
    if (grp) {
      const lb = grp.getAttribute("aria-labelledby");
      const n = lb && document.getElementById(lb);
      if (n) return clean(n.innerText).slice(0, 200);
      if (grp.getAttribute("aria-label")) return grp.getAttribute("aria-label");
    }
    let p = el.parentElement;
    for (let i = 0; i < 5 && p; i++, p = p.parentElement) {
      const t = clean(p.innerText);
      if (t.length > 20 && t.length < 400) return t.slice(0, 200);
    }
    return labelFor(el);
  }

  function readForm() {
    const fields = [];
    const groups = {};
    // Workday date: Month / Day / Year segments under one label -> one "date" field.
    const dateBoxes = new Set();
    for (const g of document.querySelectorAll('[data-automation-id="dateInputWrapper"], [data-automation-id*="dateSection"]')) {
      const wrap = g.closest('[data-automation-id="dateInputWrapper"]') || g.parentElement;
      if (!wrap || dateBoxes.has(wrap) || !visible(wrap)) continue;
      dateBoxes.add(wrap);
      const first = wrap.querySelector("input");
      if (!first) continue;
      const label = labelFor(first).replace(/\b(month|day|year|mm|dd|yyyy)\b/gi, "").trim() || groupLabel(first);
      const segs = [...wrap.querySelectorAll("input")].map((i) => i.value).filter(Boolean);
      fields.push({ id: jpId(wrap), kind: "date", label, required: isRequired(first, label), value: segs.join("/") });
    }
    // Workday / custom dropdowns rendered as buttons.
    for (const b of deepAll('button[aria-haspopup="listbox"], button[aria-haspopup="true"], [role="button"][aria-haspopup], [data-automation-id="selectWidget"], [data-automation-id="multiselectInputContainer"]')) {
      if (!visible(b) || b.closest("#jp-auto-apply,#jp-working,nav,header")) continue;
      if (b.closest('[data-automation-id="multiselectInputContainer"]') && b.getAttribute("data-automation-id") !== "multiselectInputContainer") continue;
      const label = labelFor(b);
      if (!label || label.length > 160 || /menu|account|settings|language|profile|navigation/i.test(label)) continue;
      const val = clean(b.innerText).replace(/^select one$/i, "");
      fields.push({ id: jpId(b), kind: "combobox", label, required: isRequired(b, label), value: val, multi: b.getAttribute("data-automation-id") === "multiselectInputContainer" });
    }
    for (const el of deepAll('input, textarea, select, [role="combobox"]')) {
      if ([...dateBoxes].some((w) => w.contains(el))) continue;
      if (el.closest('[data-automation-id="multiselectInputContainer"]')) continue;
      const type = (el.getAttribute("type") || el.tagName).toLowerCase();
      if (["hidden", "submit", "button", "reset", "image", "search"].includes(type)) continue;
      if (type !== "file" && !visible(el)) continue;
      const cb = el.closest('[role="combobox"]');
      if (cb && cb !== el) continue;
      const id = jpId(el);
      const multiBox = type === "checkbox" && el.name && document.querySelectorAll(`input[type=checkbox][name="${CSS.escape(el.name)}"]`).length > 1;
      if (type === "radio" || multiBox) {
        const key = type + ":" + (el.name || id);
        if (!groups[key]) {
          const gl = groupLabel(el);
          groups[key] = { id, kind: type === "radio" ? "radio" : "checkboxes", label: gl, required: isRequired(el, gl), options: [] };
          fields.push(groups[key]);
        }
        groups[key].options.push({ id, text: labelFor(el).slice(0, 80), checked: el.checked });
        continue;
      }
      const label = labelFor(el);
      const f = {
        id, label, required: isRequired(el, label),
        input: el.tagName === "INPUT", auto: !!el.getAttribute("aria-autocomplete") || el.getAttribute("autocomplete") === "off",
        kind: el.getAttribute("role") === "combobox" ? "combobox" : el.tagName === "SELECT" ? "select" : ["date", "month"].includes(type) ? "date" : type === "checkbox" ? "checkbox" : type === "file" ? "file" : el.tagName === "TEXTAREA" ? "textarea" : "text",
      };
      if (f.kind === "select") f.options = [...el.options].map((o) => clean(o.text)).filter(Boolean).slice(0, 400);
      if (f.kind === "checkbox") f.checked = el.checked;
      else if (f.kind === "file") {
        // Upload slot: its heading (Resume/CV, Cover Letter) + id/name hints, and a file the site already attached (chip + remove X).
        let box = el.parentElement;
        for (let k = 0; k < 6 && box && !/\S/.test(clean(box.innerText || "").replace(/attach|dropbox|google drive|enter manually|upload|or drag.*|\(.*\)/gi, "")); k++) box = box.parentElement;
        const head = box && clean((box.querySelector('[id*="label"], .label, label, legend, h3, h4') || {}).innerText || "");
        f.label = clean([GENERIC.test(label) || /^(attach|upload|choose file|browse)/i.test(label) ? "" : label, head, el.id, el.name].filter(Boolean).join(" ")).slice(0, 200);
        f.value = el.files && el.files.length ? el.files[0].name : "";
        const chip = box && [...box.querySelectorAll("*")].find((n) => !n.children.length && /\.(pdf|docx?|rtf|txt)\b/i.test(n.textContent || ""));
        if (!f.value && chip) f.value = clean(chip.textContent);
        const rm = box && [...box.querySelectorAll('button, [role="button"], a')].find((b) => /remove|delete|clear/i.test((b.getAttribute("aria-label") || "") + " " + (b.title || "")) || /^(×|✕|x|remove|delete)$/i.test(clean(b.innerText || "")));
        if (f.value && rm) f.removeId = jpId(rm);
      }
      else if (f.kind === "combobox") {
        const box = el.closest('[class*="control"]');
        f.value = clean(el.value || (box ? box.innerText : "")).slice(0, 100);
        // Greenhouse react-select multi ("mark all that apply"): chips, menu stays open after a pick.
        f.multi = el.getAttribute("aria-multiselectable") === "true" || /mark all|select all that apply|check all/i.test(f.label) || !!(box && box.querySelector('[class*="multi-value"], [class*="multiValue"], .chip'));
      }
      else f.value = (el.value || "").slice(0, 200);
      fields.push(f);
    }
    const buttons = deepAll('button, input[type=submit], a[role="button"], [role="button"], a')
      .filter((b) => visible(b) && clean(b.innerText || b.value).length && clean(b.innerText || b.value).length < 40)
      .filter((b) => b.tagName !== "A" || /apply|interested|next|continue|save|add|upload|autofill|automatic|manually|last application|back|review|start/i.test(b.innerText))
      .map((b) => { const k = buttonKind(b); return { id: jpId(b), text: clean(b.innerText || b.value), kind: k, blocked: k === "submit" || BLOCK_CLICK.test(b.innerText || b.value || ""), dlg: !!closestDeep(b, '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open], [data-automation-id*="modal" i]'), auto: b.getAttribute("data-automation-id") || "" }; })
      .filter((b, k, all) => b.kind === "next" || b.kind === "submit" || all.slice(0, k).filter((x) => x.kind !== "next" && x.kind !== "submit").length < 40);
    // Custom radio buttons and checkboxes (SmartRecruiters spl-radio, Angular Material, Salesforce): role based, no <input>.
    const rgroups = new Map();
    for (const el of deepAll('[role="radio"], [role="checkbox"]')) {
      if (el.tagName === "INPUT" || !visible(el) || el.querySelector('input[type="radio"], input[type="checkbox"]') || el.closest("#jp-auto-apply,#jp-working")) continue;
      const isRadio = el.getAttribute("role") === "radio";
      const grp = closestDeep(el, '[role="radiogroup"], [role="group"], fieldset') || el.parentElement;
      const text = clean(el.getAttribute("aria-label") || el.innerText || (el.getAttribute("aria-labelledby") && (document.getElementById(el.getAttribute("aria-labelledby")) || {}).innerText) || "");
      const checked = el.getAttribute("aria-checked") === "true";
      if (!isRadio && grp && grp.querySelectorAll('[role="checkbox"]').length < 2) { const lb = text || labelFor(el); fields.push({ id: jpId(el), kind: "checkbox", label: lb, required: isRequired(el, lb), checked }); continue; }
      if (!rgroups.has(grp)) {
        const gl = (grp && grp.getAttribute("aria-labelledby") && (document.getElementById(grp.getAttribute("aria-labelledby")) || {}).innerText) || (grp && grp.getAttribute("aria-label")) || groupLabel(el);
        const g = { id: jpId(el), kind: isRadio ? "radio" : "checkboxes", label: clean(gl).slice(0, 200), required: isRequired(grp || el, gl) || (grp && grp.getAttribute("aria-required") === "true"), options: [] };
        rgroups.set(grp, g);
        fields.push(g);
      }
      rgroups.get(grp).options.push({ id: jpId(el), text: text.slice(0, 80), checked });
    }
    // Icon only Next arrows (Workday, iCIMS): text-less buttons whose name / automation id says next.
    for (const b of deepAll('button, [role="button"]')) {
      if (!visible(b) || clean(b.innerText || b.value)) continue;
      const k = buttonKind(b);
      if (k === "next") buttons.push({ id: jpId(b), text: clean(b.getAttribute("aria-label") || b.title || "Next"), kind: k, blocked: false });
    }
    // Keep fields in page order (date groups and dropdown buttons are collected first above).
    fields.sort((a, b) => { const x = byId(a.id) && hostOf(byId(a.id)), y = byId(b.id) && hostOf(byId(b.id)); return x && y && x !== y ? (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1) : 0; });
    // CAPTCHA only when a real challenge is visible (invisible reCAPTCHA badge / v3 does not count).
    const captcha = window === window.top && [...document.querySelectorAll("iframe")].some((f) => {
      const src = f.src || "";
      if (!/hcaptcha|recaptcha|challenges\.cloudflare|turnstile|arkoselabs|funcaptcha/.test(src)) return false;
      if (/size=invisible/.test(src) || f.closest(".grecaptcha-badge")) return false;
      const r = f.getBoundingClientRect(), cs = getComputedStyle(f);
      let hidden = cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0;
      for (let p = f.parentElement; p && !hidden; p = p.parentElement) { const c = getComputedStyle(p); hidden = c.visibility === "hidden" || c.display === "none" || +c.opacity === 0; }
      return !hidden && r.width > 60 && r.height > 50 && r.bottom > 0 && r.top < innerHeight * 3;
    });
    const invalid = [...document.querySelectorAll('[aria-invalid="true"]')].filter(visible).map((e) => jpId(e));
    const errors = [...document.querySelectorAll('[role="alert"], .error, [class*="error"], [aria-invalid="true"]')]
      .filter(visible).map((e) => clean(e.innerText || labelFor(e))).filter(Boolean).slice(0, 10);
    return { url: location.href, title: document.title, fields, buttons, errors, invalid, captcha, progress: progress() };
  }

  function setNative(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
  }

  function realClick(el) {
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    }
  }

  function pickMatch(options, want) {
    const w = norm(want);
    const wb = new RegExp("(^|[^a-z0-9])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z0-9]|$)");
    // Whole words only: "India" must never match "British Indian Ocean Territory".
    for (const test of [(t) => t === w, (t) => t.startsWith(w + " ") || t.startsWith(w + " (") || t.startsWith(w + ","), (t) => wb.test(t)]) {
      const hits = options.filter((o) => test(norm(o.text)));
      if (hits.length === 1) return { match: hits[0] };
    }
    const inc = options.filter((o) => norm(o.text).includes(w));
    return { ambiguous: true, options: (inc.length ? inc : options).slice(0, 25).map((o) => o.text) };
  }

  // Type like a human so autocomplete widgets (Lever, Workday, Greenhouse) react.
  async function typeInto(input, text) {
    input.focus();
    setNative(input, "");
    let v = "";
    for (const ch of text) {
      v += ch;
      input.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true }));
      setNative(input, v);
      input.dispatchEvent(new KeyboardEvent("keyup", { key: ch, bubbles: true }));
      await sleep(40);
    }
  }

  // Any visible, leaf like element that looks like a dropdown option.
  function optionNodes(scope, hint) {
    const SEL = '[data-automation-id="promptOption"], [data-automation-id="promptLeafNode"], [role="option"], [role="menuitem"], [role="listbox"] li, ul li, [class*="option"], [class*="result"], [class*="suggestion"], [class*="dropdown"] div, [class*="menu"] div, [class*="item"]';
    const h = norm(hint || "").split(/[ ,]/)[0];
    let nodes = (scope === document ? deepAll(SEL) : [...scope.querySelectorAll(SEL)]).filter((n) => visible(n) && !n.closest('#jp-working,#jp-auto-apply,nav,header,footer,[role="navigation"],[role="banner"],[role="contentinfo"]'));
    nodes = nodes.filter((n) => { const t = clean(n.innerText); return t && t.length < 140 && !n.querySelector("input,textarea,select"); });
    nodes = nodes.filter((n) => !nodes.some((m) => m !== n && n.contains(m) && clean(m.innerText) === clean(n.innerText)));
    const role = nodes.filter((n) => n.matches('[role="option"],[role="menuitem"]'));
    if (role.length) nodes = role;
    if (h) { const hit = nodes.filter((n) => norm(n.innerText).includes(h)); if (hit.length) nodes = hit; }
    return nodes.slice(0, 400).map((n) => ({ text: clean(n.innerText), node: n }));
  }

  // n sits in a different form field than el (Workday formField-*, multiselect containers).
  function otherField(n, el) {
    const box = closestDeep(n, '[data-automation-id^="formField-"], [data-automation-id="multiselectInputContainer"]');
    return !!box && !box.contains(el) && !el.contains(box);
  }

  async function choose({ id, option, search }) {
    const el = byId(id);
    if (!el) return { error: "Field not found. Snapshot is stale; use the new ids." };
    if (el.tagName === "SELECT") {
      const r = pickMatch([...el.options].map((o) => ({ text: clean(o.text), node: o })), option);
      if (!r.match) return r;
      el.value = r.match.node.value;
      el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      return { ok: true, selected: r.match.text };
    }
    const q = search === "" ? "" : search || option; // search "" = open the list without typing
    const before = new Set(optionNodes(document, "").map((o) => o.text));
    const fieldText = () => clean(el.innerText || el.value || "");
    const startText = fieldText();
    // Another field's search box still focused (Workday phone code): blur it, or our typing lands there (a state name in Country Phone Code).
    if (document.activeElement && document.activeElement !== document.body && !el.contains(document.activeElement)) document.activeElement.blur();
    el.scrollIntoView({ block: "center" });
    realClick(el);
    el.focus();
    await sleep(300);
    // Searchable lists open their own search box (select2, Lever university): type there, but only if it is not another field's box.
    const act0 = document.activeElement;
    const act = act0 && (el.contains(act0) || !otherField(act0, el)) ? act0 : null;
    const input = act && act !== el && act.tagName === "INPUT" ? act : el.tagName === "INPUT" ? el : el.querySelector("input") || act;
    if (q && input && input.tagName === "INPUT") await typeInto(input, q);
    let opts = [];
    for (let t = 0; t < 8 && !opts.length; t++) {
      await sleep(350);
      const ctrl = el.getAttribute("aria-controls") || (input && input.getAttribute && input.getAttribute("aria-controls"));
      const scope = (ctrl && document.getElementById(ctrl)) || document;
      opts = optionNodes(scope, q);
      const fresh = opts.filter((o) => !before.has(o.text)); // only options that appeared for THIS field
      if (fresh.length) opts = fresh;
    }
    if (!opts.length && input && q) {
      // Keyboard fallback: first suggestion.
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", keyCode: 40, bubbles: true }));
      await sleep(200);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
      await sleep(400);
      return { ok: true, note: "no option list found; pressed ArrowDown+Enter. Check the value in the next snapshot.", value_now: input.value };
    }
    const r = pickMatch(opts, option);
    if (!r.match) { document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return r; }
    r.match.node.scrollIntoView({ block: "nearest" });
    realClick(r.match.node);
    await sleep(500);
    // Nested lists (Workday "Job Board" -> "LinkedIn"): only if the field is still empty and new options opened.
    const after = optionNodes(document, "").map((o) => o.text).filter((t) => !before.has(t));
    if (fieldText() === startText && after.length && !after.includes(r.match.text)) return { more: true, selected: r.match.text, options: after.slice(0, 25) };
    return { ok: true, selected: r.match.text };
  }

  async function pickOpen({ option }) {
    const opts = optionNodes(document, "");
    if (!opts.length) return { error: "no open list" };
    const r = pickMatch(opts, option);
    if (!r.match) return r;
    realClick(r.match.node);
    await sleep(500);
    const after = optionNodes(document, "").map((o) => o.text);
    if (after.length && !after.includes(r.match.text)) return { more: true, selected: r.match.text, options: after.slice(0, 25) };
    return { ok: true, selected: r.match.text };
  }

  // Open a dropdown, read its options, close it again (used to ask the human a precise question).
  async function listOptions({ id }) {
    const el = byId(id);
    if (!el) return { error: "Field not found." };
    if (el.tagName === "SELECT") return { ok: true, options: [...el.options].map((o) => clean(o.text)).filter(Boolean) };
    el.scrollIntoView({ block: "center" });
    realClick(el);
    await sleep(700);
    const opts = optionNodes(document, "").map((o) => o.text);
    (document.activeElement || el).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
    realClick(document.body);
    await sleep(200);
    return { ok: true, options: opts.slice(0, 30) };
  }

  // Learn by watching: record what the human types/picks by hand while the agent waits.
  const watched = [];
  let watching = false;
  let quietUntil = 0; // agent's own actions are not "human" edits
  // What you fill by hand survives page changes on the same site (multi step forms), until the agent reads it.
  try { watched.push(...JSON.parse(sessionStorage.getItem("__jpWatched") || "[]")); } catch {}
  function keep(row) {
    const i = watched.findIndex((w) => w.label === row.label);
    if (i >= 0) watched[i] = row; else watched.push(row);
    try { sessionStorage.setItem("__jpWatched", JSON.stringify(watched.slice(-80))); } catch {}
  }
  function startWatch() {
    if (watching) return;
    watching = true;
    const recordEl = (el) => {
      if (Date.now() < quietUntil) return;
      if (!el || !el.closest || el.closest("#jp-working,#jp-auto-apply")) return;
      const t = (el.type || "").toLowerCase();
      if (t === "password" || t === "file" || SECRET_LABEL.test(labelFor(el))) return;
      let label, value;
      if (t === "radio" || t === "checkbox") { if (!el.checked) return; label = groupLabel(el); value = labelFor(el); }
      else if (el.tagName === "SELECT") { label = labelFor(el); value = clean(el.options[el.selectedIndex] && el.options[el.selectedIndex].text); }
      else { label = labelFor(el); value = el.value; }
      if (!label || !value || BLOCK_CHECK.test(label) || GENERIC.test(label.replace(/\*|required/gi, "").trim()) || /^(select one|items? selected|year|month|day)$/i.test(label.trim()) || /^[a-f0-9]{16,}$/i.test(String(value))) return;
      const row = { label: label.slice(0, 200), value: String(value).slice(0, 500) };
      keep(row);
    };
    // Shadow DOM fields: the real input is the first element of the event path, not the host.
    document.addEventListener("change", (e) => recordEl((e.composedPath && e.composedPath()[0]) || e.target), true);
    // Custom radio / checkbox elements (role based): record the option you clicked under its question.
    document.addEventListener("click", (e) => {
      if (Date.now() < quietUntil) return;
      const el = (e.composedPath ? e.composedPath() : [e.target]).find((n) => n.getAttribute && /^(radio|checkbox)$/.test(n.getAttribute("role") || "") && n.tagName !== "INPUT");
      if (!el) return;
      setTimeout(() => {
        if (el.getAttribute("aria-checked") !== "true") return;
        const grp = closestDeep(el, '[role="radiogroup"], [role="group"], fieldset');
        const gl = (grp && grp.getAttribute("aria-labelledby") && ((grp.getRootNode().getElementById && grp.getRootNode().getElementById(grp.getAttribute("aria-labelledby"))) || document.getElementById(grp.getAttribute("aria-labelledby")) || {}).innerText) || (grp && grp.getAttribute("aria-label")) || groupLabel(el);
        const value = clean(el.getAttribute("aria-label") || el.innerText);
        if (gl && value && !BLOCK_CHECK.test(gl)) keep({ label: clean(gl).slice(0, 200), value: value.slice(0, 200) });
      }, 80);
    }, true);
    // Custom dropdown options (Workday, react-select): remember the picked option against the field label.
    document.addEventListener("click", (e) => {
      const opt = e.target.closest && e.target.closest('[role="option"], [data-automation-id="promptOption"], [data-automation-id="promptLeafNode"]');
      if (!opt || Date.now() < quietUntil) return;
      const owner = document.querySelector('[aria-expanded="true"][aria-haspopup="listbox"], [aria-expanded="true"][role="combobox"]') || document.activeElement;
      const label = owner ? labelFor(owner) : "";
      if (label) keep({ label: label.slice(0, 200), value: clean(opt.innerText).slice(0, 200) });
    }, true);
  }

  async function handle({ name, args = {} }) {
    switch (name) {
      case "ping": return { ok: true };
      case "read_form": return readForm();
      case "page_text": return { url: location.href, title: document.title, text: clean(document.body ? document.body.innerText : "").slice(0, args.max || 8000) };
      case "fill": {
        const el = byId(args.id);
        if (!el) return { error: "Field not found. Use ids from the newest snapshot." };
        if (el.type === "password" || SECRET_LABEL.test(labelFor(el))) return { error: "BLOCKED: secrets are never typed by the agent. Use pause." };
        el.scrollIntoView({ block: "center" });
        el.focus();
        setNative(el, "");
        setNative(el, String(args.value ?? ""));
        el.dispatchEvent(new Event("blur", { bubbles: true, composed: true }));
        return { ok: true, value_now: el.value };
      }
      case "choose": return choose(args);
      case "pick_open": return pickOpen(args);
      // For real (trusted) mouse input from the extension: element / option positions in viewport pixels.
      case "rect": {
        const el = byId(args.id);
        if (!el) return { error: "Field not found." };
        el.scrollIntoView({ block: "center" });
        await sleep(250);
        let r = el.getBoundingClientRect();
        // Hidden / tiny input (Workday multiselect) or asked for the box: use the visible field container, not a stray point.
        if (args.container || r.width < 4 || r.height < 4) {
          let n = el.parentElement;
          while (n && n !== document.body) { const q = n.getBoundingClientRect(); if (q.width >= 40 && q.height >= 16) { r = q; break; } n = n.parentElement; }
        }
        const ctl0 = el.tagName === "INPUT" && el.closest('[class*="control"]');
        const ctl = ctl0 && (ctl0.querySelector('[class*="value-container"], [class*="ValueContainer"]') || ctl0);
        return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2, value: clean(el.innerText || el.value || (ctl ? ctl.innerText : "")) };
      }
      case "blur": { // close stray popups: unfocus whatever has focus
        const a = document.activeElement;
        if (a && a !== document.body) { a.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true })); a.blur(); }
        await sleep(200);
        return { ok: true };
      }
      case "open_options": {
        await sleep(args.wait || 0);
        return { ok: true, options: optionNodes(document, "").map((o) => { const r = o.node.getBoundingClientRect(); return { text: o.text, x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 }; }) };
      }
      case "list_options": return listOptions(args);
      case "check": {
        const el = byId(args.id);
        if (!el) return { error: "Field not found." };
        if (BLOCK_CHECK.test(labelFor(el))) return { error: "BLOCKED: T&C/consent boxes are human only. Call ready." };
        const want = args.checked !== false;
        const aria = el.tagName !== "INPUT" && /radio|checkbox/.test(el.getAttribute("role") || "");
        const state = () => (aria ? el.getAttribute("aria-checked") === "true" : el.checked);
        if (state() !== want) {
          el.scrollIntoView({ block: "center" });
          const r = el.getBoundingClientRect();
          const lab = el.tagName === "INPUT" && (r.width < 4 || r.height < 4 || getComputedStyle(el).opacity === "0") && (el.labels && el.labels[0] || closestDeep(el, "label"));
          (lab || el).click(); // hidden styled input: click its visible label
          await sleep(250);
          if (state() !== want) el.click();
        }
        return { ok: true, checked: state() };
      }
      case "click": {
        const el = byId(args.id);
        if (!el) return { error: "Element not found." };
        const t = clean(el.innerText || el.value || el.getAttribute("aria-label") || "");
        const nextLike = /^(next|continue|save (and|&) continue|save & next|proceed|review( application)?|add|add another|upload|autofill.*|automatic.*|use my last application|apply manually|apply( now)?|apply for this job|enter manually|start)$/i.test(t) || buttonKind(el) === "next";
        const hidesSubmit = el.querySelector && el.querySelector('button[type="submit"], input[type="submit"]');
        if (BLOCK_CLICK.test(t) || (el.type === "submit" && !nextLike) || hidesSubmit || (!t && el.closest("form") && el.type === "submit" && !nextLike))
          return { error: "BLOCKED: final submit is human only. Call ready." };
        if (BLOCK_CHECK.test(t) && /checkbox/.test(el.getAttribute("role") || el.type || "")) return { error: "BLOCKED: consent is human only." };
        el.scrollIntoView({ block: "center" });
        el.click();
        await sleep(500);
        return { ok: true };
      }
      case "set_date": {
        // args.value: "MM/YYYY" or "MM/DD/YYYY" or "YYYY-MM-DD"
        const el = byId(args.id);
        if (!el) return { error: "Field not found." };
        let m, d, y;
        const v = String(args.value);
        if (/^\d{4}-\d{2}(-\d{2})?$/.test(v)) [y, m, d] = v.split("-");
        else { const p = v.split("/"); if (p.length === 3) [m, d, y] = p; else [m, y] = p; }
        if (el.tagName === "INPUT" && ["date", "month"].includes(el.type)) {
          setNative(el, el.type === "month" ? `${y}-${m.padStart(2, "0")}` : `${y}-${m.padStart(2, "0")}-${(d || "01").padStart(2, "0")}`);
          return { ok: true, value_now: el.value };
        }
        const seg = (k) => el.querySelector(`[data-automation-id*="dateSection${k}"] input, input[data-automation-id*="dateSection${k}"], input[aria-label*="${k}" i]`);
        const parts = [["Month", m], ["Day", d], ["Year", y]].filter(([, x]) => x);
        let done = 0;
        for (const [k, x] of parts) { const i = seg(k); if (i) { realClick(i); await typeInto(i, String(x)); done++; } }
        if (!done) { const ins = [...el.querySelectorAll("input")]; for (let k = 0; k < ins.length && k < parts.length; k++) { realClick(ins[k]); await typeInto(ins[k], String(parts[k][1])); done++; } }
        return done ? { ok: true, value_now: [...el.querySelectorAll("input")].map((i) => i.value).join("/") } : { error: "date segments not found" };
      }
      case "watch_start": startWatch(); return { ok: true };
      case "watch_get": { const r = watched.splice(0); try { sessionStorage.removeItem("__jpWatched"); } catch {} return { ok: true, changes: r }; }
      case "press_key": {
        const t = document.activeElement || document.body;
        const kc = { Enter: 13, Tab: 9, Escape: 27, ArrowDown: 40, ArrowUp: 38 }[args.key] || 0;
        for (const ty of ["keydown", "keyup"]) t.dispatchEvent(new KeyboardEvent(ty, { key: args.key, code: args.key, keyCode: kc, bubbles: true }));
        await sleep(300);
        return { ok: true };
      }
      case "scroll": window.scrollBy(0, args.direction === "up" ? -700 : 700); await sleep(400); return { ok: true };
      case "resume_status": { // eyes on the DOM: is a resume visibly attached, and what upload controls are on screen
        const RES = /choose (a )?file|upload (a )?file|drop (it|your file|file|your resume|resume) here|drag (and|&) drop|browse files?|select (a )?file|attach (a )?file|upload (a |your )?(resume|cv)|attach (a |your )?(resume|cv)|add (a |your )?(resume|cv)|(resume|cv)\s*(\/\s*cv)?\s*(upload|attach)|^resume$|^resume\s*\/\s*cv$|^cv$|select (resume|cv)|choose (resume|cv)/i;
        const DEV = /upload from (device|computer)|from (my )?(device|computer)|^browse|choose file|select file|^local|my computer|upload file|^attach$/i;
        const clickable = deepAll('button, a, [role="button"], [role="menuitem"], [tabindex], label, div[onclick], span[onclick]').filter(visible);
        const t = (el) => clean(el.innerText || el.getAttribute("aria-label") || el.title || "");
        const triggers = clickable.filter((el) => RES.test(t(el)) && t(el).length < 60 && !/cover|letter/i.test(t(el)));
        const device = clickable.filter((el) => DEV.test(t(el)) && t(el).length < 40);
        const files = deepAll("input[type=file]").map((el) => ({ id: jpId(el), name: el.files && el.files[0] ? el.files[0].name : "", label: labelFor(el) }));
        const body = clean(document.body.innerText || "");
        const shadowText = deepAll("*").filter((e) => e.shadowRoot).map((e) => clean(e.shadowRoot.textContent || "")).join(" ").slice(0, 20000);
        const attached = files.map((f) => f.name).filter(Boolean).concat(((body + " " + shadowText).match(/[\w\- ().]{3,80}\.(pdf|docx?)\b/gi) || []).map((x) => x.trim()));
        const box = (el) => { const r = el.getBoundingClientRect(); return { id: jpId(el), text: t(el).slice(0, 60), x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
        // Prefer the most specific (innermost) trigger.
        const inner = triggers.filter((a) => !triggers.some((b) => b !== a && a.contains(b)));
        inner.forEach((el) => el.scrollIntoView({ block: "center" }));
        await sleep(200);
        return { ok: true, mentions: /\bresume\b|\bcv\b|choose a file|upload a file|drop it here/i.test(body) || clickable.some((el) => RES.test(t(el))), triggers: inner.slice(0, 4).map(box), device: device.slice(0, 3).map(box), files, attached: attached.slice(0, 10) };
      }
      case "mark_upload": { // tag the <input type=file> the chooser was opened for (set by the debugger)
        const el = document.querySelector("[data-jp-chooser]");
        return el ? { ok: true, id: jpId(el) } : { error: "no chooser input" };
      }
      case "cookie_decline": { // cookie / consent banner: pick the least data option (never "accept all")
        const NO = /^(reject all|reject|decline( all)?|deny( all)?|refuse( all)?|only (strictly )?necessary|necessary (cookies )?only|use necessary cookies only|reject (all )?(optional|non-essential)( cookies)?|continue without accepting|disagree)$/i;
        const btn = deepAll('button, [role="button"], a').find((b) => visible(b) && NO.test(clean(b.innerText || b.getAttribute("aria-label") || "")) && closestDeep(b, '[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="onetrust" i], [class*="onetrust" i], [id*="gdpr" i], [class*="gdpr" i], [aria-label*="cookie" i], [aria-label*="privacy" i], #truste-consent-track, #usercentrics-root, [id^="sp_message"]'));
        if (!btn) return { ok: true, none: true };
        btn.click();
        await sleep(400);
        return { ok: true, declined: clean(btn.innerText) };
      }
      case "clear_file": { // remove a file the site attached (e.g. resume from site autofill)
        const b = byId(args.id);
        if (!b) return { error: "Remove button not found." };
        b.scrollIntoView({ block: "center" });
        b.click();
        await sleep(800);
        return { ok: true, removed: true };
      }
      // ---- uploads. The panel tries, in order: CDP DOM.setFileInputFiles (real file, trusted events, same as a person
      // picking it), then DataTransfer on the input, then a drop on the dropzone. Each attempt is checked with upload_check.
      case "upload_prep": { // resolve the exact <input type=file> for this field and tag it; never guess another input
        const fileIn = (el) => {
          if (!el) return null;
          if (el.tagName === "INPUT" && el.type === "file") return el;
          const inside = el.querySelector && (el.querySelector("input[type=file]") || (el.shadowRoot && el.shadowRoot.querySelector("input[type=file]")));
          if (inside) return inside;
          const box = el.closest && el.closest("label, [class*=drop i], [class*=upload i], [data-automation-id*=file i], .field, .form-group, fieldset");
          const near = box && box.querySelectorAll("input[type=file]");
          return near && near.length === 1 ? near[0] : null;
        };
        const el = fileIn(byId(args.id));
        if (!el) return { error: "No file input for this field." };
        const token = "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        el.setAttribute("data-jp-up", token);
        return { ok: true, token, accept: el.accept || "", multiple: !!el.multiple };
      }
      case "upload_check": {
        const q = `[data-jp-up="${CSS.escape(String(args.token || ""))}"]`;
        const el = document.querySelector(q) || deepAll(q)[0];
        const box = el && closestDeep(el, "fieldset, .field, .form-group, [data-automation-id*=formField], [class*=upload i], [class*=drop i], section, form");
        const text = clean(((box && box.innerText) || "") + " " + (document.body.innerText || "").slice(0, 40000));
        const attached = (text.match(/[\w\- ().]{3,80}\.(pdf|docx?|rtf|odt|txt)\b/gi) || []).map((x) => x.trim()).slice(0, 20);
        return { ok: true, inputName: el && el.files && el.files[0] ? el.files[0].name : "", attached, gone: !el };
      }
      case "upload": {
        const q = args.token ? `[data-jp-up="${CSS.escape(String(args.token))}"]` : "";
        const el = (q && (document.querySelector(q) || deepAll(q)[0])) || byId(args.id); // no "first file input" fallback: wrong slot
        if (!el || el.type !== "file") return { error: "No file input found." };
        const bytes = Uint8Array.from(atob(args.base64), (c) => c.charCodeAt(0));
        const file = new File([bytes], args.name, { type: args.mime || "application/pdf", lastModified: Date.now() });
        const dt = new DataTransfer();
        dt.items.add(file);
        if (args.mode === "drop") { // React dropzones listen for drop on a wrapper, not change on the input
          const zone = closestDeep(el, '[class*=drop i], [class*=upload i], [data-automation-id*=drop i], [data-automation-id*=file i], label') || el.parentElement;
          const r = zone.getBoundingClientRect();
          const at = { bubbles: true, cancelable: true, composed: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
          for (const ty of ["dragenter", "dragover", "drop"]) zone.dispatchEvent(new DragEvent(ty, at));
        } else {
          el.files = dt.files;
          el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
          el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
        }
        await sleep(1500);
        return { ok: true, uploaded: args.name };
      }
      case "highlight_submit": {
        const b = [...document.querySelectorAll("button, input[type=submit]")].filter((x) => visible(x) && BLOCK_CLICK.test(x.innerText || x.value || "")).pop();
        if (!b) return { ok: false };
        b.scrollIntoView({ block: "center", behavior: "smooth" });
        b.style.outline = "4px solid #f5a623";
        b.style.outlineOffset = "4px";
        b.style.boxShadow = "0 0 24px #f5a623";
        return { ok: true, button: clean(b.innerText || b.value) };
      }
      case "mark_fields": { // fields only you can fill: amber outline
        for (const i of args.ids || []) { const el = byId(i); if (el) { el.style.outline = "3px solid #f5a623"; el.style.outlineOffset = "2px"; } }
        return { ok: true };
      }
      case "focus_field": { // panel click: scroll to the field, flash it, put the cursor in it
        const el = byId(args.id);
        if (!el) return { error: "Field not found." };
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        el.style.outline = "3px solid #d97757"; el.style.outlineOffset = "2px"; el.style.boxShadow = "0 0 18px #d97757";
        setTimeout(() => { el.style.boxShadow = ""; }, 2500);
        const inp = el.matches("input,textarea,select,[contenteditable]") ? el : el.querySelector("input:not([type=hidden]),textarea,select,button,[tabindex]");
        await sleep(350);
        try { (inp || el).focus({ preventScroll: true }); } catch {}
        return { ok: true };
      }
      case "pill": return { ok: true }; // page button removed; kept so older callers do not error
      case "working": setWorking(!!args.on, args.text); return { ok: true };
      default: return { error: "unknown tool " + name };
    }
  }

  chrome.runtime.onMessage.addListener((msg, _s, send) => {
    if (!msg || !msg.jp) return undefined;
    if (!["watch_get", "watch_start", "pill", "working"].includes(msg.name)) quietUntil = Date.now() + 2500;
    handle(msg).then(send).catch((e) => send({ error: String(e && e.message || e) }));
    return true;
  });

  // ---------- "Claude is working here" badge + orange frame while the agent runs (top frame only) ----------
  let workEl = null;
  function setWorking(on, text) {
    if (window.top !== window) return;
    if (!on) { if (workEl) workEl.remove(); workEl = null; return; }
    if (!workEl) {
      workEl = document.createElement("div");
      workEl.id = "jp-working";
      workEl.style.cssText = "all:initial;position:fixed;inset:0;border:3px solid #d97757;pointer-events:none;z-index:2147483647;box-sizing:border-box";
      const b = document.createElement("div");
      b.style.cssText = "position:absolute;top:0;left:50%;transform:translateX(-50%);background:#c4633f;color:#fff;font:600 13px system-ui,-apple-system,sans-serif;padding:8px 16px;border-radius:0 0 10px 10px;box-shadow:0 2px 8px #0003;display:flex;gap:8px;align-items:center";
      workEl.appendChild(b);
      document.documentElement.appendChild(workEl);
    }
    workEl.firstChild.textContent = "✳ " + (text || "Claude is working here");
  }
}
