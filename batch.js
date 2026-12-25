// Batch: run the local agent on several open job tabs at once.
// Each job gets its own window (tiled side by side, so every page renders and takes real clicks),
// its own resume (auto matched by company name in the file name) and its own card with steps + questions.
(() => {
  const $ = (id) => document.getElementById(id);
  const NOT_JOB = /(^|\.)(claude\.ai|chatgpt\.com|openai\.com|mail\.google\.com|docs\.google\.com|drive\.google\.com|calendar\.google\.com|outlook\.|teams\.microsoft|slack\.com|whatsapp|youtube\.com|linkedin\.com\/feed)/i;
  const LIKELY = /job|career|apply|greenhouse|lever\.co|workday|smartrecruiters|icims|successfactors|sapsf|ashbyhq|workable|paylocity|oraclecloud|taleo|jobvite|bamboohr|recruit|hiring|talent/i;
  const STOP_WORDS = new Set([...(typeof KNOW !== "undefined" ? [KNOW.name.first, KNOW.name.last] : []).map((s) => String(s || "").toLowerCase()), "resume", "intern", "internship", "engineer", "software", "data", "senior", "junior", "full", "time", "pdf", "the", "and", "for", "with", "job", "jobs", "careers", "career", "apply", "application", "group", "inc", "llc", "com", "www"]);
  const toks = (s) => (s || "").toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

  let rows = [], running = [], queue = [], resumes = [];

  // Best resume for a job: most company/title words shared with the file name, else the newest one.
  function matchResume(tab) {
    const want = new Set(toks(tab.title + " " + new URL(tab.url).hostname));
    let best = 0, score = 0;
    resumes.forEach((r, k) => {
      const s = toks(r.name).filter((t) => want.has(t) || [...want].some((w) => w.startsWith(t) || t.startsWith(w))).length;
      if (s > score) { score = s; best = k; }
    });
    return best;
  }

  async function list() {
    const st = await chrome.storage.local.get(["agentResumes", "agentResume"]);
    resumes = st.agentResumes || (st.agentResume ? [st.agentResume] : []);
    const tabs = (await chrome.tabs.query({})).filter((t) => /^https?:/.test(t.url || "") && !NOT_JOB.test(new URL(t.url).hostname + new URL(t.url).pathname));
    rows = tabs.map((t) => ({ tab: t, on: LIKELY.test(t.url + " " + t.title), resume: matchResume(t) }));
    draw();
  }

  function draw() {
    const box = $("batchList");
    box.innerHTML = "";
    if (!rows.length) { box.innerHTML = '<div class="l-sys">No job tabs open. Open the job pages, then press Refresh.</div>'; return; }
    rows.forEach((r, i) => {
      const d = document.createElement("div");
      d.className = "brow";
      d.innerHTML = `<input type="checkbox" ${r.on ? "checked" : ""}><div class="bmeta"><div class="t"></div><div class="u"></div>
        <select class="ub"></select></div><button class="ub up2" title="Upload a resume for this job">＋</button><input type="file" accept="application/pdf" hidden>`;
      d.querySelector(".t").textContent = r.tab.title || r.tab.url;
      d.querySelector(".u").textContent = new URL(r.tab.url).hostname;
      d.querySelector("input[type=checkbox]").onchange = (e) => (r.on = e.target.checked);
      const sel = d.querySelector("select");
      resumes.forEach((res, k) => { const o = document.createElement("option"); o.value = k; o.textContent = res.name; if (k === r.resume) o.selected = true; sel.appendChild(o); });
      if (!resumes.length) { const o = document.createElement("option"); o.textContent = "no resume yet, press ＋"; sel.appendChild(o); }
      sel.onchange = (e) => (r.resume = Number(e.target.value));
      const fi = d.querySelector("input[type=file]");
      d.querySelector(".up2").onclick = () => fi.click();
      fi.onchange = async (e) => {
        if (!e.target.files[0]) return;
        const res = await fileToStored(e.target.files[0]);
        resumes = [res].concat(resumes.filter((x) => x.name !== res.name)).slice(0, 20);
        await chrome.storage.local.set({ agentResumes: resumes });
        rows.forEach((x) => { if (x !== r) x.resume = matchResume(x.tab); });
        r.resume = 0;
        draw();
      };
      box.appendChild(d);
    });
  }

  // ---- per job card: a small copy of the side panel (steps, questions, review)
  function makeCard(r) {
    const c = document.createElement("div");
    c.className = "bcard";
    c.innerHTML = `<div class="bh"><b></b><span class="bs">queued</span><button class="ub" data-a="stop" title="Stop this job">■</button></div><div class="bl"></div><div class="bneed hidden"></div><div class="bask hidden"></div>`;
    c.querySelector("b").textContent = (r.tab.title || "").slice(0, 60);
    c.querySelector('[data-a="stop"]').onclick = (e) => { e.target.disabled = true; stopJob(r); };
    $("batchRuns").appendChild(c);
    r.card = c;
    const bl = c.querySelector(".bl"), bs = c.querySelector(".bs"), ask = c.querySelector(".bask");
    let last = null;
    const add = (cls, text) => { const d = document.createElement("div"); d.className = cls; d.textContent = text; bl.appendChild(d); while (bl.children.length > 7) bl.firstChild.remove(); return d; };
    const ui = {
      log: (k, t) => add("l-" + k, t),
      tool: (n, a) => { last = ["ask", "pause", "ready", "skip"].includes(n) ? null : add("step run", (typeof LABEL[n] === "function" ? [].concat(LABEL[n](a || {})).join(" ") : n).slice(0, 80)); },
      result: (n, res) => { if (!last) return; last.classList.remove("run"); try { const j = JSON.parse(res); if (j.error) { last.classList.add("err"); last.textContent = j.error.slice(0, 80); } } catch {} },
      link: () => {}, page: () => {}, provider: () => {},
      stage: (s) => { if (s) bs.textContent = { read: "reading", fill: "filling", ask: "needs you", submit: "ready for review" }[s] || s; c.classList.toggle("need", s === "ask" || s === "submit"); },
      score: (d, job) => { c.querySelector("b").textContent = `${job.company || "?"} · ${job.title || ""}`.slice(0, 70) + (d.score != null ? ` · fit ${d.score}` : ""); },
      ask: (questions, rememberable) => new Promise((resolve) => {
        // A job waiting for you frees its slot: the next queued job starts, the batch never stalls on one question.
        r.waiting = true; pump();
        resolve = ((done) => (v) => { r.waiting = false; done(v); })(resolve);
        r.pending = resolve;
        r.askKey = questions[0].key;
        const out = questions.map((q) => Object.assign({}, q, { answer: null, remember: rememberable, skipped: false }));
        let i = 0;
        if (!document.hasFocus()) chrome.notifications.create({ type: "basic", iconUrl: "icon128.png", title: `Auto Apply: ${(r.agent && r.agent.job.company) || "a job"} needs you`, message: questions[0].text.slice(0, 160), priority: 2 });
        const show = () => {
          const q = out[i];
          ask.classList.remove("hidden");
          ask.innerHTML = `<div class="q"></div>`;
          ask.querySelector(".q").textContent = `${questions.length > 1 ? `${i + 1}/${questions.length} · ` : ""}${q.text}`;
          (q.options || []).forEach((o) => { const b = document.createElement("button"); b.className = "opt"; b.textContent = o; b.onclick = () => { q.answer = o; nextQ(); }; ask.appendChild(b); });
          const ta = document.createElement("textarea");
          ta.placeholder = "Type answer (Enter)";
          ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && ta.value.trim()) { e.preventDefault(); q.answer = ta.value.trim(); nextQ(); } };
          ask.appendChild(ta);
          const sk = document.createElement("button"); sk.className = "ub"; sk.textContent = "Skip"; sk.onclick = () => { q.skipped = true; nextQ(); };
          ask.appendChild(sk);
          if (rememberable && q.scope !== "company") { // default: answer is saved for THIS company only (no cross-job leaks)
            const all = document.createElement("label"); all.className = "l-sys";
            all.innerHTML = '<input type="checkbox"> use for all jobs';
            all.querySelector("input").onchange = (e) => (q.forAll = e.target.checked);
            ask.appendChild(all);
          }
        };
        const nextQ = () => {
          if (++i < out.length) return show();
          ask.classList.add("hidden"); ask.innerHTML = ""; r.pending = null;
          resolve(out);
        };
        show();
      }),
      // Doubts on this job's card: pick an option or type; it is filled in the tab at once. Waiting frees the slot.
      needs: (items, answer, waiting) => {
        if (waiting && !r.waiting) { r.waiting = true; pump(); }
        if (!waiting && r.waiting && !r.pending) r.waiting = false;
        renderNeeds(c.querySelector(".bneed"), items, answer, waiting);
      },
      dismiss: (key, answer) => { // the page showed the step is done: close the card as if clicked
        if (!r.pending || r.askKey !== key) return;
        const f = r.pending; r.pending = null;
        ask.classList.add("hidden"); ask.innerHTML = "";
        f([{ key, answer, remember: false, skipped: false }]);
      },
      done: (status, note) => {
        bs.textContent = status + (note ? ": " + note : "");
        c.classList.remove("need");
        c.classList.add(status === "submitted" || status === "ready" ? "ok" : "off");
        r.agent = null;
        running = running.filter((x) => x !== r);
        pump();
      },
    };
    return ui;
  }

  // Stop one job now: no more page actions (send() refuses), open question card closed, card shows it at once.
  function stopJob(r) {
    if (r.agent) r.agent.stop();
    if (r.card) { r.card.querySelector(".bs").textContent = "stopping…"; const a = r.card.querySelector(".bask"); a.classList.add("hidden"); a.innerHTML = ""; }
    if (r.pending) { const f = r.pending; r.pending = null; f([]); }
  }

  // Tile: one window per running job, side by side on the screen.
  let slot = 0;
  async function place(r) {
    if (!$("tile").checked) return;
    const n = Math.max(1, Number($("conc").value));
    const W = screen.availWidth - 420, H = screen.availHeight; // leave room for this panel's window
    const w = Math.floor(W / n), k = slot++ % n;
    try {
      const win = await chrome.windows.create({ tabId: r.tab.id, left: 420 + k * w, top: 0, width: Math.max(w, 500), height: H, focused: false });
      r.tab = (await chrome.tabs.query({ windowId: win.id }))[0] || r.tab;
    } catch {}
  }

  let pumping = false, again = false;
  async function pump() {
    if (pumping) { again = true; return; } // one pump at a time; a call made meanwhile re-runs it after
    pumping = true;
    do {
    again = false;
    const n = Math.max(1, Number($("conc").value));
    while (running.filter((x) => !x.waiting).length < n && queue.length) {
      const r = queue.shift();
      running.push(r);
      await place(r);
      const ui = makeCard(r);
      const resume = resumes[r.resume];
      r.agent = new LocalAgent(r.tab.id, ui, {
        resume, shared: !$("tile").checked, batch: true,
        // Resumes other open jobs still need: never removed after this job is submitted.
        resumesInUse: () => queue.concat(running).filter((x) => x !== r).map((x) => resumes[x.resume] && resumes[x.resume].name).filter(Boolean),
      });
      ui.log("sys", `resume: ${resume ? resume.name : "none"}`);
      const ag = r.agent;
      ag.run().catch((e) => (ag.stopFlag ? ag.end("stopped") : ui.done("error", e.message)));
      await new Promise((ok) => setTimeout(ok, 1500)); // stagger starts
    }
    } while (again);
    $("bStart").disabled = running.length > 0 || queue.length > 0;
    pumping = false;
  }

  async function startAll() {
    const pick = rows.filter((r) => r.on);
    if (!pick.length) return;
    if (!resumes.length) { alert("Upload at least one resume (＋)."); return; }
    // On-device AI needs a user gesture to start: warm it inside this click.
    if ((await Nano.check()) !== "unavailable") Nano.warm("You help a job applicant fill application forms. Answer briefly and factually from the facts given. Never invent facts.");
    $("batchRuns").innerHTML = "";
    queue = pick.slice();
    slot = 0;
    $("bStart").disabled = true;
    pump();
  }

  $("bRefresh").onclick = list;
  $("bStart").onclick = startAll;
  $("bStopAll").onclick = () => { queue = []; running.slice().forEach(stopJob); };
  window.batchList = list;
})();
