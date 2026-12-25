// Your sheet lives in sheets.local.js (git ignores it; copy sheets.example.js).
const SHEETS = typeof SHEETS_LOCAL !== "undefined" ? SHEETS_LOCAL : { id: "YOUR_SPREADSHEET_ID", gids: {} };
const SPREADSHEET_ID = SHEETS.id;

// Rows are routed by detected type. gid = the #gid=... in the sheet URL.
const SHEET_GIDS = {
  internship: SHEETS.gids.internship, // Intern Jobs
  fulltime: SHEETS.gids.fulltime,     // Full-Time Jobs
};
const TYPE_LABEL = { internship: "Internship", fulltime: "Full-time" };

// ---- parsing + scraping (no top-level DOM access) ----

const ATS_HOSTS = ["greenhouse.io", "ashbyhq.com", "lever.co", "myworkdayjobs.com"];
const AGGREGATOR_HOSTS = [
  "linkedin.com", "indeed.com", "glassdoor.com", "wellfound.com",
  "ycombinator.com", "joinhandshake.com", "simplify.jobs",
  "adzuna.com", "adzuna.co.uk", "ziprecruiter.com", "monster.com", "dice.com",
  "talent.com", "builtin.com", "jobright.ai", "jooble.org", "careerbuilder.com",
  "snagajob.com", "lensa.com", "theladders.com",
];
// og:site_name values that name the platform, not the hiring company
const GENERIC_SITE_RE = /^(greenhouse|lever|ashby|ashbyhq|workday|workable|smartrecruiters|icims|jobvite|paylocity|oracle|taleo|successfactors|applytojob|jazzhr|breezy|recruitee|linkedin|indeed|glassdoor|careers?|jobs?|job board|talent|recruiting|myworkday|adzuna|ziprecruiter|monster|dice|builtin|jobright|jooble|careerbuilder|snagajob|lensa|theladders|wellfound|handshake|simplify)$/i;
// Page/heading text that names the page, not the role
const GENERIC_TITLE_RE = /^(job|jobs|job (description|details?|opening|openings|post|posting|postings|board|search|listing|listings)|current (job )?openings?|open (positions?|roles?|jobs)|careers?|career (opportunities|openings)|employment|apply( now| here| for this job)?|application|job application|positions?|openings?|vacanc(y|ies)|opportunit(y|ies)|join (us|our team)|we'?re hiring|hiring|now hiring|work (with|for) us|home|welcome|overview|description|details|about( us)?|candidate( portal| home)?|search jobs|job search|internships?|full[- ]time jobs?|requisition|req details)$/i;
// Nav / sidebar / widget headings that are never the role
const PAGE_CHROME_RE = /^(recommended|recommended (jobs?|for you)|jobs? for you|similar jobs?|related jobs?|more jobs?|saved jobs?|my jobs?|job alerts?|search results?|results|sign ?in|log ?in|sign ?up|register|menu|navigation|skip to (main )?content|notifications?|messages?|share this job|benefits?|responsibilities|qualifications|requirements|basic qualifications|preferred qualifications|about the (role|team|job|company)|company overview|our team|location|locations|filters?|sort by|\d+\s*(notifications?|messages?|results?|jobs?)|back to (search|results|jobs))$/i;
// Site-name prefix glued to a page title ("Amazon.jobs: Software Engineer")
const SITE_PREFIX_RE = /^[\w-]+\.(jobs|com|io|co|ai|bio|org|net|dev|app)\s*[:|-]\s*/i;
const TLD_SUFFIX_RE = /\.(jobs|com|io|co|ai|bio|org|net|dev|app)$/i;
// Trailing page-chrome glued onto a real role ("... Intern Job Details")
const TITLE_TAIL_RE = /\s*[-–—|·:]?\s*(job details?|job description|job opening|job posting|job post|apply now|careers?|jobs?|job)\s*$/i;
// Aggregator title tails: "Forward Deployed Engineer Job in US", "... Jobs in Austin, TX"
const LOCATION_TAIL_RE = /\s*[-–—|·,]?\s*jobs?\s+(in|at|near)\s+.+$/i;
// Adzuna-style "About Ortelan" section heading names the hiring company
const ABOUT_HEADING_RE = /^about\s+(?!us\b|the\b|our\b|this\b|me\b|you\b)(.{2,60})$/i;
// Lines sitting under the job title that are not the company
const NEAR_TITLE_JUNK_RE = /^[,\s]*$|[$€£]|\bper (year|hour|month|annum)\b|\bestimated\b|^(new|remote|hybrid|on-?site|full[- ]time|part[- ]time|contract|internship|apply|applied|posted|save|share|easy apply|quick apply|promoted|actively hiring|be an early applicant|\d+ (applicants?|days? ago|hours? ago))\b|^\d|^(united states|usa|us|canada|remote, )|^[a-z]{2,3},?\s*(united states|usa)$|@|^(location|salary|employment type|department|compensation|job type)\b/i;
// A company name never reads like an aggregator title tail
const COMPANY_JUNK_RE = /\bjobs?\s+(in|at|near)\b|\bjob\s+description\b|\bhiring\b/i;
// <title> segments that are site chrome, not part of the role name
const SITE_NOISE_RE = /^(linkedin|indeed(\.com)?|glassdoor|wellfound|handshake|simplify|workable|smartrecruiters|greenhouse|lever|ashby|careers?|jobs?|job board|job details?|job description|apply( now)?|.+ (careers?|jobs))$|^(careers|jobs|work) (at|with) /i;
// separators need spaces around them, so "Full-Stack" stays intact
const SEP_RE = /\s+[|–—•·]\s+|\s+-\s+/;
const ROLE_WORD_RE = /\b(engineer|engineering|developer|development|scientist|analyst|analytics|manager|intern|internship|designer|architect|programmer|researcher|research|specialist|consultant|associate|director|administrator|devops|sde|swe|sre|data|software|machine learning|ai|product|security|cloud|platform|backend|frontend|full.?stack|qa|technician)\b/i;
const JOB_SEG_RE = /^(jobs?|jobdetails?|details?|listings?|careers?|positions?|openings?|vacanc(y|ies)|requisitions?|postings?|roles?|opportunit(y|ies)|candidate|apply|application)$/i;
const JOB_PARAM_RE = /^(gh_jid|jobid|job_id|jid|reqid|req_id|requisitionid|jr_id|pid)$/i;
const TRACKING_PARAM_RE = /^(utm_|gh_src$|source$|src$|ref$|refid$|trk$|trackingid$|lever-source|jr_id$|icims$|lang$|embed$)/i;
const DATE_ROW_RE = /^\d{2}\/\d{2}\/\d{4}$/;
// Role title says internship — strongest signal
const INTERN_TITLE_RE = /\b(intern|interns|internship|internships|co-?op|apprentice|apprenticeship|trainee)\b/i;
// Legal-entity noise on company names
const CORP_SUFFIX_RE = /[,\s]+(incorporated|inc\.?|llc\.?|l\.l\.c\.?|ltd\.?|limited|corp\.?|corporation|co\.|gmbh|ag|plc|pvt\.?|s\.a\.?|b\.v\.?|n\.v\.?|a\/s|oy|ab)$/i;
const REGION_SUFFIX_RE = /[,\s]+(north america|north american|americas|united states|usa|u\.s\.a\.?|u\.s\.|us|global|worldwide|international|group plc)$/i;
// "US04 Richemont ..." — Workday legal-entity code prefix
const ENTITY_CODE_RE = /^[A-Z]{2,3}\d{2,}\s+/;
// Domain bases that are ATS branding, not the company ("tcsapps" -> "tcs")
const DOMAIN_TAIL_RE = /(apps?|jobs?|careers?|hire|hiring|talent|recruit(ing)?|hr|work|people)$/i;
// Hosted-ATS domains: the company is the subdomain (zotecpartners.applytojob.com)
const PLATFORM_BASE_RE = /^(applytojob|workable|smartrecruiters|greenhouse|lever|ashbyhq|myworkdayjobs|myworkday|paylocity|icims|jobvite|breezy|recruitee|bamboohr|jazzhr|successfactors|oraclecloud|taleo|ultipro|dayforcehcm|paycomonline|eightfold|phenompeople|avature|teamtailor|pinpointhq|comeet|hirehive)$/i;
const GENERIC_SUB_RE = /^(www|apply|jobs?|careers?|boards?|job-boards|my|hire|hiring|recruiting|recruit|secure|app|portal|talent|candidate|external|internal|en|us|global)$/i;

function clean(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function slugToName(slug) {
  return String(slug || "")
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function hostIs(host, list) {
  return list.some((h) => host === h || host.endsWith("." + h));
}

// Strips legal/region noise and entity codes off a company name.
function cleanCompany(raw) {
  let s = clean(raw).replace(/^at\s+/i, "").replace(ENTITY_CODE_RE, "");
  s = s.replace(LOCATION_TAIL_RE, "");  // "Acme Jobs in US" -> "Acme"
  s = s.replace(TLD_SUFFIX_RE, ""); // "Amazon.jobs" -> "Amazon"
  s = s.replace(/\s+(careers?|jobs?|job board|hiring)$/i, "");
  s = s.replace(/^(careers|jobs) at\s+/i, "");
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = s.replace(CORP_SUFFIX_RE, "").replace(REGION_SUFFIX_RE, "");
    if (s === before) break;
  }
  return clean(s).replace(/[,|]+$/, "").trim();
}

// Company slug straight from an ATS url. Empty for non-ATS hosts.
function companyFromUrl(url) {
  let u;
  try { u = new URL(url); } catch { return ""; }
  const host = u.hostname.toLowerCase();
  if (!hostIs(host, ATS_HOSTS)) return "";
  // Workday: <company>.wd5.myworkdayjobs.com
  if (hostIs(host, ["myworkdayjobs.com"])) return slugToName(host.split(".")[0]);
  // Greenhouse embed: /embed/job_app?for=company
  const forParam = u.searchParams.get("for");
  if (forParam) return slugToName(forParam);
  // Greenhouse / Ashby / Lever boards: company is first path segment
  const first = u.pathname.split("/").filter(Boolean)[0];
  return first && first !== "embed" ? slugToName(first) : "";
}

function domainGuess(host) {
  const parts = host.replace(/^www\./, "").split(".");
  if (parts.length < 2) return slugToName(parts[0] || "");
  let i = parts.length - 2;
  if (i > 0 && /^(co|com|org|ac|net)$/.test(parts[i])) i--; // company.co.uk
  let base = parts[i];
  // short all-consonant tokens are acronyms: tcs -> TCS, jpmc -> JPMC
  const name = (s) => (s.length <= 4 && !/[aeiou]/i.test(s) ? s.toUpperCase() : slugToName(s));
  // hosted ATS: the company is the subdomain, unless that is generic ("apply.")
  if (PLATFORM_BASE_RE.test(base) && parts.length >= 3 && !GENERIC_SUB_RE.test(parts[0])) {
    return name(parts[0]);
  }
  const trimmed = base.replace(DOMAIN_TAIL_RE, "");
  if (trimmed.length >= 2) base = trimmed; // tcsapps -> tcs, zotecpartners stays
  return name(base);
}

function stripNoise(s) {
  return clean(s)
    .replace(/\s+(careers?|jobs?|job board)$/i, "")
    .replace(/^(careers|jobs) at\s+/i, "");
}

// Is this text a page name ("Job Description") rather than a role?
function isGenericTitle(s) {
  const t = clean(s).replace(/[.!|·–—-]+$/, "").trim();
  if (!t || t.length < 2 || t.length > 160) return true;
  if (GENERIC_TITLE_RE.test(t) || PAGE_CHROME_RE.test(t)) return true;
  return !/[a-z]/i.test(t); // numbers / ids only
}

// Trims page chrome off a role, keeping the role itself.
function cleanPosition(raw, company) {
  let s = clean(raw).replace(/^\(\d+\+?\)\s*/, "").replace(SITE_PREFIX_RE, "")
    .replace(/^job application for\s+/i, "");
  s = s.split(/\s+@\s+/)[0];                       // "Role @ Company"
  s = s.replace(LOCATION_TAIL_RE, "");             // "Role Job in US"
  s = s.replace(/\s+\bat\b\s+[^|–—•·]*$/i, (m) =>  // "Role at Company"
    (company && clean(m).toLowerCase().includes(clean(company).toLowerCase().slice(0, 12))) ? "" : m);
  const beforeTail = s;
  for (let i = 0; i < 2; i++) s = s.replace(TITLE_TAIL_RE, "");
  if (!clean(s)) s = beforeTail; // title was only page chrome: keep it to edit
  if (company) {
    const c = clean(company);
    if (c.length > 2) {
      const trimmed = s.replace(new RegExp(`\\s*[-–—|·]\\s*${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i"), "");
      if (clean(trimmed)) s = trimmed; // never blank the role to strip the company
    }
  }
  return clean(s).replace(/[,|·–—-]+$/, "").trim();
}

// Splits a page <title> into role + company.
// strong=true means the pattern is unambiguous enough to trust over other hints.
function parseTitle(raw, host) {
  // "(3) " unread-count prefix, "Amazon.jobs: " site prefix
  let t = clean(raw).replace(/^\(\d+\+?\)\s*/, "").replace(SITE_PREFIX_RE, "");
  const prefixed = /^job application for\s+/i.test(t);
  t = t.replace(/^job application for\s+/i, "");
  const out = { position: "", company: "", strong: false, segs: [] };
  if (!t) return out;

  // Lever: "Company - Role"
  if (hostIs(host, ["lever.co"])) {
    const i = t.indexOf(" - ");
    if (i > 0) {
      return { ...out, company: t.slice(0, i).trim(), position: t.slice(i + 3).trim(), strong: true };
    }
  }
  // Ashby: "Role @ Company"
  let m = t.match(/^(.+?)\s+@\s+(.+)$/);
  if (m) {
    return { ...out, position: m[1].trim(), company: stripNoise(m[2].split(SEP_RE)[0]), strong: true };
  }
  // Greenhouse: "[Job Application for] Role at Company" (last " at " wins)
  m = t.match(/^(.+)\s+at\s+(.+)$/i);
  if (m) {
    const strong = prefixed || hostIs(host, ATS_HOSTS);
    return {
      ...out,
      position: m[1].trim(),
      company: stripNoise(m[2].split(SEP_RE)[0]),
      strong,
      // off-ATS ("Role - Careers at Company"): let noise segments get filtered
      segs: strong ? [] : m[1].split(SEP_RE).map(clean).filter(Boolean),
    };
  }
  // Generic: "Role | Company | Site", "Role - Team | Company Careers"
  const segs = t.split(SEP_RE).map(clean).filter(Boolean);
  const real = segs.filter((x) => !SITE_NOISE_RE.test(x));
  return {
    ...out,
    segs,
    position: real[0] || segs[0] || "",
    company: real.length > 1 ? stripNoise(real[real.length - 1]) : "",
  };
}

// Title segments minus site chrome and the company name = the role.
function positionFromSegs(segs, company) {
  const c = clean(company).toLowerCase();
  return segs
    .filter((x) => !SITE_NOISE_RE.test(x) && x.toLowerCase() !== c)
    .join(" - ");
}

// Last resort: a role spelled out in the URL path
// (.../job/Software-Engineer-Intern_REQ575421, .../apply/xxx/Software-Engineer-Intern)
function positionFromUrl(url) {
  let u;
  try { u = new URL(url); } catch { return ""; }
  const segs = u.pathname.split("/").filter(Boolean);
  for (let i = segs.length - 1; i >= 0; i--) {
    let s = decodeURIComponent(segs[i]).split("_")[0].replace(/[-+]+/g, " ").replace(/\s+/g, " ").trim();
    if (!/[a-z]{3}/i.test(s)) continue;
    if (!ROLE_WORD_RE.test(s)) continue;
    if (s.split(" ").length < 2) continue;
    s = s.replace(/\b\d{4,}\b/g, "").replace(/\s+/g, " ").trim();
    return slugToName(s.replace(/\s/g, "-"));
  }
  return "";
}

// Is this tab a single job posting (not a board index, inbox, etc.)?
function looksLikeJob(url, scraped, title) {
  if (scraped && scraped.hasJobLd) return true;
  let u;
  try { u = new URL(url); } catch { return false; }
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  const path = u.pathname;
  const segs = path.split("/").filter(Boolean);

  if (hostIs(host, ["greenhouse.io"])) {
    return /\/jobs\/\d+/.test(path) || u.searchParams.has("token") || u.searchParams.has("gh_jid");
  }
  if (hostIs(host, ["lever.co", "ashbyhq.com"])) return segs.length >= 2;
  if (hostIs(host, ["myworkdayjobs.com"])) return /\/job\//.test(path);
  if (hostIs(host, ["linkedin.com"])) {
    return /\/jobs\/view\//.test(path) || u.searchParams.has("currentJobId");
  }

  if ([...u.searchParams.keys()].some((k) => JOB_PARAM_RE.test(k))) return true;

  const jobHost = /^(jobs?|careers?|apply|recruiting)\./.test(host) || /\.jobs$/.test(host);
  const i = segs.findIndex((x) => JOB_SEG_RE.test(x));
  const tail = i >= 0 ? segs.slice(i + 1) : jobHost ? segs : [];
  if (!tail.length) return false;
  if (tail.some((x) => /\d{3,}/.test(x))) return true; // job id in path
  return ROLE_WORD_RE.test((tail.join(" ") + " " + (title || "")).replace(/_/g, " "));
}

// Key for "is this link already in the sheet" comparison only.
function normalizeLink(url) {
  try {
    const u = new URL(url);
    if (!u.hash.startsWith("#/")) u.hash = ""; // keep hash-router paths
    [...u.searchParams.keys()].forEach((k) => {
      if (TRACKING_PARAM_RE.test(k)) u.searchParams.delete(k);
    });
    return (u.origin + u.pathname.replace(/\/+$/, "") + u.search + u.hash).toLowerCase();
  } catch {
    return clean(url).toLowerCase();
  }
}

// Merges per-frame scrape results into one. Frames that carry a JobPosting or
// ATS title elements win, so a Greenhouse/Ashby iframe embedded in a company
// careers page (octant.bio, many custom sites) beats the wrapper page.
function mergeScrapes(results) {
  const frames = (results || []).filter(Boolean);
  if (!frames.length) return null;
  const score = (f) => (f.hasJobLd ? 3 : 0) + (f.titleSels && f.titleSels.length ? 2 : 0) + (f.isTop ? 1 : 0);
  const sorted = [...frames].sort((a, b) => score(b) - score(a));
  const top = frames.find((f) => f.isTop) || sorted[0];
  const pick = (key) => {
    for (const f of sorted) if (clean(f[key])) return clean(f[key]);
    return "";
  };
  const concat = (key) => {
    const out = [];
    sorted.forEach((f) => (f[key] || []).forEach((v) => { if (clean(v)) out.push(clean(v)); }));
    return out;
  };
  const intern = sorted.find((f) => f.isIntern === true || f.isIntern === false);
  return {
    docTitle: clean(top.docTitle) || pick("docTitle"),
    ogSite: pick("ogSite"),
    ogTitle: pick("ogTitle"),
    hasJobLd: frames.some((f) => f.hasJobLd),
    ldTitle: pick("ldTitle"),
    ldCompany: pick("ldCompany"),
    titleSels: concat("titleSels"),
    companySels: concat("companySels"),
    headings: concat("headings"),
    aboutTexts: concat("aboutTexts"),
    nearTitle: concat("nearTitle"),
    isIntern: intern ? intern.isIntern : null,
  };
}

// Merge tab info + scraped page signals into one row.
// Company priority: JSON-LD > page element > unambiguous title pattern >
//                   og:site_name > ATS url slug > domain.
// Position priority: JSON-LD > ATS element > og:title > heading > title > url slug.
// Every candidate is rejected if it is page chrome ("Job Description").
function resolveTab(tab, scraped) {
  const s = scraped || {};
  const url = tab.url || "";
  const host = hostOf(url);
  const title = clean(s.docTitle || tab.title);
  const tp = parseTitle(title, host);
  const og = clean(s.ogSite);

  // "About Ortelan" — how aggregators (Adzuna and co.) name the hiring company
  const aboutCompany = [...(s.headings || []), ...(s.aboutTexts || [])]
    .map((h) => (clean(h).match(ABOUT_HEADING_RE) || [])[1] || "")
    .find(Boolean) || "";
  // the line printed directly under the job title on aggregator pages
  const nearCompany = (s.nearTitle || [])
    .map(clean)
    .find((l) => l.length >= 2 && l.length <= 60 && !NEAR_TITLE_JUNK_RE.test(l)) || "";

  const companyCands = [
    s.ldCompany,
    ...(s.companySels || []),
    nearCompany,
    aboutCompany,
    tp.strong ? tp.company : "",
    og && !GENERIC_SITE_RE.test(og) ? og : "",
    companyFromUrl(url),
    hostIs(host, AGGREGATOR_HOSTS) ? tp.company : "",
    domainGuess(host),
    tp.company,
  ];
  const companyOk = (v) => v && !GENERIC_SITE_RE.test(v) && !isGenericTitle(v) && !COMPANY_JUNK_RE.test(v);
  const cleaned = companyCands.map(cleanCompany).filter(companyOk);
  let company = cleaned[0] || "";
  // a squashed domain ("Bloomhealthcare") loses to the same name spelled out
  const letters = (v) => v.toLowerCase().replace(/[^a-z]/g, "");
  const spaced = cleaned.find((v) => v !== company && letters(v) === letters(company) && /\s/.test(v));
  if (spaced) company = spaced;

  const ogTitle = clean(s.ogTitle) ? parseTitle(s.ogTitle, host).position : "";
  const positionCands = [
    s.ldTitle,
    ...(s.titleSels || []),
    ogTitle,
    tp.strong ? tp.position : "",
    // page headings include nav/sidebar text ("Recommended", "0 notifications"),
    // so only accept ones that actually read like a role
    ...(s.headings || []).filter((h) => ROLE_WORD_RE.test(h)),
    tp.segs.length ? positionFromSegs(tp.segs, company) : tp.position,
    positionFromUrl(url),
  ];
  let position = "";
  for (const p of positionCands) {
    const v = cleanPosition(p, company);
    if (v && !isGenericTitle(v) && v.toLowerCase() !== company.toLowerCase()) { position = v; break; }
  }
  if (!position) position = cleanPosition(title, company); // nothing better to offer

  const type =
    INTERN_TITLE_RE.test(position) ? "internship"
    : s.isIntern === true ? "internship"
    : s.isIntern === false ? "fulltime"
    : INTERN_TITLE_RE.test(title) ? "internship"
    : "fulltime";

  return {
    tabId: tab.id,
    windowId: tab.windowId,
    link: url,
    key: normalizeLink(url),
    company,
    position,
    type,
    isJob: looksLikeJob(url, s, title),
  };
}

// Where today's rows go, given column A.
// Col A rows are either a job link, or a bare date string acting as a section
// header for that day's entries (e.g. "13/08/2026").
//  - today's header exists -> just before the NEXT date header (end of today's block)
//  - no header for today   -> bottom of sheet, and a header must be inserted too
function planInsert(col, dateStr) {
  let headerIndex = -1;
  col.forEach((v, i) => {
    if (v === dateStr) headerIndex = i; // 0-indexed; last match wins if dupes
  });
  if (headerIndex === -1) return { needsHeader: true, index: col.length };

  let endIndex = col.length;
  for (let i = headerIndex + 1; i < col.length; i++) {
    if (DATE_ROW_RE.test(col[i])) { endIndex = i; break; } // next day's header
  }
  return { needsHeader: false, index: endIndex };
}

// Injected into every frame of each tab. Must stay self-contained.
function scrapePage() {
  const txt = (el) => (el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "");
  const meta = (sel) => {
    const m = document.querySelector(sel);
    return m && m.content ? m.content.trim() : "";
  };
  const all = (sel) => Array.from(document.querySelectorAll(sel)).map(txt).filter(Boolean).slice(0, 6);

  const out = {
    isTop: window.top === window.self,
    docTitle: document.title || "",
    ogSite: meta('meta[property="og:site_name"]'),
    ogTitle: meta('meta[property="og:title"]') || meta('meta[name="twitter:title"]'),
    hasJobLd: false,
    ldTitle: "",
    ldCompany: "",
    titleSels: [],
    companySels: [],
    headings: [],
    aboutTexts: [],
    nearTitle: [],
    isIntern: null,
  };

  // schema.org JobPosting — most reliable source when present
  let ldEmployment = "";
  const visit = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(visit); return; }
    const types = [].concat(n["@type"] || []);
    if (types.includes("JobPosting") && !out.hasJobLd) {
      out.hasJobLd = true;
      out.ldTitle = String(n.title || n.name || "").trim();
      const org = [].concat(n.hiringOrganization || [])[0];
      out.ldCompany = String((org && typeof org === "object" ? org.name : org) || "").trim();
      ldEmployment = [].concat(n.employmentType || []).join(" ");
    }
    if (n["@graph"]) visit(n["@graph"]);
  };
  document.querySelectorAll('script[type="application/ld+json"]').forEach((sc) => {
    try { visit(JSON.parse(sc.textContent)); } catch { /* malformed block */ }
  });

  // ATS-specific title / company elements, broadest-known set first
  out.titleSels = all(
    '.app-title, .job__title h1, .posting-headline h2, [data-automation-id="jobPostingHeader"], ' +
    '.ashby-job-posting-heading, [data-ui="job-title"], .job-title, [class*="jobTitle"], ' +
    '[class*="job-title"], [id*="jobTitle"], [id*="job-title"], [class*="posting-title"], ' +
    '[data-testid*="job-title"], [itemprop="title"]'
  );
  out.companySels = all(
    '.company-name, [data-ui="company-name"], [class*="companyName"], [class*="company-name"], ' +
    '[itemprop="hiringOrganization"] [itemprop="name"], [itemprop="hiringOrganization"], ' +
    '[data-automation-id="jobPostingCompany"], .ui-company, [data-company], ' +
    '[class*="employer"], [data-testid*="company"]'
  );
  // h3 included: aggregators put "About <Company>" in a lower-level heading
  out.headings = all("h1, h2, h3").slice(0, 8);
  out.aboutTexts = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, strong, b, legend, summary"))
    .map(txt)
    .filter((t) => /^about\s+\S/i.test(t) && t.length < 70)
    .slice(0, 4);

  // The line(s) printed directly under the job title: on aggregator pages
  // (Adzuna, Dice, ZipRecruiter) that is the hiring company's name.
  const h1 = document.querySelector("h1, .app-title, [data-ui='job-title']");
  if (h1) {
    const head = txt(h1);
    const near = [];
    const push = (t) => {
      t = (t || "").replace(/\s+/g, " ").trim();
      if (t && t !== head && t.length <= 80 && !near.includes(t)) near.push(t);
    };
    // element siblings after the title, then one level up (title often sits in
    // its own wrapper with the company in the next block)
    let node = h1;
    for (let hop = 0; hop < 2 && node; hop++) {
      let el = node.nextElementSibling;
      for (let n = 0; el && n < 6; n++, el = el.nextElementSibling) {
        push(txt(el));
        if (el.firstElementChild) push(txt(el.firstElementChild));
      }
      node = node.parentElement;
    }
    // innerText (Chrome only) splits the block into visual lines, which is the
    // cleanest source when the company shares a container with the title
    const box = h1.closest("section, article, header, main, div");
    const lines = String((box && box.innerText) || "").split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    const i = lines.indexOf(head);
    if (i >= 0) lines.slice(i + 1, i + 5).forEach(push);
    out.nearTitle = near.slice(0, 8);
  }

  // internship vs full-time: role title, then employmentType, then JD body
  const titleBlob = [document.title, out.ogTitle, out.ldTitle, out.titleSels.join(" "), out.headings.join(" ")].join(" | ");
  const internRe = /\b(intern|interns|internship|internships|co-?op|apprentice|apprenticeship|trainee)\b/i;
  if (internRe.test(titleBlob)) {
    out.isIntern = true;
  } else if (/intern/i.test(ldEmployment)) {
    out.isIntern = true;
  } else if (/full[_ -]?time/i.test(ldEmployment)) {
    out.isIntern = false;
  } else if (out.isTop) {
    const body = txt(document.body).slice(0, 60000);
    const mentions = (body.match(/\bintern(ship)?s?\b/gi) || []).length;
    const roleIntern = /\b(this|our|the|summer|fall|spring|winter)\s+(20\d\d\s+)?internship\b|\binternship\s+(program|role|position|opportunity|duration|dates?|term)\b|\b(summer|fall|spring|winter)\s+(20\d\d\s+)?intern\b|\bas an?\s+(\w+\s+){0,3}intern\b/i.test(body);
    out.isIntern = roleIntern && mentions >= 3 ? true : false;
  }
  return out;
}

// ---- end parsing + scraping ----

const routesEl = document.getElementById("routes");
const checkAllEl = document.getElementById("checkAll");
const jobListEl = document.getElementById("jobList");
const otherWrapEl = document.getElementById("otherWrap");
const otherSummaryEl = document.getElementById("otherSummary");
const otherListEl = document.getElementById("otherList");
const statusEl = document.getElementById("status");
const submitBtn = document.getElementById("submit");
const savePdfBtn = document.getElementById("savePdf");
const openOptionsEl = document.getElementById("openOptions");

let rows = [];
let busy = false;
let sheetTitleByGid = {}; // gid -> tab title, needed for A1 ranges
let sheetsReady = false;

// ---- edit persistence ----
// The popup is destroyed whenever it loses focus (clicking a tab closes it),
// so every hand-edited cell is written to storage, keyed by normalized link,
// and restored next time the popup opens.
const EDITS_KEY = "rowEdits";
const EDIT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
let edits = {};
let saveTimer = null;

async function loadEdits() {
  const data = await chrome.storage.local.get(EDITS_KEY);
  const now = Date.now();
  edits = {};
  Object.entries(data[EDITS_KEY] || {}).forEach(([k, v]) => {
    if (v && now - (v.ts || 0) < EDIT_TTL_MS) edits[k] = v; // drop stale entries
  });
}

function flushEdits() {
  saveTimer = null;
  chrome.storage.local.set({ [EDITS_KEY]: edits });
}

function recordEdit(r) {
  edits[r.key] = {
    company: r.co.value,
    position: r.po.value,
    type: r.ty.value,
    checked: r.cb.checked,
    ts: Date.now(),
  };
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushEdits, 150);
}

function dropEdit(r) {
  delete edits[r.key]; // written to the sheet: nothing left to restore
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushEdits, 150);
}

function setStatus(msg, cls) {
  statusEl.textContent = msg;
  statusEl.className = cls || "";
}

// ---- tabs ----

async function scrapeTab(tab) {
  if (tab.discarded) return null; // sleeping tab: fall back to title + url
  try {
    const run = chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: scrapePage,
    });
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 4000));
    const res = await Promise.race([run, timeout]);
    return res ? mergeScrapes(res.map((r) => r && r.result)) : null;
  } catch {
    return null; // restricted page (web store, pdf viewer, ...)
  }
}

async function collectRows() {
  const tabs = (await chrome.tabs.query({})).filter((t) => /^https?:/i.test(t.url || ""));
  const scraped = await Promise.all(tabs.map(scrapeTab));
  const seen = new Set();
  const out = [];
  tabs.forEach((tab, i) => {
    const r = resolveTab(tab, scraped[i]);
    if (seen.has(r.key)) return; // same posting open twice
    seen.add(r.key);
    out.push({ ...r, inSheet: false, touched: false });
  });
  return out;
}

function buildRow(r) {
  const row = document.createElement("div");
  row.className = "row";

  const saved = edits[r.key]; // hand-edits from an earlier popup session

  r.cb = document.createElement("input");
  r.cb.type = "checkbox";
  r.cb.checked = saved ? !!saved.checked : r.isJob;
  r.cb.addEventListener("change", () => { r.touched = true; recordEdit(r); updateCount(); });

  r.co = document.createElement("input");
  r.co.type = "text";
  r.co.placeholder = "Company";
  r.co.value = saved && saved.company !== undefined ? saved.company : r.company;
  r.co.addEventListener("input", () => recordEdit(r));

  r.po = document.createElement("input");
  r.po.type = "text";
  r.po.placeholder = "Position";
  r.po.value = saved && saved.position !== undefined ? saved.position : r.position;

  r.ty = document.createElement("select");
  Object.keys(TYPE_LABEL).forEach((k) => {
    const o = document.createElement("option");
    o.value = k;
    o.textContent = TYPE_LABEL[k];
    r.ty.appendChild(o);
  });
  r.ty.value = saved && saved.type ? saved.type : r.type;
  r.ty.addEventListener("change", () => { recordEdit(r); updateCount(); });
  // typing "Intern" into the position re-routes the row
  r.po.addEventListener("input", () => {
    r.ty.value = INTERN_TITLE_RE.test(r.po.value) ? "internship" : r.type;
    recordEdit(r);
    updateCount();
  });

  if (saved) r.touched = true; // keep the user's checkbox through the dupe pass

  const cell = document.createElement("div");
  cell.className = "linkcell";
  cell.title = r.link;
  r.tag = document.createElement("span");
  r.tag.className = "tag";
  r.tag.textContent = "in sheet";
  r.tag.hidden = true;
  const link = document.createElement("span");
  link.textContent = r.link.replace(/^https?:\/\/(www\.)?/, "");
  cell.append(r.tag, link);

  // Auto Apply: open the side panel (needs this click as the user gesture), then the agent runs on that tab.
  const go = document.createElement("button");
  go.className = "go";
  go.textContent = "▶ Apply";
  go.title = "Auto Apply in this tab";
  go.addEventListener("click", () => {
    // Record the start first (a freshly opened panel reads it), then open the WINDOW panel synchronously inside this click.
    chrome.storage.session.set({ jpStart: { tabId: r.tabId, ts: Date.now() } });
    chrome.sidePanel.open({ windowId: r.windowId }).catch((e) => { go.textContent = "Retry"; go.title = "Chrome refused to open the panel: " + e.message; });
    chrome.runtime.sendMessage({ type: "jpApplyTab", tabId: r.tabId });
  });

  row.append(r.cb, r.co, r.po, r.ty, cell, go);
  r.row = row;
  return row;
}

function render() {
  jobListEl.textContent = "";
  otherListEl.textContent = "";
  const jobs = rows.filter((r) => r.isJob);
  const others = rows.filter((r) => !r.isJob);

  if (jobs.length) {
    jobs.forEach((r) => jobListEl.appendChild(buildRow(r)));
  } else {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No job tabs detected. Check any tab below to log it anyway.";
    jobListEl.appendChild(empty);
  }

  others.forEach((r) => otherListEl.appendChild(buildRow(r)));
  otherWrapEl.hidden = others.length === 0;
  otherWrapEl.open = jobs.length === 0;
  otherSummaryEl.textContent = `Other tabs (${others.length})`;
  updateCount();
}

function picked() {
  return rows.filter((r) => r.cb.checked);
}

function updateCount() {
  const sel = picked();
  const n = { internship: 0, fulltime: 0 };
  sel.forEach((r) => n[r.ty.value]++);
  submitBtn.textContent = sel.length
    ? `Add ${n.internship} intern + ${n.fulltime} full-time`
    : "Add to Sheets";
  submitBtn.disabled = busy || sel.length === 0 || !sheetsReady;
  // PDF capture needs no Google auth, so it stays usable when Sheets is down
  savePdfBtn.textContent = sel.length ? `Save ${sel.length} JD PDFs` : "Save JD PDFs";
  savePdfBtn.disabled = busy || sel.length === 0;

  const jobs = rows.filter((r) => r.isJob);
  const on = jobs.filter((r) => r.cb.checked).length;
  checkAllEl.checked = jobs.length > 0 && on === jobs.length;
  checkAllEl.indeterminate = on > 0 && on < jobs.length;
}

function markInSheet(r, inSheet) {
  r.inSheet = inSheet;
  r.tag.hidden = !inSheet;
  r.row.classList.toggle("dup", inSheet);
}

// ---- Google Sheets ----

function getAuthToken() {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive: true }, (token) => {
      if (chrome.runtime.lastError || !token) {
        reject(chrome.runtime.lastError || new Error("No token"));
      } else {
        resolve(token);
      }
    });
  });
}

async function fetchSheetTitles(token) {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}?fields=sheets.properties`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw new Error(`Metadata fetch failed: ${res.status}`);
  const data = await res.json();
  sheetTitleByGid = {};
  data.sheets.forEach((s) => {
    sheetTitleByGid[s.properties.sheetId] = s.properties.title;
  });
  const missing = Object.entries(SHEET_GIDS)
    .filter(([, gid]) => !sheetTitleByGid[gid])
    .map(([k, gid]) => `${TYPE_LABEL[k]} (gid ${gid})`);
  if (missing.length) throw new Error(`Sheet tab not found: ${missing.join(", ")}`);
}

async function readColA(token, sheetTitle) {
  const range = encodeURIComponent(`${sheetTitle}!A:A`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw new Error(`Column A read failed: ${res.status}`);
  const data = await res.json();
  return (data.values || []).map((r) => (r[0] || "").trim());
}

// Tags tabs whose link is already in either tracked sheet and unchecks them
// (unless the user already toggled that row by hand).
async function refreshDupes(token) {
  if (!rows.length) return;
  const keys = new Set();
  for (const gid of Object.values(SHEET_GIDS)) {
    (await readColA(token, sheetTitleByGid[gid]))
      .filter(Boolean)
      .forEach((v) => keys.add(normalizeLink(v)));
  }
  rows.forEach((r) => {
    markInSheet(r, keys.has(r.key));
    if (!r.touched) r.cb.checked = r.isJob && !r.inSheet;
  });
  updateCount();
}

function todayStr() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`; // DD/MM/YYYY, matches sheet's date-separator rows
}

// Inserts rows at the end of today's date-block on one sheet tab (creating the
// date header first if today doesn't have one yet), shifting later rows down.
async function insertRowsForToday(token, gid, newRows) {
  const sheetTitle = sheetTitleByGid[gid];
  if (!sheetTitle) throw new Error(`Unknown sheet tab for gid ${gid}`);

  const dateStr = todayStr();
  const plan = planInsert(await readColA(token, sheetTitle), dateStr);
  const values = plan.needsHeader ? [[dateStr], ...newRows] : newRows;

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requests: [
          {
            insertDimension: {
              range: {
                sheetId: gid,
                dimension: "ROWS",
                startIndex: plan.index,
                endIndex: plan.index + values.length,
              },
              inheritFromBefore: plan.index > 0, // API rejects true at row 0
            },
          },
        ],
      }),
    }
  );
  if (!batchRes.ok) {
    const text = await batchRes.text();
    throw new Error(`Insert rows failed on "${sheetTitle}": ${batchRes.status} ${text}`);
  }

  const startRowNum = plan.index + 1; // 1-indexed sheet row
  const endRowNum = startRowNum + values.length - 1;
  const range = encodeURIComponent(`${sheetTitle}!A${startRowNum}:C${endRowNum}`);
  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${range}?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ values }),
    }
  );
  if (!updateRes.ok) {
    const text = await updateRes.text();
    throw new Error(`Write rows failed on "${sheetTitle}": ${updateRes.status} ${text}`);
  }
}

// ---- events ----

submitBtn.addEventListener("click", async () => {
  const sel = picked();
  if (!sel.length) {
    setStatus("Nothing checked.", "err");
    return;
  }
  setStatus("Adding...");
  busy = true;
  updateCount();

  const done = [];
  try {
    const token = await getAuthToken();
    if (!Object.keys(sheetTitleByGid).length) await fetchSheetTitles(token);

    for (const type of Object.keys(SHEET_GIDS)) {
      const group = sel.filter((r) => r.ty.value === type);
      if (!group.length) continue;
      await insertRowsForToday(
        token,
        SHEET_GIDS[type],
        group.map((r) => [r.link, r.co.value.trim(), r.po.value.trim()])
      );
      group.forEach((r) => {
        markInSheet(r, true);
        r.cb.checked = false;
        r.touched = false;
        dropEdit(r);
      });
      done.push(`${group.length} → ${sheetTitleByGid[SHEET_GIDS[type]]}`);
    }
    setStatus(`Added ${done.join(", ")}.`, "ok");
  } catch (e) {
    const prefix = done.length ? `Added ${done.join(", ")}. Then failed: ` : "Error: ";
    setStatus(prefix + e.message, "err");
  } finally {
    busy = false;
    updateCount();
  }
});

// Prints each checked tab to a PDF in Downloads/job-jds/<DD-MM-YYYY>/.
// The work runs in the service worker, so closing the popup does not stop it.
savePdfBtn.addEventListener("click", async () => {
  const sel = picked();
  if (!sel.length) {
    setStatus("Nothing checked.", "err");
    return;
  }
  setStatus(`Saving ${sel.length} PDFs... safe to close this popup.`);
  busy = true;
  updateCount();
  try {
    const res = await chrome.runtime.sendMessage({
      type: "savePdfs",
      items: sel.map((r) => ({
        tabId: r.tabId,
        link: r.link,
        company: r.co.value.trim(),
        position: r.po.value.trim(),
      })),
    });
    if (!res) throw new Error("No response from the background worker");
    const parts = [`Saved ${res.saved.length} to Downloads/${res.folder}/`];
    if (res.failed.length) parts.push(`${res.failed.length} failed: ${res.failed[0]}`);
    setStatus(parts.join(" "), res.failed.length ? "err" : "ok");
  } catch (e) {
    setStatus("PDF save error: " + e.message, "err");
  } finally {
    busy = false;
    updateCount();
  }
});

checkAllEl.addEventListener("change", () => {
  rows.filter((r) => r.isJob).forEach((r) => {
    r.cb.checked = checkAllEl.checked;
    r.touched = true;
    recordEdit(r);
  });
  updateCount();
});

openOptionsEl.addEventListener("click", () => chrome.runtime.openOptionsPage());

async function init() {
  setStatus("Scanning tabs...");
  const sheets = (async () => {
    const token = await getAuthToken();
    await fetchSheetTitles(token);
    return token;
  })();
  sheets.catch(() => {}); // handled below; avoids an unhandled rejection

  await loadEdits();
  rows = await collectRows();
  render();

  let token;
  try {
    token = await sheets;
  } catch (e) {
    routesEl.textContent = "Sheet tabs unavailable.";
    setStatus("Couldn't load sheet tabs: " + e.message, "err");
    return;
  }
  sheetsReady = true;
  routesEl.innerHTML =
    `Internship → <b>${sheetTitleByGid[SHEET_GIDS.internship]}</b> · ` +
    `Full-time → <b>${sheetTitleByGid[SHEET_GIDS.fulltime]}</b>`;
  setStatus("");
  try {
    await refreshDupes(token);
  } catch (e) {
    setStatus("Couldn't check for duplicates: " + e.message, "err");
  }
}

init();
