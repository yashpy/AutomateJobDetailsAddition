const test = require("node:test");
const assert = require("node:assert");
const { load } = require("./harness.js");

const doc = { name: "Resume_Acme.pdf", base64: Buffer.from("%PDF-1.4 test").toString("base64") };

// Fake page: records which rung ran; `accept` decides which rung the site honours.
function fakeChrome(accept, { cdpOk = true, inputFound = true } = {}) {
  const log = [];
  let holds = "";
  const chrome = {
    storage: { local: { get: async () => ({}), set: async () => {} } },
    downloads: {
      download: async () => { log.push("download"); return 7; },
      search: async () => [{ id: 7, state: "complete", exists: true, filename: "/Users/me/Downloads/jp-resumes/Resume_Acme.pdf" }],
    },
    debugger: {
      attach: async () => {},
      sendCommand: async (_t, method, p) => {
        log.push("cdp:" + method);
        if (method === "Runtime.evaluate") return { result: { objectId: "obj1", subtype: "node" } };
        if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "main" }, childFrames: [] } };
        if (method === "DOM.setFileInputFiles") { if (!cdpOk) throw new Error("no"); if (accept === "cdp") holds = p.files[0].split("/").pop(); return {}; }
        return {};
      },
    },
    tabs: {
      sendMessage: async (_tab, msg) => {
        const { name, args } = msg;
        log.push(name + (args.mode ? ":" + args.mode : ""));
        if (name === "upload_prep") return inputFound ? { ok: true, token: "t1" } : { error: "No file input for this field." };
        if (name === "upload") { if (accept === args.mode) holds = args.name; return { ok: true }; }
        if (name === "upload_check") return { ok: true, inputName: "", attached: holds ? [holds] : [] };
        return { ok: true };
      },
    },
  };
  return { chrome, log };
}

function agent(chrome) {
  const ctx = load(chrome);
  const a = new ctx.LocalAgent(1, { tool() {}, result() {}, log() {} }, {});
  a.cfg = { slowMs: 0 }; a.wait = async () => {};
  return a;
}

test("upload: never writes a resume copy to Downloads; goes straight to the input", async () => {
  const { chrome, log } = fakeChrome("input");
  const r = await agent(chrome).uploadDoc("0.5", doc);
  assert.equal(r.via, "input");
  assert.ok(!log.includes("download"));
  assert.ok(!log.includes("cdp:DOM.setFileInputFiles"));
});

test("upload: falls back to DataTransfer, then drop, when CDP is ignored", async () => {
  let { chrome, log } = fakeChrome("input");
  assert.equal((await agent(chrome).uploadDoc("0.5", doc)).via, "input");
  ({ chrome, log } = fakeChrome("drop", { cdpOk: false }));
  const r = await agent(chrome).uploadDoc("0.5", doc);
  assert.equal(r.via, "drop");
  assert.deepEqual(log.filter((x) => x.startsWith("upload:")), ["upload:input", "upload:drop"]);
});

test("upload: reports failure instead of claiming success", async () => {
  const { chrome } = fakeChrome("never");
  assert.ok((await agent(chrome).uploadDoc("0.5", doc)).error);
});

test("upload: never picks another input when the field's input is missing", async () => {
  const { chrome, log } = fakeChrome("input", { inputFound: false });
  const r = await agent(chrome).uploadDoc("0.5", doc);
  assert.ok(r.error);
  assert.ok(!log.some((x) => x.startsWith("upload:")));
});
