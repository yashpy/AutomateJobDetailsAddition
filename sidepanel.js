// Side panel UI: terse terminal log, stage chips, batched question card, memory tab.
const $ = (id) => document.getElementById(id);
const log = $("log");
let agent = null;
let askState = null;

let steps = null, lastStep = null, card = null;

// Claude style step labels
const LABEL = {
  fill: () => "Filling in a field", set_date: (a) => ["Entered date", a.value], choose: (a) => ["Selected", a.option], check: () => "Clicked", click: () => "Clicked",
  scroll: () => "Scrolled", wait: (a) => `Waited ${a.seconds || 2} seconds`, page_text: () => "Read page text",
  resume_text: () => "Read resume", transcript_text: () => "Read transcript", upload_file: (a) => ["Uploaded", a.which], remove_file: (a) => ["Removed site file", a.file], press_key: (a) => ["Pressed", a.key], note: (a) => ["Noted", a.text],
  defer: (a) => ["Deferred", a.question], remember: (a) => ["Saved to memory", a.question],
};

function step(name, a) {
  if (!steps) { steps = document.createElement("div"); steps.className = "steps"; log.appendChild(steps); }
  const d = document.createElement("div");
  d.className = "step run";
  const l = (LABEL[name] || (() => name))(a || {});
  const [verb, quote] = Array.isArray(l) ? l : [l];
  d.append(verb);
  if (quote) { const q = document.createElement("q"); q.textContent = String(quote).slice(0, 60); d.append(" ", q); }
  d.title = JSON.stringify(a || {});
  steps.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}

function line(cls, text) {
  steps = null;
  const d = document.createElement("div");
  d.className = "l-" + cls;
  d.textContent = text;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
}
const brief = (a) => Object.entries(a || {}).filter(([k]) => !["id", "questions", "search", "checked"].includes(k)).map(([, v]) => String(v).slice(0, 40)).join(" · ");
const shortRes = (r) => {
  try {
    const j = JSON.parse(r);
    if (j.error) return "error: " + j.error;
    if (j.ambiguous) return "ambiguous: " + j.options.slice(0, 4).join(" | ");
    if (j.selected) return j.selected;
    if (j.value_now !== undefined) return "= " + j.value_now.slice(0, 50);
    if (j.uploaded) return "uploaded " + j.uploaded;
    return "ok";
  } catch { return r.replace(/\s+/g, " ").slice(0, 80); }
};

function stage(s) {
  const order = ["read", "fill", "ask", "submit"];
  document.querySelectorAll(".chip").forEach((c) => {
    c.classList.toggle("active", c.dataset.stage === s);
    c.classList.toggle("done", order.indexOf(c.dataset.stage) < order.indexOf(s));
  });
}

function notify(text) {
  if (document.hasFocus()) return;
  chrome.notifications.create({ type: "basic", iconUrl: "icon128.png", title: "Auto Apply needs you", message: text.slice(0, 180), priority: 2 });
}

// ---- question card (1 of N, A/B/C, free text, remember, Skip)
function askUser(questions, rememberable, isReady) {
  return new Promise((resolve) => {
    askState = { questions, rememberable, i: 0, resolve, ans: questions.map(() => ({ answer: null, remember: rememberable, skipped: false })) };
    notify(questions[0].text);
    drawAsk();
  });
}

function drawAsk() {
  const box = $("ask");
  if (!askState) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  const { questions, i, ans, rememberable } = askState;
  const q = questions[i], a = ans[i];
  box.classList.remove("hidden");
  box.innerHTML = "";
  const qd = document.createElement("div");
  qd.className = "q";
  qd.textContent = q.text;
  box.appendChild(qd);
  (q.options || []).forEach((opt, k) => {
    const b = document.createElement("button");
    b.className = "opt" + (a.answer === opt ? " sel" : "");
    b.innerHTML = `<b>${String.fromCharCode(65 + k)}</b><span></span>`;
    b.querySelector("span").textContent = opt;
    b.onclick = () => { a.answer = opt; a.skipped = false; next(); };
    box.appendChild(b);
  });
  const ta = document.createElement("textarea");
  ta.placeholder = (q.options || []).length ? "Something else (Enter)" : "Type answer (Enter)";
  if (a.answer && !(q.options || []).includes(a.answer)) ta.value = a.answer;
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && ta.value.trim()) { e.preventDefault(); a.answer = ta.value.trim(); a.skipped = false; next(); }
  });
  box.appendChild(ta);
  if (rememberable) {
    const rem = document.createElement("label");
    rem.innerHTML = `<input type="checkbox" ${a.remember ? "checked" : ""}/> remember`;
    rem.querySelector("input").onchange = (e) => { a.remember = e.target.checked; };
    box.appendChild(rem);
  }
  const foot = document.createElement("div");
  foot.className = "foot";
  foot.innerHTML = `<span><button data-a="prev">‹</button> ${i + 1} of ${questions.length} <button data-a="next">›</button></span><span>${rememberable ? '<button data-a="skip">Skip</button> ' : ""}<button data-a="send" class="primary">Send</button></span>`;
  foot.querySelector('[data-a="prev"]').onclick = () => { if (askState.i > 0) { askState.i--; drawAsk(); } };
  foot.querySelector('[data-a="next"]').onclick = () => { if (askState.i < questions.length - 1) { askState.i++; drawAsk(); } };
  const sk = foot.querySelector('[data-a="skip"]');
  if (sk) sk.onclick = () => { a.skipped = true; a.answer = null; next(); };
  foot.querySelector('[data-a="send"]').onclick = () => { if (!a.answer && ta.value.trim()) a.answer = ta.value.trim(); sendAsk(); };
  box.appendChild(foot);
  ta.focus();
}

function next() {
  if (askState.i < askState.questions.length - 1) { askState.i++; drawAsk(); }
  else if (askState.ans.every((x) => x.answer || x.skipped)) sendAsk();
  else drawAsk();
}

function sendAsk() {
  const out = askState.questions.map((q, k) => Object.assign({}, q, askState.ans[k]));
  out.forEach((x) => { if (!x.key.startsWith("_")) line("user", `${x.text.slice(0, 60)} → ${x.skipped ? "skip" : x.answer}`); });
  const r = askState.resolve;
  askState = null;
  drawAsk();
  r(out);
}

// ---- doubts in the panel: question, its real options, a text box, Skip. A pick fills the field in the tab right away.
// Shared by the single job panel and batch cards (batch.js loads after this file).
function renderNeeds(box, items, answer, waiting) {
  const open = (items || []).filter((x) => x.status !== "done" && x.status !== "skipped");
  if (!open.length) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  box.classList.remove("hidden");
  // Keep what you are typing: only redraw items whose status changed.
  const keep = {};
  box.querySelectorAll(".nq").forEach((d) => { keep[d.dataset.id] = { st: d.dataset.st, el: d }; });
  box.innerHTML = `<div class="nh">Claude has ${open.length} question${open.length > 1 ? "s" : ""}${waiting ? " · I continue once you answer" : ""}</div>`;
  for (const x of open) {
    const old = keep[x.id];
    if (old && old.st === (x.status || "")) { box.appendChild(old.el); continue; }
    const d = document.createElement("div");
    d.className = "nq" + (x.required ? " req" : "");
    d.dataset.id = x.id; d.dataset.st = x.status || "";
    d.innerHTML = `<div class="q"></div>`;
    d.querySelector(".q").textContent = x.label + (x.required ? " *" : " (optional)") + (x.status === "filling" ? "  · filling…" : x.status === "failed" ? "  · didn't stick, pick again" : "");
    const busy = x.status === "filling";
    if (x.draft) { const b = document.createElement("button"); b.className = "opt"; b.textContent = "Use draft"; b.disabled = busy; b.onclick = () => answer(x.id, x.draft); d.appendChild(b); }
    (x.options || []).forEach((o) => { const b = document.createElement("button"); b.className = "opt"; b.textContent = o; b.disabled = busy; b.onclick = () => answer(x.id, o); d.appendChild(b); });
    const ta = document.createElement("textarea");
    ta.placeholder = (x.options || []).length ? "Or type it (Enter)" : "Type the answer (Enter)";
    if (x.draft) ta.value = x.draft;
    ta.disabled = busy;
    ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && ta.value.trim()) { e.preventDefault(); answer(x.id, ta.value.trim()); } };
    d.appendChild(ta);
    const sk = document.createElement("button"); sk.className = "ub"; sk.textContent = "Skip"; sk.disabled = busy; sk.onclick = () => answer(x.id, null);
    d.appendChild(sk);
    box.appendChild(d);
  }
}

function drawNeeds(items, answer, waiting) {
  let box = $("needs");
  if (!box) { box = document.createElement("div"); box.id = "needs"; $("ask").before(box); }
  renderNeeds(box, items, answer, waiting);
  const open = (items || []).filter((x) => x.required && x.status !== "done" && x.status !== "skipped");
  const key = open.map((x) => x.label).join("|");
  if (waiting && key && box.dataset.told !== key) { box.dataset.told = key; notify("Claude has a question: " + open[0].label); }
}

const ui = {
  needs: drawNeeds,
  log: (kind, text) => line(kind, text),
  tool: (name, a) => { lastStep = ["ask", "pause", "ready", "skip"].includes(name) ? null : step(name, a); },
  result: (name, r) => {
    if (!lastStep) return;
    lastStep.classList.remove("run");
    const t = shortRes(r);
    if (/^error/i.test(t)) { lastStep.classList.add("err"); lastStep.textContent = t.replace(/^error: /i, "").replace(/ Call (ready|pause).*$/, ""); }
    lastStep.title += "\n→ " + t;
  },
  link: (tabId, title, url) => {
    card = document.createElement("div");
    card.className = "card";
    card.innerHTML = '<div class="ph"></div><div class="meta"><div class="t"></div><div class="u"></div></div><span class="go">↗</span>';
    card.querySelector(".t").textContent = title || "Job page";
    try { card.querySelector(".u").textContent = new URL(url).hostname; } catch {}
    card.title = "Open the tab being processed";
    card.onclick = async () => {
      const t = await chrome.tabs.update(tabId, { active: true });
      chrome.windows.update(t.windowId, { focused: true });
    };
    steps = null;
    log.appendChild(card);
  },
  page: (b64) => {
    if (!card) return;
    let img = card.querySelector("img");
    if (!img) { img = document.createElement("img"); card.querySelector(".ph").replaceWith(img); }
    img.src = "data:image/jpeg;base64," + b64;
    if (card !== log.lastElementChild) log.appendChild(card); // keep the live card at the bottom
    log.scrollTop = log.scrollHeight;
  },
  stage,
  ask: askUser,
  // The page showed the step is done: close that card as if the answer was clicked.
  dismiss: (key, answer) => {
    if (!askState || askState.questions[0].key !== key) return;
    const r = askState.resolve;
    const out = askState.questions.map((q, k) => Object.assign({}, q, askState.ans[k], { answer }));
    askState = null;
    drawAsk();
    r(out);
  },
  provider: (ev) => {
    if (ev.type === "provider") {
      $("prov").textContent = ev.name.toUpperCase();
      if (ev.note && ev.note !== "active") line("sys", `${ev.name}: ${ev.note}`);
    }
    else line("err", `${ev.name}: ${ev.error.slice(0, 90)}`);
  },
  score: (d, job) => {
    $("score").innerHTML = "";
    const t = document.createElement("span");
    t.textContent = `${job.company || "?"} · ${job.title || "?"} · ${job.type === "internship" ? "intern" : "full time"} · fit `;
    const b = document.createElement("b");
    b.textContent = d.score != null ? d.score : "?";
    $("score").append(t, b);
  },
  done: (status, note) => {
    line("sys", `${status}${note ? ": " + note : ""}`);
    if (status !== "submitted" && status !== "ready") stage("");
    agent = null;
    $("start").disabled = false;
  },
};

// Setup card: resume for this job (required) + transcript (saved once, reused). Then Start.
function setupCard() {
  return new Promise(async (resolve) => {
    const box = $("ask");
    const st = await chrome.storage.local.get(["agentResume", "agentTranscript", "agentCfg", "agentResumes"]);
    let recent = st.agentResumes || (st.agentResume ? [st.agentResume] : []);
    const cfg = st.agentCfg || {};
    let engine = cfg.engine || "local";
    const nanoState = await Nano.check();
    const nanoText = { available: "ready on this Mac", downloadable: "will download on Start (one time, free)", downloading: "downloading…", unavailable: "not available (template drafts used)" }[nanoState] || nanoState;
    let resume = st.agentResume || null, transcript = st.agentTranscript || null;
    const draw = () => {
      box.classList.remove("hidden");
      box.innerHTML = `<div class="q"><b>Before I start</b></div>
        <div class="up"><div><div class="ut">Resume for this job <span class="req">*</span></div>
          ${recent.length > 1 ? `<select id="rs" class="ub" style="max-width:220px;margin-top:4px">${recent.map((r, k) => `<option value="${k}" ${resume && r.name === resume.name ? "selected" : ""}></option>`).join("")}</select>` : `<div class="un" id="rn"></div>`}
          </div><span>${resume ? '<button class="ub" id="rx" title="Remove this resume from the saved list">Remove</button> ' : ""}<button class="ub" id="rb">Upload new</button></span></div>
        <div class="up"><div><div class="ut">Official transcript <span class="opt2">saved for all jobs</span></div><div class="un" id="tn"></div></div><button class="ub" id="tb">${transcript ? "Replace" : "Upload PDF"}</button></div>
        <div class="up"><div><div class="ut">Engine</div><div class="un">${engine === "local" ? `Rules + saved answers + on-device AI (${nanoText}). 0 paid tokens.` : "AI model with your API keys (fallback order in Options)."}</div></div>
          <select id="eng" class="ub"><option value="local" ${engine === "local" ? "selected" : ""}>Local agent</option><option value="ai" ${engine === "ai" ? "selected" : ""}>AI agent</option></select></div>
        <input type="file" id="rf" accept="application/pdf" hidden><input type="file" id="tf" accept="application/pdf" hidden>
        <div class="foot"><span></span><span><button data-a="cancel">Cancel</button> <button data-a="go" class="primary" ${resume ? "" : "disabled"}>Start</button></span></div>`;
      if ($("rn")) $("rn").textContent = resume ? `${resume.name}${resume.text ? "" : " (no text read)"}` : "none yet";
      if ($("rs")) {
        [...$("rs").options].forEach((o, k) => (o.textContent = recent[k].name));
        $("rs").onchange = async (e) => { resume = recent[Number(e.target.value)]; await chrome.storage.local.set({ agentResume: resume }); };
      }
      $("tn").textContent = transcript ? `${transcript.name}${transcript.text ? "" : " (no text read)"}` : "optional, used for GPA and transcript uploads";
      $("eng").onchange = async (e) => { engine = e.target.value; await chrome.storage.local.set({ agentCfg: Object.assign(cfg, { engine }) }); draw(); };
      if ($("rx")) $("rx").onclick = async () => { // drop a resume you no longer need
        recent = recent.filter((r) => r.name !== resume.name);
        resume = recent[0] || null;
        await chrome.storage.local.set({ agentResumes: recent, agentResume: resume });
        draw();
      };
      $("rb").onclick = () => $("rf").click();
      $("tb").onclick = () => $("tf").click();
      $("rf").onchange = async (e) => {
        if (!e.target.files[0]) return;
        box.querySelector(".ut").textContent = "Reading resume…";
        resume = await fileToStored(e.target.files[0]);
        recent = [resume].concat(recent.filter((r) => r.name !== resume.name)).slice(0, 6);
        await chrome.storage.local.set({ agentResume: resume, agentResumes: recent });
        draw();
      };
      $("tf").onchange = async (e) => { if (!e.target.files[0]) return; $("tn").textContent = "reading…"; transcript = await fileToStored(e.target.files[0]); await chrome.storage.local.set({ agentTranscript: transcript }); draw(); };
      box.querySelector('[data-a="cancel"]').onclick = () => { box.classList.add("hidden"); resolve(false); };
      box.querySelector('[data-a="go"]').onclick = () => {
        // Start the on-device model inside this click (Chrome needs a user gesture to download it).
        if (engine === "local" && nanoState !== "unavailable") {
          Nano.warm("You help a job applicant fill application forms. Answer briefly and factually from the facts given. Never invent facts.", (p) => p % 25 === 0 && line("sys", `on-device AI downloading ${p}%`))
            .then((ok) => line("sys", ok ? "on-device AI ready" : "on-device AI unavailable, using templates"));
        }
        box.classList.add("hidden");
        resolve(engine);
      };
    };
    draw();
  });
}

async function start(tabId, showCard) {
  if (agent) return;
  if (!tabId) {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    tabId = t && t.id;
  }
  if (!tabId) return line("err", "no active tab");
  $("start").disabled = true;
  // Resume already saved: start straight away (change files with the Files button).
  const saved = await chrome.storage.local.get(["agentResume", "agentCfg"]);
  let engine;
  if (false && saved.agentResume && !showCard) { // card always shown: resume is chosen per job
    engine = (saved.agentCfg && saved.agentCfg.engine) || "local";
    if (engine === "local" && (await Nano.check()) === "available") Nano.warm("You help a job applicant fill application forms. Answer briefly and factually from the facts given. Never invent facts.");
  } else {
    engine = await setupCard();
  }
  if (!engine) { $("start").disabled = false; return; }
  log.innerHTML = "";
  steps = null; card = null;
  $("score").textContent = "";
  agent = engine === "ai" ? new Agent(tabId, ui) : new LocalAgent(tabId, ui);
  line("sys", `resume: ${saved.agentResume ? saved.agentResume.name : "(from card)"} · change with Files`);
  const ag = agent;
  ag.run().catch((e) => (ag.stopFlag ? ag.end("stopped") : ui.done("error", e.message)));
}

$("start").onclick = () => start();
$("files").onclick = () => { if (!agent) start(undefined, true); };
$("stop").onclick = () => { if (agent) { agent.stop(); if (askState) { const r = askState.resolve; askState = null; drawAsk(); r([]); } } };
$("chat").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target.value.trim()) return;
  line("user", e.target.value);
  if (agent) agent.say(e.target.value); else line("sys", "not running");
  e.target.value = "";
});

// ---- memory tab: learned answers, lessons per site, recorded runs (export for the eval harness)
function memSection(title, items, render, onDelete) {
  const box = $("mem");
  const h = document.createElement("div");
  h.className = "mh";
  h.textContent = `${title} (${items.length})`;
  box.appendChild(h);
  if (!items.length) { const e = document.createElement("div"); e.className = "l-sys"; e.textContent = "none yet"; box.appendChild(e); }
  items.slice().reverse().forEach((it, k) => {
    const row = document.createElement("div");
    row.className = "mrow";
    row.innerHTML = "<div><span></span><br><i></i></div>";
    const [main, sub] = render(it);
    row.querySelector("span").textContent = main;
    row.querySelector("i").textContent = sub;
    if (onDelete) {
      const x = document.createElement("button");
      x.textContent = "✕";
      x.onclick = () => onDelete(items.length - 1 - k);
      row.appendChild(x);
    }
    box.appendChild(row);
  });
}

async function drawMem() {
  const st = await chrome.storage.local.get(["agentMemory", "agentLessons", "agentRuns"]);
  const mem = st.agentMemory || [], les = st.agentLessons || [], runs = st.agentRuns || [];
  $("mem").innerHTML = "";
  const bar = document.createElement("div");
  bar.className = "mbar";
  bar.innerHTML = '<button id="exp">Export runs (JSON)</button>';
  $("mem").appendChild(bar);
  $("exp").onclick = () => {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), runs, lessons: les, memory: mem }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `auto_apply_runs_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  const del = (key, arr) => async (i) => { arr.splice(i, 1); await chrome.storage.local.set({ [key]: arr }); drawMem(); };
  memSection("Lessons", les, (l) => [l.text, `${l.site} · ${l.d || ""}`], del("agentLessons", les));
  memSection("Answers", mem, (m) => [`${m.q} → ${m.a}`, `${m.scope || "global"} · ${m.d || ""}`], del("agentMemory", mem));
  memSection("Runs", runs, (r) => {
    const tools = r.events.filter((e) => e.type === "tool");
    const errs = tools.filter((e) => /error|ERROR/.test(e.res)).length;
    const asks = r.events.filter((e) => e.type === "ask").reduce((n, e) => n + e.qa.length, 0);
    return [`${(r.job && r.job.company) || r.site} · ${(r.job && r.job.title) || ""}`.slice(0, 80), `${r.status} · ${tools.length} steps · ${errs} errors · ${asks} asked · ${Math.round((r.ms || 0) / 1000)}s · ${r.provider || ""}`];
  }, del("agentRuns", runs));
}
function showView(v) {
  for (const [tab, view] of [["tabRun", "runView"], ["tabBatch", "batchView"], ["tabMem", "memView"]]) {
    $(view).classList.toggle("hidden", view !== v);
    $(tab).classList.toggle("active", view === v);
  }
}
$("tabRun").onclick = () => showView("runView");
$("tabBatch").onclick = () => { showView("batchView"); window.batchList && window.batchList(); };
$("tabMem").onclick = () => { showView("memView"); drawMem(); };

// ---- keys indicator + auto start from the popup / shortcut
chrome.storage.local.get("agentKeys").then(({ agentKeys = {} }) => {
  const n = Object.values(agentKeys).filter(Boolean).length;
  $("dot").className = "dot " + (n ? "on" : "off");
  $("dot").title = n ? `${n} API key(s)` : "No API keys: Options → Import .env";
  if (!n) line("sys", "Local agent needs no keys. AI agent: Options → Import .env");
});
chrome.runtime.onMessage.addListener((m) => { if (m && m.type === "jpStart") start(m.tabId); });
// Old local resume copies (Downloads/jp-resumes) left by jobs never submitted: removed after 12 h.
jpRemoveCopies(null).then((n) => n && line("sys", `removed ${n} old local resume cop${n > 1 ? "ies" : "y"}`)).catch(() => {});
chrome.storage.session.get("jpStart").then(({ jpStart }) => {
  if (jpStart && Date.now() - jpStart.ts < 15000) { chrome.storage.session.remove("jpStart"); start(jpStart.tabId); }
});

