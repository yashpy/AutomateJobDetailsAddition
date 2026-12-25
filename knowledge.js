// Applicant knowledge for the Local agent: EXAMPLE values only.
// Put your real details in knowledge.local.js (same shape, starts with `KNOW = {`). Git ignores that file,
// and the side panel and Options page load it after this one, so it overrides these values.
// Options profile values (email, phone, links) still take priority where set.
var KNOW = {
  name: { first: "Alex", middle: "J", last: "Example", preferred: "Alex", full: "Alex J Example" },
  phone: { number: "555-555-0100", device: "Mobile", countryCode: "United States of America (+1)", dial: "+1" },
  address: { line1: "100 Main St", line2: "Apt 1", city: "Springfield", state: "Illinois", stateCode: "IL", zip: "62701", county: "Sangamon", country: "United States of America" },
  citizenship: "United States of America",
  languages: "English",
  yearsExperience: "3",
  education: [
    { school: "Example State University", city: "Springfield, IL", degree: "Master of Science", short: "M.S.", level: "Master's", major: "Computer Science", start: "Aug 2025", end: "May 2027", current: true,
      names: ["Example State University", "Example State"] },
    { school: "Example Institute of Technology", city: "Springfield, IL", degree: "Bachelor of Technology", short: "B.Tech.", level: "Bachelor's", major: "Information Technology", start: "Aug 2018", end: "May 2022", gpa: "3.5/4",
      // alt / names: other names the school may be listed under (affiliated university, short name).
      alt: "Example University", names: ["Example Institute", "Example University"], majorAlt: ["Information Technology", "Computer Science"] },
  ],
  highestCompleted: "Bachelor's",
  pursuing: "Master's",
  work: [
    { title: "Data Engineer", company: "Example Corp", city: "Springfield, IL", start: "Aug 2026", end: "Present", current: true },
    { title: "Software Engineer", company: "Sample Inc", city: "Chicago, IL", start: "Jul 2022", end: "Jul 2025" },
  ],
  // Where each employer / school is (for "Employer Country", "Employer State", "School State", "City" inside a block).
  places: [
    { re: /sample inc|chicago/i, country: "United States of America", state: "Illinois", city: "Chicago" },
    { re: /example/i, country: "United States of America", state: "Illinois", city: "Springfield" },
  ],
  // Where you live, as a location combobox wants it.
  location: { loc: "Springfield, Illinois, United States", search: "Springfield" },
  // Default start dates for "available from" questions.
  available: { internship: "January 10, 2027", fulltime: "May 15, 2027" },
  // One line about you for the answer checker (after your name and city).
  summary: "M.S. Computer Science, Example State University, graduating May 2027. Current Data Engineer at Example Corp; 3 years software engineer at Sample Inc. Authorized to work in the US; no sponsorship needed. Willing to relocate; onsite/hybrid/remote OK.",
  // Pieces for template essays when Gemini Nano is off.
  essay: { current: "Data Engineer role at Example Corp", past: "3 years as a software engineer at Sample Inc", degree: "M.S. in Computer Science at Example State University (May 2027)" },
  // First-run Options profile (Options page values win once saved).
  profile: {
    firstName: "Alex", lastName: "Example", email: "alex@example.com", phone: "555-555-0100",
    address: "100 Main St", city: "Springfield", state: "IL", zip: "62701",
    linkedin: "https://www.linkedin.com/in/example/", github: "https://github.com/example", portfolio: "https://example.com/",
    school: "Example State University", degree: "M.S. Computer Science", eduStart: "Aug 2025", eduEnd: "May 2027",
    workAuthorized: "Yes", sponsorInternship: "No", sponsorFulltime: "No",
    gender: "", race: "", veteran: "", disability: "", currentCompany: "", currentTitle: "",
  },
  certifications: ["AWS Certified Cloud Practitioner"],
  skills: "Python, Java, JavaScript, SQL, AWS, Docker",
};
