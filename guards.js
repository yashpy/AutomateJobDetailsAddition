// Guards for running several Auto Apply jobs at once without cross talk or invented answers.
// Pure functions (unit tested in tests/guards.test.js) + one shared registry of which tab belongs to which job.

// ---- tab ownership: one tab = one job. An agent may only follow a new tab its own tab opened.
const JpTabs = {
  owners: new Map(), // tabId -> owner token
  claim(tabId, owner) {
    const cur = this.owners.get(tabId);
    if (cur && cur !== owner) return false;
    this.owners.set(tabId, owner);
    return true;
  },
  release(owner) { for (const [t, o] of this.owners) if (o === owner) this.owners.delete(t); },
  running() { return new Set(this.owners.values()).size; },
};

// New tab opened by an Apply click. Returns the tab to follow, or null (never someone else's tab).
// ctx: { me, myTabId, myWindowId, owners: Map, running: number, shared: bool }
function pickNewTab(tabs, before, ctx) {
  const free = tabs.filter((t) => !before.has(t.id) && !(ctx.owners.has(t.id) && ctx.owners.get(t.id) !== ctx.me));
  const mine = free.find((t) => t.openerTabId === ctx.myTabId);
  if (mine) return mine;
  // No opener (window.open with noopener): only safe when it opened in our own window and nobody else shares it.
  const alone = ctx.running <= 1 || !ctx.shared;
  return (alone && free.find((t) => !t.openerTabId && t.windowId === ctx.myWindowId)) || null;
}

// ---- grounding: an AI answer is used only if the facts or the options actually contain it. Unknown stays unknown.
const gNrm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9.+# ]+/g, " ").replace(/\s+/g, " ").trim();
const SENSITIVE = /criminal|convict|felony|arrest|background check|drug|clearance|salary|compensation|\bpay\b|wage|gender|\brace\b|ethnic|veteran|disabilit|sexual|transgender|pronoun|citizen|sponsor|visa|authori[sz]ed|ssn|social security|date of birth|\bdob\b|\bage\b/;
const GROUND_STOP = new Set(["the", "and", "for", "with", "have", "has", "was", "are", "yes", "not", "from", "this", "that", "years", "year"]);

function groundedAnswer(label, answer, facts, options) {
  const a = gNrm(answer);
  if (!a || /^(confident|not confident|true|false|null|unknown|n\/?a|na|none|answer)$/.test(a)) return false;
  if (SENSITIVE.test(gNrm(label))) return false; // legal / EEO / pay: rules or the human decide, never the model
  const opts = (options || []).map(gNrm).filter(Boolean);
  if (opts.length) return opts.includes(a); // choice: must be exactly one of the real options
  const F = gNrm(facts);
  if (F.includes(a)) return true;
  // Free text: every number and every content word must appear in the facts.
  const nums = a.match(/\d+(\.\d+)?/g) || [];
  if (nums.some((n) => !new RegExp(`(^|[^0-9.])${n.replace(".", "\\.")}([^0-9]|$)`).test(F))) return false;
  const toks = a.split(" ").filter((w) => w.length > 2 && !GROUND_STOP.has(w) && !/^\d/.test(w));
  if (!toks.length) return nums.length > 0;
  const fw = new Set(F.split(" "));
  return toks.every((w) => fw.has(w));
}

// ---- uploads
function mimeFor(name) {
  const ext = (/\.([a-z0-9]+)$/i.exec(name || "") || [])[1];
  return { pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", rtf: "application/rtf", odt: "application/vnd.oasis.opendocument.text" }[(ext || "").toLowerCase()] || "application/octet-stream";
}

// Chrome's download folder name for a stored document (stable, so the same file is reused).
function localFileName(name) {
  const base = String(name || "resume.pdf").replace(/[\\/:*?"<>|\n\r\t]+/g, " ").replace(/\s+/g, " ").trim() || "resume.pdf";
  return /\.[a-z0-9]{2,5}$/i.test(base) ? base : base + ".pdf";
}

// Did the site take our file? Exact file name in the input or shown on the page (sites often truncate: compare stems).
function uploadSeen(status, name) {
  if (!status || !name) return false;
  const stem = gNrm(String(name).replace(/\.[a-z0-9]{2,5}$/i, ""));
  const hit = (n) => { const s = gNrm(String(n).replace(/\.[a-z0-9]{2,5}$/i, "")); return !!s && (s === stem || (s.length >= 8 && stem.startsWith(s.replace(/\.+$/, "")))); };
  return (status.inputName && hit(status.inputName)) || (status.attached || []).some(hit);
}

// ---- memory scope for answers given during a batch: per company unless the human ticked "for all jobs".
function answerScope(batch, remember, forAll, company) {
  if (!remember) return null;
  if (!batch || forAll) return "global";
  return "company:" + String(company || "unknown").toLowerCase();
}

// ---- stored resumes: drop one that is no longer needed (its job was submitted and no other open job uses it).
function pruneResumes(list, name, inUse) {
  if (!name || (inUse && inUse.has(name))) return list;
  return (list || []).filter((r) => r && r.name !== name);
}

// Local file copies older than this, with no job using them, are swept when the side panel opens.
const FILE_COPY_TTL_MS = 12 * 3600 * 1000;
function staleCopies(entries, now, inUseKeys) {
  return Object.entries(entries || {})
    .map(([k, v]) => [k, typeof v === "number" ? { id: v, ts: 0 } : v])
    .filter(([k, v]) => v && !(inUseKeys && inUseKeys.has(k)) && now - (v.ts || 0) > FILE_COPY_TTL_MS)
    .map(([k, v]) => ({ key: k, id: v.id }));
}

// ---- nested dropdowns: after clicking `picked`, did a sub list open? Returns its options (no back/header row), or null.
const BACK_ROW = /^(back|‹|<|←|go back|previous)\b/i;
function subOptions(before, after, picked) {
  if (!after || !after.length) return null; // list closed: a leaf was chosen
  before = before || [];
  const now = new Set(after.map((o) => o.text));
  const kept = before.filter((o) => now.has(o.text)).length;
  // Same list still open (multi select): most of the old options are still there.
  if (before.length > 2 ? kept > before.length / 2 : before.length > 0 && kept === before.length) return null;
  let rows = after.filter((o) => !BACK_ROW.test(o.text));
  const same = rows.filter((o) => o.text === picked);
  const other = rows.filter((o) => o.text !== picked);
  // Header row repeats the category name; a child can have the same name too ("Walmart Career Site › Walmart Career Site").
  if (other.length) rows = rows.filter((o) => o.text !== picked || (same.length > 1 && o === same[same.length - 1]));
  else if (same.length > 1) rows = [same[same.length - 1]];
  else return null;
  return rows.length ? rows : null;
}

// Inside a sub list nothing matched exactly: for a "how did you hear" question take the only option, or the own-site one.
const OWN_SITE = /career|website|web site|\bsite\b|company|corporate|official|online|internet|homepage/i;
function subFallback(options, label, companyWords) {
  if (!/\bhear\b|\bsource\b|\breferr|\blearn(ed)? about|\bfind (out about )?(us|this)/i.test(String(label || ""))) return -1;
  if (options.length === 1) return 0;
  const cw = (companyWords || []).filter((w) => w && w.length > 2);
  let i = options.findIndex((t) => cw.some((w) => String(t).toLowerCase().includes(String(w).toLowerCase())));
  if (i < 0) i = options.findIndex((t) => OWN_SITE.test(t));
  return i;
}

// ---- degree: Master's spelled any way ("MS", "M.S.", "MSc", "Master", "Masters", "Master's", "Master’s Degree", "Master of Science").
// Best: Master of Science / MS forms; then a generic Master's. Never another master's (MBA, MA, MEd, MFA...) and never "Ms." the title.
const MS_SCI = /^(m\.?\s?s\.?|msc|m\.\s?sc\.?|mse|m\.?s\.?e\.?|m\.?eng\.?|master of (science|engineering|computer)|masters? (of|in) (science|engineering|computer|data)|ms in |ms,|ms -|ms \()/i;
const MS_ANY = /\b(master'?s?|masters)\b|^m\.?\s?s\.?(\s|$|,|\(|-)|^msc\b|\bgraduate degree\b|^graduate$|post ?graduate/i;
const MS_OTHER = /\bmba\b|business admin|master of (arts|education|fine|public|social|business|laws?|music|divinity|library)|^m\.?a\.?(\s|$)|^m\.?ed\b|^mfa\b|^mph\b|^msw\b|^llm\b|doctor|ph\.?d/i;
function masterPick(options) {
  const t = (o) => String(typeof o === "string" ? o : (o && o.text) || "").replace(/[\u2018\u2019`]/g, "'").trim();
  const texts = options.map(t);
  let i = texts.findIndex((x) => MS_SCI.test(x) && !MS_OTHER.test(x));
  if (i < 0) i = texts.findIndex((x) => MS_ANY.test(x) && !MS_OTHER.test(x));
  return i;
}

// ---- brain: understand a question by MEANING, not exact words.
// Words are mapped to concepts ("family", "spouse", "close relationship", "know anyone" -> REL; "employee", "works at",
// "board member" -> EMP). A question is the set of concepts it contains; an intent is a concept set with an answer.
// "Do you have family at X?" and "Any close personal relationship with an employee?" are the same intent -> same answer.
// Deterministic (no model), so it never invents: an intent only fires when all its concepts are present.
const LEX = {
  rel: /\b(relatives?|family|families|related|relationship|spouse|husband|wife|partner|domestic partner|sibling|brother|sister|parent|mother|father|son|daughter|child|children|cousin|uncle|aunt|niece|nephew|in.?laws?|grand(parent|child|mother|father)|household|kin|friend|friends|acquainted|know (any|some)one|know of any|personally know|connection|connected|associat(ed|ion) with)\b/,
  emp: /\b(employees?|employed|staff|works? (at|for|in)|working (at|for|in)|team members?|associates?|board (member|of directors)|directors?|officers?|executives?|managers?|personnel|workforce|currently employ)\b|\b(at|with|by) (the |our |this )?(company|firm|organization|organisation|bank|employer)\b/,
  gov: /\b(government|governmental|public official|politically exposed|pep\b|state.?owned|civil servant|elected|regulator|regulatory (body|agency)|foreign official|public office|military officer|ministry|federal agency)\b/,
  prev: /\b(previously|formerly|former|ever (been|worked|applied)|in the past|before|prior(ly)?|past employment|worked (here|for us)|re.?hire|rehire|return(ing)? employee|alumni|boomerang)\b/,
  work: /\b(work(ed)?|employ(ed|ment)?|job|intern(ed|ship)?|contract(or|ed)?|position)\b/,
  restrict: /\b(non.?compete|non.?solicit(ation)?|restrictive covenants?|covenant|non.?disclosure|\bnda\b|garden leave|bound by|subject to|obligat(ion|ed)|restrict(ion|ions|ed|s)?|prevent(s|ed)? you|limit(s|ed)? your|prohibit(s|ed)?)\b/,
  agree: /\b(agreements?|contracts?|covenants?|obligations?|terms of (your|a) (previous|current|prior)|employer.?imposed)\b/,
  conflict: /\b(conflicts? of interest|outside (business|employment|activit(y|ies)|interests?)|side business|competing business|financial interest|ownership interest|invest(ed|ment) in a competitor)\b/,
  adult: /\b(18|eighteen) (years|yrs)|\bat least 18\b|\bover 18\b|\blegal age\b|\bage of majority\b|\b(an )?adult\b/,
  willing: /\b(willing|able|comfortable|open|agree|prepared|ok|okay)\b/,
  bgcheck: /\b(background (check|screening|investigation)|reference check|employment verification|education verification)\b/,
  drug: /\b(drug (test|screen(ing)?)|substance (test|screen))\b/,
  relocate: /\b(relocat(e|ion|ing)|move to|moving to)\b/,
  travel: /\b(travel(ing|ling)?|business trips?)\b/,
  onsite: /\b(on.?site|in.?office|in person|hybrid|commut(e|ing)|report to (the |our )?office|days (a|per) week (in|at)|office \d days)\b/,
  shift: /\b(overtime|weekends?|evenings?|night shifts?|on.?call|flexible hours|extended hours)\b/,
  refer: /\b(referred by|referral from|did (an |any )?(employee|someone|anyone) refer|refer(red)? you|employee referral)\b/,
};
const INTENTS = [
  { id: "relative_employee", all: ["rel", "emp"], answer: "No" },
  { id: "relative_government", all: ["rel", "gov"], answer: "No" },
  { id: "government_official", all: ["gov"], answer: "No" },
  { id: "worked_here_before", all: ["prev", "work"], answer: "No" },
  { id: "restrictive_agreement", all: ["restrict", "agree"], answer: "No" },
  { id: "restrictive_agreement", all: ["restrict", "work"], answer: "No" },
  { id: "conflict_of_interest", all: ["conflict"], answer: "No" },
  { id: "referred", all: ["refer"], answer: "No" },
  { id: "adult", all: ["adult"], answer: "Yes" },
  { id: "background_check_ok", all: ["bgcheck", "willing"], answer: "Yes" },
  { id: "drug_test_ok", all: ["drug", "willing"], answer: "Yes" },
  { id: "relocate", all: ["relocate"], answer: "Yes" },
  { id: "travel", all: ["travel", "willing"], answer: "Yes" },
  { id: "onsite", all: ["onsite"], answer: "Yes" },
  { id: "shifts", all: ["shift", "willing"], answer: "Yes" },
];
// Never decided by the brain: these stay with the explicit rules / you.
const BRAIN_SKIP = /criminal|convict|felony|arrest|misdemeanor|pending charges|disab|veteran|gender|race|ethnic|sexual|religio|citizen|sponsor|visa|salary|compensation|pay\b|date of birth|how old|your age\b|social security|ssn/;
const brainNorm = (s) => String(s || "").toLowerCase().replace(/[\u2018\u2019`]/g, "'").replace(/[^a-z0-9'.+# -]+/g, " ").replace(/\s+/g, " ").trim();
function concepts(label) {
  const L = brainNorm(label);
  return Object.keys(LEX).filter((k) => LEX[k].test(L));
}
function intentOf(label) {
  const L = brainNorm(label);
  if (!L || BRAIN_SKIP.test(L)) return null;
  const have = new Set(concepts(L));
  return INTENTS.find((it) => it.all.every((c) => have.has(c))) || null;
}
// Same meaning? (used to reuse an answer you gave for a differently worded question)
function sameMeaning(a, b) {
  const x = intentOf(a), y = intentOf(b);
  return !!x && !!y && x.id === y.id;
}
// Yes/No by meaning when the options are sentences ("I do not have any relatives working here", "Yes, I do").
const NEG = /\b(no|not|none|never|neither|nor|don'?t|do not|doesn'?t|does not|haven'?t|have not|am not|i'?m not|isn'?t|aren'?t|n\/a|without)\b/;
function polarityPick(options, answer) {
  const want = /^no\b/i.test(String(answer || "")) ? "no" : /^yes\b/i.test(String(answer || "")) ? "yes" : null;
  if (!want) return -1;
  const t = options.map((o) => brainNorm(typeof o === "string" ? o : (o && o.text) || ""));
  const real = t.map((x, i) => [x, i]).filter(([x]) => x && !/^(select|choose|please select|--)/.test(x) && !/prefer not|decline|other/.test(x));
  const neg = real.filter(([x]) => NEG.test(x)), pos = real.filter(([x]) => !NEG.test(x));
  const hit = want === "no" ? neg : pos;
  return hit.length === 1 ? hit[0][1] : -1; // only when exactly one option has that meaning
}

// ---- start the application: pick the best start button (Workday "Start Your Application" dialog and others).
// Rank: autofill from resume > other autofill/automatic > use last application > apply manually > plain Apply.
// An open dialog wins over the page behind it (the posting's Apply under the overlay can't be clicked).
// A bare "Autofill"/"Automatic" counts only inside a dialog or with a site automation id (not other extensions' buttons).
const START_RANK = [
  /^(autofill|auto-fill|auto fill|fill|apply|start) (with|from|using) (my |your )?(resume|cv)\b|^(upload|use) (my |your )?(resume|cv)\b/i,
  /^(autofill|auto-fill|auto fill|automatic|automatically)\b|\b(autofill|automatic)\b/i,
  /^use (my )?last application|^use (my )?(previous|saved) (application|profile)/i,
  /^(apply|enter|fill|continue) manually|^manual( entry| application)?$/i,
];
const START_SKIP = /linkedin|indeed|seek|google|facebook|twitter|refer|share|save job|alert|sign in|log ?in|cookie/i;
function pickStart(buttons, applyRe) {
  const txt = (b) => String(b.text || "").replace(/[\u2018\u2019`]/g, "'").replace(/^[^a-z]+/i, "").trim();
  const rank = (b) => {
    const t = txt(b);
    if (b.blocked || START_SKIP.test(t)) return -1;
    for (let i = 0; i < START_RANK.length; i++) {
      if (!START_RANK[i].test(t)) continue;
      if (i === 1 && !b.dlg && !/autofill|automatic/i.test(b.auto || "") && !(applyRe && applyRe.test(t))) return -1;
      return i;
    }
    return applyRe && applyRe.test(t) ? START_RANK.length : -1;
  };
  let c = (buttons || []).map((b) => ({ b, r: rank(b) })).filter((x) => x.r >= 0);
  if (c.some((x) => x.b.dlg)) c = c.filter((x) => x.b.dlg);
  c.sort((a, b) => a.r - b.r);
  return c.length ? Object.assign({}, c[0].b, { startRank: c[0].r }) : null;
}

if (typeof module !== "undefined") module.exports = { JpTabs, pickNewTab, groundedAnswer, mimeFor, localFileName, uploadSeen, answerScope, pruneResumes, staleCopies, subOptions, subFallback, pickStart, masterPick, concepts, intentOf, sameMeaning, polarityPick };
