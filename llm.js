// Multi-provider LLM client with automatic fallback (port of Self_Apply_Agent_Pro/llm.py).
// Order: Groq (free, lean requests) -> Gemini -> Anthropic -> OpenAI. Models editable in Options.
// Failed provider cools down 90s, bad key 15 min.
// Neutral history (provider can switch mid job):
//   {role:"user", text, snap?, img?}
//   {role:"assistant", text, calls:[{id,name,args}]}
//   {role:"tool", results:[{id,name,content,snap?,img?}]}
// Only the NEWEST snapshot/screenshot is sent (saves tokens).

const PROVIDERS = [
  // lean: free tier is 8K tokens/min, so send a trimmed history and a smaller snapshot.
  { name: "groq", type: "openai", base: "https://api.groq.com/openai/v1/", model: "openai/gpt-oss-120b", key: "GROQ_API_KEY", vision: false, lean: true },
  { name: "gemini", type: "openai", base: "https://generativelanguage.googleapis.com/v1beta/openai/", model: "gemini-2.5-flash", key: "GEMINI_API_KEY", vision: true, discover: true },
  { name: "anthropic", type: "anthropic", model: "claude-sonnet-5-5", key: "ANTHROPIC_API_KEY", vision: true },
  { name: "openai", type: "openai", base: "https://api.openai.com/v1/", model: "gpt-4.1", key: "OPENAI_API_KEY", maxParam: "max_completion_tokens", vision: true },
];

// Lean history: first user turn + last N turns (starting at an assistant turn so tool pairs stay valid),
// snapshots cut, no images. Keeps one request under ~7K tokens.
function leanHistory(h, keepTurns = 8, snapMax = 5000) {
  let out = h;
  if (h.length > keepTurns + 1) {
    let start = h.length - keepTurns;
    while (start < h.length && h[start].role !== "assistant") start++;
    out = [h[0]].concat(h.slice(start));
  }
  return out.map((t) => {
    if (t.role === "user") return Object.assign({}, t, { img: null, snap: t.snap && t.snap.slice(0, snapMax) });
    if (t.role === "tool") return Object.assign({}, t, { results: t.results.map((r) => Object.assign({}, r, { img: null, snap: r.snap && r.snap.slice(0, snapMax), content: String(r.content).slice(0, 1500) })) });
    return t;
  });
}
const leanSystem = (sys) => sys.replace(/\nRESUME TEXT:\n[\s\S]*?\n\nTRANSCRIPT \(GPA, courses, dates\):\n[\s\S]*?\n\nANSWERS:/, "\n(Resume and transcript text: call resume_text() / transcript_text() when needed.)\n\nANSWERS:");


function lastSnapIdx(h) {
  let idx = -1;
  h.forEach((t, i) => {
    if (t.role === "user" && (t.snap || t.img)) idx = i;
    if (t.role === "tool" && t.results.some((r) => r.snap || r.img)) idx = i;
  });
  return idx;
}
const aImg = (b64) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } });
const oImg = (b64) => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + b64 } });
const withSnap = (text, snap, keep) => text + (snap && keep ? "\n\nSNAPSHOT:\n" + snap : "");

function toAnthropic(h) {
  const keep = lastSnapIdx(h), msgs = [];
  h.forEach((t, i) => {
    if (t.role === "user") {
      const txt = withSnap(t.text, t.snap, i === keep);
      msgs.push({ role: "user", content: t.img && i === keep ? [{ type: "text", text: txt }, aImg(t.img)] : txt });
    } else if (t.role === "assistant") {
      const blocks = [];
      if (t.text) blocks.push({ type: "text", text: t.text });
      (t.calls || []).forEach((c) => blocks.push({ type: "tool_use", id: c.id, name: c.name, input: c.args }));
      if (blocks.length) msgs.push({ role: "assistant", content: blocks });
    } else {
      msgs.push({ role: "user", content: t.results.map((r) => {
        const txt = withSnap(r.content, r.snap, i === keep);
        return { type: "tool_result", tool_use_id: r.id, content: r.img && i === keep ? [{ type: "text", text: txt }, aImg(r.img)] : txt };
      }) });
    }
  });
  return msgs;
}

function toOpenAI(system, h) {
  const keep = lastSnapIdx(h), msgs = [{ role: "system", content: system }];
  h.forEach((t, i) => {
    if (t.role === "user") {
      const txt = withSnap(t.text, t.snap, i === keep);
      msgs.push({ role: "user", content: t.img && i === keep ? [{ type: "text", text: txt }, oImg(t.img)] : txt });
    } else if (t.role === "assistant") {
      const m = { role: "assistant", content: t.text || null };
      if (t.calls && t.calls.length) m.tool_calls = t.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } }));
      msgs.push(m);
    } else {
      t.results.forEach((r) => msgs.push({ role: "tool", tool_call_id: r.id, content: withSnap(r.content, r.snap, i === keep) }));
      const imgs = t.results.filter((r) => r.img).map((r) => r.img);
      if (imgs.length && i === keep) msgs.push({ role: "user", content: [{ type: "text", text: "Current screenshot:" }, oImg(imgs[imgs.length - 1])] });
    }
  });
  return msgs;
}

class LLM {
  constructor(keys, emit = () => {}, models = {}) {
    this.keys = keys || {};
    this.models = models || {};
    this.emit = emit;
    this.cool = {};
    this.active = null;
  }

  async call(s, system, history, tools, maxTokens) {
    const key = this.keys[s.key];
    s = Object.assign({}, s, { model: this.models[s.name] || s.model });
    if (s.lean) { history = leanHistory(history); system = leanSystem(system); maxTokens = Math.min(maxTokens, 1200); }
    else if (this.saver) { history = leanHistory(history, 12, 8000); system = leanSystem(system); maxTokens = Math.min(maxTokens, 1500); }
    if (!s.vision) history = history.map((t) => t.role === "tool" ? Object.assign({}, t, { results: t.results.map((r) => Object.assign({}, r, { img: null })) }) : Object.assign({}, t, { img: null }));
    if (s.type === "anthropic") {
      const body = {
        model: s.model, max_tokens: maxTokens,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages: toAnthropic(history),
      };
      if (tools) {
        body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
        body.tool_choice = { type: "auto", disable_parallel_tool_use: true };
      }
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
      const j = await r.json();
      return {
        text: j.content.filter((b) => b.type === "text").map((b) => b.text).join(""),
        calls: j.content.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, args: b.input })),
      };
    }
    const body = { model: s.model, messages: toOpenAI(system, history) };
    body[s.maxParam || "max_tokens"] = maxTokens;
    if (tools) body.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
    const r = await fetch(s.base + "chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
    const m = (await r.json()).choices[0].message;
    return {
      text: m.content || "",
      calls: (m.tool_calls || []).map((tc) => {
        let args = {};
        try { args = JSON.parse(tc.function.arguments || "{}"); } catch {}
        return { id: tc.id || "call_" + Date.now(), name: tc.function.name, args };
      }),
    };
  }

  // Gemini: model names change; list what this key can use and pick the best one.
  async discover(s) {
    const r = await fetch(s.base + "models", { headers: { authorization: "Bearer " + this.keys[s.key] } });
    if (!r.ok) return null;
    const ids = ((await r.json()).data || []).map((m) => String(m.id).replace(/^models\//, ""))
      .filter((id) => /^gemini/.test(id) && !/embed|tts|image|live|audio|vision|exp|preview|thinking|lite/.test(id));
    const rank = (id) => (/pro/.test(id) ? 2 : /flash/.test(id) ? 1 : 0) * 100 + parseFloat((/gemini-(\d+(\.\d+)?)/.exec(id) || [0, 0])[1]);
    ids.sort((x, y) => rank(y) - rank(x));
    return ids[0] || null;
  }

  async chat(system, history, tools = null, maxTokens = 1500) {
    const keyed = PROVIDERS.filter((s) => this.keys[s.key] && !(this.dead || {})[s.name]);
    if (!keyed.length) throw new Error("No working API keys. Options → Import .env (GROQ / GEMINI / ANTHROPIC / OPENAI).");
    const now = Date.now();
    const order = keyed.filter((s) => (this.cool[s.name] || 0) <= now);
    const errors = [];
    for (const s of order.length ? order : keyed) {
      let cool = 90000;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const out = await this.call(s, system, history, tools, maxTokens);
          if (this.active !== s.name) this.emit({ type: "provider", name: s.name, note: this.active ? "switched from " + this.active : "active" });
          this.active = s.name;
          out.provider = s.name;
          return out;
        } catch (e) {
          const msg = String(e.message || e).slice(0, 300);
          errors.push(`${s.name}: ${msg.slice(0, 160)}`);
          this.emit({ type: "provider_error", name: s.name, error: msg.slice(0, 160) });
          if (/no credits|insufficient_quota|billing|credit balance/i.test(msg)) { this.dead = Object.assign(this.dead || {}, { [s.name]: true }); break; }
          if (/\b(401|403)\b|invalid.*key|api key/i.test(msg)) { this.dead = Object.assign(this.dead || {}, { [s.name]: true }); break; }
          if (/\b404\b/.test(msg) && s.discover && !this.models[s.name + "_tried"]) {
            this.models[s.name + "_tried"] = true;
            const m = await this.discover(s).catch(() => null);
            if (m) { this.models[s.name] = m; this.emit({ type: "provider", name: s.name, note: "using " + m }); continue; }
          }
          if (/\b404\b|\b413\b|too large/i.test(msg)) break;
          if (/tokens per day|TPD|requests per day|RPD/i.test(msg)) { cool = 3600000; break; } // daily cap: try again in 1h
          const wait = /try again in ([\d.]+)(ms|s)/i.exec(msg);
          if (wait) {
            const ms = parseFloat(wait[1]) * (wait[2] === "ms" ? 1 : 1000) + 500;
            if (ms <= 25000) { this.emit({ type: "provider", name: s.name, note: `rate limited, waiting ${Math.ceil(ms / 1000)}s` }); await new Promise((r) => setTimeout(r, ms)); continue; }
          }
          if (attempt === 0) await new Promise((r) => setTimeout(r, 2000)); else break;
        }
      }
      this.cool[s.name] = Date.now() + cool;
    }
    throw new Error("All providers failed: " + errors.join(" | "));
  }
}
