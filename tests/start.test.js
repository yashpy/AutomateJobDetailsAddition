// Start dialog: "Start Your Application" (Workday) and similar choices.
const test = require("node:test");
const assert = require("node:assert");
const { pickStart } = require("../guards.js");
const APPLY_RE = /^(easy apply|quick apply|apply( now| for this job| to this job| for this position| for job| online| here)?|autofill with resume|apply manually|apply with (your )?resume|start (your )?application|begin application|i'?m interested|i am interested|express interest|submit interest|continue to application|continue to apply)$/i;

const workday = [
  { id: "0:1", text: "Apply" },
  { id: "0:2", text: "Autofill with Resume", dlg: true, auto: "autofillWithResume" },
  { id: "0:3", text: "Apply Manually", dlg: true },
  { id: "0:4", text: "Use My Last Application", dlg: true },
  { id: "0:5", text: "Apply With LinkedIn", dlg: true },
  { id: "0:6", text: "Autofill" }, // another extension's floating button, not in the dialog
];

test("Workday dialog: Autofill with Resume beats the page Apply behind the overlay", () => {
  assert.equal(pickStart(workday, APPLY_RE).id, "0:2");
});

test("dialog without resume autofill: Use My Last Application, then Apply Manually", () => {
  assert.equal(pickStart(workday.filter((b) => b.id !== "0:2"), APPLY_RE).id, "0:4");
  assert.equal(pickStart(workday.filter((b) => !["0:2", "0:4"].includes(b.id)), APPLY_RE).id, "0:3");
});

test("bare Autofill / Automatic counts in a dialog, not as a floating page button", () => {
  assert.equal(pickStart([{ id: "a", text: "Apply" }, { id: "b", text: "Autofill" }], APPLY_RE).id, "a");
  assert.equal(pickStart([{ id: "c", text: "Automatic", dlg: true }, { id: "d", text: "Manual", dlg: true }], APPLY_RE).id, "c");
  assert.equal(pickStart([{ id: "e", text: "Autofill", auto: "autofillWithResume" }, { id: "f", text: "Apply" }], APPLY_RE).id, "e");
});

test("never picks LinkedIn / blocked; plain Apply still works", () => {
  assert.equal(pickStart([{ id: "x", text: "Apply With LinkedIn", dlg: true }], APPLY_RE), null);
  assert.equal(pickStart([{ id: "y", text: "Apply now" }], APPLY_RE).id, "y");
  assert.equal(pickStart([{ id: "z", text: "Autofill with Resume", blocked: true }], APPLY_RE), null);
});
