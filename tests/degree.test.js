const test = require("node:test");
const assert = require("node:assert");
const { masterPick } = require("../guards.js");
const { load } = require("./harness.js");

test("masterPick: every spelling of a Master's", () => {
  for (const opt of ["MS", "M.S.", "MSc", "Master", "Masters", "Master's", "Master’s Degree", "Master of Science", "Masters Degree", "MS in Computer Science", "Graduate Degree"])
    assert.equal(masterPick(["High School", "Bachelor's", opt, "PhD"]), 2, opt);
});

test("masterPick: Master of Science beats a generic master's; never MBA / MA / PhD", () => {
  assert.equal(masterPick(["Master's Degree", "Master of Science (MS)", "MBA"]), 1);
  assert.equal(masterPick(["MBA", "Master of Arts", "M.Ed.", "PhD", "Bachelor's"]), -1);
  assert.equal(masterPick(["Master of Business Administration", "Masters"]), 1);
});

test("degree rule picks the master's option, not the first word match", () => {
  const ctx = load({ storage: { local: { get: async () => ({}), set: async () => {} } } });
  const a = new ctx.LocalAgent(1, { log() {}, tool() {}, result() {} }, {});
  a.profile = { degree: "Master of Science in Computer Science" };
  const want = { degree: "master", any: ["Master", "M.S.", "MS"], text: "x" };
  assert.equal(a.pick(["Master of Business Administration", "Bachelor of Science", "MS"], want), 2);
  assert.equal(a.pick(["Associate", "Bachelors", "Master’s"], want), 2);
});
