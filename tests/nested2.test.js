// Workday nested source lists where the child repeats the parent's name, and a stray phone code list.
const test = require("node:test");
const assert = require("node:assert");
const { subOptions, subFallback } = require("../guards.js");
const { load } = require("./harness.js");

const O = (...t) => t.map((text, k) => ({ text, x: 10, y: 10 + k * 20 }));
const TOP = O("Advertising", "Agency", "Job Board", "Other", "Referral", "Search Engine", "Social Media", "Walmart Career Site");

test("subOptions: child with the same name as its category is the sub list", () => {
  const after = O("Walmart Career Site", "Walmart Career Site").map((o) => ({ ...o, x: 30 }));
  const sub = subOptions(TOP, after, "Walmart Career Site");
  assert.equal(sub.length, 1);
  assert.equal(sub[0].y, after[1].y); // the child row, not the header
  assert.equal(subOptions(sub, after, "Walmart Career Site"), null); // leaf chosen, multi menu still open
});

test("subFallback: only option, company name, then career/site row; only for source questions", () => {
  assert.equal(subFallback(["Udacity"], "How Did You Hear About Us?", []), 0);
  assert.equal(subFallback(["AI Residency Program", "NVIDIA.COM", "Udacity"], "How did you hear about us", ["nvidia"]), 1);
  assert.equal(subFallback(["Indeed", "Careers Page"], "Source", []), 1);
  assert.equal(subFallback(["Udacity"], "Preferred location", []), -1);
});

function walmart({ phoneFirst } = {}) {
  let screen = [], value = "", opened = 0;
  const clicks = [];
  const at = (x, y) => screen.find((o) => o.x === x && o.y === y);
  const codes = O("Afghanistan (+93)", "Albania (+355)", "Algeria (+213)").map((o) => ({ ...o, x: 90 }));
  const chrome = {
    storage: { local: { get: async () => ({}), set: async () => {} } },
    debugger: {
      attach: async () => {},
      sendCommand: async (_t, m, p) => {
        if (m === "Input.dispatchKeyEvent" && p.type === "keyDown" && p.key === "Escape") screen = [];
        if (m === "Input.dispatchMouseEvent" && p.type === "mousePressed") {
          const hit = at(p.x, p.y);
          if (!hit && p.y === 500) { opened++; screen = phoneFirst && opened === 1 ? codes : TOP; }
          else if (hit) {
            clicks.push(hit.text);
            if (hit.x === 10 && hit.text === "Walmart Career Site") screen = O("Walmart Career Site", "Walmart Career Site").map((o) => ({ ...o, x: 30 }));
            else if (hit.x === 30 && hit.y === 30) value = hit.text; // child row (header is y 10)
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
  return { chrome, clicks, openCodes() { screen = codes; }, get value() { return value; } };
}

async function run(w) {
  const ctx = load(w.chrome);
  const a = new ctx.LocalAgent(1, { log() {}, tool() {}, result() {} }, {});
  a.cfg = { slowMs: 0 }; a.wait = async () => {}; a.job = { type: "full_time", company: "Walmart" }; a.trace = { url: "https://walmart.wd5.myworkdayjobs.com/x", events: [], id: 1 }; a.profile = {};
  a.facts = () => "";
  const f = { id: "0.3", label: "How Did You Hear About Us?*", kind: "combobox", multi: true, required: true };
  return a._trustedChoose(f, { any: ["company website", "career site", "walmart", "website", "careers"], text: "Company careers website" });
}

test("Walmart: Walmart Career Site › Walmart Career Site (same name child) is clicked", async () => {
  const w = walmart();
  assert.equal(await run(w), true);
  assert.deepEqual(w.clicks, ["Walmart Career Site", "Walmart Career Site"]);
  assert.equal(w.value, "Walmart Career Site");
});

test("a phone code list opened first: closed, field reopened, source still picked", async () => {
  const w = walmart({ phoneFirst: true });
  assert.equal(await run(w), true);
  assert.equal(w.value, "Walmart Career Site");
});

test("phone code list already open before we start: closed first, no state-in-phone-code mixup", async () => {
  const w = walmart();
  const ctx = load(w.chrome);
  // open a phone code list before the choose starts
  w.openCodes();
  const a = new ctx.LocalAgent(1, { log() {}, tool() {}, result() {} }, {});
  a.cfg = { slowMs: 0 }; a.wait = async () => {}; a.job = { type: "full_time", company: "Walmart" }; a.trace = { url: "", events: [], id: 1 }; a.profile = {};
  a.facts = () => "";
  const f = { id: "0.3", label: "How Did You Hear About Us?*", kind: "combobox", multi: true, required: true };
  assert.equal(await a._trustedChoose(f, { any: ["walmart", "career site", "website"] }), true);
  assert.equal(w.value, "Walmart Career Site");
});

test("three levels deep: Source › Website › Careers Page", async () => {
  let screen = [], value = "";
  const clicks = [];
  const L1 = O("Job Board", "Online", "Referral");
  const L2 = O("Online", "Social Media", "Website").map((o) => ({ ...o, x: 30 }));
  const L3 = O("Website", "Careers Page", "Indeed").map((o) => ({ ...o, x: 50 }));
  const chrome = {
    storage: { local: { get: async () => ({}), set: async () => {} } },
    debugger: { attach: async () => {}, sendCommand: async (_t, m, p) => {
      if (m === "Input.dispatchMouseEvent" && p.type === "mousePressed") {
        const hit = screen.find((o) => o.x === p.x && o.y === p.y);
        if (!hit && p.y === 500) screen = L1;
        else if (hit) { clicks.push(hit.text);
          if (hit.x === 10 && hit.text === "Online") screen = L2;
          else if (hit.x === 30 && hit.text === "Website") screen = L3;
          else if (hit.x === 50 && hit.y > 10) value = hit.text; }
      }
      return {};
    } },
    tabs: { sendMessage: async (_t, msg) => msg.name === "rect" ? { ok: true, x: 50, y: 500, value } : msg.name === "open_options" ? { ok: true, options: screen } : { ok: true } },
  };
  const ctx = load(chrome);
  const a = new ctx.LocalAgent(1, { log() {}, tool() {}, result() {} }, {});
  a.cfg = { slowMs: 0 }; a.wait = async () => {}; a.job = { type: "full_time", company: "Acme" }; a.trace = { url: "", events: [], id: 1 }; a.profile = {};
  a.facts = () => "";
  const ok = await a._trustedChoose({ id: "0.4", label: "Source", kind: "combobox", multi: true, required: true }, { any: ["careers page", "website", "online"] });
  assert.equal(ok, true);
  assert.deepEqual(clicks, ["Online", "Website", "Careers Page"]);
});
