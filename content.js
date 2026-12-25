// ---- Autofill engine ----
// Works by scanning form fields, reading their label/placeholder/name text,
// and matching against keyword patterns. Not hardcoded to any single ATS's
// DOM structure, so it survives markup changes better than an ID-based map.
// Text fields: strong coverage on Greenhouse, Ashby, Lever.
// Workday: partial (custom web components, shadow DOM in places) — best effort only.
// Internship vs full-time (drives the sponsorship answer) is detected from the
// page itself: role title first, then JobPosting metadata, then JD text.

(function () {
  const TEXT_PATTERNS = [
    { keys: ["first name", "given name"], key: "firstName" },
    { keys: ["last name", "family name", "surname"], key: "lastName" },
    { keys: ["full name", "your name"], key: "fullName" },
    { keys: ["email"], key: "email" },
    { keys: ["phone"], key: "phone" },
    { keys: ["linkedin"], key: "linkedin" },
    { keys: ["github"], key: "github" },
    { keys: ["portfolio", "website", "personal site"], key: "portfolio" },
    { keys: ["street address", "address line 1", "address"], key: "address" },
    { keys: ["city"], key: "city" },
    { keys: ["state", "province"], key: "state" },
    { keys: ["zip", "postal"], key: "zip" },
    { keys: ["school", "university", "college"], key: "school" },
    { keys: ["degree"], key: "degree" },
    { keys: ["current company", "employer"], key: "currentCompany" },
    { keys: ["current title", "job title", "current role"], key: "currentTitle" },
  ];

  // Yes/No or option-based questions. "sponsor" checked against session type.
  const CHOICE_PATTERNS = [
    { keys: ["authorized to work"], resolve: (p) => p.workAuthorized },
    { keys: ["require sponsorship", "sponsorship", "visa"], resolve: (p, session) =>
        session === "internship" ? p.sponsorInternship : p.sponsorFulltime },
    { keys: ["gender"], resolve: (p) => p.gender, requiredOnly: true },
    { keys: ["race", "ethnicity"], resolve: (p) => p.race, requiredOnly: true },
    { keys: ["veteran"], resolve: (p) => p.veteran, requiredOnly: true },
    { keys: ["disability"], resolve: (p) => p.disability, requiredOnly: true },
  ];

  // ---- Internship vs full-time detection ----
  const INTERN_TITLE_RE = /\b(intern|interns|internship|internships|co-op|apprentice|apprenticeship)\b/i;
  // JD-body phrases that describe the role itself as an internship
  const INTERN_BODY_RE = /\b(this|our|the|summer|fall|spring|winter)\s+(20\d\d\s+)?internship\b|\binternship\s+(program|role|position|opportunity|duration|dates?|term)\b|\b(summer|fall|spring|winter)\s+(20\d\d\s+)?intern\b|\bas an?\s+(\w+\s+){0,3}intern\b/i;
  const INTERN_WORD_RE = /\bintern(ship)?s?\b/gi;
  const TITLE_SELECTOR =
    'h1, .app-title, .posting-headline h2, [data-automation-id="jobPostingHeader"], .ashby-job-posting-heading';

  function elText(el) {
    return el ? el.innerText || el.textContent || "" : "";
  }

  // schema.org JobPosting from JSON-LD, if the page has one
  function jobPostingLd() {
    let found = null;
    const visit = (n) => {
      if (!n || typeof n !== "object" || found) return;
      if (Array.isArray(n)) { n.forEach(visit); return; }
      if ([].concat(n["@type"] || []).includes("JobPosting")) { found = n; return; }
      if (n["@graph"]) visit(n["@graph"]);
    };
    document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
      try { visit(JSON.parse(s.textContent)); } catch { /* malformed block */ }
    });
    return found || {};
  }

  function detectSessionType() {
    const ld = jobPostingLd();
    const og = document.querySelector('meta[property="og:title"]');

    // 1. Role title — decides whenever it says intern / co-op
    const titles = [
      document.title,
      og ? og.content : "",
      String(ld.title || ""),
      ...Array.from(document.querySelectorAll(TITLE_SELECTOR)).map(elText),
    ].join(" | ");
    if (INTERN_TITLE_RE.test(titles)) return "internship";

    // 2. Structured employment type
    const emp = [].concat(ld.employmentType || []).join(" ");
    if (/intern/i.test(emp)) return "internship";
    if (/full[_ -]?time/i.test(emp)) return "fulltime";

    // 3. JD text — needs a role-describing phrase AND repeated mentions, so a
    //    full-time JD that says "prior internship experience" stays full-time
    const body = elText(document.body).slice(0, 60000);
    const mentions = (body.match(INTERN_WORD_RE) || []).length;
    return INTERN_BODY_RE.test(body) && mentions >= 3 ? "internship" : "fulltime";
  }

  function normalize(s) {
    return (s || "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function labelTextFor(el) {
    let text = "";
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) text += " " + lbl.innerText;
    }
    const parentLabel = el.closest("label");
    if (parentLabel) text += " " + parentLabel.innerText;
    // Ashby/Greenhouse often wrap field+label in a common container
    const container = el.closest("[class*='field'], [class*='question'], fieldset, .form-group");
    if (container) {
      const maybeLabel = container.querySelector("label, legend, [class*='label']");
      if (maybeLabel) text += " " + maybeLabel.innerText;
    }
    text += " " + (el.getAttribute("aria-label") || "");
    text += " " + (el.getAttribute("placeholder") || "");
    text += " " + (el.getAttribute("name") || "");
    text += " " + (el.getAttribute("id") || "");
    return normalize(text);
  }

  function isRequired(el) {
    return el.required || el.getAttribute("aria-required") === "true";
  }

  function nativeSet(el, value) {
    const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  function fillText(el, value) {
    if (!value) return false;
    if (el.value && el.value.trim().length > 0) return false; // don't clobber existing input
    nativeSet(el, value);
    return true;
  }

  function fillSelect(el, value) {
    if (!value) return false;
    const options = Array.from(el.options || []);
    const match = options.find((o) => normalize(o.textContent).includes(normalize(value)));
    if (!match) return false;
    el.value = match.value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function fillRadioGroup(name, value) {
    const radios = Array.from(document.querySelectorAll(`input[type="radio"][name="${CSS.escape(name)}"]`));
    for (const r of radios) {
      const lbl = labelTextFor(r);
      if (lbl.includes(normalize(value))) {
        r.click();
        return true;
      }
    }
    return false;
  }

  function resolveProfileText(profile, key) {
    if (key === "fullName") return `${profile.firstName || ""} ${profile.lastName || ""}`.trim();
    return profile[key] || "";
  }

  function runAutofill(profile, session) {
    let filled = 0, skipped = 0;

    // text/email/tel/url inputs + textareas
    document.querySelectorAll('input[type="text"], input[type="email"], input[type="tel"], input[type="url"], input:not([type]), textarea').forEach((el) => {
      const label = labelTextFor(el);
      for (const p of TEXT_PATTERNS) {
        if (p.keys.some((k) => label.includes(k))) {
          const val = resolveProfileText(profile, p.key);
          if (fillText(el, val)) filled++;
          break;
        }
      }
    });

    // selects (dropdowns) for choice patterns
    document.querySelectorAll("select").forEach((el) => {
      const label = labelTextFor(el);
      for (const p of CHOICE_PATTERNS) {
        if (p.keys.some((k) => label.includes(k))) {
          if (p.requiredOnly && !isRequired(el)) { skipped++; break; }
          const val = p.resolve(profile, session);
          if (fillSelect(el, val)) filled++;
          break;
        }
      }
    });

    // radio groups for choice patterns
    const radioNames = new Set(
      Array.from(document.querySelectorAll('input[type="radio"]')).map((r) => r.name).filter(Boolean)
    );
    radioNames.forEach((name) => {
      const sample = document.querySelector(`input[type="radio"][name="${CSS.escape(name)}"]`);
      const label = labelTextFor(sample);
      for (const p of CHOICE_PATTERNS) {
        if (p.keys.some((k) => label.includes(k))) {
          if (p.requiredOnly && !isRequired(sample)) { skipped++; break; }
          const val = p.resolve(profile, session);
          if (fillRadioGroup(name, val)) filled++;
          break;
        }
      }
    });

    return { filled, skipped };
  }

  // ---- Floating UI ----
  function injectButton() {
    if (document.getElementById("__jla_btn")) return;
    const btn = document.createElement("button");
    btn.id = "__jla_btn";
    btn.textContent = "Autofill";
    Object.assign(btn.style, {
      position: "fixed", bottom: "20px", right: "20px", zIndex: 999999,
      padding: "10px 16px", background: "#2563eb", color: "#fff",
      border: "none", borderRadius: "8px", fontSize: "13px", cursor: "pointer",
      boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
    });
    btn.addEventListener("click", async () => {
      const { profile } = await chrome.storage.local.get("profile");
      if (!profile) {
        alert("No profile saved. Right-click the extension icon > Options, fill it in first.");
        return;
      }
      const session = detectSessionType();
      const { filled, skipped } = runAutofill(profile, session);
      const kind = session === "internship" ? "Internship" : "Full-time";
      btn.textContent = `Filled ${filled}${skipped ? `, skipped ${skipped}` : ""} · ${kind}`;
      setTimeout(() => (btn.textContent = "Autofill"), 4000);
    });
    document.body.appendChild(btn);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectButton);
  } else {
    injectButton();
  }
  // Some ATS pages (Greenhouse embeds, Ashby SPA nav) render forms late
  const observer = new MutationObserver(() => injectButton());
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
