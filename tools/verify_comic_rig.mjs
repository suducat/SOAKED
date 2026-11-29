import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as T from "three";
import { createServer } from "vite";

const project = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => JSON.parse(readFileSync(project + path, "utf8"));
const grips = read("assets/weapons/grips.json");
const strides = read("assets/characters/strides.json");
const server = await createServer({
  root: project,
  appType: "custom",
  server: { middlewareMode: true, ws: false },
});
const originalLoad = T.TextureLoader.prototype.load;
const cartesian = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
const rows = [1, 0, 1, 2];
const torsos = [1, 0, 1, 2];
const dt = 1 / 60;
try {
  const [
    { Match, neutral },
    { createComic, warmComic },
    { CREW_IDS, WEAPONS, RULES },
    { ComicWake },
  ] = await Promise.all(
    ["game", "comic-actor", "config", "comic-wake"].map((file) =>
      server.ssrLoadModule(`/src/${file}.ts`),
    ),
  );
  T.TextureLoader.prototype.load = (url, onLoad) => {
    assert.ok(
      url.startsWith("/assets/") && existsSync(project + url.slice(1)),
      url,
    );
    const texture = new T.Texture();
    texture.name = url;
    onLoad?.(texture);
    return texture;
  };
  await Promise.all(
    CREW_IDS.map(
      (id) => new Promise((resolve, reject) => warmComic(id, resolve, reject)),
    ),
  );

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera();
  camera.position.set(0, 23, 15);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);

  const wakeRoot = new T.Group();
  const wake = new ComicWake(wakeRoot, 0x61c5ff);
  const wakeMesh = wakeRoot.getObjectByName("Burst water trail");
  for (let tick = 0; tick < 24; tick++) {
    wakeRoot.position.set(
      Math.min(tick, 14) * 0.17,
      0,
      Math.max(0, tick - 14) * 0.17,
    );
    wake.update(dt, wakeRoot.position, camera, 10, true, false);
  }
  const path = wakeMesh.geometry.getAttribute("position");
  assert.ok(wakeMesh.visible && wakeMesh.geometry.drawRange.count >= 60);
  const midpoint = (index, axis) =>
    (path.getComponent(index * 2, axis) +
      path.getComponent(index * 2 + 1, axis)) /
    2;
  assert.ok(Math.abs(midpoint(4, 0)) < 0.2 && midpoint(4, 2) < -0.3);
  assert.ok(midpoint(14, 0) < -0.3);
  for (let tick = 0; tick < 32; tick++)
    wake.update(dt, wakeRoot.position, camera, 0, false, false);
  assert.equal(wakeMesh.visible, false);
  wake.dispose();

  let cursorChecks = 0;
  let specialChecks = 0;
  let checks = 0,
    maxHandDepth = 0,
    maxSupportGap = 0;
  for (const id of CREW_IDS) {
    const model = new T.Group();
    scene.add(model);
    const rig = createComic(id, model, { pack: new T.Group() });
    const actor = new Match(true, undefined, false, id).player;
    const body = model.getObjectByName("Crew cel");
    const uniforms = body.material.uniforms;
    for (const [phase, remaining] of [0.96, 0.54, 0.08].entries()) {
      actor.slide = remaining * RULES.slideTime;
      rig.pose(
        actor,
        dt,
        phase * dt,
        phase * dt,
        0,
        0,
        false,
        camera,
        false,
        false,
      );
      const { x, y } = uniforms.cell.value;
      assert.equal(x + (4 - y) * 8, 30 + phase, id);
      specialChecks++;
    }
    if (id === "finn") {
      actor.slide = 0;
      actor.skill.waterBurstUntil = 6;
      const variants = new Set();
      for (let i = 0; i < 33; i++) {
        model.position.z = -i * 0.13;
        rig.pose(actor, dt, i * dt, i * dt, 0, 0, false, camera, false, false);
        if (i > 8) {
          const { x, y } = uniforms.cell.value;
          const frame = x + (6 - y) * 4;
          assert.ok(frame >= 24 && frame <= 26);
          variants.add(frame);
        }
      }
      assert.equal(variants.size, 3);
      specialChecks += variants.size;
    }
    rig.dispose();
    model.removeFromParent();
    for (const weapon of Object.keys(WEAPONS)) {
      const actor = new Match(true, Math.random, false, id).player;
      actor.weapon = weapon;
      for (const [move, [dx, dz]] of cartesian.entries()) {
        for (const [aim, [ax, az]] of cartesian.entries()) {
          const model = new T.Group();
          scene.add(model);
          const rig = createComic(id, model, {
            gun: new T.Group(),
            pack: new T.Group(),
            goggles: new T.Group(),
            coat: new T.Group(),
          });
          assert.ok(rig);
          const body = model.getObjectByName("Crew cel");
          const upper = model.getObjectByName("Crew upper pose");
          const gun = model.getObjectByName("Held water toy");
          const nozzle = new T.Vector3(),
            grip = new T.Vector3(),
            support = new T.Vector3();
          const frames = new Set();
          actor.angle = Math.atan2(az, ax);
          const { steps } = strides[id];
          const torso = torsos[aim];
          const { main, support: farHand } = strides[id].aim[torso];
          const profile = aim === 2 ? -1 : 1;
          for (let f = 1; f <= 150; f++) {
            model.position.set(dx * f * dt * 6, 0, dz * f * dt * 6);
            actor.fill = f >= 104 && f <= 128;
            if (f % 10 === 1 && !actor.fill) rig.signal("shot");
            rig.pose(
              actor,
              dt,
              f * dt,
              f * dt,
              0,
              0,
              false,
              camera,
              false,
              false,
            );
            if (f < 10) continue;
            assert.ok(body.material.uniforms.joined.value && gun.visible);
            assert.equal(body.material.uniforms.legMirror.value, +(move === 2));
            const tile = body.material.uniforms.legCell.value;
            const cell = tile.x + (4 - tile.y) * 8;
            assert.equal(Math.floor(cell / steps), rows[move]);
            frames.add(cell);
            if (f >= 104) continue;
            assert.equal(body.material.uniforms.cell.value.x, torso);
            assert.equal(body.material.uniforms.mirror.value, +(aim === 2));
            upper.localToWorld(
              grip.set(profile * (main[0] / 256 - 0.5), 0.5 - main[1] / 256, 0),
            );
            upper.localToWorld(
              support.set(
                profile * (farHand[0] / 256 - 0.5),
                0.5 - farHand[1] / 256,
                0,
              ),
            );
            const painted = ([x, y]) =>
              gun.localToWorld(new T.Vector3(x - 0.5, 0.5 - y, 0));
            const gap = grip.distanceTo(painted(grips[weapon].main));
            maxHandDepth = Math.max(maxHandDepth, gap);
            const supportGap = support.distanceTo(
              painted(grips[weapon].support),
            );
            maxSupportGap = Math.max(maxSupportGap, supportGap);
            assert.ok(gap <= 0.05, `${id} ${weapon} ${move}/${aim}: ${gap}`);
            assert.ok(
              supportGap <= 0.05,
              `${id} ${weapon} ${move}/${aim}: ${supportGap}`,
            );
            assert.ok(
              rig.nozzle(nozzle).distanceTo(painted(grips[weapon].muzzle)) <
                0.022,
            );
          }
          actor.fill = false;
          const goal = new T.Vector3(
            model.position.x + ax * 9 - az * 2,
            1.06,
            model.position.z + az * 9 + ax * 2,
          );
          rig.signal("shot");
          for (let step = 0; step < 24; step++)
            rig.pose(
              actor,
              dt,
              3 + step * dt,
              3 + step * dt,
              0,
              0,
              false,
              camera,
              false,
              false,
              goal,
            );
          assert.ok(gun.visible && rig.nozzle(nozzle));
          const muzzle = grips[weapon].muzzle;
          const vector = (x) =>
            gun
              .localToWorld(new T.Vector3(x - 0.5, 0.5 - muzzle[1], 0))
              .project(camera);
          const end = vector(muzzle[0]);
          const axis = end.clone().sub(vector(muzzle[0] - 0.12));
          const aimRay = goal.clone().project(camera).sub(end);
          assert.ok(
            axis.x * aimRay.x + axis.y * aimRay.y > 0,
            `${id}/${weapon} outlet faces away`,
          );
          assert.ok(
            Math.abs(axis.x * aimRay.y - axis.y * aimRay.x) < 1e-5,
            `${id}/${weapon} outlet off cursor`,
          );
          cursorChecks++;
          for (let f = 151; f <= 174; f++)
            rig.pose(
              actor,
              dt,
              f * dt,
              f * dt,
              0,
              0,
              false,
              camera,
              false,
              false,
            );
          assert.equal(body.material.uniforms.joined.value, 1);
          assert.equal(body.material.uniforms.legCell.value.y, 1);
          assert.ok(body.material.uniforms.legCell.value.x >= 3);
          assert.equal(frames.size, steps, `${id} ${weapon} ${move}/${aim}`);
          checks++;
          rig.dispose();
          model.removeFromParent();
        }
      }
    }
  }
  let seed = 72;
  const random = () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 2 ** 32;
  const match = new Match(false, random, true, "finn");
  let shops = 0,
    splats = 0;
  for (let tick = 0; tick < 13000 && match.winner === null; tick++) {
    if (match.shop.phase !== "play") {
      shops++;
      match.shop.ready();
      match.shop.advance(10);
    }
    const player = match.player;
    const aim =
      match.actors.find((a) => a.team !== player.team && !a.out) ?? player;
    match.step(dt, {
      ...neutral,
      x: Math.cos(tick * 0.015),
      z: Math.sin(tick * 0.015),
      aim,
      fire: true,
      press: tick % 13 === 0,
      autoFill: true,
    });
    splats += match.events.filter(
      (event) => event.kind === "shot-burst",
    ).length;
  }
  assert.notEqual(match.winner, null);
  assert.ok(splats > 0 && match.round === 3);
  console.log({
    checks,
    cursorChecks,
    specialChecks,
    maxHandDepth,
    maxSupportGap,
    match: { round: match.round, shops, splats, winner: match.winner },
  });
} finally {
  T.TextureLoader.prototype.load = originalLoad;
  await server.close();
}
