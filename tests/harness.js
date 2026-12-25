// Loads the side panel scripts into a VM with a fake `chrome`, so agent logic can be tested in node.
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

function load(chrome, extra = {}) {
  const ctx = vm.createContext(Object.assign({ chrome, console, setTimeout, clearTimeout, URL, Blob, atob, btoa, TextEncoder, Uint8Array, Promise, JSON, Math, Date }, extra));
  for (const f of ["agent.js", "guards.js", "localagent.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), ctx, { filename: f });
  vm.runInContext("this.LocalAgent = LocalAgent; this.JpTabs = JpTabs;", ctx);
  return ctx;
}
module.exports = { load };
