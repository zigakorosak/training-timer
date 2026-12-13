// Runs a planned session (plan.js) as a sequence of phases: work (a set),
// rest, and myo mini-set rest. No DOM: the UI calls these with Date.now()
// and draws what current() returns, so the logic can be tested with a fake
// clock.
//
// Timed rests and timed sets end on their own (tick); a rest ends at its
// planned moment, not when the tick noticed, so an every-minute block stays
// on the minute. Each finished phase is logged in `segments`.

export class Runner {
  constructor(plan) {
    this.plan = plan;
    this.segments = []; // { phase: "Exercise" | "Rest", label, start, ms, planned }
    this.phase = "ready";
  }

  get blocks() { return this.plan.blocks; }

  /** Position (block, round, line) after the given one, or null at the end. */
  nextPos({ b, k, j }, { skipBlock = false } = {}) {
    const block = this.blocks[b];
    if (!skipBlock) {
      for (let jj = j + 1; jj < block.lines.length; jj++) if (this.hasSet(b, k, jj)) return { b, k, j: jj };
      for (let kk = k + 1; block.rounds == null || kk < block.rounds; kk++) {
        for (let jj = 0; jj < block.lines.length; jj++) if (this.hasSet(b, kk, jj)) return { b, k: kk, j: jj };
        if (block.rounds == null) break; // open rounds: every line has a set each round
      }
    }
    for (let bb = b + 1; bb < this.blocks.length; bb++) {
      for (let jj = 0; jj < this.blocks[bb].lines.length; jj++) if (this.hasSet(bb, 0, jj)) return { b: bb, k: 0, j: jj };
    }
    return null;
  }

  hasSet(b, k, j) {
    const line = this.blocks[b].lines[j];
    return line.open || k < line.sets.length;
  }

  line(pos = this.pos) { return this.blocks[pos.b].lines[pos.j]; }
  target(pos = this.pos) {
    const line = this.line(pos);
    return line.sets[line.open ? 0 : pos.k] ?? null;
  }

  start(now) {
    const first = this.nextPos({ b: -1, k: 0, j: 0 }, { skipBlock: true });
    if (!first) { this.phase = "done"; return; }
    this.t0 = now;
    this.startWork(first, now);
  }

  startWork(pos, now) {
    const prev = this.pos;
    this.pos = pos;
    if (!prev || prev.b !== pos.b) { this.blockStart = now; this.capDone = false; }
    if (!prev || prev.b !== pos.b || prev.k !== pos.k) this.roundStart = now;
    this.phase = "work";
    this.myoPart = 0; // 0: activation set, then mini-sets
    this.phaseStart = now;
    const t = this.target();
    // A timed set counts down and ends on its own.
    this.phaseEnd = t?.kind === "timed" ? now + t.seconds * 1000 : null;
  }

  /** When the block's time cap ends it, or null (no cap, or already handled). */
  get capAt() {
    const cap = this.blocks[this.pos.b].cap;
    return cap == null || this.capDone ? null : this.blockStart + cap * 1000;
  }

  // Closes the running phase into the log.
  log(phase, label, now, planned = null) {
    this.segments.push({ phase, label, start: this.phaseStart, ms: now - this.phaseStart, planned });
  }

  workLabel(pos = this.pos) {
    const line = this.line(pos);
    const block = this.blocks[pos.b];
    const set = line.open ? `round ${pos.k + 1}` : `set ${pos.k + 1}/${line.sets.length}`;
    const mini = this.phase === "work" && this.myoPart > 0 ? ` mini ${this.myoPart}` : "";
    return `${block.lines.length > 1 ? `${line.group}${pos.j + 1} ` : ""}${line.name} ${set}${mini}`;
  }

  /** The set is done ("Done"). On a rest-pause set this ends a part: rest, then a mini-set. */
  done(now) {
    if (this.phase !== "work") return;
    const line = this.line();
    if (this.target()?.kind === "myo") {
      this.log("Exercise", this.workLabel(), now);
      this.phase = "mini";
      this.phaseStart = now;
      this.phaseEnd = now + line.miniRest * 1000;
      this.restPlanned = line.miniRest;
      return;
    }
    this.log("Exercise", this.workLabel(), now);
    this.afterSet(now);
  }

  /** Ends a rest-pause set ("Set done"), from a mini-set or its rest. */
  finishMyo(now) {
    if (this.phase === "work") this.log("Exercise", this.workLabel(), now);
    else if (this.phase === "mini") this.log("Rest", `${this.line().name} mini-set rest`, now, this.restPlanned);
    else return;
    this.afterSet(now);
  }

  // Rest after a finished set, then the next one.
  afterSet(now, { skipBlock = false } = {}) {
    const pos = this.pos;
    const block = this.blocks[pos.b];
    const line = this.line();
    const capped = skipBlock || (this.capAt != null && now >= this.capAt);
    if (capped) this.capDone = true;
    const next = this.nextPos(pos, { skipBlock: capped });
    if (!next) { this.phase = "done"; this.phaseEnd = null; this.endedAt = now; return; }
    const sameRound = next.b === pos.b && next.k === pos.k;
    let rest;
    if (capped) rest = line.rest;
    else if (block.every != null) {
      // On the clock: the slot started with this set (with `all`, with the round).
      if (block.everyAll) rest = sameRound ? 0 : (this.roundStart + block.every * 1000 - now) / 1000;
      else rest = (this.phaseStartOfSet + block.every * 1000 - now) / 1000;
    } else if (sameRound) rest = line.innerRest;
    // Between rounds of a capped group (as many rounds as possible in N min)
    // only a rest written on the line counts; the default comes after the cap.
    else if (next.b === pos.b && block.cap != null) rest = line.innerRest;
    else rest = line.rest;
    this.nextWork = next;
    this.capEnded = capped && !skipBlock;
    if (rest <= 0) { this.startWork(next, now); return; }
    this.phase = "rest";
    this.phaseStart = now;
    this.phaseEnd = now + rest * 1000;
    this.restPlanned = Math.round(rest);
    this.restKind = block.every != null && !capped ? "clock" : sameRound ? "inner" : "rest";
  }

  /**
   * Ends the group now ("End group", or its cap ran out) and moves to the
   * next one: a set in progress is logged, then the line's rest. During a
   * rest, the rest runs on (from the cap: the line's full rest) and the next
   * group follows it.
   */
  endGroup(now, { cap = false } = {}) {
    this.capDone = true;
    if (this.phase === "work") {
      this.log("Exercise", this.workLabel(), now);
      this.afterSet(now, { skipBlock: true });
      this.capEnded = cap;
    } else if (this.phase === "rest" || this.phase === "mini") {
      if (this.phase === "rest" && this.nextWork.b !== this.pos.b) return; // already on the way out
      const next = this.nextPos(this.pos, { skipBlock: true });
      if (!next) { this.finish(now); return; }
      if (this.phase === "mini") {
        this.log("Rest", `${this.line().name} mini-set rest`, now, this.restPlanned);
        this.phaseStart = now;
      }
      this.phase = "rest";
      this.nextWork = next;
      this.restKind = "rest";
      this.capEnded = cap;
      if (cap) {
        this.phaseEnd = now + this.line().rest * 1000;
        this.restPlanned = Math.round((this.phaseEnd - this.phaseStart) / 1000);
      }
    }
  }

  /** Rest over early ("Skip"). */
  skip(now) {
    if (this.phase === "rest") this.endRest(now);
    else if (this.phase === "mini") this.endMini(now);
  }

  endRest(at) {
    this.log("Rest", "Rest", at, this.restPlanned);
    this.startWork(this.nextWork, at);
  }

  endMini(at) {
    this.log("Rest", `${this.line().name} mini-set rest`, at, this.restPlanned);
    this.phase = "work";
    this.myoPart++;
    this.phaseStart = at;
    this.phaseEnd = null;
  }

  /** Timed phases and caps that are over end at their planned moment. */
  tick(now) {
    // Several can be over (the phone slept): replay them in order.
    for (let guard = 0; guard < 1000 && this.phase !== "done" && this.phase !== "ready"; guard++) {
      const cap = this.capAt;
      const end = this.phaseEnd;
      if (cap != null && cap <= now && (end == null || cap <= end)) { this.endGroup(cap, { cap: true }); continue; }
      if (end == null || now < end) break;
      if (this.phase === "rest") this.endRest(end);
      else if (this.phase === "mini") this.endMini(end);
      else { this.log("Exercise", this.workLabel(), end); this.afterSet(end); }
    }
  }

  finish(now) {
    if (this.phase === "work") this.log("Exercise", this.workLabel(), now);
    else if (this.phase === "rest" || this.phase === "mini") this.log("Rest", "Rest", now, this.restPlanned);
    this.phase = "done";
    this.phaseEnd = null;
    this.endedAt = now;
  }

  // The slot of an every-N block starts when its set started.
  get phaseStartOfSet() {
    for (let i = this.segments.length - 1; i >= 0; i--) {
      if (this.segments[i].phase === "Exercise" && !/ mini \d+$/.test(this.segments[i].label)) return this.segments[i].start;
    }
    return this.phaseStart;
  }

  /** Total sets in the session (open groups count one round). */
  get totalSets() {
    return this.blocks.reduce((n, b) => n + b.lines.reduce((m, l) => m + l.sets.length, 0), 0);
  }

  get setsDone() {
    return this.segments.filter((s) => s.phase === "Exercise" && !/ mini \d+$/.test(s.label)).length;
  }
}
