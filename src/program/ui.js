// Program mode: upload a training-tracker program (.md), pick a session and
// week, and the timer walks through it: each set (counting up, or down for
// timed sets), then its rest counting down, as the program prescribes
// (plan.js). Rests and timed sets end on their own with a beep; "Done" ends
// a set, "Skip rest" a rest.
//
// The program text and the last choice are kept in localStorage, so the
// file only needs uploading once; after a finished session the next one in
// the rotation is picked.

import { parseProgram } from "./parse.js";
import { fmtSecs, loadForSet, microsOf, planSession, sessionList, targetText } from "./plan.js";
import { Runner } from "./runner.js";

const STORE = "workout-program";
const $ = (id) => document.getElementById(id);

const el = {
  root: $("program"),
  setup: $("p-setup"), file: $("p-file"), uploadLabel: $("p-upload-label"), loaded: $("p-loaded"),
  name: $("p-name"), problems: $("p-problems"), session: $("p-session"), microField: $("p-micro-field"),
  micro: $("p-micro"), preview: $("p-preview"), start: $("p-start"),
  run: $("p-run"), phase: $("p-phase"), exercise: $("p-exercise"), detail: $("p-detail"), clock: $("p-clock"),
  total: $("p-total"), main: $("p-main"), myo: $("p-myo"), group: $("p-group"), next: $("p-next"),
  progress: $("p-progress"), end: $("p-end"),
  finished: $("p-finished"), final: $("p-final"), summary: $("p-summary"), download: $("p-download"), again: $("p-again"),
};

let program = null; // parsed
let sessions = []; // sessionList(program)
let runner = null;
let wakeLock = null;
let audio = null;
let lastBeep = null;
let downloaded = false;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; }
}
function save(patch) {
  try { localStorage.setItem(STORE, JSON.stringify({ ...load(), ...patch })); } catch { /* not kept */ }
}

/** m:ss, or h:mm:ss. */
function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- setup

function useProgram(text, fileName) {
  program = parseProgram(text, fileName);
  sessions = sessionList(program);
  el.loaded.hidden = false;
  el.uploadLabel.textContent = "Upload another program";
  el.name.textContent = program.name;

  const probs = program.problems;
  el.problems.hidden = probs.length === 0;
  el.problems.querySelector("summary").textContent = `${probs.length} ${probs.length === 1 ? "line" : "lines"} not understood`;
  el.problems.querySelector("ul").innerHTML = probs.map((p) => `<li>Line ${p.line}: ${esc(p.message)}</li>`).join("");

  const multiMeso = program.mesos.length > 1;
  el.session.innerHTML = sessions.length
    ? sessions.map((s, i) => `<option value="${i}">${esc(multiMeso && s.meso.name ? `${s.meso.name} · ${s.session.name}` : s.session.name)}</option>`).join("")
    : `<option>No sessions (### headings) found</option>`;
  el.start.disabled = sessions.length === 0;
  const saved = load();
  const i = sessions.findIndex((s) => key(s) === saved.session);
  el.session.value = String(Math.max(0, i));
  fillMicros(saved.micro);
  preview();
}

const key = (s) => `${s.meso.name}|${s.session.name}`;
const chosen = () => sessions[Number(el.session.value)];

function fillMicros(want) {
  const s = chosen();
  const n = s ? microsOf(s.meso) : null;
  el.microField.hidden = !n || n < 2;
  if (!n || n < 2) { el.micro.innerHTML = `<option value="1">1</option>`; return; }
  el.micro.innerHTML = Array.from({ length: n }, (_, k) =>
    `<option value="${k + 1}">Week ${k + 1}${s.meso.deloads.includes(k + 1) ? " (deload)" : ""}</option>`).join("");
  el.micro.value = String(Math.min(Math.max(1, Number(want) || 1), n));
}

const plan = () => {
  const s = chosen();
  return planSession(program, s.mesoIndex, s.sessionIndex, Number(el.micro.value) || 1);
};

// The session as the timer will run it: sets and, above all, the rests.
function preview() {
  if (!chosen()) { el.preview.innerHTML = ""; return; }
  const p = plan();
  el.preview.innerHTML = (p.deload ? `<li class="p-note">Deload: fewer sets</li>` : "") + p.blocks.map((b) => {
    const head = [];
    if (b.every != null) head.push(`every ${fmtSecs(b.every)}${b.everyAll ? " per round" : ""}`);
    if (b.cap != null) head.push(`cap ${fmtSecs(b.cap)}`);
    const lines = b.lines.map((l, j) => {
      const last = j === b.lines.length - 1;
      const sets = l.open ? "rounds" : `${l.sets.length} ×`;
      const what = [targetText(l.sets[0]), l.load ? `@${l.load}` : ""].filter(Boolean).join(" ");
      let rest;
      if (b.every != null) rest = "";
      else if (!last) rest = l.innerRest ? `then ${fmtSecs(l.innerRest)}` : "straight on";
      else if (b.cap != null) rest = l.innerRest ? `${fmtSecs(l.innerRest)} between rounds` : "no rest between rounds";
      else rest = l.rest ? `rest ${fmtSecs(l.rest)}` : "no rest";
      if (l.miniRest != null) rest = `mini-sets ${fmtSecs(l.miniRest)}${rest ? `, ${rest}` : ""}`;
      return `<div class="p-line"><span>${b.lines.length > 1 ? `${esc(l.group)}${j + 1} ` : ""}${esc(l.name)}</span>
        <span class="p-sets">${esc(sets)} ${esc(what)}</span><span class="p-rest">${esc(rest)}</span></div>`;
    }).join("");
    const after = b.cap != null ? `<div class="p-rest">after the cap: rest ${fmtSecs(b.lines.at(-1).rest)}</div>` : "";
    return `<li>${head.length ? `<div class="p-block-head">${esc(head.join(" · "))}</div>` : ""}${lines}${after}</li>`;
  }).join("");
}

el.file.addEventListener("change", async () => {
  const f = el.file.files?.[0];
  if (!f) return;
  const text = await f.text();
  save({ text, fileName: f.name, session: null });
  useProgram(text, f.name);
  el.file.value = "";
});
el.session.addEventListener("change", () => { fillMicros(el.micro.value); preview(); });
el.micro.addEventListener("change", preview);

// ---------------------------------------------------------------- run

function beep(freq = 880, ms = 120) {
  try {
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.25, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + ms / 1000);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + ms / 1000);
  } catch { /* no sound */ }
}

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch { /* the screen may sleep */ }
}

function describe(pos) {
  const line = runner.line(pos);
  const t = runner.target(pos);
  const set = line.open ? `Round ${pos.k + 1}` : `Set ${pos.k + 1} of ${line.sets.length}`;
  return { line, set, what: [targetText(t), line.load ? `@${loadForSet(line.load, pos.k)}` : "", line.tempo ? `tempo ${line.tempo}` : ""].filter(Boolean).join(" · ") };
}

function render() {
  const now = Date.now();
  const r = runner;
  if (r.phase === "done") { showFinished(); return; }
  const work = r.phase === "work";
  document.body.dataset.phase = work ? "exercise" : "rest";
  const shown = work ? r.pos : r.nextWork ?? r.pos;
  const d = describe(work || r.phase === "mini" ? r.pos : shown);
  const myo = r.target()?.kind === "myo";

  if (work) {
    el.phase.textContent = myo ? (r.myoPart ? `Mini-set ${r.myoPart}` : "Activation set") : "Exercise";
    el.exercise.textContent = d.line.name;
    el.detail.textContent = [d.set, d.what].filter(Boolean).join(" · ");
    el.main.textContent = r.phaseEnd != null ? "Done early" : "Done";
  } else if (r.phase === "mini") {
    el.phase.textContent = "Mini-set rest";
    el.exercise.textContent = d.line.name;
    el.detail.textContent = `${d.set} · next mini-set`;
    el.main.textContent = "Skip rest";
  } else {
    el.phase.textContent = r.capEnded ? "Time cap · Rest" : r.restKind === "clock" ? "Next set on the clock" : "Rest";
    el.exercise.textContent = `Next: ${d.line.name}`;
    el.detail.textContent = [d.set, d.what].filter(Boolean).join(" · ");
    el.main.textContent = "Skip rest";
  }
  el.clock.textContent = r.phaseEnd != null ? clock(r.phaseEnd - now + 999) : clock(now - r.phaseStart);
  el.total.textContent = clock(now - r.t0);

  const block = r.blocks[r.pos.b];
  el.myo.hidden = !(myo && (work || r.phase === "mini"));
  const capLeft = r.capAt != null ? r.capAt - now : null;
  el.group.hidden = !(block.rounds == null || block.cap != null) || (r.phase === "rest" && r.nextWork?.b !== r.pos.b);
  el.group.textContent = capLeft != null ? `End group (cap ${clock(capLeft + 999)})` : "End group";

  // What comes after the current set (during a set) — during a rest the set is shown above.
  if (work) {
    const nxt = r.nextPos(r.pos);
    el.next.textContent = nxt ? `Then: ${describe(nxt).line.name} · ${describe(nxt).set}` : "Last set";
  } else el.next.textContent = "";
  el.progress.textContent = `${Math.min(r.setsDone + (work && !r.myoPart ? 1 : 0), r.totalSets)} / ${r.totalSets} sets`;

  // Beeps for the last 3 s of a countdown, and a long one at its end.
  if (r.phaseEnd != null) {
    const left = Math.ceil((r.phaseEnd - now) / 1000);
    if (left <= 3 && left >= 1 && lastBeep !== `${r.phaseEnd}:${left}`) { lastBeep = `${r.phaseEnd}:${left}`; beep(660, 100); }
  }
}

let phaseKey = null;
function loop() {
  if (!runner || runner.phase === "done") return;
  runner.tick(Date.now());
  // A new phase: the long beep and a buzz, when a countdown ran out.
  const k = `${runner.phase}:${runner.phaseStart}`;
  if (phaseKey && k !== phaseKey && !userAction) { beep(990, 450); navigator.vibrate?.([200, 100, 200]); }
  userAction = false;
  phaseKey = k;
  render();
  if (runner.phase !== "done") requestAnimationFrame(loop);
}
let userAction = false;
const act = (fn) => () => { userAction = true; fn(Date.now()); render(); };

el.start.addEventListener("click", () => {
  const s = chosen();
  if (!s) return;
  save({ session: key(s), micro: Number(el.micro.value) || 1 });
  try { audio ??= new AudioContext(); audio.resume(); } catch { /* no sound */ }
  runner = new Runner(plan());
  runner.start(Date.now());
  downloaded = false;
  phaseKey = null;
  el.setup.hidden = true;
  el.finished.hidden = true;
  el.run.hidden = false;
  keepAwake();
  loop();
  el.main.focus();
});

el.main.addEventListener("click", act((now) => (runner.phase === "work" ? runner.done(now) : runner.skip(now))));
el.myo.addEventListener("click", act((now) => runner.finishMyo(now)));
el.group.addEventListener("click", act((now) => runner.endGroup(now)));
el.end.addEventListener("click", () => {
  if (!confirm("End the workout now?")) return;
  userAction = true;
  runner.finish(Date.now());
  render();
});

function showFinished() {
  delete document.body.dataset.phase;
  el.run.hidden = true;
  el.finished.hidden = false;
  const r = runner;
  el.final.textContent = clock(r.endedAt - r.t0);
  el.summary.textContent = `${r.plan.session.name} · ${r.setsDone} ${r.setsDone === 1 ? "set" : "sets"}`;
  wakeLock?.release();
  wakeLock = null;
  // Next time: the next session in the rotation, the next week after the last session.
  const i = Number(el.session.value);
  const next = (i + 1) % sessions.length;
  const n = microsOf(sessions[next].meso) ?? 1;
  const micro = (Number(el.micro.value) || 1) + (next <= i ? 1 : 0);
  save({ session: key(sessions[next]), micro: micro > n ? 1 : micro });
  el.download.focus();
}

// ---------------------------------------------------------------- CSV

function toCsv() {
  const pad = (n) => String(n).padStart(2, "0");
  const time = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const q = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = [["#", "phase", "what", "start", "seconds", "duration", "planned rest"]];
  runner.segments.forEach((s, i) => rows.push([i + 1, s.phase, q(s.label), time(s.start), (s.ms / 1000).toFixed(1), clock(s.ms), s.planned ?? ""]));
  const total = runner.endedAt - runner.t0;
  rows.push(["", "Total", q(`${program.name} · ${runner.plan.session.name}`), "", (total / 1000).toFixed(1), clock(total), ""]);
  return rows.map((r) => r.join(",")).join("\n") + "\n";
}

el.download.addEventListener("click", () => {
  const d = new Date(runner.t0);
  const pad = (n) => String(n).padStart(2, "0");
  const slug = runner.plan.session.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const name = `workout-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${slug}.csv`;
  const url = URL.createObjectURL(new Blob([toCsv()], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  downloaded = true;
});

el.again.addEventListener("click", () => {
  if (!downloaded && !confirm("Leave without downloading these times?")) return;
  runner = null;
  el.finished.hidden = true;
  el.setup.hidden = false;
  const saved = load();
  const i = sessions.findIndex((s) => key(s) === saved.session);
  el.session.value = String(Math.max(0, i));
  fillMicros(saved.micro);
  preview();
});

document.addEventListener("visibilitychange", () => {
  if (runner && runner.phase !== "done" && document.visibilityState === "visible") keepAwake();
});

// ---------------------------------------------------------------- mode

/** A session is running or its times aren't saved. */
export const programBusy = () => Boolean(runner) && (runner.phase !== "done" || !downloaded);

export function showProgramMode(on) {
  el.root.hidden = !on;
  if (on && !program) {
    const saved = load();
    if (saved.text) useProgram(saved.text, saved.fileName);
  }
}
