// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert");
const { JpTabs, pickNewTab, groundedAnswer, mimeFor, localFileName, uploadSeen, answerScope } = require("../guards.js");

test("pickNewTab follows only a tab our own tab opened", () => {
  const owners = new Map([[1, "A"], [2, "B"]]);
  const before = new Set([1, 2]);
  const tabs = [{ id: 1 }, { id: 2 }, { id: 10, openerTabId: 2, windowId: 7 }, { id: 11, openerTabId: 1, windowId: 5 }];
  assert.equal(pickNewTab(tabs, before, { me: "A", myTabId: 1, myWindowId: 5, owners, running: 2, shared: false }).id, 11);
  assert.equal(pickNewTab(tabs, before, { me: "B", myTabId: 2, myWindowId: 7, owners, running: 2, shared: false }).id, 10);
});

test("pickNewTab never steals another job's tab", () => {
  const owners = new Map([[1, "A"], [2, "B"], [10, "B"]]);
  const tabs = [{ id: 10, openerTabId: 1, windowId: 5 }];
  assert.equal(pickNewTab(tabs, new Set([1, 2]), { me: "A", myTabId: 1, myWindowId: 5, owners, running: 2, shared: false }), null);
});

test("pickNewTab: no-opener tab only in own window, never in a shared window with other jobs", () => {
  const owners = new Map([[1, "A"], [2, "B"]]);
  const tabs = [{ id: 12, windowId: 5 }];
  const ctx = { me: "A", myTabId: 1, myWindowId: 5, owners, running: 2 };
  assert.equal(pickNewTab(tabs, new Set([1, 2]), { ...ctx, shared: false }).id, 12);
  assert.equal(pickNewTab(tabs, new Set([1, 2]), { ...ctx, shared: true }), null);
  assert.equal(pickNewTab(tabs, new Set([1, 2]), { ...ctx, shared: false, myWindowId: 9 }), null);
  assert.equal(pickNewTab(tabs, new Set([1]), { ...ctx, running: 1, shared: true }).id, 12);
});

test("JpTabs claim / release", () => {
  JpTabs.owners.clear();
  assert.ok(JpTabs.claim(1, "A"));
  assert.ok(!JpTabs.claim(1, "B"));
  assert.ok(JpTabs.claim(2, "B"));
  assert.equal(JpTabs.running(), 2);
  JpTabs.release("A");
  assert.ok(JpTabs.claim(1, "B"));
});

const FACTS = "Candidate: Alex Example, Springfield, AZ. M.S. Computer Science, Example State University, graduating May 2027. 3+ years software engineer at Sample Inc. Skills: Python, Kafka, Airflow.";

test("groundedAnswer accepts answers the facts contain", () => {
  assert.ok(groundedAnswer("University", "Example State University", FACTS, []));
  assert.ok(groundedAnswer("Which skills?", "Python, Kafka", FACTS, []));
  assert.ok(groundedAnswer("Graduation", "May 2027", FACTS, []));
});

test("groundedAnswer rejects invented values", () => {
  assert.ok(!groundedAnswer("Years of experience with Kubernetes", "5", FACTS, []));
  assert.ok(!groundedAnswer("Previous employer", "Google", FACTS, []));
  assert.ok(!groundedAnswer("Anything", "Confident", FACTS, []));
  assert.ok(!groundedAnswer("Anything", "", FACTS, []));
});

test("groundedAnswer: choices must be a real option; sensitive questions never from the model", () => {
  assert.ok(groundedAnswer("Preferred office", "Springfield", FACTS, ["Springfield", "Austin"]));
  assert.ok(!groundedAnswer("Preferred office", "Phoenix", FACTS, ["Springfield", "Austin"]));
  assert.ok(!groundedAnswer("Have you ever been convicted of a felony?", "No", FACTS, ["Yes", "No"]));
  assert.ok(!groundedAnswer("Desired salary", "Python", FACTS, []));
  assert.ok(groundedAnswer("Spoken language", "Springfield", FACTS, ["Springfield"])); // "language" is not "age"
});

test("mimeFor and localFileName", () => {
  assert.equal(mimeFor("A.pdf"), "application/pdf");
  assert.equal(mimeFor("cv.DOCX"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(mimeFor("x"), "application/octet-stream");
  assert.equal(localFileName("a/b:c.pdf"), "a b c.pdf");
  assert.equal(localFileName("resume"), "resume.pdf");
});

test("uploadSeen matches input name or page text, tolerates truncation", () => {
  assert.ok(uploadSeen({ inputName: "Alex_Resume_Acme.pdf" }, "Alex_Resume_Acme.pdf"));
  assert.ok(uploadSeen({ attached: ["Alex_Resume_Ac.pdf"] }, "Alex_Resume_Acme.pdf"));
  assert.ok(!uploadSeen({ attached: ["Benefits.pdf"] }, "Alex_Resume_Acme.pdf"));
  assert.ok(!uploadSeen({}, "x.pdf"));
});

test("answerScope: batch answers stay with the company unless marked for all jobs", () => {
  assert.equal(answerScope(true, true, false, "Acme"), "company:acme");
  assert.equal(answerScope(true, true, true, "Acme"), "global");
  assert.equal(answerScope(false, true, false, "Acme"), "global");
  assert.equal(answerScope(true, false, false, "Acme"), null);
});
