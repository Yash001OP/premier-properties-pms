import path from "node:path";
import * as XLSX from "xlsx";

const args = process.argv.slice(2);
const production = args.includes("--production");
const outArg = args.find((arg) => !arg.startsWith("--"));
const outPath =
  outArg ||
  path.join(
    process.cwd(),
    ".local-storage",
    production ? "production-maintenance-workbook.xlsx" : "sample-maintenance-workbook.xlsx"
  );

const header = [
  "Name",
  "",
  "Reported",
  "Property",
  "Landlord",
  "Email",
  "",
  "Priority",
  "Reported to LL",
  "Quote",
  "Signoff",
  "Repair",
  "",
  "Scheduled",
  "Organised",
  "Completed",
  "Payment",
  "Status",
  "",
  "Item ID",
];

const dirtyBoard = [
  ["Maintenance Board"],
  header,
  [
    "Leaking kitchen tap",
    "",
    "2026-01-12",
    "44 Clemence Road",
    "Jane Landlord",
    "jane@example.com",
    "",
    "High",
    "v",
    "180",
    "Approved",
    "Plumbing",
    "",
    "2026-01-14",
    "PP",
    "",
    "LL pays",
    "Working on it",
    "",
    "1001",
  ],
  [
    "",
    "",
    "not-a-date",
    "18 Oak Street",
    "Missing Name LL",
    "bad-email",
    "",
    "Low",
    "",
    "TBC",
    "",
    "Electrical",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "1002",
  ],
  [
    "Broken window latch",
    "",
    "yesterday-ish",
    "72 Forest Lane",
    "Alex Owner",
    "alex@example.com",
    "",
    "Medium",
    "",
    "pending quote",
    "Awaiting",
    "Window",
    "",
    "",
    "LL",
    "",
    "TBC",
    "",
    "",
    "1003",
  ],
];

const properties = [
  { addr: "31 Blewitts Cottages, New Road", landlord: "Klaxton Management Ltd", email: "jfarchy@gmail.com" },
  { addr: "Flat D, 37 Tollington Road", landlord: "District One Estates Ltd", email: "kambombay@hotmail.com" },
  { addr: "26 Langley Crescent", landlord: "Klaxton Management Ltd", email: "jfarchy@gmail.com" },
];
const titles = [
  "Boiler pressure drop",
  "Leaking kitchen tap",
  "Broken window latch",
  "Blocked bathroom drain",
  "Extractor fan noise",
  "Loose stair rail",
  "Damp patch in bedroom",
  "Front door lock sticking",
  "Radiator not heating",
  "Cracked bathroom tile",
  "Garden gate hinge",
  "Smoke alarm chirp",
  "Kitchen cupboard door",
  "Shower mixer drip",
  "Fence panel loose",
  "Hall light flicker",
  "Gutter overflow",
  "Washing machine leak",
  "Bedroom blind broken",
  "Communal door closer",
  "Roof tile slipped",
  "Toilet cistern running",
  "Oven ignition fault",
  "Loft hatch jammed",
];
const priorities = ["Critical", "High", "Medium", "Low"];
const signoffs = ["Approved", "Awaiting LL", "Not required", "Rejected"];
const payments = ["LL pays", "PP pays", "TBC", "Deduct from LL", "Team Sorted"];
const statuses = ["Working on it", "Completed", ""];
const repairs = ["Plumbing", "Electrical", "Boiler", "Window", "General"];

const productionBoard: unknown[][] = [["Maintenance Board"], header];
for (let i = 0; i < titles.length; i += 1) {
  const property = properties[i % properties.length];
  productionBoard.push([
    titles[i],
    "",
    `2026-02-${String((i % 27) + 1).padStart(2, "0")}`,
    property.addr,
    property.landlord,
    property.email,
    "",
    priorities[i % priorities.length],
    i % 2 === 0 ? "v" : "",
    String(80 + i * 15),
    signoffs[i % signoffs.length],
    repairs[i % repairs.length],
    "",
    `2026-03-${String((i % 27) + 1).padStart(2, "0")}`,
    i % 2 === 0 ? "PP" : "LL",
    statuses[i % statuses.length] === "Completed" ? "2026-03-20" : "",
    payments[i % payments.length],
    statuses[i % statuses.length],
    "",
    String(2001 + i),
  ]);
}

const dirtyUpdates = [
  ["Updates"],
  ["Item ID"],
  ["1001", "", "", "Update", "Importer", "", "Tap isolated", "0", "", "post-1", ""],
  ["9999", "", "", "Update", "Importer", "", "Orphan update", "0", "", "post-2", ""],
];

const productionUpdates: unknown[][] = [["Updates"], ["Item ID"]];
for (let i = 0; i < titles.length; i += 1) {
  if (i % 2 === 0) {
    productionUpdates.push([
      String(2001 + i),
      "",
      "",
      "Update",
      "Callum Hughes",
      "",
      `Site visit booked for ${titles[i]}`,
      "1",
      "",
      `prod-post-${2001 + i}`,
      "",
    ]);
  }
}
productionUpdates.push(["9999", "", "", "Update", "Importer", "", "Orphan update", "0", "", "prod-post-orphan", ""]);

const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(production ? productionBoard : dirtyBoard), "maintenance board");
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(production ? productionUpdates : dirtyUpdates), "updates");
XLSX.writeFile(wb, outPath);
console.log(outPath);
