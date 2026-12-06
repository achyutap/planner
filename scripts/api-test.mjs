// End-to-end API test against the local dev server (npm run dev). Usage: node scripts/api-test.mjs [baseUrl] [username]
// Creates a throwaway user; delete it afterwards: npx wrangler d1 execute planner-db ${process.env.D1 ?? "--local"} --command "DELETE FROM users WHERE username LIKE 'qa_%'"
const BASE = process.argv[2] ?? "http://localhost:5300";
const USER = process.argv[3] ?? `qa_${Date.now().toString(36)}`;
let cookie = "";
let pass = 0, fail = 0;
const results = [];
process.on("exit", () => { console.log(results.join(String.fromCharCode(10))); console.log(pass + " passed, " + fail + " failed  (user " + USER + ")"); });
async function call(method, path, body) {
  let r;
  for (let k = 0; ; k++) {
    try {
      r = await fetch(BASE + "/api" + path, {
        method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), cookie },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      break;
    } catch (e) { if (k > 4) throw e; await new Promise((z) => setTimeout(z, 1500)); } // local dev server resets after outside DB writes
  }
  const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  let data = null; try { data = await r.json(); } catch {}
  return { status: r.status, data };
}
function check(name, cond, extra = "") {
  if (cond) pass++; else fail++;
  results.push(`${cond ? "PASS" : "FAIL"}  ${name}${!cond && extra ? "  -> " + extra : ""}`);
}
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const J = (x) => JSON.stringify(x).slice(0, 200);

// ── auth
let r = await call("GET", "/auth/me"); check("me without login is 401", r.status === 401);
r = await call("POST", "/auth/register", { username: USER, password: "short" }); check("register rejects short password", r.status === 400, J(r));
r = await call("POST", "/auth/register", { username: USER, password: "qa-password-123" }); check("register", r.status === 200 && r.data?.user?.username === USER, J(r));
check("new user defaults: Satin Slate + dark", r.data?.settings?.style === "satin" && r.data?.settings?.theme === "dark", J(r.data?.settings));
r = await call("POST", "/auth/register", { username: USER, password: "qa-password-123" }); check("duplicate username is 409", r.status === 409);
await call("POST", "/auth/logout");
r = await call("GET", "/auth/me"); check("logout ends session", r.status === 401);
r = await call("POST", "/auth/login", { username: USER, password: "wrong-pass-xx" }); check("login wrong password rejected", r.status === 401 || r.status === 400, J(r));
r = await call("POST", "/auth/login", { username: USER, password: "qa-password-123" }); check("login", r.status === 200, J(r));

// ── settings
r = await call("PUT", "/settings", { style: "mono", theme: "light", leadMinutes: 7, notify: { nag: false } });
check("settings save", r.status === 200 && r.data.style === "mono" && r.data.theme === "light" && r.data.leadMinutes === 7 && r.data.notify.nag === false && r.data.notify.digest === true, J(r));
r = await call("PUT", "/settings", { style: "neon" }); check("settings rejects bad style", r.status === 400);
r = await call("PUT", "/settings", { tourDone: true }); check("settings saves tourDone", r.status === 200 && r.data.tourDone === true, J(r));
await call("PUT", "/settings", { style: "satin", theme: "dark" });

const today = (await call("GET", "/today")).data.date;
check("today endpoint returns a date", /^\d{4}-\d{2}-\d{2}$/.test(today), today);

// ── subjects
r = await call("POST", "/subjects", { name: "dbms", default_start: "07:00", default_end: "08:00" });
const dbms = r.data; check("create subject with default time", r.status === 200 && dbms.default_start === "07:00", J(r));
r = await call("POST", "/subjects", { name: "Project" }); const proj = r.data; check("create second subject", r.status === 200);
r = await call("POST", "/subjects", { name: "" }); check("empty subject name rejected", r.status === 400);
r = await call("PATCH", `/subjects/${proj.id}`, { name: "Project X" }); check("rename subject", r.data?.name === "Project X", J(r));
r = await call("POST", "/subjects/reorder", { ids: [proj.id, dbms.id] }); check("reorder subjects", r.status === 200 && r.data[0].id === proj.id, J(r));

// ── topics
const y2 = addDays(today, -2);
r = await call("POST", "/topics", { subject_id: dbms.id, title: "past", start_date: y2, days: 2, skip_weekdays: [], start_time: null, end_time: null, default_note: "" });
check("topics can't start in the past (400)", r.status === 400, J(r));
r = await call("POST", "/topics", { subject_id: dbms.id, title: "normalization", start_date: today, days: 5, skip_weekdays: [], start_time: null, end_time: null, default_note: "notes + 3 problems" });
const t1 = r.data; check("topic inherits subject default time", r.status === 200 && t1.time_inherited && t1.start_time === "07:00", J(r));
check("topic end date computed", t1.end_date === addDays(today, 4), t1?.end_date);
// Move it 2 days into the past directly in the local DB, to exercise carry-over.
const { execSync } = await import("node:child_process");
execSync(`npx wrangler d1 execute planner-db ${process.env.D1 ?? "--local"} --command "UPDATE topics SET start_date='${y2}', end_date='${addDays(y2, 4)}' WHERE id=${t1.id}"`, { cwd: new URL("..", import.meta.url), stdio: "ignore" });
r = await call("POST", "/topics", { subject_id: dbms.id, title: "overlap", start_date: addDays(today, 1), days: 2, skip_weekdays: [], start_time: "09:00", end_time: "10:00", default_note: "" });
check("same-subject date overlap rejected (409)", r.status === 409, J(r));
r = await call("POST", "/topics", { subject_id: proj.id, title: "clash", start_date: today, days: 2, skip_weekdays: [], start_time: "07:30", end_time: "08:30", default_note: "" });
check("cross-subject time clash rejected (409)", r.status === 409, J(r));
r = await call("POST", "/topics", { subject_id: proj.id, title: "build app", start_date: today, days: 6, skip_weekdays: [(new Date(today + "T00:00:00Z").getUTCDay() + 2) % 7], start_time: "18:00", end_time: "20:00", default_note: "2 hrs" });
const t2 = r.data; check("create topic with own time + rest day", r.status === 200 && !t2.time_inherited, J(r));
r = await call("POST", "/topics", { subject_id: proj.id, title: "bad", start_date: addDays(today, 30), days: 1, skip_weekdays: [], start_time: "20:00", end_time: "19:00", default_note: "" });
check("end time before start rejected", r.status === 400, J(r));
r = await call("PATCH", `/topics/${t2.id}`, { title: "build planner app" }); check("edit topic", r.data?.title === "build planner app", J(r));

// ── entries / today / carry-over
r = await call("PUT", `/entries/${t1.id}/${addDays(today, -1)}`, { status: "partial", notes: "did half", minutes: 30 });
check("save day entry", r.status === 200 && r.data.status === "partial" && r.data.minutes === 30, J(r));
r = await call("PUT", `/entries/${t1.id}/${today}`, { goal: "practice 3nf" }); check("save day goal", r.data?.goal === "practice 3nf");
r = await call("GET", `/today?date=${today}`);
check("today lists today's tasks", r.data.tasks.length === 2, r.data.tasks.map((t) => t.topic_title).join(","));
check("today task shows goal", r.data.tasks.some((t) => t.text === "practice 3nf" && !t.is_default));
check("carried over: missed + partial from earlier days", r.data.extras.length === 2 && r.data.extras.some((x) => x.reason === "partial") && r.data.extras.some((x) => x.reason === "missed"), J(r.data.extras.map((x) => [x.date, x.reason])));
r = await call("GET", `/today?date=${addDays(today, 2)}`); check("future day has NO carried-over work", r.data.extras.length === 0, J(r.data.extras.map((x) => x.date)));
r = await call("PUT", `/entries/${t1.id}/${addDays(today, -1)}`, { carry: "dismissed" });
r = await call("GET", `/today?date=${today}`); check("dismissed carry-over disappears", r.data.extras.length === 1, J(r.data.extras.map((x) => x.date)));
r = await call("PUT", `/entries/${t1.id}/${today}`, { status: "done" });
r = await call("GET", `/today?date=${today}`); check("mark done", r.data.tasks.find((t) => t.topic_id === t1.id)?.entry.status === "done", J(r.data.tasks.map((t)=>[t.topic_id,t.entry.status])));

// ── auto-shift
r = await call("POST", `/topics/${t2.id}/shift`, { from: addDays(today, 1) });
check("auto-shift moves remaining days later", r.status === 200 && r.data.find((t) => t.id === t2.id)?.end_date > t2.end_date, J(r));

// ── events
r = await call("POST", "/events", { subject_id: dbms.id, title: "dbms assignment", kind: "deadline", date: addDays(today, 1), weekday: null, time: "23:59", prep_days: 2, prep_note: "finish & submit", until_date: null });
const ev = r.data; check("create deadline", r.status === 200, J(r));
r = await call("POST", "/events", { subject_id: null, title: "lab", kind: "weekly", date: null, weekday: 3, time: null, prep_days: 0, prep_note: "", until_date: null });
check("create weekly item", r.status === 200, J(r));
r = await call("GET", `/today?date=${today}`); check("deadline prep shows on Today", r.data.prep.some((p) => p.event_id === ev.id), J(r.data.prep));
r = await call("PUT", `/events/${ev.id}/check/${addDays(today, 1)}`, { done: true }); check("tick prep task", r.status === 200);
r = await call("GET", `/today?date=${today}`); check("prep task shows done", r.data.prep.find((p) => p.event_id === ev.id)?.done === true);

// ── calendar bundle
r = await call("GET", `/calendar?from=${addDays(today, -7)}&to=${addDays(today, 30)}`);
check("calendar bundle", r.status === 200 && r.data.topics?.length === 2 && r.data.subjects?.length === 2, J(Object.keys(r.data ?? {})));

// ── backup
r = await call("GET", "/export"); const file = r.data;
check("export", r.status === 200 && file.subjects?.length === 2 && file.topics?.length === 2, J(Object.keys(file ?? {})));
r = await call("POST", "/import", { file, mode: "replace" }); check("import (replace) round-trip", r.status === 200 && r.data.topics === 2, J(r));
r = await call("GET", "/subjects"); check("data intact after import", r.data.length === 2);

// ── archive + delete
const subs = (await call("GET", "/subjects")).data;
const s0 = subs.find((s) => s.name === "dbms") ?? subs[0];
r = await call("PATCH", `/subjects/${s0.id}`, { archived: true }); check("archive subject", r.data?.archived === true, J(r));
r = await call("GET", `/today?date=${today}`); check("archived subject hidden from Today", !r.data.tasks.some((t) => t.subject_id === s0.id));
r = await call("DELETE", `/subjects/${s0.id}`); check("delete subject", r.status === 200);
const topicsLeft = (await call("GET", "/topics")).data;
check("deleting a subject removes its topics", !topicsLeft.some((t) => t.subject_id === s0.id));

// ── push key
r = await call("GET", "/push/key"); check("push public key", r.status === 200 && typeof r.data.publicKey === "string" && r.data.publicKey.length > 40);

// ── quick tasks: one day, own time slot, may overlap, no past days
r = await call("POST", "/quick", { date: addDays(today, -1), title: "late", start_time: "10:00", end_time: "10:30", note: "" });
check("quick task on a past day is rejected (400)", r.status === 400, J(r));
r = await call("POST", "/quick", { date: today, title: "", start_time: "10:00", end_time: "10:30", note: "" });
check("quick task needs a title", r.status === 400, J(r));
r = await call("POST", "/quick", { date: today, title: "same", start_time: "10:00", end_time: "10:00", note: "" });
check("quick task end must differ from start", r.status === 400, J(r));
r = await call("POST", "/quick", { date: addDays(today, 1), title: "Call bank", start_time: "07:00", end_time: "07:30", note: "ask about card" });
const q1 = r.data; check("add quick task tomorrow", r.status === 200 && q1?.id && q1.status === "pending", J(r));
r = await call("POST", "/quick", { date: addDays(today, 1), title: "Overlapping", start_time: "07:15", end_time: "08:00" });
const q2 = r.data; check("overlapping quick task is allowed", r.status === 200 && q2?.note === "", J(r));
r = await call("GET", `/today?date=${addDays(today, 1)}`);
const qi = r.data?.tasks?.find((t) => t.quick_id === q1.id);
check("quick task shows in Today as a task", qi && qi.topic_id === -q1.id && qi.topic_title === "Call bank" && qi.text === "ask about card" && qi.start_time === "07:00", J(r.data?.tasks));
check("both overlapping quick tasks listed", r.data?.tasks?.filter((t) => t.quick_id).length === 2);
r = await call("PUT", `/entries/-${q1.id}/${addDays(today, 1)}`, { status: "done" });
check("mark quick task done via entries", r.status === 200 && r.data?.status === "done", J(r));
r = await call("PUT", `/entries/-${q1.id}/${today}`, { status: "done" });
check("quick entry on the wrong date is rejected", r.status === 400, J(r));
r = await call("PATCH", `/quick/${q1.id}`, { date: addDays(today, -3) });
check("quick task can't move to a past day", r.status === 400, J(r));
r = await call("PATCH", `/quick/${q1.id}`, { title: "Call the bank", start_time: "18:00", end_time: "18:20" });
check("edit quick task keeps status", r.status === 200 && r.data.title === "Call the bank" && r.data.status === "done" && r.data.note === "ask about card", J(r));
r = await call("GET", `/quick?from=${today}&to=${addDays(today, 7)}`);
check("list quick tasks", r.data?.length === 2, J(r));
r = await call("GET", "/export");
check("backup includes quick tasks", r.data?.quick?.length === 2, J(r.data?.quick));
r = await call("DELETE", `/quick/${q2.id}`); check("delete quick task", r.status === 200);
r = await call("GET", `/quick/${q2.id}`); check("deleted quick task is gone", r.status === 404 || r.status === 405, J(r));
r = await call("GET", `/today?date=${addDays(today, 1)}`);
check("deleted quick task left Today", r.data?.tasks?.filter((t) => t.quick_id).length === 1);

// ── account: username, password, delete
const NEWNAME = USER + "_r";
r = await call("PUT", "/auth/username", { username: NEWNAME, password: "wrong-pass-xx" }); check("rename needs correct password (400)", r.status === 400, J(r));
r = await call("PUT", "/auth/username", { username: "bad name!", password: "qa-password-123" }); check("rename rejects invalid name", r.status === 400, J(r));
r = await call("PUT", "/auth/username", { username: NEWNAME, password: "qa-password-123" }); check("change username", r.status === 200 && r.data.user.username === NEWNAME, J(r));
r = await call("GET", "/auth/me"); check("me shows new username", r.data?.user?.username === NEWNAME);
// a second signed-in device
const mainCookie = cookie; cookie = "";
r = await call("POST", "/auth/login", { username: NEWNAME, password: "qa-password-123" }); check("login with new username", r.status === 200, J(r));
const otherDevice = cookie; cookie = mainCookie;
r = await call("PUT", "/auth/password", { current: "wrong-pass-xx", next: "qa-password-456" }); check("password change needs current password (400)", r.status === 400, J(r));
r = await call("PUT", "/auth/password", { current: "qa-password-123", next: "short" }); check("password change rejects short password", r.status === 400, J(r));
r = await call("PUT", "/auth/password", { current: "qa-password-123", next: "qa-password-456" }); check("change password", r.status === 200, J(r));
r = await call("GET", "/auth/me"); check("this device stays signed in after password change", r.status === 200, J(r));
const keep = cookie; cookie = otherDevice;
r = await call("GET", "/auth/me"); check("other devices are signed out after password change", r.status === 401, J(r));
cookie = "";
r = await call("POST", "/auth/login", { username: NEWNAME, password: "qa-password-123" }); check("old password no longer works", r.status === 401, J(r));
r = await call("POST", "/auth/login", { username: NEWNAME, password: "qa-password-456" }); check("new password works", r.status === 200, J(r));
r = await call("DELETE", "/auth/account", { password: "qa-password-123" }); check("delete account needs correct password (400)", r.status === 400, J(r));
r = await call("DELETE", "/auth/account", { password: "qa-password-456" }); check("delete account", r.status === 200, J(r));
r = await call("GET", "/auth/me"); check("signed out after deleting", r.status === 401);
cookie = keep; r = await call("GET", "/auth/me"); check("all sessions gone after deleting", r.status === 401);
r = await call("POST", "/auth/login", { username: NEWNAME, password: "qa-password-456" }); check("deleted account can't log in", r.status === 401);
r = await call("POST", "/auth/register", { username: NEWNAME, password: "qa-password-789" }); check("username is free again after delete", r.status === 200, J(r));
await call("DELETE", "/auth/account", { password: "qa-password-789" });

console.log(results.join("\n"));
console.log(`\n${pass} passed, ${fail} failed  (user ${USER})`);
