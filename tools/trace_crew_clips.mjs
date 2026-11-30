// Enumerate the same selector used by the game for each meaningful state and gear.
import { readFileSync } from "node:fs";
import { CREW_IDS } from "../src/config.ts";
import { selectBodyClip } from "../src/whole-body-motion.ts";

const directions = ["front", "right", "back", "left"];
const gear = ["manual", "electric", "charge", "bucket", "hose"];
const scenarios = [
  ["idle", "none"], ["start", "none"], ["stop", "none"], ["turn", "none"],
  ["run", "none"], ["burst_run", "none"], ["idle", "shoot"], ["run", "shoot"], ["burst_run", "shoot"],
  ["slide", "none"], ["slide", "shoot"], ["slide_exit", "none"], ["slide_exit", "shoot"], ["idle", "refill"], ["run", "refill"],
  ["idle", "reload"], ["run", "reload"], ["idle", "skill"], ["run", "skill"],
  ["idle", "celebrate"], ["idle", "passive"], ["idle", "hit"], ["surrender", "none"],
  ["idle", "return"], ["idle", "entrance"], ["idle", "victory"],
];
const identityActions = new Set(["return", "entrance", "dark", "skill", "victory"]);
const report = {};
for (const id of CREW_IDS) {
  const atlas = JSON.parse(readFileSync(new URL(`../assets/characters/review/${id}-clips.json`, import.meta.url)));
  const rows = [];
  for (const weapon of gear) {
    const actions = [...scenarios];
    if (id === "finn") actions.push(["idle", "dark"], ["run", "dark"], ["slide", "dark"]);
    if (weapon === "bucket") actions.push(["idle", "pour"], ["run", "pour"], ["slide", "pour"]);
    for (const [state, action] of actions) {
      const set = state === "surrender" || identityActions.has(action) ? "crew" : weapon;
      const clips = atlas.equipment[set] ?? atlas.clips;
      const armed = action === "shoot" || action === "pour";
      for (const travel of directions) for (const aim of directions) {
        const result = selectBodyClip(clips, state, travel, aim, armed, action);
        rows.push({weapon, state, action, travel, aim, set, result});
      }
    }
  }
  report[id] = rows;
}
process.stdout.write(JSON.stringify(report));
