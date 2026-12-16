// Checks the program parser, planner and runner (src/program/) on the
// training tracker's example programs (scripts/fixtures/, copied from
// github.com/zigakorosak/training-tracker examples/programs) and on small
// programs written here. Exits non-zero on a failed check.
//   node scripts/test-program.mjs
import { readFileSync } from "node:fs";
import { parseProgram } from "../src/program/parse.js";
import { planSession, sessionList, microsOf, loadForSet } from "../src/program/plan.js";
import { Runner } from "../src/program/runner.js";

let failed = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failed++;
};
const fixture = (f) => readFileSync(new URL(`fixtures/${f}`, import.meta.url), "utf8");
const S = 1000;

// Runs a plan with a fake clock: every set takes `work` s (timed sets their
// time), every rest runs out. Returns the log as "Exercise label" / "Rest Ns".
function simulate(plan, { work = 20, myoParts = 2 } = {}) {
  const r = new Runner(plan);
  let now = 0;
  r.start(now);
  for (let guard = 0; guard < 2000 && r.phase !== "done"; guard++) {
    if (r.phase === "work") {
      if (r.phaseEnd != null) { now = r.phaseEnd; r.tick(now); continue; }
      now += work * S;
      r.tick(now);
      if (r.phase !== "work") continue; // the cap ended it
      if (r.target()?.kind === "myo") { if (r.myoPart < myoParts) r.done(now); else r.finishMyo(now); }
      else r.done(now);
    } else {
      now = r.phaseEnd;
      r.tick(now);
    }
  }
  return { r, log: r.segments.map((s) => (s.phase === "Rest" ? `Rest ${Math.round(s.ms / S)}s` : s.label)), end: now };
}

// --- the examples parse cleanly
for (const f of ["upper-lower.md", "maintenance.md"]) {
  const p = parseProgram(fixture(f), f);
  check(p.problems.length === 0, `${f}: parses without problems ${p.problems.map((x) => `${x.line}: ${x.message}`).join("; ")}`);
}

// --- Upper Lower: rotation order, rests, supersets, myo, deload
{
  const p = parseProgram(fixture("upper-lower.md"));
  const list = sessionList(p);
  check(list.map((s) => s.session.name).join(",") === "Lower A,Upper A,Lower B,Upper B", "rotation order");
  check(microsOf(p.mesos[0]) === 4 && p.mesos[0].deloads.join() === "4", "x/x/x/d: 4 micros, the 4th a deload");

  const lowerA = planSession(p, 0, 0, 1);
  const squat = lowerA.blocks[0].lines[0];
  check(squat.rest === 180 && squat.sets.length === 3, "Back squat 3x5-8 r3min: 3 sets, 180 s rest");
  check(lowerA.blocks[4].lines[0].rest === 120, "no r on the line (calf raise): the preamble's rest: 120s");
  const curl = lowerA.blocks[3].lines[0];
  check(curl.miniRest === 20 && curl.sets.length === 2, "Leg curl 2xmyo10(r20s): mini-set rest 20 s");
  check(lowerA.blocks[2].lines[0].miniRest === 15, "myo without (r…): mini-set rest 15 s");

  const { log } = simulate(lowerA);
  check(log.slice(0, 6).join(" | ") === "Back squat set 1/3 | Rest 180s | Back squat set 2/3 | Rest 180s | Back squat set 3/3 | Rest 180s",
    "squat: set, 3 min rest, set …, then 3 min before the next exercise");
  const legCurl = log.indexOf("Leg curl set 1/2");
  check(log.slice(legCurl, legCurl + 6).join(" | ") === "Leg curl set 1/2 | Rest 20s | Leg curl set 1/2 mini 1 | Rest 20s | Leg curl set 1/2 mini 2 | Rest 120s",
    "rest-pause: activation, 20 s, mini-set, 20 s, mini-set, then the line's rest");
  check(log.at(-1) === "Hanging leg raise set 3/3", "ends on the last set, no rest after it");

  // Upper A: B. row + incline press superset, no r: straight on, then 120 s.
  const upperA = planSession(p, 0, 1, 1);
  const ua = simulate(upperA).log;
  const row = ua.indexOf("B1 Chest supported row set 1/3");
  check(ua.slice(row, row + 5).join(" | ") === "B1 Chest supported row set 1/3 | B2 Incline db press set 1/3 | Rest 120s | B1 Chest supported row set 2/3 | B2 Incline db press set 2/3",
    "superset: A1, straight to A2, rest, A1, A2 …");

  const deload = planSession(p, 0, 0, 4);
  check(deload.deload && deload.blocks[0].lines[0].sets.length === 2, "micro 4 (d): deload -40% sets, 3 → 2");
  check(deload.blocks[2].lines[0].sets.length === 1, "1 set stays 1 in a deload");
}

// --- Maintenance: heading rests, EMOM, alternating EMOM, cap, waves, nodeload
{
  const p = parseProgram(fixture("maintenance.md"));
  const names = sessionList(p).map((s) => s.session.name);
  check(names.join(",") === "Strength,Aerobic,Hypertrophy,Intervals", "maintenance rotation");
  const strength = planSession(p, 0, 0, 1);
  const line = (plan, name) => plan.blocks.flatMap((b) => b.lines).find((l) => l.name === name);
  check(line(strength, "CARs").rest === 0, "r0 on the line: no rest");
  check(line(strength, "Bench press").rest === 180, "### Strength r3min: lines without r rest 3 min");
  check(line(strength, "Pro agility drill").rest === 60, "r60s on the line beats the heading");
  check(line(strength, "Back squat").load === "80%", "wave @80%/+2.5%*2/85%*2/70%: micro 1 = 80%");
  check(planSession(p, 0, 0, 3).blocks.flatMap((b) => b.lines).find((l) => l.name === "Back squat").load === "85%", "micro 3 = 85%");
  check(planSession(p, 0, 0, 6).blocks.flatMap((b) => b.lines).find((l) => l.name === "Back squat").load === "70%", "micro 6 = 70%");

  // E. Power clean + push jerk 5x1+1 e90s: every 90 s on the clock.
  const pc = simulate(strength).log;
  const i = pc.indexOf("Power clean + push jerk set 1/5");
  check(pc[i + 1] === "Rest 70s" && pc[i + 2] === "Power clean + push jerk set 2/5", "e90s: a 20 s set, then 70 s to the next slot");

  // J. leg raise / farmer carry, alternating EMOM e1min (inherited).
  const j = pc.indexOf("J1 Hanging leg raise set 1/5");
  check(pc.slice(j, j + 4).join(" | ") === "J1 Hanging leg raise set 1/5 | Rest 40s | J2 Farmer carry set 1/5 | Rest 40s", "alternating EMOM: each exercise its own minute");

  // Strength deload micro 6: sets -50%; CARs (nodeload) keep 1, couch stretch nodeload keeps 2.
  const d = planSession(p, 0, 0, 6);
  check(d.deload && line(d, "Back squat").sets.length === 1 && line(d, "Couch stretch").sets.length === 2, "deload halves sets, nodeload lines keep theirs");
  const aerobic = planSession(p, 0, 1, 6);
  check(!aerobic.deload && line(aerobic, "Easy bike").sets.length === 1 && line(aerobic, "Single leg balance").sets.length === 3, "### Aerobic nodeload: no deload that day");

  // H. Hypertrophy: ?x15 cap8min AMRAP of three exercises.
  const hyp = planSession(p, 0, 2, 1);
  const amrap = hyp.blocks.find((b) => b.lines[0].name === "Push-up");
  check(amrap.rounds == null && amrap.cap === 480, "?x15 cap8min: open rounds, 8 min cap");
  const h = simulate(hyp);
  const first = h.log.indexOf("H1 Push-up round 1");
  const after = h.log.findIndex((l, k) => k > first && !/^H\d|^Rest/.test(l));
  const rounds = h.log.slice(first, after).filter((l) => l.startsWith("H1")).length;
  check(rounds === 8, `AMRAP: no default rest between rounds, so 60 s rounds fill the 8 min cap: ${rounds} rounds`);
  const capRest = h.log[after - 1];
  check(capRest === "Rest 90s", `after the cap, the line's rest (### Hypertrophy r90s): ${capRest}`);

  // Intervals: rower 4x4min r3min, timed sets count down and end themselves.
  const iv = simulate(planSession(p, 0, 3, 1)).log;
  const k = iv.indexOf("Rower intervals set 1/4");
  check(iv.slice(k, k + 3).join(" | ") === "Rower intervals set 1/4 | Rest 180s | Rower intervals set 2/4", "4x4min r3min: 4 min, 3 min rest");
  const bs = iv.indexOf("Bike sprint set 1/6");
  check(iv[bs + 1] === "Rest 25s", "bike sprint r25s");
}

// --- small cases (Bench/Row superset, then a timed plank)
{
  const p = parseProgram(`### Day
A. Bench @80 3x5 r30s
A. Row @60 3x8 r2min

B. Plank 3x45s r60s
`);
  const { log, r } = simulate(planSession(p, 0, 0, 1));
  check(log.slice(0, 5).join(" | ") === "A1 Bench set 1/3 | Rest 30s | A2 Row set 1/3 | Rest 120s | A1 Bench set 2/3",
    "A. Bench r30s then A. Row r2min: 30 s, row, 2 min");
  const plank = log.indexOf("Plank set 1/3");
  check(r.segments[plank].ms === 45 * S, "3x45s: the set times itself");
  check(log.length === 3 * 4 - 1 + 6 - 1 + 1, `whole session: ${log.length} phases`);

  // Every with `all`: one slot per round.
  const e = parseProgram(`### Day
C. Clean @70% 4x2 e2min all
C. Burpee x8
`);
  const el = simulate(planSession(e, 0, 0, 1)).log;
  check(el.slice(0, 4).join(" | ") === "C1 Clean set 1/4 | C2 Burpee set 1/4 | Rest 80s | C1 Clean set 2/4", "e2min all: both in one 2 min slot");

  // Skip and endGroup.
  const q = parseProgram(`### Day
A. Pull-up @bw ?x5
B. Curl 2x10 r60s
`);
  const r2 = new Runner(planSession(q, 0, 0, 1));
  r2.start(0); r2.done(10 * S); r2.skip(30 * S); r2.done(40 * S);
  check(r2.phase === "rest" && r2.nextWork.b === 0 && r2.pos.k === 1, "open group: rounds go on");
  r2.endGroup(50 * S);
  check(r2.phase === "rest" && r2.nextWork.b === 1, "End group: the rest runs on into the next group");
  r2.skip(60 * S);
  check(r2.phase === "work" && r2.line().name === "Curl", "then the curl");

  // Waves on set counts, micro steps.
  const w = parseProgram(`## Block x3
### Day
A. Squat @80% 3x5/4x3/+1 r2min
`);
  const sets = [1, 2, 3].map((m) => planSession(w, 0, 0, m).blocks[0].lines[0]);
  check(sets[0].sets.length === 3 && sets[1].sets.length === 4 && sets[2].sets[0].reps === 4, "3x5/4x3/+1: 3x5, 4x3, 4x4");


  // training-tracker 2026-12-14: inherited count with myo / rpe targets.
  const xi = parseProgram(`### Day
D. Dip 3x8 r30s
D. Pushup xmyo12
D. Row xrpe8 r90s
`);
  const xl = planSession(xi, 0, 0, 1).blocks[0].lines;
  check(xi.problems.length === 0 && xl[1].sets.length === 3 && xl[1].sets[0].kind === "myo" && xl[2].sets.length === 3 && xl[2].sets[0].kind === "rpe",
    `xmyo12, xrpe8 inherit 3 sets ${xi.problems.map((x) => x.message).join("; ")}`);

  // One percentage per set, stepped per micro; mixed kg and % is a problem.
  const pc = parseProgram(`## Block x2
### Day
A. Jerk @70%,75%,80%/+5% 3x2
B. Snatch @65%sn,70%sn 2x1+2
C. Press @40,42.5/+2.5 2x5
`);
  const pl = (m) => planSession(pc, 0, 0, m).blocks.map((b) => b.lines[0]);
  check(pc.problems.length === 0 && [0, 1, 2].map((k) => loadForSet(pl(1)[0].load, k)).join() === "70%,75%,80%", "@70%,75%,80%: one per set");
  check(pl(2)[0].load === "75%,80%,85%" && pl(2)[2].load === "42.5,45", "+5% / +2.5 step every value of the list");
  check(loadForSet(pl(1)[1].load, 1) === "70%sn" && loadForSet("80%", 2) === "80%", "aliases kept; a single load is every set's");
  check(parseProgram("### Day\nA. Jerk @70%,100 2x3\n").problems.some((x) => /all kg or all %/.test(x.message)), "@70%,100: all kg or all %");

  // No rest after the last set of the workout.
  const last = simulate(planSession(parseProgram("### Day\nA. Squat 2x5 r2min\n"), 0, 0, 1));
  check(last.log.join("|") === "A Squat set 1/2|Rest 120s|A Squat set 2/2" || !last.log.at(-1).startsWith("Rest"), `no rest after the last set: ${last.log.join(" | ")}`);

  // Problems are reported, not thrown.
  const bad = parseProgram(`### Day
A. Squat 3x5,5 r2zz
stray line
`);
  check(bad.problems.length >= 2, `bad lines give problems: ${bad.problems.map((x) => x.message).join("; ")}`);
}

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
