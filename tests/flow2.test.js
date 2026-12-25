const test = require("node:test");
const assert = require("node:assert");
const { load } = require("./harness.js");

function mk(url = "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/x", company = "NVIDIA", send) {
  const chrome = { storage: { local: { get: async () => ({}), set: async () => {} } }, tabs: { sendMessage: async (_t, m) => (send ? send(m) : { ok: true }) } };
  const ctx = load(chrome, { KNOW: { phone: {}, education: [{}, {}], places: [] } });
  const a = new ctx.LocalAgent(1, { log() {}, tool() {}, result() {}, done() {}, stage() {} }, {});
  a.cfg = { slowMs: 0 }; a.wait = async () => {}; a.memory = []; a.profile = {};
  a.job = { company, title: "SWE", type: "full_time" }; a.trace = { url, events: [], id: 1 };
  return a;
}
const src = { id: "0.1", label: "How Did You Hear About Us?*", kind: "combobox", required: true };
const pickText = (a, f, opts) => { const i = a.pick(opts, a.resolve(f)); return i >= 0 ? opts[i] : null; };

test("source question: company's own site in any wording", () => {
  const a = mk();
  assert.equal(pickText(a, src, ["Associations", "Event/Conference", "Job Board", "Social Media", "University", "Website"]), "Website");
  assert.equal(pickText(a, src, ["AI Residency Program", "NVIDIA.COM", "Udacity"]), "NVIDIA.COM");
  assert.equal(pickText(a, { ...src, kind: "radio" }, ["Indeed", "Company Website", "Referral"]), "Company Website");
  assert.equal(pickText(a, src, ["LinkedIn", "Careers Page", "Glassdoor"]), "Careers Page");
  assert.equal(pickText(a, src, ["Career Websites", "Employee Referral", "Internal", "Job Sites"]), "Career Websites");
});

test("source question from LinkedIn picks LinkedIn", () => {
  const a = mk("https://nvidia.wd5.myworkdayjobs.com/x?source=LinkedIn");
  assert.equal(pickText(a, src, ["Website", "LinkedIn", "Indeed"]), "LinkedIn");
});

test("looksLikeForm: posting page with a language picker is not a form; resume step is", () => {
  const a = mk();
  assert.equal(a.looksLikeForm({ fields: [{ label: "Select Language", kind: "combobox" }] }), false);
  assert.equal(a.looksLikeForm({ fields: [{ label: "", kind: "file", value: "resume.pdf" }] }), true);
  assert.equal(a.looksLikeForm({ fields: [{ label: "First Name*", kind: "text", required: true }] }), true);
});

test("Stop: no page action runs after stop, job ends as stopped", async () => {
  const sent = [];
  const a = mk(undefined, undefined, (m) => { sent.push(m.name); return { ok: true }; });
  a.saveTrace = async () => {};
  let status;
  a.ui.done = (s) => (status = s);
  a.stop();
  await assert.rejects(a.send(0, "fill", {}), /__stopped/);
  await a.end("error");
  assert.equal(status, "stopped");
  assert.ok(!sent.includes("fill"));
});

test("stale id after re-render: field found again and retried once", async () => {
  let calls = 0;
  const a = mk(undefined, undefined, (m) => {
    if (m.name === "fill") return ++calls === 1 ? { error: "Field not found. Snapshot is stale; use the new ids." } : { ok: true };
    return { ok: true };
  });
  a.collect = async () => ({ fields: [{ id: "0.99", label: "City", kind: "text" }] });
  assert.equal(await a.apply({ id: "0.5", label: "City", kind: "text" }, { text: "Springfield" }), true);
  assert.equal(calls, 2);
});
