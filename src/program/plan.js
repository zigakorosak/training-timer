// A parsed program session → what the timer runs: blocks (a superset or a
// single line) of lines with their sets and resolved rests, for one micro
// (week). Mirrors the training tracker's Resolver.kt and its app's rest
// timer (SessionViewModel.toggleDone):
//
// - Rest precedence: line → session heading → meso heading → preamble → 120 s.
// - Myo mini-set rest: myo10(r20s), else 15 s.
// - In a superset, sets go round by round (A1, A2, A1, A2 …). While a later
//   line still has this round's set, only a rest written on this line counts
//   (`A. Bench r30s`: 30 s, then the row); with none, go straight on. The
//   round's rest comes after its last line, from that line.
// - `e90s`: each set starts on the clock (with `all`, the whole round shares
//   one slot). `?x`: open rounds. `cap`: the group ends after this time;
//   between its rounds only a rest written on the line counts (as many
//   rounds as possible), the default rest comes after the cap. The tracker's
//   app leaves this open; resting the default between AMRAP rounds would
//   defeat them.
// - Deload micros (`x/x/x/d`) cut set counts by the preamble's `deload`
//   profile (default half), except `nodeload` lines, sessions and mesos.
// - Waves (`3x5/4x3/3x2`, `@70%/+5%*2`) take the micro's step.

import { parseDuration, parseSets, parseTarget } from "./parse.js";

const FALLBACK_REST = 120;
const FALLBACK_MYO_REST = 15;

/** How many micros a meso lasts: its `x`, else its longest wave, else null (open). */
export function microsOf(meso) {
  if (meso.micros != null) return meso.micros;
  let n = 0;
  for (const s of meso.sessions) {
    for (const ex of s.lines) {
      if (ex.load?.includes("/")) n = Math.max(n, ex.load.split("/").reduce((k, st) => k + (Number(/\*(\d+)$/.exec(st)?.[1]) || 1), 0));
      if (ex.sets?.wave) n = Math.max(n, ex.sets.wave.length);
    }
  }
  return n || null;
}

/** Sessions in rotation order: [{ meso, mesoIndex, session, sessionIndex }]. */
export function sessionList(program) {
  const rot = program.preamble.rotation;
  const order = Array.isArray(rot) ? rot : typeof rot === "string" ? rot.split(rot.includes(",") ? "," : /\s+/).map((s) => s.trim()).filter(Boolean) : [];
  const rank = (name) => {
    const i = order.findIndex((r) => r.toLowerCase() === name.toLowerCase());
    return i < 0 ? order.length : i;
  };
  return program.mesos.flatMap((meso, mesoIndex) =>
    meso.sessions
      .map((session, sessionIndex) => ({ meso, mesoIndex, session, sessionIndex }))
      .sort((a, b) => rank(a.session.name) - rank(b.session.name) || a.sessionIndex - b.sessionIndex)
  );
}

function deloadSets(profile, n) {
  const m = /sets\s+(-?\d+(?:\.\d+)?)%?/i.exec(profile ?? "");
  const pct = m ? Number(m[1]) : -50;
  return Math.max(1, Math.floor(n * (1 + pct / 100) + 0.5));
}

// Resolver.setsForMicro: the micro's step; `+1`/`+2min` add to the step before.
function setsForMicro(spec, micro, line) {
  if (!spec?.wave) return spec;
  const ignore = () => {};
  let prev = null;
  for (let i = 0; i < spec.wave.length; i++) {
    const step = spec.wave[i];
    let cur;
    if ((step.startsWith("+") || step.startsWith("-")) && prev) {
      const d = parseTarget(step.slice(1), line, ignore);
      const sign = step.startsWith("-") ? -1 : 1;
      cur = {
        ...prev,
        targets: prev.targets.map((t) =>
          t.kind === "reps" && d?.kind === "reps" ? { ...t, reps: t.reps + sign * d.reps }
            : t.kind === "timed" && d?.kind === "timed" ? { kind: "timed", seconds: t.seconds + sign * d.seconds }
              : t.kind === "distance" && d?.kind === "distance" ? { kind: "distance", metres: t.metres + sign * d.metres }
                : t),
      };
    } else {
      cur = parseSets(step.toLowerCase().includes("x") ? step : `${spec.count ?? 1}x${step}`, line, ignore);
    }
    prev = cur ?? prev;
    if (i === Math.min(micro - 1, spec.wave.length - 1)) break;
  }
  return prev && { ...prev, wave: null, inherited: spec.inherited, count: prev.count ?? spec.count, open: spec.open || prev.open };
}

// Resolver.loadForMicro, as text: on a % base `+5%` adds points; on a kg
// base `+5%` multiplies and `+5` adds.
function loadForMicro(load, micro) {
  if (!load?.includes("/")) return load;
  const steps = load.split("/").flatMap((st) => {
    const m = /^(.*)\*(\d+)$/.exec(st);
    return m ? Array(Number(m[2])).fill(m[1]) : [st];
  });
  let cur = null;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const rel = /^([+-])(\d+(?:\.\d+)?)(%?)$/.exec(step);
    if (rel && cur != null) {
      const sign = rel[1] === "-" ? -1 : 1, v = Number(rel[2]);
      // A list (`@100,105` or `@70%,75%`) steps every value.
      cur = cur.split(",").map((one) => {
        const pct = /^(\d+(?:\.\d+)?)%(.*)$/.exec(one);
        if (pct) return `${+(Number(pct[1]) + sign * v).toFixed(2)}%${pct[2]}`;
        if (/^\d+(?:\.\d+)?$/.test(one)) return String(+(rel[3] ? Number(one) * (1 + (sign * v) / 100) : Number(one) + sign * v).toFixed(2));
        return one;
      }).join(",");
    } else cur = step;
    if (i === Math.min(micro - 1, steps.length - 1)) break;
  }
  return cur;
}

/** The load for set k (0-based): one value of a per-set list, else the whole load. */
export function loadForSet(load, k) {
  const parts = load ? load.split(",") : [];
  return parts.length > 1 ? parts[Math.min(k, parts.length - 1)] : load;
}

const fmtSecs = (s) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min` : `${s} s`);
export { fmtSecs };

/** "10 reps", "30 s", "500 m", "myo 10", "AMRAP" … */
export function targetText(t) {
  if (!t) return "";
  switch (t.kind) {
    case "reps": return `${t.reps} ${t.reps === 1 ? "rep" : "reps"}${t.rpeCap ? ` @ RPE ${t.rpeCap}` : ""}`;
    case "stages": return `${t.low}-${t.high} reps`;
    case "complex": return `${t.parts.join(" + ")} reps`;
    case "timed": return fmtSecs(t.seconds);
    case "distance": return t.metres >= 1000 ? `${t.metres / 1000} km` : `${t.metres} m`;
    case "rpe": return `reps to RPE ${t.rpe}`;
    case "myo": return `rest-pause, ${t.target} reps`;
    case "max": return "max reps";
  }
  return "";
}

/**
 * The session as the timer runs it, for `micro` (1-based):
 * { deload, rest, blocks: [{ lines, rounds (null = open), cap, every, everyAll }] }
 * Each line: { name, alternatives, load, tempo, comment, sets: [target],
 * rest (after a round / the line's own sets), innerRest (before the next
 * exercise of a superset round), miniRest (myo) }.
 */
export function planSession(program, mesoIndex, sessionIndex, micro = 1) {
  const meso = program.mesos[mesoIndex];
  const session = meso.sessions[sessionIndex];
  const pre = program.preamble;
  const baseRest = meso.settings.rest ?? (typeof pre.rest === "string" ? parseDuration(pre.rest.trim()) : null) ?? FALLBACK_REST;
  const sessionRest = session.settings.rest ?? baseRest;
  const headingEvery = session.settings.every ?? meso.settings.every ?? null;
  const deload = meso.deloads.includes(micro) && !session.settings.noDeload && !meso.settings.noDeload;

  const lines = session.lines.map((ex) => {
    const spec = setsForMicro(ex.sets, micro, ex.line);
    let count = spec?.open ? null : spec?.count ?? 1;
    if (deload && !ex.settings.noDeload && count != null) count = deloadSets(pre.deload, count);
    const n = count ?? 1; // open: one per round, as many rounds as it takes
    const targets = spec?.targets ?? [];
    const sets = Array.from({ length: n }, (_, k) => (targets.length === 1 ? targets[0] : targets[k]) ?? null);
    const myo = targets.find((t) => t?.kind === "myo");
    return {
      line: ex.line,
      group: ex.group,
      name: ex.name,
      alternatives: ex.alternatives,
      load: loadForMicro(ex.load, micro),
      tempo: ex.settings.tempo ?? null,
      comment: ex.comment,
      open: count == null,
      sets,
      rest: ex.settings.rest ?? sessionRest,
      innerRest: ex.settings.rest ?? 0,
      miniRest: myo ? myo.miniRest ?? FALLBACK_MYO_REST : null,
      every: ex.settings.every ?? headingEvery,
      everyAll: Boolean(ex.settings.everyAll),
      cap: ex.settings.cap ?? null,
    };
  });

  // Consecutive lines with the same letter are one block.
  const blocks = [];
  for (let i = 0; i < lines.length; ) {
    const g = lines[i].group;
    let end = i + 1;
    if (g) while (end < lines.length && lines[end].group === g) end++;
    const ls = lines.slice(i, end);
    const open = ls.some((l) => l.open);
    blocks.push({
      lines: ls,
      rounds: open ? null : Math.max(...ls.map((l) => l.sets.length)),
      cap: ls.find((l) => l.cap != null)?.cap ?? null,
      every: ls.find((l) => l.every != null)?.every ?? null,
      everyAll: ls.some((l) => l.everyAll),
    });
    i = end;
  }
  return { meso, session, micro, deload, rest: sessionRest, blocks };
}

