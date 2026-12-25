// The public knowledge.js must hold example data only, in the shape the agent reads.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { load } = require("./harness");

const src = fs.readFileSync(path.join(__dirname, "..", "knowledge.js"), "utf8");
const ctx = vm.createContext({});
vm.runInContext(src + "\nthis.K = KNOW;", ctx);
const K = ctx.K;

test("example knowledge has every key the agent reads", () => {
  for (const k of ["name", "phone", "address", "education", "work", "places", "location", "available", "summary", "essay", "profile"]) assert.ok(K[k], k);
  for (const k of ["line2", "state", "stateCode", "zip", "county"]) assert.ok(K.address[k], "address." + k);
  assert.ok(K.education[0].names.length && K.education[1].names.length);
  assert.ok(K.profile.firstName && K.profile.email);
});

test("example knowledge is fake (555 phone, example.com email)", () => {
  assert.match(K.profile.phone, /555-0100/);
  assert.match(K.profile.email, /@example\.com$/);
});

test("local agent picks schools and places from KNOW", () => {
  const c = load({ storage: { local: { get: async () => ({}), set: async () => {} } }, runtime: {} }, { KNOW: K });
  const w = vm.runInContext("schoolWant(KNOW.education[1])", c);
  assert.equal(w.text, "Example Institute of Technology");
  assert.deepEqual([...w.searches], ["Example Institute", "Example University", "Other"]);
  const re = vm.runInContext('placeRe({ country: "United States of America", state: "Illinois", city: "Chicago" })', c);
  assert.ok(re.test("Springfield, IL") && re.test("USA") && !re.test("Pune, India"));
});
