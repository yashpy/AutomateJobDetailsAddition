// Local Auto Apply agent: rule engine, ZERO AI tokens.
// Same flow and UI as the AI agent: read form -> fill from profile/rules/learned answers ->
// ask unknowns in one batch -> learn -> Next page -> stop at Submit (human submits).

const nrm = (s) => String(s || "").toLowerCase().replace(/\*/g, " ").replace(/\(required\)|\(optional\)/g, " ").replace(/[^a-z0-9.+# ]+/g, " ").replace(/\s+/g, " ").trim();
const words = (s) => new Set(nrm(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w)));
const STOP = new Set(["the", "you", "your", "are", "for", "and", "this", "that", "with", "have", "will", "please", "what", "which", "does", "any", "our", "who", "how", "from", "not", "yes"]);
const sim = (a, b) => { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; A.forEach((w) => B.has(w) && n++); return n / Math.max(A.size, B.size); };

const ASK = { ask: true }, SKIP = { skip: true }, HUMAN = { human: true };
const DECLINE = { decline: true };
const eeo = (fallback) => ({ decline: true, fallback });
const DECLINE_RE = /decline|don.?t wish|do not wish|prefer not|not to (say|answer|disclose|identify)|choose not|rather not|not specified|i don.?t want/;

// Yes/No and policy questions (checked BEFORE profile text fields). First match wins.
const RULES = [
  [/start and end dates?|start (date )?and end date/, () => null], // internship window: ask, never guess the end date
  [/phone (device )?type|type of phone|device type|phone type/, () => ({ any: ["Mobile", "Cell", "Mobile Phone", "Cell Phone", "Personal"], text: "Mobile" })],
  [/country (phone )?code|phone (country|code)|dialing code|calling code/, () => ({ any: ["United States of America (+1)", "United States (+1)", "USA (+1)", "US (+1)", "United States of America", "United States", "+1"], text: KNOW.phone.countryCode, search: "United States" })],
  // Citizenship / nationality (country), asked as a country, NOT the "are you a US citizen" yes/no.
  [/country of (citizenship|nationality|birth)|citizenship country|nationality|which countr(y|ies).{0,20}citizen/, () => ({ any: [KNOW.citizenship], text: KNOW.citizenship, search: KNOW.citizenship })],
  // Education level
  [/highest.{0,30}(education|degree).{0,20}(completed|attained|obtained|earned)|highest (completed|level of completed)/, () => ({ any: ["Bachelor's Degree", "Bachelor's", "Bachelors", "Bachelor", "BS", "B.Tech"], text: "Bachelor's Degree" })],
  [/degree.{0,20}(pursuing|in progress|currently)|currently (pursuing|enrolled in)|current (degree|program)|what degree are you/, () => ({ degree: "master", any: ["Master's Degree", "Master's", "Masters", "Master", "MS", "M.S."], text: "Master's Degree" })],
  [/highest.{0,30}(education|degree)/, () => ({ degree: "master", any: ["Master's Degree", "Master's", "Masters", "Bachelor's Degree", "Bachelor's"], text: "Master's Degree" })],
  [/currently (a )?(student|enrolled)|are you (a )?(current )?student|enrolled in (a )?(degree|university|college)/, () => "Yes"],
  [/undergrad|bachelor/, (c) => /school|college|university|institution/.test(c.label) ? schoolWant(KNOW.education[1])
    : /major|field|discipline/.test(c.label) ? { any: [KNOW.education[1].major, ...(KNOW.education[1].majorAlt || [])], text: KNOW.education[1].major }
    : /date|year|graduat/.test(c.label) ? KNOW.education[1].end : /gpa|grade/.test(c.label) ? KNOW.education[1].gpa : null],
  [/language/, () => ({ any: ["English"], text: KNOW.languages })],
  [/certification|certificate|license/, (c) => (/cpa|driver|nurs|teach/.test(c.label) ? null : KNOW.certifications.join(", "))],
  [/terms|conditions|consent|certify|attest|acknowledg|i agree|e.?signature|signature/, () => HUMAN],
  [/sponsor/, (c) => (c.type === "internship" ? "No" : "Yes")],
  [/authori[sz]ed to work|eligible to work|legally (able|permitted|allowed) to work|right to work|work permit|work authori/, () => "Yes"],
  [/u\.?s\.? citizen|citizenship|permanent resident|green card|lawful permanent/, () => "No"],
  [/\bus person\b|\bu s person\b|itar|export control/, () => "No"],
  [/(hold|have|possess|current|active).{0,40}clearance/, () => "No"],
  [/clearance|background check|criminal|convicted|felony|drug (test|screen)/, () => ASK],
  [/18 years|at least 18|age of 18|legal (working )?age|over 18/, () => "Yes"],
  [/relocat/, () => "Yes"],
  [/on.?site|in.?office|in person|hybrid|commut|work (from|in) (the |our )?office|days (a|per) week/, () => "Yes"],
  [/remote/, () => "Yes"],
  [/travel/, () => "Yes"],
  [/reliable transportation|own transportation|means of transportation/, () => "Yes"],
  [/class standing|academic standing|year in school|current (school )?year|academic level/, () => ({ any: ["Graduate", "Graduate Student", "Masters", "Master's", "Master", "Grad"], text: "Graduate (Master's)" })],
  [/(confirm|what is) (the |your )?current degree|degree (that )?you are (obtaining|pursuing)|current(ly)? (pursuing|obtaining)/, () => ({ degree: "master", any: ["Master of Science", "Master's", "Masters", "M.S.", "MS"], text: "Master of Science (M.S.) in Computer Science" })],
  [/global identification number|\bgid\b|employee (id|number)/, () => "N/A"],
  [/previously (been )?(employed|worked)|former employee|ever (been )?(employed|worked)|worked (for|at) .{0,40} (before|previously)|currently employed (by|at)/, () => "No"],
  [/relative|family member|related to (any|an)|close personal relationship|personal relationship.{0,40}(works?|employ)/, () => "No"],
  [/type of relationship|name\(?s?\)? of the .{0,30}employee|relationship you hold/, () => SKIP],
  [/referred|referral|refer you|employee referr/, () => "No"],
  [/government (employee|official)|public official|politically exposed/, () => "No"],
  [/non.?compete|non.?solicit|\bnda\b|restrictive covenant|non.?disclosure/, () => "No"],
  [/conflict of interest/, () => "No"],
  [/contractual restriction|restrictions? on (your )?employment|bound by any agreement|employment agreement/, () => "No"],
  // Source: the company's own site in whatever words the form uses ("Company Website", "Careers Page", "Website › NVIDIA.COM",
  // "Corporate site"), on any widget (radio, single select, multi select, nested lists). From LinkedIn: LinkedIn first.
  [/how did you (hear|learn|find)|where did you (hear|find|learn)|source of|referral source|how were you referred/, (c) => {
    const own = ["company website", "company career site", "company careers", ...c.companyWords, "careers website", "career website", "careers page", "career site", "careers site", "careers", "career", "corporate website", "corporate", "official website", "website", "web site", "internet"];
    return c.fromLinkedIn
      ? { any: ["linkedin", "social media", "job board", "job boards", "online job board", ...own, "other"], text: "LinkedIn" }
      : { any: [...own, "job board", "online", "linkedin", "indeed", "other"], text: "Company careers website" };
  }],
  // Salary: "Negotiable" for full time and internships (user's choice). Optional -> leave blank.
  // Pay basis first: internship -> Hourly, full time -> Yearly.
  [/(salary|pay|compensation|wage|rate) (type|basis|frequency|period)|hourly or (yearly|annual|salary)|per hour or per year/, (c) => (c.type === "internship"
    ? { any: ["Hourly", "Per hour", "Hour", "Hourly rate"], text: "Hourly", payBasis: "hourly" }
    : { any: ["Yearly", "Annual", "Annually", "Per year", "Salary", "Salaried"], text: "Yearly", payBasis: "yearly" })],
  // Salary (user rule): text box -> "$100000-$125000", else "$110000", else "110000". Dropdown -> Negotiable/Open.
  [/salary|compensation|pay (expectation|range|requirement)|desired pay|expected pay|wage/, (c) => (true ? { salary: true, any: ["Negotiable", "Open", "Prefer not", "100,000", "100000", "Other"], text: "Negotiable" } : SKIP)],
  [/franchise|employed by (a|an|one of)|currently (work|employed) (for|at|by)/, () => "No"],
  [/(available|earliest|desired|expected|preferred).{0,20}start|start date|when can you start|availability/, (c) => (c.type === "internship" ? KNOW.available.internship : KNOW.available.fulltime)],
  [/pronoun/, () => DECLINE],
  // Decline first; only if no decline option: user's fallback.
  [/sexual orientation|lgbt/, () => eeo(["Heterosexual", "Straight", "Heterosexual or straight", "Heterosexual/straight"])],
  [/transgender/, () => eeo(["No"])],
  [/gender identity/, () => eeo(["Man", "Male", "Cisgender man"])],
  [/hispanic|latino|latinx/, () => eeo("No")],
  [/\brace\b|ethnicit/, () => eeo("Asian")],
  [/gender|\bsex\b/, () => eeo("Male")],
  [/veteran|military|armed forces|protected veteran/, () => eeo(["not a veteran", "not a protected veteran", "i am not", "no"])],
  [/disabilit/, () => eeo(["no, i do not", "i do not have", "no"])],
  [/\bgpa\b|grade point/, (c) => c.gpa || ASK],
];

// Profile text fields by label. First match wins.
const PROFILE = [
  [/first name|given name|legal first/, (p) => p.firstName],
  [/last name|family name|surname|legal last/, (p) => p.lastName],
  [/middle name/, () => KNOW.name.middle],
  [/middle initial/, () => KNOW.name.middle[0]],
  [/preferred (first )?name|nick ?name/, (p) => p.firstName],
  [/full name|^name$|your name|legal name|candidate name/, (p) => `${p.firstName} ${p.lastName}`],
  [/e.?mail/, (p) => p.email],
  [/phone|mobile|cell/, (p) => p.phone],
  [/linkedin/, (p) => p.linkedin],
  [/github/, (p) => p.github],
  [/portfolio|website|personal site|other url|blog/, (p) => p.portfolio],
  [/address line 2|apartment|suite|apt/, (p) => p.address2 || KNOW.address.line2],
  [/street|address line 1|^address|mailing address|home address/, (p) => p.address],
  [/\bcity\b|town/, (p) => p.city],
  [/state|province|region/, (p) => ({ any: [p.stateFull || KNOW.address.state, p.state || KNOW.address.stateCode], text: p.stateFull || KNOW.address.state })],
  [/zip|postal/, (p) => p.zip || KNOW.address.zip],
  [/county|parish/, () => KNOW.address.county],
  [/country/, () => ({ any: ["United States", "United States of America", "USA", "US"], text: "United States" })],
  [/location|where (are you|do you) (located|live|based)|current city|city.{0,10}state/, () => ({ ...KNOW.location })],
  [/school|university|college|institution/, (p) => ({ any: [p.school, ...(KNOW.education[0].names || [KNOW.education[0].school])], text: p.school, search: (KNOW.education[0].names || [KNOW.education[0].school])[0] })],
  [/major|discipline|field of study|area of study|concentration/, () => ({ any: [KNOW.education[0].major], text: KNOW.education[0].major, search: KNOW.education[0].major.split(" ")[0] })],
  [/degree/, (p) => ({ degree: /bachelor|b\.?s\b|ph\.?d|doctor/i.test(p.degree || "") ? null : "master", any: ["Master", "M.S.", "MS", p.degree], text: p.degree })],
  [/graduat|end date|completion date|expected (grad|completion)/, (p) => p.eduEnd],
  [/current (company|employer)|most recent (company|employer)|employer name/, (p) => p.currentCompany || (KNOW.work[0] || {}).company],
  [/current (title|role|position)|job title|most recent (title|role)/, (p) => p.currentTitle || (KNOW.work[0] || {}).title],
  [/years of (professional |relevant |work )?experience|how many years/, () => ({ any: ["3", "3+", "3-5", "2-4", "3 years", "3-4"], text: KNOW.yearsExperience })],
];

const ESSAY_RE = /why|describe|tell us|cover letter|explain|essay|motivat|interest|what makes|additional information|anything else/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// "May 2027" / "January 10, 2027" / "05/2027" -> "MM/YYYY" or "MM/DD/YYYY"
// School pick from KNOW: full name, other names, "Other"; search by each name in turn.
function schoolWant(u) {
  const names = [...new Set([...(u.names || []), u.alt].filter(Boolean))];
  const search = names[0] || u.school;
  return { any: [u.school, ...names, "Other"], text: u.school, search, searches: [...names, "Other"] };
}
const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Words that show a value is in the right place (e.g. Employer Country/State/City for that employer).
function placeRe(P) {
  const words = [P.country, P.state, P.city, ...(KNOW.places || []).filter((q) => q.country === P.country).flatMap((q) => [q.state, q.city])].filter(Boolean).map(reEsc);
  if (/united states/i.test(P.country)) words.push("usa", "united states", ...(KNOW.address && KNOW.address.stateCode ? ["\\b" + reEsc(KNOW.address.stateCode) + "\\b"] : []));
  return new RegExp(words.join("|"), "i");
}

function toDate(v) {
  const s = String(v || "").toLowerCase();
  const y = (/(19|20)\d\d/.exec(s) || [])[0];
  const mi = MONTHS.findIndex((m) => s.includes(m));
  const nums = s.match(/\d+/g) || [];
  if (mi >= 0 && y) { const d = (/\b(\d{1,2}),?\s+(19|20)\d\d/.exec(s) || [])[1]; return `${String(mi + 1).padStart(2, "0")}${d ? "/" + d.padStart(2, "0") : ""}/${y}`; }
  if (/^\d{1,2}\/\d{4}$/.test(s) || /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) return s;
  return y && nums.length ? s : null;
}

const NEXT_RE = /^(next|continue|save (and|&) continue|save & next|next step|proceed|review|continue to next step)\b/i;
const APPLY_RE = /^(easy apply|quick apply|apply( now| for this job| to this job| for this position| for job| online| here)?|autofill with resume|apply manually|apply with (your )?resume|start (your )?application|begin application|i'?m interested|i am interested|express interest|submit interest|continue to application|continue to apply)$/i;
const btnText = (b) => b.text.replace(/[\u2018\u2019`]/g, "'").replace(/^[^a-z]+/i, "").trim();
const TECH = ["python", "java", "javascript", "typescript", "sql", "spark", "kafka", "airflow", "aws", "azure", "gcp", "docker", "kubernetes", "react", "angular", "node", "spring", "etl", "dbt", "snowflake", "databricks", "pandas", "tableau", "power bi", "c++", "go", "rust", "linux", "terraform", "ci/cd", "git", "rest", "graphql", "llm", "machine learning", "pytorch", "tensorflow", "rag", "nosql", "mongodb", "postgres", "redis", "hadoop", "scala", "microservices", "domo"];

const SUBMITTED_RE = /thank you for (applying|your application|your interest)|application (has been |was )?(received|submitted|complete)|we('ve| have) received your application|successfully (submitted|applied)|submission (received|complete)|you('ve| have) (successfully )?applied/i;
const sigOf = (f) => f.url + "|" + f.fields.map((x) => x.label).join("|");
const __jpPaths = {};
const __jpCopyUsers = {}; // copy key -> jobs using it right now

// Delete local resume copies (Downloads/jp-resumes) that no running job needs. keys: which; null = old leftovers.
async function jpRemoveCopies(keys) {
  if (typeof chrome === "undefined" || !chrome.downloads) return 0;
  let n = 0;
  await storeLock(async () => {
    const { jpFilePaths = {} } = await chrome.storage.local.get("jpFilePaths");
    const busy = new Set(Object.keys(__jpCopyUsers).filter((k) => __jpCopyUsers[k].size));
    const drop = keys ? keys.filter((k) => jpFilePaths[k] && !busy.has(k)).map((k) => ({ key: k, id: typeof jpFilePaths[k] === "number" ? jpFilePaths[k] : jpFilePaths[k].id }))
      : staleCopies(jpFilePaths, Date.now(), busy);
    for (const { key, id } of drop) {
      try { await chrome.downloads.removeFile(id); } catch {} // already gone is fine
      try { await chrome.downloads.erase({ id }); } catch {}
      delete jpFilePaths[key]; delete __jpPaths[key]; n++;
    }
    if (drop.length) await chrome.storage.local.set({ jpFilePaths });
  });
  return n;
} // resume -> local file path promise, shared by parallel jobs (one download per file)

class LocalAgent extends Agent {
  async run() {
    await this.loadState();
    this.llm = null; // zero tokens
    await this.ensureInjected();
    const ui = this.ui;
    ui.stage("read");
    const tab = await chrome.tabs.get(this.tabId);
    this.site = siteKey(tab.url);
    this.trace.url = tab.url;
    this.trace.engine = "local";
    if (/(^|\.)(claude\.ai|chatgpt\.com|openai\.com|mail\.google\.com|docs\.google\.com|drive\.google\.com|outlook\.|teams\.microsoft|slack\.com|whatsapp)/i.test(new URL(tab.url).hostname) || /^chrome/.test(tab.url)) {
      ui.log("err", "This tab is not a job application. Open the job page, then press Auto Apply.");
      return this.end("skipped", "not a job page");
    }
    this.owner = this.owner || "job" + this.trace.id + Math.random().toString(36).slice(2, 6);
    if (!JpTabs.claim(this.tabId, this.owner)) { ui.log("err", "Another Auto Apply job is already running in this tab."); return this.end("skipped", "tab busy"); }
    ui.link(this.tabId, tab.title, tab.url);
    ui.provider({ type: "provider", name: "local · 0 tokens" });
    await this.send(0, "pill", { state: "running" });
    await this.send(0, "working", { on: true });
    this.grab().then((img) => img && ui.page(img));

    // Job info + local fit score (keyword overlap, no AI)
    const jd = ((await this.send(0, "page_text", { max: 15000 })).text || "");
    const head = `${tab.title} ${jd.slice(0, 600)}`;
    this.job.type = /\b(intern|internship|co-?op|summer 20\d\d)\b/i.test(head) ? "internship" : "full_time";
    const at = / at ([^|\-–]+)$/.exec(tab.title) || /^([^|\-–]+) [\-–|]/.exec(tab.title);
    const hostCo = (/^([a-z0-9-]+)\.(wd\d+\.myworkdayjobs|fa\.[a-z0-9]+\.oraclecloud|applytojob|bamboohr|recruitee)/i.exec(new URL(tab.url).hostname) || [])[1]
      || (/(?:lever\.co|greenhouse\.io|ashbyhq\.com)\/([a-z0-9-]+)/i.exec(tab.url) || [])[1];
    this.job.company = at ? at[1].trim() : hostCo ? hostCo.replace(/^\w/, (c) => c.toUpperCase()) : this.site;
    this.job.title = tab.title.replace(/^job application for /i, "").replace(/ at .*$/, "").slice(0, 80);
    const resumeT = ((this.resume && this.resume.text) || "").toLowerCase(), jdT = jd.toLowerCase();
    const need = TECH.filter((k) => jdT.includes(k)), have = need.filter((k) => resumeT.includes(k));
    const score = need.length ? Math.round((have.length / need.length) * 100) : null;
    ui.score({ score }, this.job);
    this.rec("score", { score, job_type: this.job.type, local: true });

    // Already applied? (same posting address, or same company + title, marked "I submitted" before)
    {
      const key = (u) => { try { const x = new URL(u); return (x.hostname + x.pathname).replace(/\/(apply|application)(\/.*)?$/i, "").replace(/\/$/, "").toLowerCase(); } catch { return ""; } };
      const { agentRuns = [] } = await chrome.storage.local.get("agentRuns");
      const here = key(tab.url), co = nrm(this.job.company), ti = nrm(this.job.title);
      const prev = agentRuns.find((r) => r.status === "submitted" && ((here && key(r.url) === here) || (co && ti && nrm((r.job || {}).company) === co && nrm((r.job || {}).title) === ti)));
      if (prev) {
        const [a] = await ui.ask([{ key: "_dup", text: `You already submitted ${this.job.company} · ${this.job.title} on ${new Date(prev.ts).toLocaleDateString()}. Apply again?`, options: ["Skip it", "Apply anyway"] }], false);
        if (!a || a.answer !== "Apply anyway") return this.end("skipped", "already applied");
      }
    }

    for (const fr of await this.frames()) await this.send(fr, "watch_start");
    this.deferred = [];
    let lastSig = "", stuck = 0;
    ui.stage("fill");
    for (let page = 0; page < 20; page++) {
      if (this.stopFlag) return this.end("stopped");
      await this.send(0, "cookie_decline"); // privacy first, and banners block clicks
      const form = await this.collect();
      this.rec("page", { url: form.url, fields: form.fields.length });

      // Human gates: sign in / create account / CAPTCHA
      if (form.fields.some((f) => /password/.test(nrm(f.label)) || f.kind === "password")) {
        if (!(await this.gate("Sign in or create your account in the tab (password is yours to type). I continue when the sign in page is gone.", async () => !(await this.collect()).fields.some((f) => /password/.test(nrm(f.label)) || f.kind === "password")))) return this.end("skipped", "sign in");
        continue;
      }
      if (form.captcha) {
        if (!(await this.gate("A CAPTCHA is on the page. Solve it in the tab. I continue when it is gone.", async () => !(await this.collect()).captcha))) return this.end("skipped", "captcha");
        continue;
      }
      // Step 1 on every page: resume first if this page has a resume upload control (SuccessFactors tiles, "Upload from Device" menus).
      if (this.resume && !this.resumeUploaded && (await this.ensureResume(form))) continue; // re-read: site may have autofilled from the resume

      if (this.looksLikeForm(form)) this.formSeen = true;
      if (!this.looksLikeForm(form)) {
        // Review / final page: only Submit left -> stop for the human.
        if (page > 0 && this.isFinal(form)) return this.finish(form);
        let apply = pickStart(form.buttons, APPLY_RE);
        if (apply) apply = form.buttons.find((b) => b.id === apply.id) || apply;
        const startRank = apply ? pickStart([apply], APPLY_RE).startRank : 9;
        // A start dialog ("Start Your Application": Autofill with Resume / Use My Last Application / Apply Manually) is clicked even mid flow.
        const startChoice = !!apply && ((apply.dlg && startRank < 4) || (!this.formSeen && (apply.dlg || startRank < 4)));
        // A stage with nothing left to fill (resume step done, "Autofill with Resume", info page): Continue, don't give up.
        // Forms come in stages; once we are inside the application, Next/Continue beats any Apply text.
        const stageNext = form.buttons.find((b) => b.kind === "next" && !b.blocked) || form.buttons.find((b) => NEXT_RE.test(btnText(b)) && !b.blocked);
        if (stageNext && !startChoice && (this.formSeen || this.resumeUploaded || form.progress || !apply)) {
          this.formSeen = true;
          if (!(await this.pageDone())) return this.end("stopped");
          await this.act("click", { id: stageNext.id });
          await this.wait(1800);
          continue;
        }
        // Eyes: no known Apply text -> let on-device AI pick the start button from what is visible (never Submit / social / refer).
        if (!apply && Nano.session) {
          const cands = form.buttons.filter((b) => !b.blocked && !/refer|share|sign in|log ?in|linkedin|indeed|seek|facebook|twitter|google|save job|alert|cookie|accept|decline|search|menu|back/i.test(b.text)).slice(0, 15);
          if (cands.length) {
            const r = await Nano.ask(`A job posting page. Which ONE button starts the job application? Buttons: ${cands.map((b) => JSON.stringify(b.text)).join(", ")}. Answer with the exact button text, or "none".`, { type: "object", properties: { button: { type: "string" } }, required: ["button"] });
            apply = r && cands.find((b) => nrm(b.text) === nrm(r.button || ""));
            if (apply) this.ui.log("sys", `eyes: "${apply.text}" starts the application`);
          }
        }
        if (apply && (!this.formSeen || startChoice) && page < 6) {
          const before = new Set((await chrome.tabs.query({})).map((t) => t.id));
          // Real mouse click (trusted), so sites that open the form in a new tab are not popup-blocked.
          const [afr, aid] = this.split(apply.id);
          const rr = afr === 0 ? await this.send(0, "rect", { id: aid }) : null;
          if (rr && rr.ok && rr.x > 0 && rr.y > 0) { this.ui.tool("click", { text: apply.text }); await this.wait(this.cfg.slowMs ?? 300); await this.fg(async () => { const r2 = await this.send(0, "rect", { id: aid }); await this.realClickAt(r2 && r2.ok ? r2.x : rr.x, r2 && r2.ok ? r2.y : rr.y); }); }
          else await this.act("click", { id: apply.id });
          // Apply may open in a new tab (SmartRecruiters "I'm interested", Indeed, etc.): watch up to 8s and follow it.
          // Only a tab OUR tab opened (never another batch job's tab: that mixed resumes and answers between jobs).
          let nt = null;
          const myWin = (await chrome.tabs.get(this.tabId)).windowId;
          for (let k = 0; k < 16 && !nt; k++) {
            await this.wait(500);
            nt = pickNewTab(await chrome.tabs.query({}), before, { me: this.owner, myTabId: this.tabId, myWindowId: myWin, owners: JpTabs.owners, running: JpTabs.running(), shared: !!this.opts.shared });
          }
          if (nt && !JpTabs.claim(nt.id, this.owner)) nt = null;
          if (nt) {
            await this.detach();
            this.tabId = nt.id;
            try { await chrome.tabs.update(nt.id, { active: true }); } catch {}
            for (let k = 0; k < 20; k++) { const t = await chrome.tabs.get(nt.id); if (t.status === "complete") break; await this.wait(500); }
            await this.wait(900);
            this.ui.link(nt.id, nt.title || "application", nt.url || "");
            this.ui.log("sys", "application opened in a new tab, following it");
            await this.ensureInjected();
            for (const fr of await this.frames()) await this.send(fr, "watch_start");
          }
          continue;
        }
        // Lazy forms: scroll once and look again before asking.
        if (!this.scrolledForForm) { this.scrolledForForm = true; await this.act("scroll", { direction: "down" }); await this.wait(900); continue; }
        if (!(await this.gate("I can't find the application form. Open it in the tab (click Apply). I continue when the form shows.", async () => (await this.collect()).fields.some((f) => f.kind !== "file" || f.label)))) return this.end("skipped", "no form");
        continue;
      }

      // Education blocks: 1st school field = KNOW.education[0], 2nd = KNOW.education[1]. Fields after a school belong to its block.
      let schools = 0, org = null;
      for (const f of form.fields) {
        const L = nrm(f.label);
        // Work / school block: remember the employer or school typed above, so its Country / State / City follow it.
        if (/company|employer|organi[sz]ation name|school|university|college|institution/.test(L) && !/country|state|province|city|type|industry|phone|address|email/.test(L)) {
          const v = f.value && !/^(select|no selection|choose)/i.test(f.value) ? f.value : (/school|university|college|institution/.test(L) ? KNOW.education[Math.min(schools, 1)].school : "");
          org = v ? KNOW.places.find((p) => p.re.test(v)) || null : null;
        }
        // Only short location labels ("Employer Country", "School State", "City"), never questions like "right to work in the United States?".
        if (org && /\b(country|state|province|city|location)\b/.test(L) && L.length < 40 && !/\?|united states|citizen|nationality|birth|residen|home|phone|current location|mailing|permanent/.test(L)) f._place = org;
        if (/undergrad|bachelor/.test(L)) { f._edu = 1; continue; }
        if (/graduate school|master|current program/.test(L)) { f._edu = 0; continue; }
        if (/school|university|college|institution/.test(L) && !/high school/.test(L)) f._edu = Math.min(schools++, 1);
        else if (/degree|major|field of study|discipline|graduat|gpa|grade|^from|^to\b|start date|end date|attended/.test(L)) f._edu = Math.max(schools - 1, 0);
      }

      // Fill everything known, collect unknowns
      const unknown = [];
      for (const f of form.fields) {
        if (this.stopFlag) return this.end("stopped");
        if (this.keepAsIs(f, form)) continue; // already filled by me or by you: never change it again
        if (this.isFilled(f)) continue;
        const want = this.resolve(f);
        if (want === null) {
          if (f.required || (f.kind === "textarea" && ESSAY_RE.test(nrm(f.label)))) unknown.push(f);
          else this.deferred.push(f.label.slice(0, 120));
          continue;
        }
        if (want.skip || want.human) continue;
        if (want.ask) { unknown.push(f); continue; }
        const ok = await this.apply(f, want);
        if (ok) this.markDone(f, form);
        if (!ok && f.required) unknown.push(f);
      }

      // Think before asking: on-device AI answers what the facts clearly cover; essays get a draft.
      if (unknown.length && Nano.warming && !Nano.session) await Promise.race([Nano.warming, this.wait(20000)]);
      for (const f of unknown.slice()) {
        if (this.stopFlag) break;
        const L = nrm(f.label);
        if (f.kind === "textarea" || (f.kind === "text" && ESSAY_RE.test(L) && L.length > 40)) {
          f._draft = (Nano.session && (await Nano.ask(this.essayPrompt(f, jd)))) || templateEssay(f.label, this.job, this.resume && this.resume.text, jd);
          this.ui.log("sys", `drafted answer for "${f.label.slice(0, 50)}" (${Nano.session ? "on-device AI" : "template"})`);
          continue;
        }
        if (!Nano.session) continue;
        const opts = this.optionTexts(f).filter((o) => o && !/^(select|choose)/i.test(o));
        const r = await Nano.ask(this.thinkPrompt(f, opts), { type: "object", properties: { answer: { type: "string" }, confident: { type: "boolean" } }, required: ["answer", "confident"] });
        // On-device AI sometimes answers with the schema word ("Confident", "true"). Reject that; for dropdowns the answer must be a real option.
        // Grounded or nothing: a choice must be a real option, free text must be in the facts. Unknown stays unknown (asked).
        if (r && r.confident && groundedAnswer(f.label, r.answer, this.facts(), opts)) {
          if (await this.apply(f, this.shape(f, r.answer)) && this.markDone(f, form)) {
            this.ui.log("sys", `on-device AI answered "${f.label.slice(0, 40)}" → ${r.answer}`);
            this.rec("nano", { q: f.label, a: r.answer });
            unknown.splice(unknown.indexOf(f), 1);
          }
        }
      }

      // Doubts: asked in the panel with their real options; your pick is filled in at once (drafts offered as "Use draft").
      if (unknown.length) {
        await this.needInput(unknown, form);
        if (this.stopFlag) return this.end("stopped");
      }
      await this.learnFromHuman();

      // Next page or finish
      const after = await this.collect();
      const sig = sigOf(after);
      const next = after.buttons.find((b) => b.kind === "next" && !b.blocked) || after.buttons.find((b) => NEXT_RE.test(btnText(b)) && !b.blocked);
      if (next) {
        if (sig === lastSig && ++stuck >= 1) {
          const fixed = await this.fixBlockers(after);
          if (!fixed && stuck >= 2) {
            const errs = after.errors.join("; ").slice(0, 300);
            if (!(await this.gate(`Workday still blocks Next${errs ? ": " + errs : ""}. I couldn't find which field. Fix that one field in the tab (I'll learn it). I continue when the errors are gone or the page moves on.`, async () => { const a = await this.collect(); return sigOf(a) !== sig || (!a.errors.length && !a.invalid.length); }))) return this.end("skipped", "stuck");
            stuck = 0;
          }
          if (fixed) { if (!(await this.pageDone())) return this.end("stopped"); await this.act("click", { id: next.id }); await this.wait(1800); }
          continue;
        }
        if (sig !== lastSig) stuck = 0;
        lastSig = sig;
        if (!(await this.pageDone())) return this.end("stopped");
        await this.act("click", { id: next.id });
        await this.wait(1800);
        continue;
      }
      // No Next. Only call it the end when a Submit is really on screen and the step counter (if any) says last step.
      if (this.isFinal(after)) return this.finish(after);
      const pr = after.progress ? ` (step ${after.progress.cur} of ${after.progress.total})` : "";
      if (!(await this.gate(`I can't tell the Next button on this page${pr}, and it is not the final Submit page. Click Next yourself; I continue on the next page.`, async () => sigOf(await this.collect()) !== sig))) return this.end("skipped", "no next");
      continue;
    }
    return this.end("error", "too many pages");
  }

  // Is this an application form step, or a job posting / landing page that only has stray inputs (search box, newsletter)?
  looksLikeForm(form) {
    const real = (form.fields || []).filter((f) => {
      const L = nrm(f.label);
      if (f.kind === "file") return true;
      if (!L) return false;
      return !/search|keyword|find jobs|job title or|filter|sort by|subscribe|newsletter|job alert|talent community|language|select language/.test(L);
    });
    if (!real.length) return false;
    const PERSONAL = /first name|last name|full name|e.?mail|phone|resume|\bcv\b|address|city|zip|linkedin|authori|sponsor|gender|veteran|disabilit|hear about|school|degree|employer/;
    return real.some((f) => f.required || f.kind === "file" || PERSONAL.test(nrm(f.label))) || real.length >= 3;
  }

  // Page refused to advance: find the empty/invalid required fields, retry them, else ask the exact question with real options.
  async fixBlockers(form) {
    this.fixTries = this.fixTries || {};
    const consent = form.fields.filter((f) => f.kind === "checkbox" && f.required && !f.checked && /terms|consent|agree|acknowledg|certify/i.test(f.label));
    if (consent.length && form.fields.every((f) => f.kind === "checkbox" || this.isFilled(f) || !f.required)) {
      const lab = consent[0].label;
      return !!(await this.gate(`Tick this yourself (consent is human only): "${lab.slice(0, 120)}". I continue once it is ticked.`, async () => (await this.collect()).fields.some((f) => f.label === lab && f.checked)));
    }
    const bad = form.fields.filter((f) => !this.keepAsIs(f, form) && !this.isFilled(f) && f.kind !== "checkbox" && (f.required || form.invalid.includes(f.id) || (f.options || []).some((o) => form.invalid.includes(o.id))));
    if (!bad.length) return false;
    const ask = [];
    for (const f of bad) {
      const n = (this.fixTries[f.label] = (this.fixTries[f.label] || 0) + 1);
      const want = this.resolve(f);
      if (n <= 2 && want && !want.ask && !want.skip && !want.human && (await this.apply(f, want))) { this.markDone(f, form); continue; }
      ask.push(f); // tried twice already (or unknown): ask the human with the real options
    }
    if (ask.length) await this.needInput(ask, form);
    await this.learnFromHuman();
    return true;
  }

  // ---------- doubts: asked in the panel, answered in the panel ----------
  // Each doubt shows its real options (and a text box). Your click fills that field in the tab at once; you never go to the form.
  // The job waits until every required doubt is answered or skipped, then continues. Optional ones can be left.
  async needInput(fields, form) {
    const items = [];
    for (const f of fields) {
      let opts = this.optionTexts(f);
      if (!opts.length && ["combobox", "select"].includes(f.kind)) {
        try { const r = JSON.parse(await this.act("list_options", { id: f.id })); opts = r.options || []; } catch {}
      }
      opts = opts.filter((o) => o && !/^(select|choose|please select|--)/i.test(o)).slice(0, 12);
      items.push({ id: f.id, field: f, label: f.label.replace(/\s*\*\s*$/, "").slice(0, 160), required: !!f.required, options: opts, draft: f._draft || "", status: "" });
    }
    const show = (waiting) => this.ui.needs && this.ui.needs(items, (id, ans) => this.answerNeed(items, id, ans, form, show), waiting);
    const open = () => items.filter((x) => x.required && x.status !== "done" && x.status !== "skipped");
    this.ui.stage("ask");
    await this.send(0, "working", { on: true, text: "Answer in the panel; I fill it in" });
    show(open().length > 0);
    // Wait for your answers (required ones); a page check every 5 s also catches anything that got filled another way.
    const sig = sigOf(form);
    for (let k = 1; open().length && !this.stopFlag; k++) {
      await this.wait(1000);
      if (k % 5) continue;
      let now;
      try { now = await this.collect(); } catch { break; }
      let changed = false;
      for (const x of open()) { const f = now.fields.find((y) => nrm(y.label) === nrm(x.field.label)); if (!f || this.isFilled(f)) { x.status = "done"; changed = true; } }
      if (changed) show(open().length > 0);
      if (sigOf(now) !== sig && !now.fields.some((y) => items.some((x) => nrm(x.field.label) === nrm(y.label)))) break; // page moved on
    }
    for (const x of items) if (x.status !== "done" && !x.required) this.deferred.push(x.label);
    show(false);
    await this.send(0, "working", { on: true });
    this.ui.stage("fill");
    return !this.stopFlag;
  }

  // Your answer from the panel: fill the field now, remember it (this company in batch, else all jobs), show the result.
  answerNeed(items, id, answer, form, show) { // one at a time: two quick clicks never fill two dropdowns at once
    this.needQ = (this.needQ || Promise.resolve()).then(() => this._answerNeed(items, id, answer, form, show)).catch(() => {});
    return this.needQ;
  }
  async _answerNeed(items, id, answer, form, show) {
    const x = items.find((i) => i.id === id);
    if (!x || this.stopFlag || x.status === "filling") return;
    if (answer === null) { x.status = "skipped"; show(true); return; }
    x.status = "filling"; show(true);
    let ok = false;
    try { ok = await this.apply(x.field, this.shape(x.field, answer)); } catch (e) { if (e.message === Agent.STOPPED) return; }
    if (ok) {
      this.markDone(x.field, form);
      if (!x.draft) { const sc = answerScope(!!this.opts.batch, true, false, this.job.company); if (sc) await this.remember(x.field.label, answer, sc); }
      this.rec("ask", { qa: [{ q: x.label, a: answer }] });
      this.ui.log("user", `${x.label.slice(0, 60)} → ${String(answer).slice(0, 60)}`);
    }
    x.status = ok ? "done" : "failed";
    show(items.some((i) => i.required && i.status !== "done" && i.status !== "skipped"));
  }

  // ---------- learn by watching + on-device prompts ----------
  async learnFromHuman() {
    let n = 0;
    for (const fr of await this.frames()) {
      const r = await this.send(fr, "watch_get");
      for (const c of (r && r.changes) || []) {
        if (c.label) (this.humanSet = this.humanSet || new Set()).add(nrm(c.label)); // you edited it: I never overwrite it
        const pseudo = { label: c.label, kind: "text", required: true };
        const w = this.resolve(pseudo);
        if (w && !w.ask) {
          // A rule covers it. Same answer: nothing to learn. Different: you corrected me, so remember it as an override.
          const said = nrm([].concat(w.text || [], w.any || [], w.loc || []).join(" | "));
          const got = nrm(c.value);
          if (!said || said.includes(got) || got.includes(nrm(w.text || ""))) continue;
          if (/^\W*(country|state|province|city|county|zip|postal|address|street|phone|e.?mail|first name|last name)\b/.test(nrm(c.label))) continue;
          await this.remember(c.label, c.value, "override");
          n++;
          continue;
        }
        if (ESSAY_RE.test(nrm(c.label)) && c.value.length > 120) continue; // essays stay per job
        if (this.learnedFor(c.label) === c.value) continue;
        await this.remember(c.label, c.value, this.opts.batch ? "company" : "global"); // batch: typed for this job, not every job
        n++;
      }
    }
    if (n) this.ui.log("sys", `learned ${n} answer${n > 1 ? "s" : ""} from what you filled by hand`);
  }

  facts() {
    const p = this.profile || {};
    const learned = this.memory.slice(-40).map((m) => `${m.q} => ${m.a}`).join("\n");
    return `Candidate: ${p.firstName} ${p.lastName}, ${p.city}, ${p.state}. ${KNOW.summary || ""}
${this.ctx({}).gpa ? "GPA " + this.ctx({}).gpa : ""}
Saved answers:\n${learned}
Resume:\n${((this.resume && this.resume.text) || "").slice(0, 2500)}`;
  }

  thinkPrompt(f, opts) {
    return `Job application question: "${f.label}"${opts.length ? `\nOptions (answer must be exactly one of them): ${opts.join(" | ")}` : ""}
Job: ${this.job.title} at ${this.job.company} (${this.job.type}).
Answer for this candidate using ONLY these facts. If the facts do not clearly answer it, set confident to false. Never guess legal, EEO, criminal, background or salary answers.
FACTS:
${this.facts()}`;
  }

  essayPrompt(f, jd) {
    return `Write the candidate's answer to this job application question in first person, 60 to 120 words, plain text, no placeholders, honest, using only the facts below and the job description. Question: "${f.label}"
Job: ${this.job.title} at ${this.job.company}.
JOB DESCRIPTION (excerpt):
${(jd || "").slice(0, 2500)}
FACTS:
${this.facts()}`;
  }

  // ---------- helpers ----------
  async collect() {
    const out = { url: "", fields: [], buttons: [], errors: [], invalid: [], captcha: false };
    let frames = [];
    try { frames = await chrome.webNavigation.getAllFrames({ tabId: this.tabId }); } catch { frames = [{ frameId: 0, url: "" }]; }
    for (const fr of frames) {
      const r = await this.send(fr.frameId, "read_form");
      if (!r || r.error) continue;
      if (fr.frameId === 0) { out.url = r.url; out.captcha = !!r.captcha; }
      const q = (id) => `${fr.frameId}.${id}`;
      r.fields.forEach((f) => out.fields.push(Object.assign({}, f, { id: q(f.id), options: f.options && f.options.map((o) => (typeof o === "string" ? o : Object.assign({}, o, { id: q(o.id) }))) })));
      r.buttons.forEach((b) => out.buttons.push(Object.assign({}, b, { id: q(b.id) })));
      out.errors.push(...r.errors);
      (r.invalid || []).forEach((id) => out.invalid.push(`${fr.frameId}.${id}`));
    }
    if (out.fields.some((f) => f.kind === "file")) this.sawUpload = true;
    return out;
  }

  // Profile text fields: a value that doesn't match the profile (bad site autofill like City = "Negotiable") counts as empty.
  wrongProfileValue(f) {
    if (!["text", "combobox", "select"].includes(f.kind) || !f.value) return false;
    if (f._place) return !placeRe(f._place).test(f.value) || /^(select|no selection)/i.test(f.value);
    const L = nrm(f.label);
    // Country / phone country code must be the US (fixes "Aruba (+297)" style wrong picks or site autofill).
    if (/country/.test(L) && !/citizen|nationality|birth/.test(L)) {
      if (/select|choose/i.test(f.value)) return false;
      return !/united states|usa|\bus\b|\+1\b/i.test(f.value);
    }
    if (!/first name|last name|e.?mail|phone|mobile|street|address line 1|^address|\bcity\b|zip|postal|county|linkedin|github/.test(L)) return false;
    for (const [re, fn] of PROFILE) {
      if (!re.test(L)) continue;
      let exp = fn(this.profile);
      if (!exp || typeof exp === "object") return false;
      const v = nrm(f.value), e = nrm(exp);
      if (/first name|last name/.test(L)) return v !== e;
      if (/phone|mobile/.test(L)) return v.replace(/\D/g, "").slice(-10) !== e.replace(/\D/g, "").slice(-10);
      return !(v === e || v.includes(e) || (e.includes(v) && v.length >= e.length - 3));
    }
    if (/county/.test(L)) return !new RegExp(reEsc(KNOW.address.county || ""), "i").test(f.value);
    return false;
  }

  isFilled(f) {
    if (this.wrongProfileValue && this.wrongProfileValue(f)) return false;
    if (f.kind === "radio" || f.kind === "checkboxes") return (f.options || []).some((o) => o.checked);
    if (f.kind === "checkbox") return true; // single checkboxes: only touched by rules below
    if (f.kind === "file") {
      if (!f.value) return false;
      // Resume slot holding a file the site attached (not ours): replace it with the resume given to the agent.
      if (/resume|\bcv\b|curriculum/.test(nrm(f.label)) && this.resume && nrm(f.value) !== nrm(this.resume.name)) return false;
      return true;
    }
    const v = nrm(f.value);
    return !!v && !/^(select|choose|please select|select\.\.\.|none selected|0 selected|no selection)/.test(v) && v !== nrm(f.label);
  }

  // ---------- fill each field once ----------
  fieldKey(f, form) { let p = ""; try { const u = new URL(form.url); p = u.hostname + u.pathname; } catch {} return `${p}|${nrm(f.label)}|${f.kind}`; }
  markDone(f, form) { (this.touched = this.touched || new Set()).add(this.fieldKey(f, form)); return true; }
  hasValue(f) {
    if (f.kind === "radio" || f.kind === "checkboxes") return (f.options || []).some((o) => o.checked);
    if (f.kind === "checkbox") return !!f.checked;
    const v = nrm(f.value);
    return !!v && !/^(select|choose|please select|none selected|0 selected|no selection)/.test(v);
  }
  // Leave a field alone when: you edited it, or I already filled it and it still has a value the site did not flag.
  // Only a field the site marks invalid, or one that went empty, gets another try.
  keepAsIs(f, form) {
    const flagged = (form.invalid || []).includes(f.id) || (f.options || []).some((o) => (form.invalid || []).includes(o.id));
    if (flagged) return false;
    if (this.humanSet && this.humanSet.has(nrm(f.label)) && this.hasValue(f)) return true;
    if (f.kind === "file" && this.resumeUploaded && f.value && /resume|\bcv\b|curriculum/.test(nrm(f.label))) return true; // site may rename the file
    return !!(this.touched && this.touched.has(this.fieldKey(f, form)) && this.hasValue(f));
  }

  optionTexts(f) { return (f.options || []).map((o) => (typeof o === "string" ? o : o.text)); }

  ctx(f) {
    const t = (this.transcript && this.transcript.text) || "";
    const gpa = (/(?:cumulative|overall|career)?\s*GPA[^0-9]{0,25}(\d\.\d{1,3})/i.exec(t) || [])[1];
    return { type: this.job.type, required: f.required, kind: f.kind, label: nrm(f.label), gpa, fromLinkedIn: /source=linkedin|linkedin\.com/i.test(this.trace.url || ""), companyWords: this.companyWords() };
  }

  // The hiring company's name words + its own domain label (nvidia.wd5.myworkdayjobs.com -> "nvidia"), to match "NVIDIA.COM".
  companyWords() {
    const GEN = /^(inc|llc|ltd|corp|corporation|company|group|the|and|jobs|careers|career|external|site|www|apply|global|usa|com|recruiting|myworkdayjobs|greenhouse|lever|ashbyhq|wd\d+)$/;
    let host = "";
    try { host = new URL(this.trace.url || "").hostname.split(".")[0]; } catch {}
    return [...new Set(nrm(this.job.company).split(" ").concat(nrm(host)))].filter((w) => w.length >= 3 && !GEN.test(w));
  }

  // Answer for a field: rules -> learned answers -> profile. null = unknown.
  resolve(f) {
    const L = nrm(f.label);
    if (!L) return SKIP;
    // What you corrected by hand beats my rules next time (not for name / contact / location fields).
    if (f.kind !== "file" && !/^\W*(country|state|province|city|county|zip|postal|address|street|phone|e.?mail|first name|last name)\b/.test(L)) {
      const ov = this.learnedFor(f.label, "override");
      if (ov) return this.shape(f, ov);
    }
    if (f.kind === "file") {
      if (/resume|\bcv\b|curriculum/.test(L)) return { file: "resume" };
      if (/transcript|academic record|grade report/.test(L)) return this.transcript ? { file: "transcript" } : (f.required ? null : SKIP);
      if (/cover.?letter|coverletter/.test(L)) return f.required ? null : SKIP;
      // Unlabeled upload box (Workday "Select files", "Drop file here"): first one gets the resume.
      if (!this.resumeUploaded && !/cover|letter|additional|other|portfolio|writing sample/.test(L)) return { file: "resume" };
      return f.required ? null : SKIP;
    }
    const c = this.ctx(f);
    if (f._place) {
      const P = f._place;
      if (/country/.test(L)) return /united states/i.test(P.country) ? { any: ["United States of America", "United States", "USA", "US"], text: "United States", search: "United States" } : { any: [P.country], text: P.country, search: P.country };
      if (/state|province/.test(L)) return { any: [P.state], text: P.state, search: P.state.split(" ")[0] };
      if (/city|location/.test(L)) return { text: P.city };
    }
    if (f._edu === 0 && /school|university|college|institution/.test(L) && !/state|country|city|type/.test(L)) return schoolWant(KNOW.education[0]);
    if (f._edu === 1 && !/highest|pursuing|currently/.test(L)) {
      const u = KNOW.education[1];
      if (/school|university|college|institution/.test(L)) return schoolWant(u);
      if (/major|field of study|discipline|area of study/.test(L)) return { any: [u.major, ...(u.majorAlt || [])], text: u.major, search: u.major.split(" ")[0] };
      if (/degree/.test(L)) return { any: ["Bachelor of Technology", "B.Tech", "Bachelor's Degree", "Bachelor's", "Bachelors", "Bachelor of Engineering", "BS", "Bachelor"], text: "Bachelor's Degree", search: "Bachelor" };
      if (/gpa|grade/.test(L)) return { text: u.gpa };
      if (/^from|start|attended from/.test(L)) return f.kind === "date" ? { date: toDate(u.start) } : { text: u.start };
      if (/^to\b|end|graduat|completion|attended to/.test(L)) return f.kind === "date" ? { date: toDate(u.end) } : { text: u.end };
    }
    if (f.kind === "date") {
      if (/graduat|end|completion|to\b|expected/.test(L)) return { date: toDate(this.profile.eduEnd || KNOW.education[0].end) };
      if (/(education|school|degree).{0,20}start|from\b|start date.{0,20}(education|school)/.test(L) && this.profile.eduStart) return { date: toDate(this.profile.eduStart) };
      if (/start|available|availability|join/.test(L)) return { date: toDate(c.type === "internship" ? KNOW.available.internship : KNOW.available.fulltime) };
      if (/birth|dob/.test(L)) return null;
      const learnedD = this.learnedFor(f.label);
      return learnedD ? { date: toDate(learnedD) || learnedD } : null;
    }
    for (const [re, fn] of RULES) if (re.test(L)) return this.shape(f, fn(c));
    // Learned answers never decide location / contact fields: "* Country = India" learned on a work block once must not fill your home country.
    const LOC = /^\W*(country|state|province|city|county|zip|postal|address|street|phone|e.?mail|first name|last name)\b/.test(L) || /^\W*(country|state|city)\W*$/.test(L);
    const learned = LOC ? null : this.learnedFor(f.label);
    if (learned) return this.shape(f, learned);
    // Brain: same meaning as a known question ("family at the company" = "close relationship with an employee") -> same answer.
    const it = LOC ? null : intentOf(f.label);
    if (it) { this.ui.log("sys", `thought: "${f.label.slice(0, 50)}" means ${it.id.replace(/_/g, " ")} → ${it.answer}`); return this.shape(f, it.answer); }
    if (!["radio", "checkboxes", "checkbox"].includes(f.kind) || f.kind === "select") {
      for (const [re, fn] of PROFILE) if (re.test(L)) { const v = fn(this.profile); return v ? this.shape(f, v) : null; }
    }
    if (f.kind === "checkbox") return SKIP;
    if (f.kind === "textarea" && !f.required && !ESSAY_RE.test(L)) return SKIP;
    return null;
  }

  learnedFor(label, only) {
    const c = "company:" + (this.job.company || "").toLowerCase();
    let best = null, bs = 0;
    for (const m of this.memory) {
      if (only ? m.scope !== only : m.scope && m.scope !== "global" && m.scope !== this.job.type && m.scope !== c) continue;
      const s = Math.max(sim(m.q, label), sameMeaning(m.q, label) ? 0.9 : 0); // your answer to a same-meaning question counts
      if (s > bs) { bs = s; best = m; }
    }
    return bs >= 0.75 ? best.a : null;
  }

  shape(f, v) {
    if (v === null || v === undefined) return null;
    // "(MM/YY)" / "(MM/YYYY)" in the question: write dates that way ("May 2027" -> "05/27").
    if (typeof v === "string" && /mm\s*\/\s*yy/i.test(f.label || "") && !/^\s*\d{1,2}\s*\/\s*\d{2,4}\s*$/.test(v) && !isNaN(new Date(v))) {
      const d = new Date(v), mm = String(d.getMonth() + 1).padStart(2, "0");
      v = /mm\s*\/\s*yyyy/i.test(f.label) ? `${mm}/${d.getFullYear()}` : `${mm}/${String(d.getFullYear()).slice(2)}`;
    }
    if (typeof v === "object") return v;
    return { text: String(v), any: [String(v)] };
  }

  // Pick the option that matches the wanted answer.
  pick(options, want) {
    const texts = options.map((o) => nrm(typeof o === "string" ? o : o.text));
    if (want.decline || want.fallback) {
      const d = texts.findIndex((t) => DECLINE_RE.test(t));
      if (d >= 0) return d;
      if (!want.fallback) return -1;
    }
    if (want.degree === "master") { const m = masterPick(options); if (m >= 0) return m; } // MS / M.S. / Master / Masters / Master's / Master of Science
    const cands = [].concat(want.fallback || want.any || [want.text || want.loc]).filter(Boolean).map(nrm);
    for (const c of cands) {
      if (c === "yes" || c === "no") {
        const i = texts.findIndex((t) => !/^no (selection|option|preference)s?$|^none selected$/.test(t) && (t === c || t.startsWith(c + " ") || (c === "no" && /^no\b/.test(t))));
        if (i >= 0) return i;
        continue;
      }
      let i = texts.findIndex((t) => t === c);
      if (i < 0) {
        const wb = (hay, needle) => new RegExp(`(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(hay);
        const hits = texts.map((t, k) => [t, k]).filter(([t]) => wb(t, c) || (c.length > 3 && t.length > 3 && wb(c, t)));
        hits.sort((a, b) => a[0].length - b[0].length); // shortest: "united states" before "united states minor outlying islands"
        i = hits.length ? hits[0][1] : -1;
      }
      if (i >= 0) return i;
    }
    // Options are sentences ("I do not have relatives working here"): pick by meaning (the one negative / positive option).
    const yn = [].concat(want.any || [], want.text || []).find((x) => /^(yes|no)\b/i.test(String(x)));
    if (yn) return polarityPick(options, yn);
    return -1;
  }

  // Fill one field. If the site re-rendered and the id went stale ("Field not found"), find the same field again and retry once.
  async apply(f, want) {
    this.staleHit = false;
    const ok = await this._apply(f, want);
    if (ok || !this.staleHit || this.stopFlag) return ok;
    const fresh = (await this.collect()).fields.find((x) => x.kind === f.kind && nrm(x.label) === nrm(f.label) && x.id !== f.id);
    if (!fresh) return false;
    this.ui.log("sys", `page re-rendered, retrying "${f.label.slice(0, 40)}"`);
    Object.assign(f, fresh);
    return this._apply(f, want);
  }

  async _apply(f, want) {
    if (!want) return false;
    // Date typed into a text box that rejects "January 10, 2027": retry 01/10/2027, then 2027-01-10.
    if (want.text && f.kind === "text" && /date|available|availability|start/.test(nrm(f.label))) {
      const d = new Date(want.text);
      if (!isNaN(d)) {
        const mm = String(d.getMonth() + 1).padStart(2, "0"), dd = String(d.getDate()).padStart(2, "0"), yy = d.getFullYear();
        for (const v of [want.text, `${mm}/${dd}/${yy}`, `${yy}-${mm}-${dd}`]) {
          if (!this.ok(await this.act("fill", { id: f.id, value: v }))) continue;
          await this.wait(500); // some date boxes clear a format they don't accept a moment later
          const [fr, id] = this.split(f.id);
          const now = await this.send(fr, "rect", { id });
          if (now && !now.error && (now.value || "").trim()) return true;
        }
        return false;
      }
    }
    if (want.file) {
      const doc = want.file === "transcript" ? this.transcript : this.resume;
      if (!doc) return false;
      if (f.value && f.removeId && nrm(f.value) !== nrm(doc.name)) { // site attached another file: remove it first
        await this.act("remove_file", { id: f.id, file: f.value }, { id: f.removeId.split(".").pop() }, "clear_file");
      }
      const okUp = this.ok(await this.actUpload(f.id, want.file, doc)); // verified: the site shows our file
      if (okUp && want.file === "resume") this.resumeUploaded = true;
      return okUp;
    }
    if (want.date) return this.ok(await this.act("set_date", { id: f.id, value: want.date }));
    if (f.kind === "radio" || f.kind === "checkboxes") {
      const i = await this.think(f, f.options.map((o) => o.text), want);
      if (i < 0) return false;
      return this.ok(await this.act("check", { id: f.options[i].id, checked: true }));
    }
    if (f.kind === "checkbox") {
      if (want.human || want.skip) return true;
      const yes = /^yes/.test(nrm(want.text || (want.any || [])[0]));
      return this.ok(await this.act("check", { id: f.id, checked: yes }));
    }
    if (f.kind === "select") {
      const i = await this.think(f, f.options.map((o) => (typeof o === "string" ? o : o.text)), want);
      if (i < 0) return false;
      const okSel = this.ok(await this.act("choose", { id: f.id, option: f.options[i] }));
      if (okSel && want.payBasis) this.payBasis = want.payBasis;
      return okSel;
    }
    // Address / city boxes with suggestions: type the full text, close the suggestion list.
    // Only for real free text boxes (address, city). Yes/No dropdowns (Greenhouse react-select) also have an <input>, they go to trustedChoose.
    if (f.kind === "combobox" && f.input && /address|street|\bcity\b|town|zip|postal|location/.test(nrm(f.label)) && !want.loc && !want.decline && !want.fallback && want.text && (!want.any || (want.any.length === 1 && want.any[0] === want.text))) {
      const r = this.ok(await this.act("fill", { id: f.id, value: want.text }));
      await this.act("press_key", { id: f.id, key: "Escape" });
      if (r) return r;
    }
    if (f.kind === "combobox" && !want.loc && this.split(f.id)[0] === 0) {
      if (await this.trustedChoose(f, want)) return true;
    }
    if (f.kind === "combobox" || want.loc) {
      const opt = want.loc || want.text || (want.any || [])[0];
      const search = want.search || String(opt).split(/[ ,]/)[0];
      if (want.decline || want.fallback) {
        const j = JSON.parse(await this.act("choose", { id: f.id, option: "Decline to self identify", search: "" }));
        if (j.ok) return true;
        const list = (j.options || []).filter((o) => !/^no (options|items|results)/i.test(o));
        const i = this.pick(list, want);
        return i >= 0 ? this.ok(await this.act("choose", { id: f.id, option: list[i], search: "" })) : false;
      }
      // 1) open the list without typing and pick from everything shown (fixes "No options" after a bad search word)
      let j = want.loc ? { ambiguous: true, options: [] } : JSON.parse(await this.act("choose", { id: f.id, option: opt, search: "" }));
      if (j.ok) return true;
      if (j.more) return this.nested(f, j, want);
      let list = (j.options || []).filter((o) => !/^no (options|items|results)/i.test(o));
      // 2) long / async lists (location, school): type a short search word
      if (!list.length || (j.ambiguous && this.pick(list, want) < 0)) {
        // Try each search word in order (school short name, then other names, then "Other").
        for (const term of want.searches || [search]) {
          j = JSON.parse(await this.act("choose", { id: f.id, option: term === search ? opt : term, search: term }));
          if (j.ok) return true;
          if (j.more) return this.nested(f, j, want);
          list = (j.options || []).filter((o) => !/^no (options|items|results)/i.test(o));
          if (list.length && this.pick(list, want) >= 0) break;
        }
      }
      const i = this.pick(list, want);
      if (i >= 0) {
        j = JSON.parse(await this.act("choose", { id: f.id, option: list[i], search: want.loc || f.multi ? search : "" }));
        if (j.ok || j.more) return this.nested(f, j, want);
      }
      // 3) location: plain text box with autocomplete -> type the full text
      if (want.loc) return this.ok(await this.act("fill", { id: f.id, value: want.loc }));
      return false;
    }
    if (want.decline || want.fallback) return false;
    if (want.salary) {
      const hourly = this.payBasis === "hourly" || /hour|hourly|per hr|\/hr/i.test(f.label) || (this.job.type === "internship" && this.payBasis !== "yearly");
      const seq = hourly ? ["$30-$40", "$35", "35"] : ["$100000-$125000", "$110000", "110000"];
      for (const v of seq) if (this.ok(await this.act("fill", { id: f.id, value: v }))) return true;
      return false;
    }
    const text = want.text || want.loc || (want.any || [])[0];
    if (!text) return false;
    return this.ok(await this.act("fill", { id: f.id, value: text }));
  }

  // Look at the options, decide, explain. Returns option index or -1.
  async think(f, options, want) {
    const clean = options.filter((o) => o && !/^(--|select|choose|please select)/i.test(o.trim()));
    let i = this.pick(options, want), why = "rule";
    if (i < 0 && Nano.session && clean.length) {
      const r = await Nano.ask(this.thinkPrompt(f, clean), { type: "object", properties: { answer: { type: "string" }, confident: { type: "boolean" } }, required: ["answer", "confident"] });
      if (r && r.confident && groundedAnswer(f.label, r.answer, this.facts(), clean)) { i = options.findIndex((o) => nrm(o) === nrm(r.answer)); why = "on-device AI"; }
    }
    this.ui.log("sys", `${f.label.slice(0, 45)}: saw ${clean.slice(0, 6).join(" | ")}${clean.length > 6 ? " …" : ""} → ${i >= 0 ? options[i] + ` (${why})` : "unsure, will ask"}`);
    return i;
  }

  // ---------- real mouse input via Chrome debugger (Workday ignores synthetic clicks) ----------
  async cdp(method, params) {
    if (this.stopFlag && /^(Input|DOM\.setFileInputFiles)/.test(method)) return false; // stopped: no more clicks / typing / uploads
    if (!this.dbg) {
      try { await chrome.debugger.attach({ tabId: this.tabId }, "1.3"); } catch (e) { if (!/already attached/i.test(e.message)) return false; }
      this.dbg = true;
      // Page acts as focused even when its window is not (parallel jobs side by side): dropdowns and blur handlers keep working.
      try { await chrome.debugger.sendCommand({ tabId: this.tabId }, "Emulation.setFocusEmulationEnabled", { enabled: true }); } catch {}
      try { await chrome.debugger.sendCommand({ tabId: this.tabId }, "Page.setWebLifecycleState", { state: "active" }); } catch {} // background tab: never frozen mid run
    }
    try { await chrome.debugger.sendCommand({ tabId: this.tabId }, method, params); return true; } catch { return false; }
  }
  async realClickAt(x, y) {
    await this.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    return this.cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
  async realKey(key) {
    const code = { Escape: 27, Enter: 13, ArrowDown: 40, Backspace: 8 }[key];
    await this.cdp("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: code });
    return this.cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code });
  }

  trustedChoose(f, want) { return this.fg(() => this._trustedChoose(f, want)); }
  async _trustedChoose(f, want) {
    await this.wait(this.cfg.slowMs ?? 300);
    const [fr, id] = this.split(f.id);
    const box = await this.send(fr, "rect", { id });
    if (!box || box.error) { if (box && /not found/i.test(box.error)) this.staleHit = true; return false; }
    this.ui.tool("choose", { option: want.text || (want.any || [])[0] || "decline" });
    let open0 = (await this.send(fr, "open_options", {})).options || [];
    if (open0.length) { // another dropdown's list is still open (phone codes): close it first
      await this.realKey("Escape"); await this.send(fr, "blur", {}); await this.wait(400);
      open0 = (await this.send(fr, "open_options", {})).options || [];
    }
    const base = new Set(open0.map((o) => o.text)); // lists already on screen
    const freshOnly = (l) => { const n = l.filter((o) => !base.has(o.text)); return n.length ? n : l; };
    if (!(await this.realClickAt(box.x, box.y))) return false;
    if (f.multi && want.search) { // Workday multiselect: type, Enter, results appear
      await this.cdp("Input.insertText", { text: want.search });
      await this.wait(600);
      await this.realKey("Enter");
      // Search hid everything ("No Items"): clear it so the full category list is back.
      if (!((await this.send(fr, "open_options", { wait: 500 })).options || []).length) { for (let k = 0; k < want.search.length; k++) await this.realKey("Backspace"); await this.wait(400); }
      // Multi select (Greenhouse react-select, Workday): Enter already added the chip? Then stop, never add a 2nd one.
      const v = await this.send(fr, "rect", { id });
      if (v && !v.error && v.value && this.pick([v.value], want) >= 0) {
        await this.realKey("Escape");
        this.ui.result("choose", JSON.stringify({ ok: true, selected: v.value }));
        this.rec("tool", { name: "choose_trusted", args: { label: f.label }, res: v.value });
        return true;
      }
    }
    let list = freshOnly((await this.send(fr, "open_options", { wait: 800 })).options || []);
    if (!list.length) { await this.realKey("ArrowDown"); list = freshOnly((await this.send(fr, "open_options", { wait: 500 })).options || []); }
    // Eyes on the list: a phone code / country list opened for a question that is not about country -> wrong dropdown, stop.
    const isCode = (o) => /\(\+\d{1,4}\)/.test(o.text);
    const wrongList = (l) => l.filter(isCode).length > l.length / 2 && !/country|phone|code|dial/.test(nrm(f.label));
    // Another dropdown's list (phone codes) is open: close it, unfocus, click this field again. Up to 3 tries.
    for (let t = 0; t < 3 && wrongList(list); t++) {
      await this.realKey("Escape"); await this.send(fr, "blur", {}); await this.wait(500);
      const b2 = await this.send(fr, "rect", { id, container: t > 0 });
      if (b2 && b2.ok) await this.realClickAt(b2.x, b2.y);
      list = (await this.send(fr, "open_options", { wait: 800 })).options || [];
      if (!wrongList(list)) this.ui.log("sys", "closed a phone code list, reopened this field");
    }
    if (wrongList(list)) list = list.filter((o) => !isCode(o));
    if (!list.length) { await this.realKey("Escape"); await this.send(fr, "blur", {}); this.ui.result("choose", JSON.stringify({ error: "wrong list opened (phone codes)" })); return false; }
    let picked = null;
    for (let level = 0; level < 4 && list.length; level++) { // up to 3 nested clicks + leaf (Source › Website › Careers)
      let i = level === 0 ? await this.think(f, list.map((o) => o.text), want) : this.pick(list.map((o) => o.text), want);
      if (i < 0 && level > 0) i = subFallback(list.map((o) => o.text), f.label, this.companyWords ? this.companyWords() : []); // "Website ›" chosen: take its career/site row
      if (i < 0) { // never pick blindly
        await this.realKey("Escape"); this.ui.result("choose", JSON.stringify({ ambiguous: true, options: list.map((o) => o.text) })); return false; }
      picked = list[i].text;
      await this.realClickAt(list[i].x, list[i].y);
      // Category with a sub list (Workday "Job Sites ›" -> "LinkedIn"): keep going to a leaf. This also covers multi
      // selects, which used to stop at the category and leave "required and must have a value".
      const after = freshOnly((await this.send(fr, "open_options", { wait: 700 })).options || []);
      const sub = subOptions(list, after, picked);
      if (sub) { this.ui.log("sys", `${picked} › opened, choosing inside it`); list = sub; continue; }
      if (f.multi) await this.realKey("Escape"); // leaf chosen; multi select menus stay open
      break;
    }
    const now = await this.send(fr, "rect", { id });
    const ok = !!picked && now && !now.error && !!(now.value || "").trim() && !/^select one|^select\W*$|^choose|^please select|0 items? selected/i.test((now.value || "").trim());
    this.ui.result("choose", JSON.stringify(ok ? { ok: true, selected: picked } : { error: "value did not stick" }));
    if (ok && want.payBasis) this.payBasis = want.payBasis;
    this.rec("tool", { name: "choose_trusted", args: { label: f.label }, res: ok ? picked : "failed" });
    return ok;
  }

  // Follow nested option lists (Workday "Job Board" -> "LinkedIn") up to 2 levels.
  async nested(f, j, want) {
    for (let level = 0; level < 2 && j && j.more; level++) {
      const i = this.pick(j.options, want);
      if (i < 0) return false; // never pick blindly (that is how "Aruba" happened)
      j = JSON.parse(await this.act("pick_open", { id: f.id, option: j.options[i] }, { option: j.options[i] }));
    }
    return !!(j && j.ok);
  }

  ok(r) {
    try {
      const j = JSON.parse(r);
      if (j.error || j.ambiguous || j.more) return false;
      if (j.value_now !== undefined && String(j.value_now).trim() === "") return false; // field rejected the text
      return true;
    } catch { return false; }
  }

  // Run one page tool, show it in the panel like the AI agent does, record it.
  async act(name, args, payload, tool) {
    await this.wait(this.cfg.slowMs ?? 300); // slow mode: let the page settle, human can follow along
    this.ui.tool(name, args);
    const [fr, id] = this.split(args.id);
    const res = JSON.stringify(await this.send(fr, tool || name, payload || Object.assign({}, args, { id })));
    this.ui.result(name, res);
    this.rec("tool", { name, args: Object.assign({}, args, { base64: undefined }), res: res.slice(0, 300) });
    if (/"error"/.test(res)) this.needEyes = true;
    if (/Field not found|not found\. (Snapshot|Use ids)/i.test(res)) this.staleHit = true;
    this.grab().then((img) => img && this.ui.page(img));
    return res;
  }

  wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

  // Human step (sign in, CAPTCHA, consent, a field I can't fix). The job waits; other batch jobs keep going.
  // done(): page check polled every 2.5 s. When the page shows the step is done, the job continues by itself.
  async gate(message, done) {
    this.ui.stage("ask");
    await this.send(0, "working", { on: true, text: "Your turn here. I continue by myself when it's done" });
    const [r] = await this.waitHuman([{ key: "_pause", text: message, options: ["Done, continue", "Skip job"] }], done, "Done, continue");
    await this.send(0, "working", { on: true });
    this.rec("pause", { message, answer: r && r.answer });
    await this.learnFromHuman();
    this.ui.stage("fill");
    return !!(r && r.answer === "Done, continue") && !this.stopFlag;
  }

  // Ask card + page watcher: whichever comes first (your click, or the page showing the step is done).
  async waitHuman(questions, done, doneAnswer) {
    const key = questions[0].key;
    let settled = false;
    const card = this.ui.ask(questions, false);
    if (done && this.ui.dismiss) {
      (async () => {
        while (!settled) {
          await this.wait(900);
          if (settled) return;
          if (this.stopFlag) return this.ui.dismiss(key, questions[0].options[questions[0].options.length - 1]);
          let ok = false;
          try { ok = await done(); } catch {}
          if (ok && !settled) { this.ui.log("sys", "saw it done on the page, continuing"); return this.ui.dismiss(key, doneAnswer); }
        }
      })();
    }
    try { return await card; } finally { settled = true; }
  }

  // Page finished: wait (default 5 s) so you can look or edit, then move on. Edits you make meanwhile are learned and kept.
  async pageDone() {
    const secs = Math.round((this.cfg.pageWaitMs ?? 5000) / 1000);
    if (secs > 0) this.ui.log("sys", `page done, next in ${secs}s`);
    for (let left = secs; left > 0; left--) {
      if (this.stopFlag) return false;
      await this.send(0, "working", { on: true, text: `Page done. Next in ${left}s (edit anything now)` });
      await this.wait(1000);
    }
    await this.send(0, "working", { on: true });
    await this.learnFromHuman();
    return !this.stopFlag;
  }

  async detach() { if (this.onDbg) { try { chrome.debugger.onEvent.removeListener(this.onDbg); } catch {} this.onDbg = null; } if (this.dbg) { try { await chrome.debugger.detach({ tabId: this.tabId }); } catch {} this.dbg = false; } }

  // ---------- resume upload: click visible "Upload a Resume" / "Upload from Device", catch the file chooser, attach ours ----------
  ensureResume(form) { return this.fg(() => this._ensureResume(form)); }
  async _ensureResume(form) {
    // A file box for the resume is already on the page ("Choose a file or drop it here", "Resume/CV", unlabeled): upload there FIRST,
    // then give the site time to read it and autofill the form.
    const box = (form.fields || []).find((f) => f.kind === "file" && !f.value && (!f.label || /resume|\bcv\b|curriculum|choose a file|upload a file|drop (it|file|your)|drag|browse|select (a )?file|attach/.test(nrm(f.label))) && !/cover|letter|transcript|portfolio|additional|other/.test(nrm(f.label)));
    if (box) {
      this.ui.log("sys", "resume first: uploading, then letting the site autofill");
      const [, id] = this.split(box.id);
      const ok = this.ok(await this.actUpload(box.id, "resume", this.resume));
      if (ok) { this.resumeUploaded = true; await this.wait(3000); this.rec("tool", { name: "ensure_resume", res: "uploaded (file box)" }); return true; }
    }
    const has = (form.fields || []).some((f) => f.kind === "file" && (/resume|\bcv\b|curriculum/.test(nrm(f.label)) || !f.label));
    if (has) return false; // normal file field: handled by the fill loop
    let st = await this.send(0, "resume_status");
    if (!st || st.error || !st.mentions) return false;
    if (st.attached.some((n) => nrm(n).includes(nrm(this.resume.name)))) { this.resumeUploaded = true; return true; }
    if (!st.triggers.length && !st.device.length) return false;
    this.sawUpload = true;
    this.ui.log("sys", "resume first: opening the site's upload control");
    // Catch the native file dialog instead of letting it open.
    this.chooser = null;
    await this.cdp("Page.enable", {});
    await this.cdp("DOM.enable", {});
    await this.cdp("Page.setInterceptFileChooserDialog", { enabled: true });
    if (!this.onDbg) {
      this.onDbg = (src, method, params) => { if (src.tabId === this.tabId && method === "Page.fileChooserOpened") this.chooser = params; };
      chrome.debugger.onEvent.addListener(this.onDbg);
    }
    const tryClick = async (b) => { this.ui.tool("click", { text: b.text }); await this.realClickAt(b.x, b.y); await this.wait(700); };
    for (let step = 0; step < 3 && !this.chooser; step++) {
      const before = new Set((st.files || []).map((x) => x.id));
      const target = step === 0 ? st.triggers[0] || st.device[0] : st.device[0] || st.triggers[0];
      if (!target) break;
      await tryClick(target);
      if (this.chooser) break;
      st = await this.send(0, "resume_status");
      const fresh = (st.files || []).find((x) => !before.has(x.id) && !x.name);
      if (fresh && !st.device.length) { // an input appeared without a dialog
        const ok = this.ok(await this.actUpload("0." + fresh.id, "resume", this.resume));
        if (ok) { this.resumeUploaded = true; break; }
      }
    }
    if (this.chooser && this.chooser.backendNodeId) {
      // Best: hand the chooser's own <input> a real file (trusted, exactly what picking it by hand does).
      const path = await this.localPath(this.resume);
      if (path && (await this.cdp("DOM.setFileInputFiles", { files: [path], backendNodeId: this.chooser.backendNodeId }))) {
        this.ui.tool("upload_file", { which: "resume" });
        await this.wait(700);
        const seen = await this.send(0, "resume_status");
        const base = path.split(/[\\/]/).pop();
        if (uploadSeen({ attached: (seen && seen.attached) || [] }, base) || uploadSeen({ attached: (seen && seen.attached) || [] }, this.resume.name)) { this.resumeUploaded = true; this.ui.result("upload_file", JSON.stringify({ ok: true, via: "chooser" })); }
      }
    }
    if (!this.resumeUploaded && this.chooser && this.chooser.backendNodeId) {
      // Tag the chooser's <input>, then fill it with our resume.
      const r = await this.cdpR("DOM.resolveNode", { backendNodeId: this.chooser.backendNodeId });
      if (r && r.object) await this.cdpR("Runtime.callFunctionOn", { objectId: r.object.objectId, functionDeclaration: "function(){document.querySelectorAll('[data-jp-chooser]').forEach(e=>e.removeAttribute('data-jp-chooser'));this.setAttribute('data-jp-chooser','1')}" });
      const m = await this.send(0, "mark_upload");
      if (m && m.ok) {
        const ok = this.ok(await this.actUpload("0." + m.id, "resume", this.resume));
        if (ok) this.resumeUploaded = true;
      }
    }
    await this.cdp("Page.setInterceptFileChooserDialog", { enabled: false });
    await this.wait(900);
    const st2 = await this.send(0, "resume_status");
    if (st2 && st2.attached && st2.attached.some((n) => nrm(n).includes(nrm(this.resume.name)))) this.resumeUploaded = true;
    this.rec("tool", { name: "ensure_resume", res: this.resumeUploaded ? "uploaded" : "failed" });
    return this.resumeUploaded;
  }

  // Job over: free its resume copies, and drop resumes that are no longer needed.
  async end(status, note = "") {
    if (this.ended) return this.ended;
    const r = await super.end(status, note);
    try { await this.cleanupResumes(status); } catch (e) { console.warn("cleanup", e); }
    return r;
  }
  async cleanupResumes(status) {
    const mine = [...(this.usedCopies || [])];
    mine.forEach((k) => __jpCopyUsers[k] && __jpCopyUsers[k].delete(this));
    // "ready" = filled but you have not submitted yet: the site may still read the file at Submit, so keep the copy.
    if (status !== "ready" && mine.length) {
      const n = await jpRemoveCopies(mine);
      if (n) this.ui.log("sys", `removed ${n} local resume cop${n > 1 ? "ies" : "y"} (Downloads/jp-resumes)`);
    }
    // Submitted: this job's resume is not needed any more, unless another open job still uses it.
    if (status === "submitted" && this.resume && this.resume.name && !this.opts.keepResume) {
      const inUse = new Set((this.opts.resumesInUse && this.opts.resumesInUse()) || []);
      await storeLock(async () => {
        const st = await chrome.storage.local.get(["agentResumes", "agentResume"]);
        const list = pruneResumes(st.agentResumes || [], this.resume.name, inUse);
        if (list.length === (st.agentResumes || []).length) return;
        const upd = { agentResumes: list };
        if (st.agentResume && st.agentResume.name === this.resume.name) upd.agentResume = list[0] || null;
        await chrome.storage.local.set(upd);
        this.ui.log("sys", `removed ${this.resume.name} from saved resumes (applied)`);
      });
    }
  }

  // ---------- uploads that work on any site ----------
  // No copy of your resume is written to disk (Downloads/jp-resumes is gone): uploads go straight from memory
  // (DataTransfer on the input, then a drop on the dropzone). Old copies are still swept by jpRemoveCopies.
  localPath() { return Promise.resolve(null); }

  // CDP DOM.setFileInputFiles on the tagged input: main frame, its shadow roots, then same process iframes.
  async cdpSetFiles(token, path) {
    await this.cdp("DOM.enable", {});
    await this.cdp("Page.enable", {});
    const find = `(() => { const q = '[data-jp-up="${token}"]'; const deep = (r) => { const e = r.querySelector(q); if (e) return e; for (const n of r.querySelectorAll("*")) if (n.shadowRoot) { const x = deep(n.shadowRoot); if (x) return x; } return null; }; return deep(document); })()`;
    const ctxs = [null];
    const tree = await this.cdpR("Page.getFrameTree", {});
    const walk = (n) => (n.childFrames || []).forEach((c) => { ctxs.push(c.frame.id); walk(c); });
    if (tree && tree.frameTree) walk(tree.frameTree);
    for (const fid of ctxs) {
      let contextId;
      if (fid) { const w = await this.cdpR("Page.createIsolatedWorld", { frameId: fid, worldName: "jp-upload" }); if (!w) continue; contextId = w.executionContextId; }
      const r = await this.cdpR("Runtime.evaluate", contextId ? { expression: find, contextId } : { expression: find });
      if (r && r.result && r.result.objectId && r.result.subtype === "node") {
        if (await this.cdp("DOM.setFileInputFiles", { files: [path], objectId: r.result.objectId })) return true;
      }
    }
    return false;
  }

  // Upload ladder, each rung verified on the page: CDP real file -> DataTransfer on input -> drop on dropzone.
  async uploadDoc(fid, doc) {
    const [fr, id] = this.split(fid);
    const prep = await this.send(fr, "upload_prep", { id });
    if (!prep || !prep.ok) return { error: (prep && prep.error) || "file input not found" };
    const seen = async (name) => { await this.wait(900); return uploadSeen(await this.send(fr, "upload_check", { token: prep.token }), name); };
    const path = await this.localPath(doc);
    if (path && (await this.cdpSetFiles(prep.token, path)) && (await seen(path.split(/[\\/]/).pop()))) return { ok: true, uploaded: doc.name, via: "cdp" };
    const payload = { token: prep.token, id, name: doc.name, base64: doc.base64, mime: mimeFor(doc.name) };
    for (const mode of ["input", "drop"]) {
      const r = await this.send(fr, "upload", Object.assign({ mode }, payload));
      if (r && r.ok && (await seen(doc.name))) return { ok: true, uploaded: doc.name, via: mode };
    }
    return { error: `site did not accept ${doc.name}` };
  }

  async actUpload(fid, which, doc) {
    await this.wait(this.cfg.slowMs ?? 300);
    this.ui.tool("upload_file", { id: fid, which });
    const res = JSON.stringify(await this.uploadDoc(fid, doc));
    this.ui.result("upload_file", res);
    this.rec("tool", { name: "upload_file", args: { id: fid, which }, res: res.slice(0, 300) });
    if (/"error"/.test(res)) this.needEyes = true;
    return res;
  }

  async cdpR(method, params) {
    if (!(await this.cdp("Runtime.enable", {}))) return null;
    try { return await chrome.debugger.sendCommand({ tabId: this.tabId }, method, params); } catch { return null; }
  }

  // ---------- eyes: look at the page before handing over (DOM check + screenshot to on-device AI when it can see) ----------
  async look(form) {
    const issues = [];
    if (this.resume && !this.resumeUploaded) {
      const st = await this.send(0, "resume_status");
      const seen = st && st.attached && st.attached.some((n) => nrm(n).includes(nrm(this.resume.name)));
      if (seen) this.resumeUploaded = true;
      else if (st && st.mentions && (st.triggers.length || st.device.length)) issues.push("resume not uploaded");
    }
    const img = await this.grab();
    if (img && Nano.session && (await Nano.canSee())) {
      const v = await Nano.see(img, "This is a screenshot of a job application form. Answer JSON. resumeMissing: true if a resume/CV upload box is visible and still empty (shows 'Upload a Resume', 'Attach', '+', no file name). errors: short list of visible red error messages or required fields that are still empty. Do not guess.",
        { type: "object", properties: { resumeMissing: { type: "boolean" }, errors: { type: "array", items: { type: "string" } } }, required: ["resumeMissing", "errors"] });
      if (v) {
        this.rec("eyes", v);
        // Screenshot opinion is advice only; the page itself (file name shown / upload done) decides.
        (v.errors || []).slice(0, 3).forEach((e) => issues.push(String(e).slice(0, 100)));
        this.ui.log("sys", `eyes: ${v.resumeMissing ? "resume box looks empty" : "resume looks attached"}${(v.errors || []).length ? "; " + v.errors.slice(0, 2).join("; ") : ""}`);
      }
    }
    return issues;
  }

  isFinal(form) {
    const b = form.buttons || [];
    if (b.some((x) => x.kind === "next" && !x.blocked)) return false;
    if (form.progress && form.progress.cur < form.progress.total) return false;
    return b.some((x) => x.kind === "submit" || x.blocked);
  }

  async finish(form) {
    // Eyes before review: never hand over with the resume missing.
    let issues = await this.look(form);
    if (issues.includes("resume not uploaded")) {
      await this.ensureResume(Object.assign({}, form, { fields: [] }));
      issues = await this.look(form);
      if (issues.includes("resume not uploaded")) {
        if (!(await this.gate(`I couldn't attach ${this.resume.name}. Upload it in the tab (Resume box). I continue when a resume shows as attached.`, async () => { const st = await this.send(0, "resume_status"); return !!(st && st.attached && st.attached.length); }))) return this.end("skipped", "resume");
        this.resumeUploaded = true;
      }
    }
    await this.detach();
    const empty = form.fields.filter((f) => f.required && !this.isFilled(f) && f.kind !== "checkbox").map((f) => f.label.slice(0, 60));
    this.ui.stage("submit");
    await this.send(0, "working", { on: false });
    await this.send(0, "pill", { state: "ready" });
    for (const f of await this.frames()) await this.send(f, "highlight_submit");
    const extra = (empty.length ? "\nSTILL EMPTY (required): • " + empty.join(" • ") : "") + (this.deferred.length ? "\nLEFT BLANK (optional): • " + this.deferred.slice(0, 8).join(" • ") : "");
    const startUrl = form.url;
    const submitted = async () => { // thank-you page, or the form is gone from a new page
      const t = ((await this.send(0, "page_text", { max: 5000 })).text || "");
      if (SUBMITTED_RE.test(t)) return true;
      const a = await this.collect();
      return a.url !== startUrl && !a.fields.length && !a.buttons.some((b) => b.kind === "submit" || b.blocked);
    };
    const [r] = await this.waitHuman([{ key: "_ready", text: `${this.job.company} · ${this.job.title}\nFilled with your profile, rules and saved answers. Resume: ${this.resume ? this.resume.name + (this.resumeUploaded ? " (uploaded)" : this.sawUpload ? " (NOT uploaded)" : " (this site asked for no file)") : "none"}.${extra}\n\nReview, tick T&C and click Submit yourself. I mark it submitted when the thank-you page shows.`, options: ["I submitted", "Not submitted"] }], submitted, "I submitted");
    await this.learnFromHuman(); // whatever you filled or fixed before submitting is learned for next time
    return this.end(r && r.answer === "I submitted" ? "submitted" : "ready");
  }
}
