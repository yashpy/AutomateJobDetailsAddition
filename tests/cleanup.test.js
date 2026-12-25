const test = require("node:test");
const assert = require("node:assert");
const { pruneResumes, staleCopies } = require("../guards.js");
const { load } = require("./harness.js");

const R = (name) => ({ name, base64: "eA==" });

test("pruneResumes drops the applied resume unless another job uses it", () => {
  const list = [R("Bosch.pdf"), R("Seagate.pdf")];
  assert.deepEqual(pruneResumes(list, "Bosch.pdf", new Set()).map((r) => r.name), ["Seagate.pdf"]);
  assert.equal(pruneResumes(list, "Bosch.pdf", new Set(["Bosch.pdf"])).length, 2);
});

test("staleCopies: only old copies no job is using", () => {
  const now = 100 * 3600 * 1000;
  const e = { a: { id: 1, ts: now - 13 * 3600e3 }, b: { id: 2, ts: now - 1000 }, c: 3, d: { id: 4, ts: 0 } };
  assert.deepEqual(staleCopies(e, now, new Set(["d"])).map((x) => x.key).sort(), ["a", "c"]);
});

function setup(store, opts = {}) {
  const removed = [];
  const chrome = {
    storage: { local: { get: async (k) => { const o = {}; [].concat(k).forEach((x) => (o[x] = store[x])); return o; }, set: async (v) => Object.assign(store, v) } },
    downloads: { removeFile: async (id) => removed.push(id), erase: async () => {} },
    tabs: { sendMessage: async () => ({ ok: true }) },
  };
  const ctx = load(chrome);
  const a = new ctx.LocalAgent(1, { log() {}, done() {}, tool() {}, result() {} }, Object.assign({ resume: R("Bosch.pdf") }, opts));
  a.cfg = {}; a.saveTrace = async () => {}; a.resume = a.opts.resume; // set by loadState() in a real run
  return { a, removed, ctx };
}

test("after Submit: resume leaves the saved list and its local copy is deleted", async () => {
  const store = { agentResumes: [R("Bosch.pdf"), R("Seagate.pdf")], agentResume: R("Bosch.pdf"), jpFilePaths: { k1: { id: 7, ts: Date.now() } } };
  const { a, removed } = setup(store);
  a.usedCopies = new Set(["k1"]);
  await a.end("submitted");
  assert.deepEqual(store.agentResumes.map((r) => r.name), ["Seagate.pdf"]);
  assert.equal(store.agentResume.name, "Seagate.pdf");
  assert.deepEqual(removed, [7]);
  assert.deepEqual(store.jpFilePaths, {});
});

test("filled but not submitted: resume and local copy are kept", async () => {
  const store = { agentResumes: [R("Bosch.pdf")], jpFilePaths: { k1: { id: 7, ts: Date.now() } } };
  const { a, removed } = setup(store);
  a.usedCopies = new Set(["k1"]);
  await a.end("ready");
  assert.equal(store.agentResumes.length, 1);
  assert.deepEqual(removed, []);
});

test("resume another batch job still needs is kept after Submit", async () => {
  const store = { agentResumes: [R("Bosch.pdf")], jpFilePaths: {} };
  const { a } = setup(store, { resumesInUse: () => ["Bosch.pdf"] });
  await a.end("submitted");
  assert.equal(store.agentResumes.length, 1);
});
