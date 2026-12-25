const FIELDS = [
  "firstName", "lastName", "email", "phone", "address", "city", "state", "zip",
  "linkedin", "github", "portfolio",
  "school", "degree", "eduStart", "eduEnd",
  "workAuthorized", "sponsorInternship", "sponsorFulltime",
  "gender", "race", "veteran", "disability",
  "currentCompany", "currentTitle"
];

// First-run profile comes from KNOW (knowledge.js example, overridden by your private knowledge.local.js).
const DEFAULT_PROFILE = { ...((typeof KNOW !== "undefined" && KNOW.profile) || {}) };

async function load() {
  const data = await chrome.storage.local.get("profile");
  const profile = data.profile && Object.keys(data.profile).length ? data.profile : DEFAULT_PROFILE;
  if (!data.profile) await chrome.storage.local.set({ profile: DEFAULT_PROFILE });
  FIELDS.forEach((key) => {
    const el = document.getElementById(key);
    if (el && profile[key] !== undefined) el.value = profile[key];
  });
}

document.getElementById("save").addEventListener("click", async () => {
  const profile = {};
  FIELDS.forEach((key) => {
    const el = document.getElementById(key);
    profile[key] = el ? el.value : "";
  });
  await chrome.storage.local.set({ profile });
  const status = document.getElementById("status");
  status.textContent = "Saved.";
  setTimeout(() => (status.textContent = ""), 2000);
});

load();
