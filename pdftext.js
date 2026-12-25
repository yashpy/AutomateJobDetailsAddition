// Local PDF text extraction (pdf.js, bundled in lib/). Shared by side panel and options page.
async function pdfToText(base64) {
  const pdfjs = await import(chrome.runtime.getURL("lib/pdf.min.mjs"));
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("lib/pdf.worker.min.mjs");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  let out = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    let line = "";
    for (const it of tc.items) { line += it.str + (it.hasEOL ? "\n" : " "); }
    out += line + "\n";
  }
  return out.replace(/[ \t]+/g, " ").trim();
}

async function fileToStored(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  const base64 = btoa(bin);
  let text = "";
  try { text = await pdfToText(base64); } catch (e) { console.warn("pdf text failed", e); }
  return { name: file.name, base64, text, d: new Date().toISOString().slice(0, 10) };
}
