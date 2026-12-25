// On-device AI: Chrome's built-in Gemini Nano (Prompt API). Free, local, no API key, no token bill.
// Used by the Local agent for essays and for reasoning about questions the rules don't cover.
const Nano = {
  session: null,
  state: "unknown", // unknown | available | downloadable | downloading | unavailable

  async check() {
    try {
      if (typeof LanguageModel === "undefined") return (this.state = "unavailable");
      this.state = await LanguageModel.availability({ expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] });
    } catch { this.state = "unavailable"; }
    return this.state;
  },

  // Must run inside a click (user gesture) the first time, because it may download the model.
  warm(system, onProgress) {
    if (!this.warming) this.warming = this._warm(system, onProgress);
    return this.warming;
  },

  async _warm(system, onProgress) {
    if (this.session) return true;
    if ((await this.check()) === "unavailable") return false;
    try {
      this.session = await LanguageModel.create({
        initialPrompts: [{ role: "system", content: system }],
        expectedInputs: [{ type: "text", languages: ["en"] }],
        expectedOutputs: [{ type: "text", languages: ["en"] }],
        monitor(m) { m.addEventListener("downloadprogress", (e) => onProgress && onProgress(Math.round(e.loaded * 100))); },
      });
      this.state = "available";
      return true;
    } catch (e) { console.warn("nano", e); return false; }
  },

  // Eyes: image input (Chrome multimodal Prompt API). Falls back to null when this Chrome can't see.
  async canSee() {
    if (this.seeState) return this.seeState === "available";
    try { this.seeState = await LanguageModel.availability({ expectedInputs: [{ type: "image" }, { type: "text", languages: ["en"] }] }); } catch { this.seeState = "unavailable"; }
    return this.seeState === "available";
  },

  async see(jpegBase64, question, schema) {
    let s = null;
    try {
      const blob = await (await fetch("data:image/jpeg;base64," + jpegBase64)).blob();
      const bmp = await createImageBitmap(blob);
      s = await LanguageModel.create({ expectedInputs: [{ type: "image" }, { type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] });
      const out = await s.prompt([{ role: "user", content: [{ type: "text", value: question }, { type: "image", value: bmp }] }], schema ? { responseConstraint: schema } : undefined);
      return schema ? JSON.parse(out) : out;
    } catch (e) { console.warn("nano see", e); return null; }
    finally { try { s && s.destroy(); } catch {} }
  },

  async ask(text, schema) {
    if (!this.session) return null;
    const s = await this.session.clone(); // fresh context each question, shared system prompt
    try {
      const out = await s.prompt(text, schema ? { responseConstraint: schema } : undefined);
      return schema ? JSON.parse(out) : out;
    } catch (e) { console.warn("nano prompt", e); return null; }
    finally { try { s.destroy(); } catch {} }
  },
};

// Template essay writer: used when Nano is unavailable. Built only from resume + JD facts.
function templateEssay(question, job, resumeText, jdText) {
  const r = (resumeText || "").toLowerCase(), j = (jdText || "").toLowerCase();
  const skills = TECH.filter((k) => j.includes(k) && r.includes(k)).slice(0, 5);
  const list = skills.length ? skills.join(", ").replace(/, ([^,]*)$/, " and $1") : "data engineering and software development";
  const co = job.company || "your team";
  const q = question.toLowerCase();
  const E = (typeof KNOW !== "undefined" && KNOW.essay) || {};
  const cur = E.current || "current role", past = E.past || "earlier software engineering work", deg = E.degree || "degree";
  if (/cover letter|why .*(us|company|interested|join|role)|interest in|motivat/.test(q)) {
    return `I am excited about the ${job.title || "role"} at ${co} because it matches the work I do every day. In my ${cur} I build systems like these, and before that I spent ${past}. The role's focus on ${list} lines up directly with that experience, and I am completing my ${deg}. I would bring hands on ownership, clear communication and a habit of shipping reliable systems to ${co}.`;
  }
  if (/tell us about|describe|experience with|project/.test(q)) {
    return `In my ${cur} I design and maintain systems end to end, and before that I spent ${past}. Across both I have worked with ${list}, owning work from requirements through deployment and monitoring.`;
  }
  return `My background in ${list}, my ${cur}, ${past}, and my ${deg} prepare me well for this.`;
}
