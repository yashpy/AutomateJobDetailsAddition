// Saves job-description pages as PDFs, with no print dialog.
//
// Cmd+P -> "Save as PDF" cannot be driven by an extension: the print dialog is
// browser UI and window.print() always stops there. The DevTools Protocol
// command Page.printToPDF renders the same full-page PDF headlessly, so that is
// what runs here. Chrome shows a "... is debugging this browser" bar on the tab
// while it attaches; it goes away as soon as the page is captured.

const DEBUGGER_VERSION = "1.3";
const FOLDER = "job-jds";

function sanitize(s, fallback) {
  const out = String(s || "")
    .replace(/[\\/:*?"<>|#%{}$!'`@+=~\n\r\t]/g, " ")
    .replace(/\.+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
  return out || fallback;
}

function dateFolder() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${d.getFullYear()}`; // matches the sheet's date blocks
}

async function printTabToPdf(tabId) {
  await chrome.debugger.attach({ tabId }, DEBUGGER_VERSION);
  try {
    await chrome.debugger.sendCommand({ tabId }, "Page.enable");
    const res = await chrome.debugger.sendCommand({ tabId }, "Page.printToPDF", {
      printBackground: true,
      paperWidth: 8.5,
      paperHeight: 11,
      marginTop: 0.4,
      marginBottom: 0.4,
      marginLeft: 0.4,
      marginRight: 0.4,
      preferCSSPageSize: false,
      transferMode: "ReturnAsBase64",
    });
    if (!res || !res.data) throw new Error("No PDF data returned");
    return res.data;
  } finally {
    try { await chrome.debugger.detach({ tabId }); } catch { /* tab may be gone */ }
  }
}

function download(base64, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url: `data:application/pdf;base64,${base64}`,
        filename,
        saveAs: false,
        conflictAction: "uniquify", // never clobber an earlier capture
      },
      (id) => {
        if (chrome.runtime.lastError || id === undefined) {
          reject(chrome.runtime.lastError || new Error("Download rejected"));
        } else {
          resolve(id);
        }
      }
    );
  });
}

// Wakes a sleeping tab, since a discarded tab has no renderer to print.
async function ensureLoaded(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.discarded && tab.status === "complete") return;
  await chrome.tabs.reload(tabId);
  await new Promise((resolve) => {
    const done = (id, info) => {
      if (id === tabId && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(done);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(done);
    setTimeout(() => { chrome.tabs.onUpdated.removeListener(done); resolve(); }, 15000);
  });
  await new Promise((r) => setTimeout(r, 1200)); // let late content render
}

async function saveJobPdfs(items) {
  const folder = `${FOLDER}/${dateFolder()}`;
  const saved = [];
  const failed = [];
  for (const item of items) {
    try {
      await ensureLoaded(item.tabId);
      const base64 = await printTabToPdf(item.tabId);
      const company = sanitize(item.company, "Unknown Company");
      const position = sanitize(item.position, "Job Description");
      await download(base64, `${folder}/${company} - ${position}.pdf`);
      saved.push(`${company} - ${position}`);
    } catch (e) {
      failed.push(`${item.company || item.link}: ${e.message}`);
    }
  }
  return { folder, saved, failed };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "savePdfs") return undefined;
  saveJobPdfs(msg.items || [])
    .then(sendResponse)
    .catch((e) => sendResponse({ folder: "", saved: [], failed: [e.message] }));
  return true; // async response
});

// ---- Auto Apply from the logger popup row: focus that tab, then start the agent in the side panel.
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== "jpApplyTab" || !msg.tabId) return undefined;
  const tabId = msg.tabId;
  chrome.storage.session.set({ jpStart: { tabId, ts: Date.now() } });
  chrome.tabs.update(tabId, { active: true }).then((t) => chrome.windows.update(t.windowId, { focused: true })).catch(() => {});
  setTimeout(() => chrome.runtime.sendMessage({ type: "jpStart", tabId }).catch(() => {}), 700);
  return undefined;
});
