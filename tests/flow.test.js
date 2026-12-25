const test = require("node:test");
const assert = require("node:assert");
const { load } = require("./harness.js");

function mk(uiExtra = {}, sendImpl = async () => ({ ok: true })) {
  const chrome = { storage: { local: { get: async () => ({}), set: async () => {} } }, tabs: { sendMessage: (_t, m) => sendImpl(m) } };
  const ctx = load(chrome);
  const logs = [];
  const ui = Object.assign({ log: (k, t) => logs.push(t), tool() {}, result() {}, stage() {}, ask: () => new Promise(() => {}) }, uiExtra);
  const a = new ctx.LocalAgent(1, ui, {});
  a.cfg = { slowMs: 0 };
  return { a, logs };
}

const form = { url: "https://x.wd1.myworkdayjobs.com/apply/step1", invalid: [] };

test("keepAsIs: a field I filled is never changed again while it has a value", () => {
  const { a } = mk();
  const f = { id: "0.4", label: "City", kind: "text", value: "Springfield" };
  assert.equal(a.keepAsIs(f, form), false);
  a.markDone(f, form);
  assert.equal(a.keepAsIs(f, form), true);
  assert.equal(a.keepAsIs({ ...f, value: "" }, form), false, "went empty: may retry");
  assert.equal(a.keepAsIs(f, { ...form, invalid: ["0.4"] }), false, "site flagged it: may fix");
});

test("keepAsIs: a field you edited by hand is never overwritten", () => {
  const { a } = mk();
  a.humanSet = new Set(["phone"]);
  assert.equal(a.keepAsIs({ id: "0.2", label: "Phone*", kind: "text", value: "480 555 0100" }, form), true);
});

test("keepAsIs: uploaded resume is kept even when the site renames the file", () => {
  const { a } = mk();
  a.resumeUploaded = true;
  assert.equal(a.keepAsIs({ id: "0.9", label: "Resume/CV", kind: "file", value: "resume (1).pdf" }, form), true);
});

test("pageDone waits the configured seconds before moving on", async () => {
  const { a, logs } = mk();
  a.cfg.pageWaitMs = 10000;
  let waited = 0;
  a.wait = async (ms) => { waited += ms; };
  a.learnFromHuman = async () => {};
  assert.equal(await a.pageDone(), true);
  assert.equal(waited, 10000);
  assert.ok(logs.some((t) => /next in 10s/.test(t)));
});

test("pageDone default is 5 s", async () => {
  const { a, logs } = mk();
  delete a.cfg.pageWaitMs;
  let waited = 0;
  a.wait = async (ms) => { waited += ms; };
  a.learnFromHuman = async () => {};
  assert.equal(await a.pageDone(), true);
  assert.equal(waited, 5000);
  assert.ok(logs.some((t) => /next in 5s/.test(t)));
});

test("pageDone stops at once when the job is stopped", async () => {
  const { a } = mk();
  a.wait = async () => { a.stopFlag = true; };
  a.learnFromHuman = async () => {};
  assert.equal(await a.pageDone(), false);
});

test("gate continues by itself when the page shows the step is done", async () => {
  let dismissed = null, resolveCard;
  const { a } = mk({
    ask: () => new Promise((r) => (resolveCard = r)),
    dismiss: (key, answer) => { dismissed = [key, answer]; resolveCard([{ key, answer }]); },
  });
  a.wait = async () => {};
  a.learnFromHuman = async () => {};
  let polls = 0;
  const ok = await a.gate("Solve the CAPTCHA", async () => ++polls >= 3);
  assert.equal(ok, true);
  assert.deepEqual(dismissed, ["_pause", "Done, continue"]);
  assert.equal(polls, 3);
});

test("gate still honours your Skip click", async () => {
  const { a } = mk({ ask: async () => [{ answer: "Skip job" }], dismiss() {} });
  a.wait = () => new Promise(() => {}); // page never done
  a.learnFromHuman = async () => {};
  assert.equal(await a.gate("Sign in", async () => false), false);
});
