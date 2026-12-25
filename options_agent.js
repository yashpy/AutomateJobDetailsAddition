// Auto Apply settings: API keys from your Self_Apply_Agent_Pro .env, resume PDF + text, agent toggles.
const $a = (id) => document.getElementById(id);
const KEY_NAMES = ["OPENAI_API_KEY", "GROQ_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"];
const MODEL_NAMES = ["openai", "groq", "gemini", "anthropic"];
const DEF_CFG = { autopilot: true, vision: true, verify: true, tokenSaver: true, minScore: 45, maxSteps: 150, slowMs: 300 };

function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(raw);
    if (m && KEY_NAMES.includes(m[1])) out[m[1]] = m[2].replace(/^['"]|['"]$/g, "").trim();
  }
  return out;
}

async function showKeys() {
  const { agentKeys = {} } = await chrome.storage.local.get("agentKeys");
  $a("keyStatus").textContent = KEY_NAMES.map((k) => `${k.split("_")[0]}: ${agentKeys[k] ? "set" : "missing"}`).join(" · ");
}

async function loadAgent() {
  const { agentCfg = {}, agentResume, agentTranscript, agentModels = {} } = await chrome.storage.local.get(["agentCfg", "agentResume", "agentTranscript", "agentModels"]);
  MODEL_NAMES.forEach((n) => ($a("m_" + n).value = agentModels[n] || ""));
  $a("transcriptStatus").textContent = agentTranscript ? `using ${agentTranscript.name}${agentTranscript.text ? "" : " (no text read)"}` : "no transcript yet";
  const c = Object.assign({}, DEF_CFG, agentCfg);
  $a("minScore").value = c.minScore;
  $a("maxSteps").value = c.maxSteps;
  $a("slowMs").value = c.slowMs;
  ["autopilot", "vision", "verify", "tokenSaver"].forEach((k) => ($a(k).checked = !!c[k]));
  $a("resumeStatus").textContent = agentResume ? `using ${agentResume.name}` : "no resume yet";
  $a("resumeText").value = (agentResume && agentResume.text) || "";
  showKeys();
}

$a("envFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const keys = parseEnv(await f.text());
  const { agentKeys = {} } = await chrome.storage.local.get("agentKeys");
  await chrome.storage.local.set({ agentKeys: Object.assign(agentKeys, keys) });
  e.target.value = "";
  showKeys();
});

$a("resumeFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $a("resumeStatus").textContent = "reading text…";
  await chrome.storage.local.set({ agentResume: await fileToStored(f) });
  e.target.value = "";
  loadAgent();
});

$a("transcriptFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $a("transcriptStatus").textContent = "reading text…";
  await chrome.storage.local.set({ agentTranscript: await fileToStored(f) });
  e.target.value = "";
  loadAgent();
});

$a("saveAgent").addEventListener("click", async () => {
  const agentCfg = {
    minScore: Number($a("minScore").value) || 45,
    maxSteps: Number($a("maxSteps").value) || 150,
    slowMs: Number($a("slowMs").value) >= 0 ? Number($a("slowMs").value) : 300,
    autopilot: $a("autopilot").checked, vision: $a("vision").checked, verify: $a("verify").checked, tokenSaver: $a("tokenSaver").checked,
  };
  const { agentResume } = await chrome.storage.local.get("agentResume");
  const agentModels = {};
  MODEL_NAMES.forEach((n) => { const v = $a("m_" + n).value.trim(); if (v) agentModels[n] = v; });
  const upd = { agentCfg, agentModels };
  if (agentResume) upd.agentResume = Object.assign(agentResume, { text: $a("resumeText").value });
  await chrome.storage.local.set(upd);
  $a("agentStatus").textContent = "Saved.";
  setTimeout(() => ($a("agentStatus").textContent = ""), 2000);
});

loadAgent();
