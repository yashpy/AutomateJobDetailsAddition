const test = require("node:test");
const assert = require("node:assert");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("no Auto Apply button is injected into pages", () => {
  const src = read("agent_content.js");
  assert.ok(!/jp-auto-apply"\s*;|pill\.id\s*=|injectPill|jpOpenPanel/.test(src));
});

test("popup Apply opens the window side panel inside the click and records the start", () => {
  const src = read("popup.js");
  assert.match(src, /storage\.session\.set\(\{ jpStart:[\s\S]{0,120}sidePanel\.open\(\{ windowId: r\.windowId \}\)/);
  assert.match(src, /windowId: tab\.windowId/);
});

test("background starts the agent for a popup row", async () => {
  const msgL = [], sets = [], sent = [];
  const ev = () => ({ addListener() {} });
  const chrome = {
    runtime: { onMessage: { addListener: (f) => msgL.push(f) }, onInstalled: ev(), sendMessage: (m) => { sent.push(m); return Promise.resolve(); } },
    sidePanel: { open: () => Promise.resolve() },
    storage: { session: { set: (v) => { sets.push(v); return Promise.resolve(); } } },
    commands: { onCommand: ev() }, contextMenus: { onClicked: ev(), removeAll() {}, create() {} },
    tabs: { onUpdated: ev(), update: () => Promise.resolve({ windowId: 2 }) }, windows: { update: () => Promise.resolve() },
  };
  vm.runInNewContext(read("background.js"), { chrome, setTimeout: (f) => f(), console });
  msgL.forEach((f) => f({ type: "jpApplyTab", tabId: 9 }, {}, () => {}));
  assert.equal(sets[0].jpStart.tabId, 9);
  assert.deepEqual(sent.find((m) => m.type === "jpStart"), { type: "jpStart", tabId: 9 });
});

test("no shortcut or right-click menu: popup is the only way to start", () => {
  const m = JSON.parse(read("manifest.json"));
  assert.equal(m.commands, undefined);
  assert.ok(!m.permissions.includes("contextMenus"));
  assert.ok(!/contextMenus|commands\.onCommand/.test(read("background.js")));
});
