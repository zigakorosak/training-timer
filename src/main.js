import "./style.css";
import { programBusy, showProgramMode } from "./program/ui.js";

// Each tap of the main button closes the running segment and starts the
// next one, alternating exercise → rest → exercise … "Done" closes the last
// segment; then the times can be downloaded as CSV or a new workout started.

const $ = (id) => document.getElementById(id);
const phaseEl = $("phase");
const clockEl = $("clock");
const totalEl = $("total");
const totalTimeEl = $("total-time");
const mainBtn = $("main");
const doneBtn = $("done");
const downloadBtn = $("download");
const newBtn = $("new");
const lapsEl = $("laps");
const splitsEl = $("splits");
const countEl = $("count");
const splitsToggle = $("splits-toggle");
const viewLabel = $("view-label");

// Split times start collapsed; each tap on the heading goes
// closed → the 4 most recent (2 exercise, 2 rest) → all → closed.
const VIEWS = ["closed", "recent", "all"];
const VIEW_LABELS = { closed: "", recent: "last 4", all: "all" };

function setView(view) {
  splitsEl.dataset.view = view;
  splitsToggle.setAttribute("aria-expanded", String(view !== "closed"));
  viewLabel.textContent = VIEW_LABELS[view];
}

const PHASES = ["Exercise", "Rest"];

let segments = []; // { phase, start: Date, ms }
// Times are Date.now(), not performance.now(): the latter doesn't advance
// while the phone sleeps (screen locked mid-set), the wall clock does.
let current = null; // { phase, start: Date, t0: ms timestamp }
let wakeLock = null;
let workoutT0 = 0; // segments run back to back, so total = now − this
let downloaded = false;

function fmt(ms) {
  const tenths = Math.floor(ms / 100);
  const m = Math.floor(tenths / 600);
  const s = Math.floor(tenths / 10) % 60;
  return `${m}:${String(s).padStart(2, "0")}.${tenths % 10}`;
}

function startSegment(phase) {
  current = { phase, start: new Date(), t0: Date.now() };
  phaseEl.textContent = phase;
  document.body.dataset.phase = phase.toLowerCase();
  mainBtn.textContent = phase === "Exercise" ? "Rest" : "Exercise";
}

function closeSegment() {
  const ms = Date.now() - current.t0;
  segments.push({ phase: current.phase, start: current.start, ms });
  const li = document.createElement("li");
  li.className = current.phase.toLowerCase();
  li.innerHTML = `<span>${current.phase}</span><span>${fmt(ms)}</span>`;
  lapsEl.prepend(li);
  countEl.textContent = `(${segments.length})`;
  splitsEl.hidden = false;
  current = null;
}

function tick() {
  if (!current) return;
  const now = Date.now();
  clockEl.textContent = fmt(now - current.t0);
  totalTimeEl.textContent = fmt(now - workoutT0);
  requestAnimationFrame(tick);
}

async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request("screen");
  } catch {
    // Not supported or denied — the timer still works, the screen may sleep.
  }
}

// Truncated to tenths, like fmt(), so both columns always agree.
const secs = (ms) => (Math.floor(ms / 100) / 10).toFixed(1);

function toCsv() {
  const pad = (n) => String(n).padStart(2, "0");
  const time = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const rows = [["#", "phase", "start", "seconds", "duration"]];
  segments.forEach((s, i) =>
    rows.push([i + 1, s.phase, time(s.start), secs(s.ms), fmt(s.ms)])
  );
  const total = segments.reduce((sum, s) => sum + s.ms, 0);
  rows.push(["", "Total", "", secs(total), fmt(total)]);
  return rows.map((r) => r.join(",")).join("\n") + "\n";
}

function download() {
  const d = segments[0].start;
  const pad = (n) => String(n).padStart(2, "0");
  const name = `workout-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.csv`;
  const url = URL.createObjectURL(new Blob([toCsv()], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  downloaded = true;
}

function reset() {
  segments = [];
  downloaded = false;
  lapsEl.replaceChildren();
  splitsEl.hidden = true;
  setView("closed");
  phaseEl.textContent = "Ready";
  clockEl.textContent = fmt(0);
  mainBtn.textContent = "Start workout";
  delete document.body.dataset.phase;
  mainBtn.hidden = false;
  doneBtn.hidden = true;
  downloadBtn.hidden = true;
  newBtn.hidden = true;
}

mainBtn.addEventListener("click", () => {
  if (!current) {
    startSegment(PHASES[0]);
    workoutT0 = current.t0;
    totalEl.hidden = false;
    doneBtn.hidden = false;
    keepAwake();
    tick();
    return;
  }
  const next = current.phase === "Exercise" ? "Rest" : "Exercise";
  closeSegment();
  startSegment(next); // the running tick() loop picks up the new segment
});

doneBtn.addEventListener("click", () => {
  if (!current) return;
  const hadFocus = document.activeElement === doneBtn; // lost once it's hidden
  closeSegment();
  phaseEl.textContent = "Done";
  totalEl.hidden = true; // the big clock shows the total now
  delete document.body.dataset.phase;
  clockEl.textContent = fmt(segments.reduce((sum, s) => sum + s.ms, 0));
  mainBtn.hidden = true;
  doneBtn.hidden = true;
  downloadBtn.hidden = false;
  newBtn.hidden = false;
  if (hadFocus) downloadBtn.focus();
  wakeLock?.release();
  wakeLock = null;
});

downloadBtn.addEventListener("click", download);

splitsToggle.addEventListener("click", () => {
  const i = VIEWS.indexOf(splitsEl.dataset.view);
  setView(VIEWS[(i + 1) % VIEWS.length]);
});

newBtn.addEventListener("click", () => {
  if (!downloaded && !confirm("Start a new workout without downloading these times?")) return;
  reset();
  mainBtn.focus(); // the focused button was just hidden
});

// The wake lock drops when the tab is hidden; take it again on return.
document.addEventListener("visibilitychange", () => {
  if (current && document.visibilityState === "visible") keepAwake();
});

window.addEventListener("beforeunload", (e) => {
  if (current || (segments.length && !downloaded) || programBusy()) e.preventDefault();
});

// Basic (one button) or Program mode (src/program/ui.js); remembered.
const MODE_KEY = "workout-mode";
const basicBusy = () => Boolean(current) || (segments.length > 0 && !downloaded);

function setMode(mode) {
  $("app").hidden = mode !== "basic";
  showProgramMode(mode === "program");
  $("mode-basic").setAttribute("aria-pressed", String(mode === "basic"));
  $("mode-program").setAttribute("aria-pressed", String(mode === "program"));
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* not remembered */ }
}

for (const mode of ["basic", "program"]) {
  $(`mode-${mode}`).addEventListener("click", () => {
    if ($(`mode-${mode}`).getAttribute("aria-pressed") === "true") return;
    if (mode === "program" ? basicBusy() : programBusy()) {
      alert("Finish this workout (and download its times) before switching.");
      return;
    }
    setMode(mode);
  });
}

let savedMode = "basic";
try { savedMode = localStorage.getItem(MODE_KEY) === "program" ? "program" : "basic"; } catch { /* default */ }
setMode(savedMode);

// Offline support (public/sw.js). Not in dev, where it would serve stale files.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
}
