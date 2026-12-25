# Job Link Logger + Autofill

Chrome extension (Manifest V3) that does two things for job hunting:

1. **Logs job postings** to a Google Sheet — scans every open tab, pre-checks the job postings, one click logs link/company/position for all of them, routing internships and full-time roles to separate sheet tabs.
2. **Autofills application forms** on Greenhouse, Ashby, Lever, and Workday using a saved profile.

## Features

- **Batch logging from all open tabs.** The popup lists every open tab (all windows). Tabs detected as job postings are pre-checked; everything else sits unchecked under "Other tabs". Check/uncheck any row, then one click adds all checked rows.
- **Automatic routing by job type.** Each row is classified internship or full-time and written to its own sheet tab (set by `SHEET_GIDS` in `popup.js`). Type is a per-row dropdown, so a wrong guess is one click to fix; typing "Intern" into a position re-routes that row.
- **Duplicate guard.** Tabs whose link is already in either tracked sheet tab are tagged "in sheet" and left unchecked. Tracking params (`utm_*`, `gh_src`, `jr_id`, …) are ignored when comparing.
- **Company + position detection**, in priority order: schema.org `JobPosting` JSON-LD → ATS page elements → `og:title` → known title patterns (`Job Application for X at Y`, `Company - Role` on Lever, `Role @ Company` on Ashby) → page headings → URL slug. Every candidate is rejected if it is page chrome ("Job Description", "Job Openings", "Apply Now"), so generic pages fall through to the next signal instead of writing junk.
- **One-click JD PDFs.** **Save JD PDFs** prints every checked tab to a full-page PDF — no print dialog — into `Downloads/job-jds/<DD-MM-YYYY>/<Company> - <Position>.pdf`. Sleeping tabs are woken first, name clashes get a numeric suffix, and the capture runs in the service worker so closing the popup doesn't stop it. Works even when Google Sheets auth is broken.
- **Edits persist.** The popup is destroyed every time it loses focus, so any company/position/type/checkbox you touch is saved to `chrome.storage.local` keyed by the job link, and restored next time you open it. Entries clear once the row is written to the sheet, and expire after 14 days.
- **Aggregators resolve to the hiring company.** On Adzuna, ZipRecruiter, Monster, Dice, Talent.com, Built In and similar, the company comes from the page — `JobPosting` data, a company element, **the line printed directly under the job title** (salary, location, "NEW"/"REMOTE" badges and dates are filtered out), or an "About &lt;Company&gt;" heading. The aggregator's own name is never written to the sheet. Location tails are trimmed too ("Forward Deployed Engineer Job in US" → "Forward Deployed Engineer").
- **Company-name normalization.** Legal suffixes and Workday entity codes go (`US04 Richemont North America Inc` → `Richemont`, `Ekdanta Tech Consulting Inc` → `Ekdanta Tech Consulting`); a squashed domain loses to the spelled-out name found on the page (`bloomhealthcare.applytojob.com` → `Bloom Healthcare`); hosted-ATS domains resolve to the subdomain (`jpmc.fa.oraclecloud.com` → `JPMC`, `zotecpartners.applytojob.com` → `Zotecpartners`); short consonant-only names uppercase (`ibegin.tcsapps.com` → `TCS`).
- **Position is never left blank.** If every candidate is page chrome, the raw page title is kept so there is something to edit rather than an empty cell.
- **Nav and sidebar text is never used as the role.** Headings like "Recommended", "0 notifications", "Similar jobs", "Basic Qualifications" are rejected, and a heading is only accepted if it reads like a role. Site-name prefixes (`Amazon.jobs: …`) and TLDs in company names (`Amazon.jobs` → `Amazon`) are stripped.
- **Reads embedded iframes.** Greenhouse/Ashby boards embedded in a company careers page (e.g. `octant.bio/jobs?gh_jid=…`) are scraped inside the iframe, which is where the real title lives.
- **Company name cleanup.** Strips Workday legal-entity codes and suffixes (`US04 Richemont North America Inc` → `Richemont`), pulls the company from the subdomain on hosted ATS domains (`zotecpartners.applytojob.com` → `Zotecpartners`), and uppercases short acronym domains (`ibegin.tcsapps.com` → `TCS`).
- **Automatic internship vs. full-time detection** for the sponsorship answer — role title first, then `JobPosting.employmentType`, then JD text. No manual toggle. The Autofill button shows which one it picked.
- Heuristic label-matching autofill engine — scans form fields by label/placeholder/name text instead of hardcoded field IDs, so it survives ATS markup changes better than a fixed field map.
- Google Sheets integration via OAuth2.
- Profile-based autofill: name, contact info, links, education, work authorization, EEO (only fills EEO fields marked `required` on the page).
- Never overwrites a field you've already typed into.
- Sheet entries are grouped by day: column A holds a `DD/MM/YYYY` header row per day, and new rows land at the end of today's block (the header is created if today has none yet).

## Limitations

- **Resume upload (Auto Apply only).** The legacy Autofill button still never uploads. The Auto Apply agent uploads through a verified ladder (see DECISIONS). Cross-origin iframes (an embedded board on another domain) skip the CDP rung and use DataTransfer/drop only. No copy of the resume is written to disk.
- **Workday support is partial.** Its custom web components resist standard label-based detection; expect lower fill rates there than Greenhouse/Ashby/Lever.
- EEO fields (gender, race, veteran, disability) are only auto-filled when the site marks the field `required` — otherwise left blank intentionally.
- Internship/full-time detection is a heuristic. Glance at the Type column before saving, and at the sponsorship answer before submitting an application.
- Sleeping (discarded) tabs and restricted pages can't be read, so their company/position come from the tab title and URL only. Click such a tab once to wake it, then reopen the popup.
- Rows always write to columns A:C (link, company, position). Other columns on the row are left to the sheet's own formatting.
- **PDF capture shows a debugger bar.** Chrome displays "Add Job details to Xlsx is debugging this browser" on each tab while it is captured, because `Page.printToPDF` is a DevTools Protocol command. It disappears when the capture finishes. An extension cannot drive the Cmd+P dialog itself — the dialog is browser UI — so this is the only way to get the PDF without clicking.
- **PDFs land under Downloads only.** Chrome's downloads API cannot write to an arbitrary path, so the folder is always `Downloads/job-jds/<date>/`. Point your uploader at that folder, or symlink it where you need it.
- Pages behind a login capture exactly what the tab shows; very large pages (10+ MB of PDF) may be rejected by the downloads API.

## Setup

### 1. Load the extension

```
chrome://extensions → enable Developer mode → Load unpacked → select this folder
```

### 2. Create your own Google OAuth client

The Sheets logging feature needs an OAuth client tied to your specific extension ID.

1. Copy your extension ID from `chrome://extensions` (shown under the extension name after loading).
2. In [Google Cloud Console](https://console.cloud.google.com): create/select a project → enable the **Google Sheets API**.
3. Configure the OAuth consent screen (External, add yourself as a test user, add scope `https://www.googleapis.com/auth/spreadsheets`).
4. Under Credentials → **Create Credentials → OAuth client ID** → type **Chrome Extension** → paste your extension ID.
5. Copy the generated client ID into `manifest.json`:

```json
"oauth2": {
  "client_id": "YOUR_CLIENT_ID.apps.googleusercontent.com",
  "scopes": ["https://www.googleapis.com/auth/spreadsheets"]
}
```

6. Copy `sheets.example.js` to `sheets.local.js` (git ignores it) and set your sheet: `id` (from the sheet URL) and `gids`, the `#gid=…` number of each tab:

```js
var SHEETS_LOCAL = {
  id: "YOUR_SPREADSHEET_ID",
  gids: { internship: 0, fulltime: 0 },
};
```

7. Reload the extension.

> **`bad client id` error?** The OAuth client is bound to one extension ID, and Chrome re-derives that ID when the unpacked folder moves. Either create a new OAuth client for the current ID (shown on `chrome://extensions`), or pin the ID permanently: `chrome://extensions → Pack extension` once, then copy the public key from the generated `.pem` into a `"key"` field in `manifest.json`.

### 3. Add your details (private, never committed)

`knowledge.js` holds **example** data only. Copy it to `knowledge.local.js` and change the first line from `var KNOW = {` to `KNOW = {`, then put in your real name, phone, address, schools, jobs, a one-line `summary` and the `essay` pieces. Git ignores `knowledge.local.js` (and `sheets.local.js`); the side panel and Options page load it after `knowledge.js`, so your values win. If it's missing, Chrome logs one "file not found" line and the example data is used.

### 4. Fill in your autofill profile

Right-click the extension icon → **Options** → fill in your info → **Save**. Stored locally via `chrome.storage.local` — never sent anywhere except into the page you're filling.

## Usage

- **Logging jobs:** open the postings you want in tabs → click the extension icon → fix any company/position/type cell, uncheck what you don't want → **Add N intern + N full-time**. Each group lands at the end of today's date block on its sheet tab, with the `DD/MM/YYYY` header created if today has none yet.
- **Saving JDs:** same checklist → **Save N JD PDFs**. Files appear in `Downloads/job-jds/<DD-MM-YYYY>/`, named `<Company> - <Position>.pdf`.
- **Autofilling a form:** on a supported ATS page, click the blue **Autofill** button (bottom-right) → review the filled fields before submitting → attach your resume manually.

## Permissions

- `tabs` + `<all_urls>` host access: needed to list every open tab and read each page's title/metadata for company and position. Pages are only read while the popup is open.
- The autofill content script still runs only on the ATS domains below.

## Supported sites (autofill)

Content script currently matches:

```
*.greenhouse.io
boards.greenhouse.io
job-boards.greenhouse.io
*.ashbyhq.com
*.lever.co
*.myworkdayjobs.com
```

To add a new ATS or a company's custom careers domain for autofill, add a match pattern to `content_scripts.matches` in `manifest.json`.

## File structure

```
manifest.json    — extension config, permissions, OAuth, content script matches
background.js    — service worker: full-page JD -> PDF capture + download
popup.html/js    — toolbar popup: open-tab checklist, extraction, batch logging + sheet routing
options.html/js  — profile setup page (autofill data)
knowledge.js     — example applicant knowledge (yours goes in knowledge.local.js, git ignored)
sheets.example.js — template for sheets.local.js (your Google Sheet id, git ignored)
content.js       — injected on ATS pages: field-matching, intern/full-time detection, autofill button
```

## Privacy

All profile data lives in `chrome.storage.local` on your machine. Nothing is sent to any third-party server — Sheets API calls go directly from your browser to Google using your own OAuth token.

## Auto Apply (side panel agent)

Merged from Self_Apply_Agent_Pro. No Python server: the agent runs inside the side panel against your real tab.

1. Reload the extension. Right click icon → Options → **Auto Apply agent**:
   * API keys: pick `Self_Apply_Agent_Pro/.env` (Anthropic → Gemini → OpenAI fallback).
   * Resume PDF: pick `Self_Apply_Agent_Pro/resumes/base.pdf` (text auto extracted for scoring/verifier).
   * Save.
2. Open any JD. Click the extension icon and press **▶ Apply** on that job's row. The side panel opens and starts. There is no button on the page itself.
3. Flow: fit score → fill → questions in the panel when unsure (your pick is filled in at once) → verifier → review card. Submit button glows amber. You tick T&C and Submit.
4. Answers with "remember" checked go to the **Memory** tab (global, internship, full_time, or per company) and are never asked again.

Guards in code: never clicks Submit/Finish, never ticks T&C/consent, never types passwords/codes/SSN/card numbers.
Files: `guards.js` (tab ownership, answer grounding, upload checks), `agent_content.js` (page tools), `llm.js` (providers + fallback), `agent.js` (loop, prompt, answers, verifier, fit score), `sidepanel.*` (UI), `options_agent.js` (keys, resume, toggles).

## Batch Auto Apply: safety rules

* **One tab = one job.** `JpTabs` records which tab each job owns. When Apply opens a new tab, a job follows only a tab its own tab opened (or, with no opener, one in its own window when no other job shares that window). It never takes another job's tab.
* **No invented answers.** On-device AI answers are used only when `groundedAnswer` passes: a choice must be one of the real options, and free text must appear in your facts (every number and every word). Legal, EEO, pay, visa and background questions never come from the model. Anything else stays unknown and is asked.
* **Answers stay with their job.** In a batch, an answer you give is saved for that company only, unless you tick **use for all jobs**.
* **The batch never stalls.** A job waiting for you (a question, CAPTCHA, sign-in or review) frees its slot, and the next queued job starts.
* **Saved resumes are cleaned up.** When a job is marked submitted, its resume is removed from the saved list, unless another open batch job still uses it. You can also remove one yourself with **Remove** on the "Before I start" card. Old copies left in `Downloads/jp-resumes/` by earlier versions are swept when the side panel opens.
* **Multi-stage applications.** A step with nothing left to fill (for example "Autofill with Resume" after the upload) gets Continue / Next / Save and Continue after the 5 s pause. Apply is found even when the posting page has stray inputs such as a language picker or a search box.
* **"How did you hear about us?"** The company's own site is picked in whatever words the form uses: "Company Website", "Careers Page", "Website", or a nested "Website › NVIDIA.COM" (matched by the company name or domain). This works on radios, single selects, multi selects and nested lists. If you came from LinkedIn, LinkedIn is picked first.
* **Stop** (■ on a batch card, or Stop all) takes effect at once: no page action runs after it, and the card shows "stopping…". The ↗ button is removed.
* **Still human only:** CAPTCHA, passwords, T&C/consent boxes and the final Submit. At each one, the job waits and checks the page every 2.5 s. It continues by itself once the step is done: the CAPTCHA or sign-in is gone, the box is ticked, the errors cleared, or a thank-you page shows (which marks the job submitted). The panel buttons still work.
* **5 s per page.** After filling a page, the job waits 5 s (a countdown shows in the tab) before it clicks Next. Anything you edit meanwhile is learned and kept. Change it with `agentCfg.pageWaitMs` in storage (`0` turns it off).
* **Each field is filled once.** A field the agent filled, or one you edited by hand, is never changed again. It gets another try only if the site flags it as invalid or it goes empty. An uploaded resume counts as done even if the site renames the file.

## Tests

```
npm test     # node --test tests/*.test.js (Node 18+, no dependencies)
```

`tests/harness.js` loads the side panel scripts into a VM with a fake `chrome`, so agent logic (the upload ladder, for example) runs in Node.

## Contributing

Open source under the MIT license (see `LICENSE`). Only the maintainer pushes to `main`; everyone else forks the repo and opens a pull request. See `CONTRIBUTING.md`. `lib/pdf*.mjs` is Mozilla pdf.js (Apache-2.0).

## DECISIONS

| Decision | Why | Alternative rejected |
|---|---|---|
| Upload with CDP `DOM.setFileInputFiles` and a real file path first, then DataTransfer on the input, then a drop event on the dropzone. Each rung must show our file name on the page before it counts. | A real file through DevTools gives the trusted events a person's pick does. React dropzones, Workday and shadow-DOM inputs accept it. Checking the page stops false "uploaded" claims. | DataTransfer only: many sites ignore it silently. Native file dialog: needs a human. |
| (Replaced, see below) Resume copy saved to `Downloads/jp-resumes/`, path cached per file content | `setFileInputFiles` needs a path on disk. `chrome.downloads` is the only place an extension can write a file and learn its absolute path. | Native messaging host: extra install step and a separate process. |
| File chooser intercepted with `Page.setInterceptFileChooserDialog`; the real file is set on the chooser's own input (`backendNodeId`) | "Upload from device" menus build the input on click. This catches exactly the input the site opened. | Guessing the newest `<input type=file>`. |
| Never fall back to "the first file input on the page" | That put resumes into cover-letter slots. | Old fallback in the `upload` tool. |
| Tab ownership registry + opener check for new tabs | The old check accepted any new tab with no opener. Parallel jobs grabbed each other's tabs and mixed resumes and answers. | Matching on time window only. |
| AI answers must be grounded (options or facts); sensitive topics are rule- or human-only | The on-device model answered "confident" with made-up free text. Unknown must stay unknown. | Trusting the model's `confident` flag. |
| Batch answers saved per company by default | A one-off answer for job A was reused on job B's similar-looking question. | Global memory for every answer. |
| Retry a message in the same frame after navigation | Retrying in frame 0 returned the top page's data for an iframe field. | Always retry frame 0. |
| Memory cleanup write runs under `storeLock` and re-reads first | A job starting up could overwrite an answer another job had just saved. | Unlocked write. |
| Submit, CAPTCHA, passwords and consent stay human | Your choice, and the code's design. A human checks every application before it goes out. | Auto-submit; solving CAPTCHAs. |
| Human steps wait on a page check (polled every 2.5 s) as well as the panel button | You asked for no clicks in the panel: finish the step in the tab and the job moves on. | Always requiring "Done, continue". |
| 5 s pause after each page, before Next | Gives you time to look or fix something before the page is gone. | Clicking Next straight away. |
| Fields are tracked as done (by page path + label + kind); human-edited fields are locked | Re-reading a page refilled fields over and over, including your own edits. | Trusting `isFilled` alone, which counted mismatched values as empty. |
| Auto Apply starts only from the popup row; the page button, Alt+Shift+A shortcut and right-click menu are removed | The page button never opened the panel reliably. The popup click is an extension-page gesture, so `sidePanel.open({windowId})` works there. | Fixing the in-page button again. |
| Remove a resume after its job is submitted; delete local copies when the job ends (kept while it is filled but not submitted) | Tailored resumes pile up, and each one is only for one job. A file chosen through DevTools is read from disk, so deleting it before Submit could break the upload. | Keeping every resume and copy forever. |
| Nested dropdowns: after each click, if a new sub list opens, keep choosing until a leaf is picked; this applies to multi selects too | Workday "How Did You Hear About Us?" is a multi select with categories ("Career Websites ›"). The code stopped at the category, which left "required and must have a value". | Stopping after one click on multi selects. |
| Stop refuses every page action from that moment (`send()` throws), and `end()` runs once | Stop only set a flag that was checked between fields, so clicks and AI answers kept going after Stop. | Checking the flag in more places. |
| Decide "is this a form step?" by its fields (required, personal, file, or 3+), not "any field at all" | One stray input on a posting page hid the Apply button, and an upload-only stage was read as "no form", which stopped the job. | "Zero fields" as the job-page test. |
| Source question: list of "own site" wordings plus the company's name and domain | Forms word it differently ("Website › NVIDIA.COM", "Careers Page"). A fixed list missed the company-named option. | A fixed list per ATS. |
| Retry a field once by label when its id went stale | Sites re-render between reading and filling ("Field not found. Snapshot is stale"). | Failing the field and asking you. |
| Start dialog: open dialog wins, ranked Autofill with Resume > Autofill/Automatic > Use My Last Application > Apply Manually > Apply | Workday's "Start Your Application" overlay sits over the posting's Apply; clicking that Apply again did nothing. A bare "Autofill" counts only inside a dialog or with a site automation id, so other extensions' floating buttons are ignored. | First Apply-like button in page order (hit the covered posting button). |
| Nested list: a sub list is "most old options gone", and a child may repeat the category name | Walmart's "Walmart Career Site › Walmart Career Site" looked like the same list, so the child was never clicked. In a source sub list with no exact match: the only row, the company row, then a career/site row. | Treating any already-seen option text as "same list". |
| Phone code list opened for a non-phone dropdown: close, reopen the field by its visible box, drop code rows | Workday hidden inputs gave a click point that opened another field's list; giving up left "required" errors. | Stopping at once with "wrong list opened". |
| Never type into another field's focused box; close stray lists before a dropdown; up to 3 reopen tries; up to 3 nested levels | Workday kept the phone code search box focused, so State typing put the state name there and its list then blocked "How Did You Hear". | Typing into document.activeElement whatever it is. |
| Workday label = the label inside the field's own formField-* box | Climbing parents could grab a neighbour's label and mix fields up. | Generic parent climb only. |
| Faster defaults: 5 s per page (was 10), 300 ms per action (was 800), shorter fixed waits after clicks | You asked for speed. Old saved defaults (800 / 10000) are moved to the new ones; a custom value stays. | Removing waits entirely (Workday needs time to render each step). |
| Degree options matched by a Master's regex (MS, M.S., MSc, Master, Masters, Master's, Master of Science), Master of Science first, never MBA/MA/MEd/PhD | Word matching missed "MS" vs "M.S." and "Masters" vs "Master's", and "Master" could hit "Master of Business Administration". | Plain word match on the first candidate. |
| No resume copy on disk (Downloads/jp-resumes removed); uploads go from memory: DataTransfer on the input, then drop | You did not want files written to Downloads. Old copies are still swept. Trade-off: the CDP real-file rung is gone, so a site that only accepts a picked file needs you to attach it. | Keeping a local copy for DOM.setFileInputFiles. |
| Doubts asked in the panel with the field's real options + a text box + Skip; your pick is filled into the form at once | You answer only in the panel and never go to the form. Required doubts: the job waits until answered or skipped; optional ones do not block. Answers are remembered (this company in batch). Picks are filled one at a time. Essays: "Use draft" or edit it. | A list that jumps you to the field to fill it yourself (your earlier ask, replaced). |
| Brain: questions understood by concepts (relative/family/close relationship + employee/works at), intents give the answer; your answer to a same-meaning question is reused; sentence options picked by yes/no meaning | Rules only matched exact phrasings, so "close relationship with any employee" was missed though "family at the company" was known. Deterministic: an intent fires only when all its concepts are present; sensitive topics (criminal, visa, citizenship, demographics, pay) are never decided by it. | Asking the on-device model for every unmatched question. |
| Personal data only in git-ignored `knowledge.local.js` / `sheets.local.js`; the repo ships example values, and code reads schools, places, county, location, start dates and essay lines from `KNOW` | The project is public: name, phone, address, demographics, employers and the sheet id must not be in it. One private file keeps your setup working after a clone. | Keeping real values in code (leaks them); a build step to inject them (extra tooling for an unpacked extension). |
