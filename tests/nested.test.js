const test = require("node:test");
const assert = require("node:assert");
const { subOptions } = require("../guards.js");
const { load } = require("./harness.js");

const O = (...t) => t.map((text, k) => ({ text, x: 10, y: 10 + k * 20 }));
const TOP = O("Career Websites", "Employee Referral", "Internal", "Job Sites");

test("subOptions: new list after a category click is its sub list (back row dropped)", () => {
  assert.deepEqual(subOptions(TOP, O("Back", "Company Website", "LinkedIn"), "Career Websites").map((o) => o.text), ["Company Website", "LinkedIn"]);
});
test("subOptions: list closed or unchanged means a leaf was chosen", () => {
  assert.equal(subOptions(TOP, [], "Internal"), null);
  assert.equal(subOptions(TOP, TOP, "Internal"), null);
});

// Fake Workday multiselect: top categories, clicking "Career Websites" opens its sub list, clicking a leaf sets the value.
function workday() {
  let screen = [], value = "";
  const clicks = [];
  const at = (x, y) => screen.find((o) => o.x === x && o.y === y);
  const chrome = {
    storage: { local: { get: async () => ({}), set: async () => {} } },
    debugger: {
      attach: async () => {},
      sendCommand: async (_t, m, p) => {
        if (m === "Input.dispatchMouseEvent" && p.type === "mousePressed") {
          const hit = at(p.x, p.y);
          if (!hit && p.y === 500) screen = TOP; // the field itself
          else if (hit) {
            clicks.push(hit.text);
            if (hit.text === "Career Websites") screen = O("Back", "Company Website", "LinkedIn").map((o) => ({ ...o, x: 30 }));
            else if (hit.text !== "Back") value = hit.text; // leaf: chip added, menu stays open (multi)
          }
        }
        return {};
      },
    },
    tabs: {
      sendMessage: async (_t, msg) => {
        if (msg.name === "rect") return { ok: true, x: 50, y: 500, value };
        if (msg.name === "open_options") return { ok: true, options: screen };
        return { ok: true };
      },
    },
  };
  return { chrome, clicks, get value() { return value; } };
}

test("Workday 'How did you hear': goes Career Websites › Company Website, not stopping at the category", async () => {
  const w = workday();
  const ctx = load(w.chrome);
  const a = new ctx.LocalAgent(1, { log() {}, tool() {}, result() {} }, {});
  a.cfg = { slowMs: 0 }; a.wait = async () => {}; a.job = { type: "full_time" }; a.trace = { url: "", events: [], id: 1 }; a.profile = {};
  a.facts = () => "";
  const f = { id: "0.3", label: "How Did You Hear About Us?*", kind: "combobox", multi: true, required: true };
  const ok = await a._trustedChoose(f, { any: ["company website", "careers", "career", "job board", "linkedin"], text: "Company careers website" });
  assert.equal(ok, true);
  assert.deepEqual(w.clicks, ["Career Websites", "Company Website"]);
  assert.equal(w.value, "Company Website");
});
