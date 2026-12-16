// Reads a training-tracker program file (github.com/zigakorosak/training-tracker,
// docs/syntax.md): the YAML preamble, ## meso and ### session headings and
// exercise lines. A port of the Kotlin parser's LineParser.kt and
// parseProgram() (FileParsers.kt), cut down to what a timer needs: sets,
// set targets, rest, every, cap, deload marks and waves. Loads and tempo are
// kept as written, for display. Result brackets ([...]) are logs, not
// programs, and are ignored.
//
// Like the original it never throws on bad input: it keeps what it can and
// returns problems as { line, message }.

const NUM = String.raw`\d+(?:\.\d+)?`;
const setStart = /^(\d+|\?)x./;
const inheritedSetStart = /^x(\d|\?$|myo\d|rpe\d)/;
const modifierStart = /^(r|t|tm|j|e|cap)\d/;
const longForms = new Set(["rest", "tempo", "jump", "every"]);
// `x/x/x/d`: one letter per micro, `d` = deload.
const microPattern = /^[xd](\/[xd])+$/;

/** Seconds, or null: `90`, `90s`, `90sec`, `2min`, `1h` (`m` is metres, never minutes). */
export function parseDuration(s) {
  const m = new RegExp(`^(${NUM})(s|sec|min|h)?$`).exec(s.toLowerCase());
  if (!m) return null;
  const v = Number(m[1]);
  return m[2] === "min" ? v * 60 : m[2] === "h" ? v * 3600 : v;
}

// `rest 2min`, `every 1min`, `jump 2.5`, `tempo 3010`: only a valid value
// makes the word a token ("Box jump 3x5" is a name).
function longFormValue(word, next) {
  if (word === "rest" || word === "every") return parseDuration(next) != null;
  if (word === "jump") return next !== "" && !Number.isNaN(Number(next));
  if (word === "tempo") return /^[0-9xX]{4}$/.test(next);
  return false;
}

/** Does this word end a name? `place` is "line", "alternative" or "heading". */
function isTokenStart(word, next, place) {
  const w = word.toLowerCase();
  if (w.startsWith("@") || w.startsWith("#")) return true;
  if (w === "nodeload" || w === "nocount") return true;
  if (setStart.test(w) || inheritedSetStart.test(w)) return true;
  if (modifierStart.test(w)) return true;
  if (longForms.has(w) && next != null && longFormValue(w, next)) return true;
  if (place === "heading" && (w.includes("=") || microPattern.test(w))) return true;
  return false;
}

function splitName(words, place) {
  let i = 0;
  while (i < words.length && !isTokenStart(words[i], words[i + 1], place)) i++;
  return [words.slice(0, i).join(" "), words.slice(i)];
}

function readTokens(words, place, line, err) {
  const run = { load: null, sets: null, settings: {}, tags: [], micros: null, deloads: [] };
  const s = run.settings;
  const once = (what, present) => present && err(line, `${what} given twice`);
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const w = word.toLowerCase();
    const next = words[i + 1];
    if (w.startsWith("#")) {
      if (w.length === 1) err(line, "empty tag");
      else run.tags.push(w.slice(1));
    } else if (w.startsWith("@")) {
      if (place === "heading") { err(line, `load not allowed here: ${word}`); continue; }
      once("load", run.load != null);
      run.load = word.slice(1);
      // One load per set is all kg or all % (`@70%,75%,80%`, `@65%sn,70%sn`).
      const parts = run.load.split(",");
      if (parts.length > 1 && !run.load.includes("/") && parts.some((v) => v.includes("%")) && !parts.every((v) => /^\d+(?:\.\d+)?%[a-z][\w-]*$|^\d+(?:\.\d+)?%$/i.test(v)))
        err(line, `bad load: ${word} (one load per set: all kg or all %)`);
    } else if (place === "heading" && /^x\d+$/.test(w)) {
      run.micros = Number(w.slice(1));
    } else if (place === "heading" && microPattern.test(w)) {
      const marks = w.split("/");
      run.micros = marks.length;
      run.deloads = marks.flatMap((m, k) => (m === "d" ? [k + 1] : []));
    } else if (setStart.test(w) || inheritedSetStart.test(w)) {
      if (place === "heading") { err(line, `sets not allowed here: ${word}`); continue; }
      once("sets", run.sets != null);
      run.sets = parseSets(word, line, err);
    } else if (longForms.has(w) && next != null && longFormValue(w, next)) {
      i++;
      applyModifier(w[0], next, s, line, err);
    } else if (w.startsWith("tm") && new RegExp(`^tm${NUM}%$`).test(w)) {
      s.tm = Number(w.slice(2, -1));
    } else if (w.startsWith("cap")) {
      applyModifier("cap", w.slice(3), s, line, err);
    } else if (modifierStart.test(w)) {
      applyModifier(w[0], w.slice(1), s, line, err);
    } else if (w === "all") {
      s.everyAll = true;
    } else if (w === "nodeload") {
      s.noDeload = true;
    } else if (w === "nocount") {
      if (place === "heading") err(line, "nocount goes on exercise lines, not program headings");
      else s.noCount = true;
    } else if (/^p([a-z]\w*|\d+)(\(.*\))?(\.\d+)?$/.test(w)) {
      s.progression = w.slice(1);
    } else if (place === "heading" && w.includes("=")) {
      (s.values ??= {})[w.slice(0, w.indexOf("="))] = word.slice(word.indexOf("=") + 1);
    } else {
      err(line, `unknown token: ${word}`);
    }
  }
  return run;
}

function applyModifier(key, value, s, line, err) {
  const dur = () => {
    const d = parseDuration(value);
    if (d == null) err(line, `bad duration for ${key}: ${value}`);
    return d;
  };
  if (key === "r") s.rest = dur();
  else if (key === "e") s.every = dur();
  else if (key === "cap") s.cap = dur();
  else if (key === "t") {
    if (/^[0-9xX]{4}$/.test(value)) s.tempo = value.toUpperCase();
    else err(line, `tempo must be 4 digits or X: ${value}`);
  } else if (key === "j") {
    if (value !== "" && !Number.isNaN(Number(value))) s.jump = Number(value);
    else err(line, `bad jump: ${value}`);
  }
}

/** `70%/+5%*2/60%` → ["70%", "+5%", "+5%", "60%"]. */
export function expandWave(v) {
  return v.split("/").flatMap((step) => {
    const m = /^(.*)\*(\d+)$/.exec(step);
    return m ? Array(Number(m[2])).fill(m[1]) : [step];
  });
}

/**
 * `3x10`, `3x5,5,3`, `?x5`, `x8`, `3x5/4x3`: { count, open, inherited,
 * targets, wave }. count is null when open or not yet inherited; targets has
 * one value (every set) or exactly count values.
 */
export function parseSets(word, line, err) {
  const w = word.toLowerCase();
  const xi = w.indexOf("x");
  const countPart = w.slice(0, xi);
  const valuePart = word.slice(xi + 1);
  const open = countPart === "?";
  const inherited = countPart === "";
  const count = open || inherited ? null : Number(countPart);
  if (count === 0) { err(line, `zero sets: ${word}`); return null; }
  if (valuePart.includes("/")) {
    const steps = expandWave(valuePart);
    const first = parseTarget(steps[0].slice(steps[0].toLowerCase().indexOf("x") + 1), line, err);
    return { count, open, inherited, targets: first ? [first] : [], wave: steps };
  }
  const targets = [];
  for (const v of valuePart.split(",")) {
    const t = parseTarget(v, line, err);
    if (!t) return null;
    targets.push(t);
  }
  if (count != null && targets.length !== 1 && targets.length !== count) {
    err(line, `${word}: ${count} sets need 1 or ${count} values, got ${targets.length}`);
    return null;
  }
  if (targets.length > 1 && targets.some((t) => t.kind === "myo")) err(line, `${word}: give one myo target for all sets`);
  return { count, open, inherited, targets, wave: null };
}

/**
 * One set value: { kind: "reps", reps, rpeCap } | "stages" low high |
 * "complex" parts | "timed" seconds | "distance" metres | "rpe" rpe |
 * "myo" target miniRest | "max" (as many reps as possible).
 */
export function parseTarget(v, line, err) {
  const s = v.toLowerCase();
  let m;
  if (s === "?") return { kind: "max" };
  if (/^\d+$/.test(s)) return { kind: "reps", reps: Number(s) };
  if ((m = new RegExp(`^(\\d+)rpe(${NUM})$`).exec(s))) return { kind: "reps", reps: Number(m[1]), rpeCap: Number(m[2]) };
  if ((m = /^(\d+)-(\d+)$/.exec(s))) {
    const low = Number(m[1]), high = Number(m[2]);
    if (low >= high) { err(line, `rep stages must go up: ${v}`); return null; }
    return { kind: "stages", low, high };
  }
  if (/^\d+(\+\d+)+$/.test(s)) return { kind: "complex", parts: s.split("+").map(Number) };
  if ((m = new RegExp(`^rpe(${NUM})$`).exec(s))) return { kind: "rpe", rpe: Number(m[1]) };
  if ((m = /^myo(\d+)?(?:\((.*)\))?$/.exec(s))) {
    if (!m[1]) { err(line, "myo needs a target: myo10"); return null; }
    let miniRest = null;
    if (m[2]) {
      miniRest = m[2].startsWith("r") ? parseDuration(m[2].slice(1)) : null;
      if (miniRest == null) err(line, `bad myo argument: (${m[2]}), expected (r20s)`);
    }
    return { kind: "myo", target: Number(m[1]), miniRest };
  }
  if (new RegExp(`^(${NUM})(s|sec|min|h)$`).test(s)) return { kind: "timed", seconds: parseDuration(s) };
  if ((m = new RegExp(`^(${NUM})(m|km)$`).exec(s))) return { kind: "distance", metres: Number(m[1]) * (m[2] === "km" ? 1000 : 1) };
  err(line, `bad set value: ${v}`);
  return null;
}

/** Index of the first `//` that is not inside `[ ]`, or -1. */
function commentStart(s) {
  let depth = 0;
  for (let i = 0; i < s.length - 1; i++) {
    if (s[i] === "[") depth++;
    else if (s[i] === "]") { if (depth > 0) depth--; }
    else if (s[i] === "/" && depth === 0 && s[i + 1] === "/") return i;
  }
  return -1;
}

const words = (s) => s.split(/\s+/).filter(Boolean);

function parseExerciseLine(text, line, err) {
  let body = text.trim().replace(/^- /, "").trim();
  let comment = null;
  const ci = commentStart(body);
  if (ci >= 0) {
    comment = body.slice(ci + 2).trim();
    body = body.slice(0, ci).trim();
  }
  const bi = body.indexOf("[");
  if (bi >= 0) body = body.slice(0, bi).trim(); // a log's result
  let group = null;
  const g = /^([A-Z])\.\s+/.exec(body);
  if (g) {
    group = g[1];
    body = body.slice(g[0].length);
  }
  const alternatives = [];
  const ai = body.indexOf(" (");
  if (ai >= 0) {
    const ae = body.indexOf(")", ai);
    if (ae < 0) { err(line, "missing ) after alternatives"); return null; }
    for (const alt of body.slice(ai + 2, ae).split("|").map((a) => a.trim())) {
      if (!alt) { err(line, "empty alternative"); continue; }
      const [name] = splitName(words(alt), "alternative");
      if (name) alternatives.push(name);
      else err(line, `alternative without a name: ${alt}`);
    }
    body = body.slice(0, ai) + " " + body.slice(ae + 1);
  }
  const [name, tokenWords] = splitName(words(body), "line");
  if (!name) { err(line, "missing exercise name"); return null; }
  if (/[()]/.test(name)) err(line, "parentheses in a name; alternatives need a space before (");
  const run = readTokens(tokenWords, "line", line, err);
  return { line, group, name, alternatives, load: run.load, sets: run.sets, settings: run.settings, tags: run.tags, comment };
}

// Within a block: `x8` takes the set count of the line above; a line of the
// same group as the one above inherits its `e` and `cap`.
function finishBlock(lines, err) {
  let prev = null;
  let lastGroup = null;
  const seen = new Set();
  for (const ex of lines) {
    if (ex.group) {
      if (ex.group !== lastGroup && seen.has(ex.group)) err(ex.line, `group ${ex.group} comes back after another group`);
      seen.add(ex.group);
    }
    lastGroup = ex.group;
    if (ex.sets?.inherited) {
      const from = prev?.sets;
      if (!from || (from.count == null && !from.open)) err(ex.line, "x without a set count above it");
      else ex.sets = { ...ex.sets, count: from.count, open: from.open };
    }
    if (prev && ex.group && ex.group === prev.group) {
      ex.settings.every ??= prev.settings.every;
      ex.settings.cap ??= prev.settings.cap;
      if (prev.settings.everyAll) ex.settings.everyAll = true;
    }
    prev = ex;
  }
  return lines;
}

const unquote = (s) => (s.length >= 2 && /^(["']).*\1$/.test(s) ? s.slice(1, -1) : s);

// The preamble's YAML subset: `key: value`, `key: [a, b]`, and `key:`
// followed by `- item` lines.
function parseYaml(lines, firstLine, err) {
  const out = {};
  let listKey = null;
  lines.forEach((raw, i) => {
    const n = firstLine + i;
    if (!raw.trim() || raw.trimStart().startsWith("#")) return;
    const t = raw.trim();
    if (t === "-" || t.startsWith("- ")) {
      if (!listKey) { err(n, "- item without a key: above it"); return; }
      const item = unquote(t.slice(1).trim());
      if (item) out[listKey].push(item);
      return;
    }
    const ci = t.indexOf(":");
    if (ci < 0) { err(n, "preamble line needs key: value"); return; }
    const k = t.slice(0, ci).trim();
    const v = unquote(t.slice(ci + 1).trim());
    if (!v) {
      listKey = k;
      out[k] = [];
    } else {
      listKey = null;
      out[k] = v.startsWith("[") && v.endsWith("]")
        ? v.slice(1, -1).split(",").map((x) => unquote(x.trim())).filter(Boolean)
        : v;
    }
  });
  return out;
}

/**
 * The whole program: { name, preamble, mesos: [{ name, micros, deloads,
 * settings, sessions: [{ name, settings, lines }] }], problems }.
 */
export function parseProgram(text, fileName = "program.md") {
  const problems = [];
  const err = (line, message) => problems.push({ line, message });
  const all = text.replace(/^﻿/, "").split(/\r?\n/);
  let start = 0;
  let preamble = {};
  if (all[0]?.trim() === "---") {
    const end = all.slice(1).findIndex((l) => l.trim() === "---");
    if (end < 0) err(1, "preamble has no closing ---");
    else {
      preamble = parseYaml(all.slice(1, end + 1), 2, err);
      start = end + 2;
    }
  }
  const mesos = [];
  let session = null;
  let entries = [];
  const closeSession = () => {
    if (session) {
      if (!mesos.length) mesos.push({ line: session.line, name: "", micros: null, deloads: [], settings: {}, sessions: [] });
      mesos.at(-1).sessions.push({ ...session, lines: finishBlock(entries, err) });
    }
    session = null;
    entries = [];
  };
  for (let idx = start; idx < all.length; idx++) {
    const n = idx + 1;
    const t = all[idx].trim();
    if (!t || t.startsWith("# ")) continue;
    if (t.startsWith("## ") || t.startsWith("### ")) {
      closeSession();
      const level = t.startsWith("### ") ? 3 : 2;
      const [name, tokenWords] = splitName(words(t.slice(level + 1)), "heading");
      const run = readTokens(tokenWords, "heading", n, err);
      if (!name) err(n, "heading without a name");
      if (level === 2) mesos.push({ line: n, name, micros: run.micros, deloads: run.deloads, settings: run.settings, sessions: [] });
      else {
        if (run.micros != null) err(n, "x or a micro pattern on a session heading; they belong on ## headings");
        session = { line: n, name, settings: run.settings };
      }
    } else if (t.startsWith("####")) {
      err(n, "headings deeper than ### are not used");
    } else if (!session) {
      if (!t.startsWith("//")) err(n, "line outside a ### session");
    } else if (t.startsWith("!")) {
      err(n, "! settings belong in logs, not programs");
    } else if (!t.startsWith("//")) {
      const ex = parseExerciseLine(t, n, err);
      if (ex) entries.push(ex);
    }
  }
  closeSession();
  const name = typeof preamble.program === "string" ? preamble.program : fileName.replace(/^.*\//, "").replace(/\.(md|txt)$/i, "");
  return { name, preamble, mesos, problems };
}
