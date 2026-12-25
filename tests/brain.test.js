const test = require("node:test");
const assert = require("node:assert");
const { intentOf, sameMeaning, polarityPick } = require("../guards.js");
const { load } = require("./harness.js");

test("brain: different wordings, same meaning", () => {
  const rel = ["Do you have family working at Walmart?", "Do you have a close personal relationship with any employee of the company?",
    "Are you related to any current employee?", "Do you know anyone who works for us?", "Is your spouse or partner a team member here?"];
  for (const q of rel) assert.equal((intentOf(q) || {}).id, "relative_employee", q);
  assert.ok(sameMeaning(rel[0], rel[1]));
  assert.equal(intentOf("Have you ever worked for NVIDIA before?").answer, "No");
  assert.equal(intentOf("Are you subject to a non-compete agreement?").answer, "No");
  assert.equal(intentOf("Are you at least 18 years of age?").answer, "Yes");
  assert.equal(intentOf("Are you willing to undergo a background check?").answer, "Yes");
});

test("brain: never decides sensitive questions or unrelated ones", () => {
  for (const q of ["Have you ever been convicted of a felony?", "Do you require visa sponsorship?", "Are you a US citizen?", "What is your gender?", "Are you currently employed?", "Preferred work location", "Disability status"])
    assert.equal(intentOf(q), null, q);
});

test("polarityPick: sentence options by meaning, only when one option fits", () => {
  assert.equal(polarityPick(["Yes, I have relatives employed", "I do not have any relatives employed here"], "No"), 1);
  assert.equal(polarityPick(["Yes, I have relatives employed", "I do not have any relatives employed here"], "Yes"), 0);
  assert.equal(polarityPick(["No", "Not sure", "Yes"], "No"), -1); // two negative options: unsure
});

function mk(fields) {
  const ctx = load({ storage: { local: { get: async () => ({}), set: async () => {} } }, tabs: { update: async () => ({ windowId: 1 }), sendMessage: async () => ({ ok: true }) }, windows: { update: async () => {} } });
  const asked = [], needs = [], sent = [];
  const a = new ctx.LocalAgent(1, { log() {}, tool() {}, result() {}, stage() {}, ask: (q) => { asked.push(q); return Promise.resolve([]); }, needs: (items, go, waiting) => needs.push({ items: items.map((x) => ({ ...x })), go, waiting }) }, {});
  a.cfg = { slowMs: 0 }; a.wait = () => new Promise((r) => setImmediate(r)); a.job = { type: "full_time", company: "Acme" }; a.trace = { url: "", events: [], id: 1 }; a.profile = {}; a.memory = [];
  a.send = async (fr, name, args) => { sent.push([name, args]); return { ok: true }; };
  a.learnFromHuman = async () => {};
  return { a, asked, needs, sent };
}

test("needInput: question with real options in the panel; your pick fills the field at once", async () => {
  const f = { id: "0.7", label: "Preferred work shift*", kind: "radio", required: true, options: [{ text: "Day" }, { text: "Night" }] };
  const { a, asked, needs } = mk();
  const filled = [];
  a.apply = async (fld, want) => { filled.push([fld.id, want.text]); return true; };
  a.remember = async () => {};
  a.collect = async () => ({ url: "u", fields: [{ ...f, value: "" }], buttons: [], errors: [], invalid: [] });
  const run = a.needInput([f], { url: "u", fields: [f] });
  await new Promise((r) => setImmediate(r));
  const card = needs[needs.length - 1];
  assert.equal(card.waiting, true);
  assert.deepEqual(card.items[0].options, ["Day", "Night"]);
  await card.go("0.7", "Night"); // click in the panel
  assert.equal(await run, true);
  assert.deepEqual(filled, [["0.7", "Night"]]);
  assert.equal(asked.length, 0);
  assert.equal(needs[needs.length - 1].waiting, false);
});

test("needInput: Skip lets the job continue; optional doubts do not block", async () => {
  const req = { id: "0.8", label: "Middle name*", kind: "text", required: true };
  const opt = { id: "0.9", label: "Website", kind: "text", required: false };
  const { a, needs } = mk();
  a.collect = async () => ({ url: "u", fields: [req, opt], buttons: [], errors: [], invalid: [] });
  const run = a.needInput([req, opt], { url: "u", fields: [req, opt] });
  await new Promise((r) => setImmediate(r));
  await needs[needs.length - 1].go("0.8", null);
  assert.equal(await run, true);
  assert.ok(a.deferred.includes("Website"));
});

test("resolve uses the brain and your same-meaning answer", () => {
  const { a } = mk();
  a.ctx = () => ({ type: "full_time", companyWords: [] });
  assert.equal(a.resolve({ label: "Do you have a close relationship with any employee of Acme?", kind: "radio" }).text, "No");
  a.memory = [{ q: "Do you have family working at Acme?", a: "Yes", scope: "override" }]; // you corrected it by hand once;
  assert.equal(a.resolve({ label: "Is any relative of yours employed by the company?", kind: "radio" }).text, "Yes");
});
