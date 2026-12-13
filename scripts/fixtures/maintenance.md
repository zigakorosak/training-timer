---
program: Maintenance
unit: kg
bw: 80
rest: 120s
rotation: [Strength, Aerobic, Hypertrophy, Intervals]
tm: 90%
progression: double
round: 2.5
jump: 2.5
deload: sets -50%
maxes:
  - Back squat @140 squat bs
  - Bench press @100 bench
  - Deadlift @180 dl
  - Power clean @90 tm100% pc
jumps:
  - Lateral raise j1
progressions:
  - slow double j1
---

// A maintenance program: every training quality at its minimum effective dose, to keep what
// you have in about 4 hours a week. Doses follow common evidence-based guidelines:
//   hypertrophy ~1/3 of build volume at the same effort, strength 1x/wk heavy, 1-3 sets
//   power and speed 1x/wk short exposure, VO2max 1 interval session/wk, flexibility 2-3x/wk
//   plus Zone 2, agility, anaerobic capacity, muscular endurance, mobility, balance and tendon work.
// Week: Mon Strength, Tue Aerobic, Thu Hypertrophy, Sat Intervals.
// Hard intervals sit >=24 h away from heavy legs (Thu -> Sat -> Mon).
// Session order: mobility -> speed/agility -> power -> strength -> hypertrophy -> conditioning -> stretching.
// Every day, rest days too: 5-10 min CARs. Recovery: 7-9 h sleep, 1.6-2.2 g/kg protein a day.

## Maintain x/x/x/x/x/d
// Five normal weeks, then a deload week (half the sets, same weights), then it starts again.
// Mobility, stretching and the Aerobic day are marked nodeload and stay at full dose.

### Strength r3min
// The heavy day. Speed, agility and power come first, while fresh.
A. CARs 1x5min r0 nodeload // controlled articular rotations: neck, shoulders, spine, hips, ankles

B. Acceleration sprint 4x20m r2min // 95-100%; stop when times drop more than 3-5%

C. Pro agility drill 6x5s r60s // planned drills; make them reactive when they get easy

D. Box jump @bw 3x3 #none // max intent every rep, never near failure; stop when height drops

E. Power clean + push jerk @65%pc 5x1+1 e90s #none // one set every 90 s

F. Back squat @80%/+2.5%*2/85%*2/70% 2x3 #quads #glutes // top sets climb, then the deload week drops to 70%

G. Bench press @80%/+2.5%*2/85%*2/70% 2x3 #chest #triceps

H. Deadlift @85% 1x3rpe8 #hamstrings #glutes #back // stop at RPE 8 even if 3 reps aren't done

I. Pull-up (Assisted pull-up @bw-20) @bw+10 2x5rpe8 #back #biceps

J. Hanging leg raise @bw 5x8 e1min #abs // alternating EMOM: odd minutes leg raises,
J. Farmer carry @32 x30m #forearms #traps // even minutes carries

K. Couch stretch 2x45s r0 nodeload // static stretching after training, never before power or speed
K. Doorway pec stretch 2x45s r0 nodeload

### Aerobic r60s nodeload
// The easy day: Zone 2, balance, tendon isometrics and stretching. Keep it conversational.
// nodeload: already easy, so it stays the same in the deload week.
A. CARs 1x5min r0

B. Easy bike 1x45min // Zone 2: 60-70% HRmax; cycling interferes least with leg strength

C. Single leg balance 3x30s r30s // eyes closed -> unstable surface -> perturbation -> loaded
C. Copenhagen plank 3x20s r30s #adductors

D. Spanish squat hold @rpe7 4x45s r90s #quads // tendon isometrics at about 70% effort

E. Calf raise hold @rpe7 4x45s r90s #calves

F. Hamstring stretch 2x45s r0
F. Hip flexor stretch 2x45s r0
F. Thoracic extension stretch 2x45s r0

### Hypertrophy r90s
// About a third of build volume at the same effort (0-2 RIR): with the Strength day,
// roughly 3-5 hard sets per muscle a week.
A. CARs 1x5min r0 nodeload

B. Hack squat (Leg press | Bulgarian split squat 2x10) @ 2x8-12 #quads #glutes // rep stages: 2x8 -> 2x12, then +1 jump

C. Romanian deadlift @ 2x10 t30X1 #hamstrings // 3 s down, explode up

D. Incline db press @ 2x10 #chest
D. Chest supported row @ x10 #back

E. Lateral raise @ 1xmyo15 pslow #side-delts // rest-pause set; +1 kg jumps

F. Db curl @ 1xmyo12 #biceps
F. Rope pushdown @ 1xmyo12 #triceps

G. Standing calf raise @ 3x12 t3030 #calves // heavy slow resistance for the Achilles: 3 s up, 3 s down

H. Push-up @bw65% ?x15 cap8min #none // muscular endurance: as many rounds as possible in 8 min
H. Inverted row @bw x15 #none
H. Goblet squat @16 x20 #none

I. Pigeon stretch 2x45s r0 nodeload
I. Lat stretch 2x45s r0 nodeload

### Intervals r3min
// VO2max once a week, plus a short anaerobic dose. Count it as a hard leg session.
A. CARs 1x5min r0 nodeload

B. Easy bike 1x10min r0 // warm-up

C. Rower intervals 4x4min r3min // 90-95% HRmax, easy rowing between; or 30/30 s for 10-20 min

D. Bike sprint 6x6s r25s // repeat sprints, all-out

E. Walk 1x10min // cool-down

F. Calf stretch 2x45s r0 nodeload
F. Hamstring stretch 2x45s r0 nodeload
