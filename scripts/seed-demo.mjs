// Local demo account with a realistic study schedule, for trying the app on localhost.
// Usage (dev server running):  node scripts/seed-demo.mjs [baseUrl]
// Log in as  demo / demo-pass-123.  Re-run any day to reset it: the schedule is rebuilt around today
// (some subjects started a few days ago, so there's history and carried-over work).
// Local database only: it never touches the live site.
import { execSync } from "node:child_process";
import { writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.argv[2] ?? "http://localhost:5173";
const USER = "demo", PASS = "demo-pass-123";
let cookie = "";

async function call(method, path, body) {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(BASE + "/api" + path, {
        method, headers: { ...(body ? { "content-type": "application/json" } : {}), cookie },
        body: body ? JSON.stringify(body) : undefined,
      });
      const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
      let d = null; try { d = await r.json(); } catch {}
      return { status: r.status, data: d };
    } catch (e) { if (k > 5) throw e; await new Promise((z) => setTimeout(z, 1500)); } // dev server restarts after outside DB writes
  }
}
const must = async (method, path, body) => {
  const r = await call(method, path, body);
  if (r.status >= 400) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
};
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// Fresh start: delete the old demo account if there is one.
if ((await call("POST", "/auth/login", { username: USER, password: PASS })).status === 200) await must("DELETE", "/auth/account", { password: PASS });
cookie = "";
await must("POST", "/auth/register", { username: USER, password: PASS });
await must("PUT", "/settings", { tourDone: true });
const today = (await must("GET", "/today")).date;

// Subjects with their usual daily slot.
const S = {};
for (const [k, name, st, en] of [
  ["ma", "Engineering Maths", "06:30", "07:30"], ["db", "DBMS", "08:00", "09:30"], ["os", "Operating Systems", "10:00", "11:30"],
  ["cn", "Computer Networks", "12:00", "13:30"], ["ph", "Physics", "15:00", "16:00"], ["pr", "Mini Project", "17:00", "19:00"],
  ["ap", "Aptitude", "20:30", "21:15"], ["en", "English", null, null],
]) S[k] = { ...(await must("POST", "/subjects", { name, default_start: st, default_end: en })), st, en };

// Each subject: topics back to back. `ago` = how many days before today the first topic started.
const plan = {
  ma: { ago: 3, topics: [["Laplace transforms", 4, "Standard forms + 10 problems"], ["Fourier series", 5, ""], ["Z-transforms", 4, ""]] },
  db: { ago: 2, topics: [["Normalization", 4, "1NF → BCNF, solve 5 decomposition problems"], ["Transactions & ACID", 3, ""], ["Concurrency control", 4, ""]] },
  os: { ago: 0, topics: [["CPU scheduling", 3, "FCFS, SJF, Round Robin — draw Gantt charts"], ["Deadlocks", 3, "Banker's algorithm"], ["Memory management", 4, ""]] },
  cn: { ago: 0, topics: [["TCP congestion control", 3, "Slow start, AIMD, fast retransmit"], ["Routing algorithms", 4, ""], ["DNS & HTTP", 2, ""]] },
  ph: { ago: 1, topics: [["Wave optics", 3, "Interference + diffraction derivations"], ["Lasers", 2, ""], ["Quantum mechanics basics", 4, ""]] },
  pr: { ago: 0, topics: [["Build login screen", 3, "UI + validation"], ["Connect backend API", 4, ""], ["Testing & report", 3, ""]] },
  ap: { ago: 0, topics: [["Time & work", 2, "20 questions, timed"], ["Probability", 3, ""], ["Permutations", 2, ""]] },
  en: { ago: 4, topics: [["Read one editorial", 7, "Note 5 new words"]] },
};
const id = {}, shift = [];
for (const [k, { ago, topics }] of Object.entries(plan)) {
  let d = today; // topics can't be created in the past: create from today, then move back in the database
  for (const [title, days, note] of topics) {
    const t = await must("POST", "/topics", { subject_id: S[k].id, title, start_date: d, days, skip_weekdays: [], start_time: S[k].st, end_time: S[k].en, default_note: note });
    id[title] = t.id; if (ago) shift.push([t.id, ago]); d = addDays(d, days);
  }
}

// Past days (history + carried-over work), written straight to the local database.
const past = [
  ["Normalization", -2, "done", 90], ["Normalization", -1, "partial", 40],          // partial yesterday -> carried over
  ["Laplace transforms", -3, "done", 60], ["Laplace transforms", -2, "skipped", 0], ["Laplace transforms", -1, "done", 55],
  ["Read one editorial", -4, "done", 20], ["Read one editorial", -3, "done", 15], ["Read one editorial", -1, "done", 20],
  // Wave optics yesterday and Read one editorial 2 days ago are left unmarked -> "missed", carried over
];
const sql = [
  ...shift.map(([tid, ago]) => `UPDATE topics SET start_date = date(start_date, '-${ago} days') WHERE id = ${tid};`),
  ...past.map(([title, off, status, min]) => `INSERT INTO day_entries (topic_id, date, status, minutes) VALUES (${id[title]}, '${addDays(today, off)}', '${status}', ${min});`),
].join("\n");
const file = join(tmpdir(), `seed-demo-${Date.now()}.sql`);
writeFileSync(file, sql);
try {
  execSync(`npx wrangler d1 execute planner-db --local --file="${file}"`, { stdio: "ignore" });
} finally { rmSync(file, { force: true }); }

// Today so far: the morning is done, the rest is open.
await must("PUT", `/entries/${id["Laplace transforms"]}/${today}`, { status: "done", minutes: 55, notes: "Finished all 10, revise s-shifting" });
await must("PUT", `/entries/${id["Normalization"]}/${today}`, { status: "done", minutes: 85 });
await must("PUT", `/entries/${id["CPU scheduling"]}/${today}`, { status: "partial", minutes: 50, notes: "RR left" });

// Deadlines + weekly items (with prep days).
const wd = (n) => new Date(addDays(today, n) + "T00:00:00Z").getUTCDay();
await must("POST", "/events", { subject_id: S.db.id, title: "DBMS assignment 3", kind: "deadline", date: addDays(today, 1), weekday: null, time: "23:59", prep_days: 2, prep_note: "Finish ER diagram & submit", until_date: null });
await must("POST", "/events", { subject_id: S.pr.id, title: "Project review", kind: "deadline", date: addDays(today, 3), weekday: null, time: "11:00", prep_days: 3, prep_note: "Prepare demo + slides", until_date: null });
await must("POST", "/events", { subject_id: S.os.id, title: "OS lab", kind: "weekly", date: null, weekday: wd(1), time: "10:00", prep_days: 1, prep_note: "Write the shell script for lab", until_date: null });
await must("POST", "/events", { subject_id: S.cn.id, title: "CN quiz", kind: "weekly", date: null, weekday: wd(2), time: "09:00", prep_days: 2, prep_note: "Revise chapter 3", until_date: null });

// Log in again (the database write above can restart the dev server) and report.
cookie = "";
await must("POST", "/auth/login", { username: USER, password: PASS });
const t = await must("GET", "/today");
console.log(`Demo account ready for ${today}: ${t.tasks.length} tasks, ${t.extras.length} carried over, ${t.prep.length} prep.`);
console.log(`Log in at ${BASE} as ${USER} / ${PASS}`);
