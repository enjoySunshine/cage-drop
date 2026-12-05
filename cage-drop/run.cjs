#!/usr/bin/env node
/*
 * 吊笼（cage-drop）一键验收脚本（零构建，直接用仓库自带的 dist/planck.js）。
 *
 * 运行：node cage-drop/run.cjs
 *
 * 它会：
 *   1. 跑 1/60 秒一拍的那组（三只吊笼同时出发），逐拍比对题目给出的全部
 *      横竖坐标与速度（机器精度，误差 <= 1e-12）；
 *   2. 跑 1/30 秒一拍的那组，比对改拍长之后的拍点；
 *   3. 在第 30 拍结束时把三只吊笼用 planck.Serializer 写成工单
 *      cage-drop/work-order.json（仓库根目录另放一份）；
 *   4. 用仓库原来的存档格式检查（Ajv + src/serializer/schema.json）校验工单；
 *   5. 从落盘工单重新打开，确认没有备注、质量仍是 0.36，再走到第 60 拍并比对；
 *   6. 写出 cage-drop/results.json，全部通过时退出码 0，否则 1。
 */

"use strict";

const fs = require("fs");
const path = require("path");

const planck = require(path.join(__dirname, "..", "dist", "planck.js"));
const { World, Vec2, BoxShape, Serializer } = planck;

const ROOT = path.join(__dirname, "..");
const WORK_ORDER_PATH = path.join(__dirname, "work-order.json");
const ROOT_WORK_ORDER_PATH = path.join(ROOT, "work-order.json");
const RESULTS_PATH = path.join(__dirname, "results.json");
const SCHEMA_PATH = path.join(ROOT, "src", "serializer", "schema.json");

const TOL = 1e-12;

const CAGES = {
  clamped: { x: 0, y: 8, vx: 0, vy: 0, limit: 3 },
  free: { x: 5, y: 8, vx: 0, vy: 0 },
  diagonal: { x: 10, y: 8, vx: 4, vy: 0, limit: 3 },
};

const ORACLES_60 = [
  { beat: 1, body: "clamped", x: 0, y: 7.997222222222222, vy: -0.1666666666666667 },
  { beat: 1, body: "free", y: 7.997222222222222, vy: -0.1666666666666667 },
  {
    beat: 1,
    body: "diagonal",
    x: 10.06666666666667,
    y: 7.997222222222222,
    vx: 2.997399219277056,
    vy: -0.124891634136544,
  },
  { beat: 18, body: "clamped", y: 7.524999999999998, vy: -2.999999999999999 },
  { beat: 19, body: "clamped", y: 7.47222222222222, vy: -3.0 },
  { beat: 19, body: "free", y: 7.47222222222222, vy: -3.166666666666666 },
  { beat: 30, body: "clamped", y: 6.891666666666661, vy: -3.0 },
  { beat: 30, body: "free", y: 6.708333333333331, vy: -5.0 },
  {
    beat: 30,
    body: "diagonal",
    x: 11.12404976001241,
    y: 7.048528127346493,
    vx: 1.136091345888397,
    vy: -2.776561984504846,
  },
  { beat: 60, body: "clamped", y: 5.30833333333332, vy: -3.0 },
  { beat: 60, body: "free", y: 2.916666666666664, vy: -9.999999999999998 },
  {
    beat: 60,
    body: "diagonal",
    x: 11.41883783882643,
    y: 5.500681568165948,
    vx: 0.2324774946525962,
    vy: -2.990978805421404,
  },
];

const ORACLES_30 = [
  { beat: 1, body: "clamped", y: 7.988888888888889, vy: -0.3333333333333333 },
  {
    beat: 1,
    body: "diagonal",
    x: 10.13333333333333,
    y: 7.988888888888889,
    vx: 2.989637274734639,
    vy: -0.2491364395612199,
  },
  { beat: 20, body: "clamped", y: 6.277777777777784, vy: -3.0 },
  { beat: 20, body: "free", y: 5.666666666666667, vy: -6.666666666666664 },
  {
    beat: 20,
    body: "diagonal",
    x: 11.33116207796542,
    y: 6.476072604928757,
    vx: 0.7122772644258959,
    vy: -2.914217064424331,
  },
  { beat: 30, body: "clamped", y: 5.166666666666677, vy: -3.0 },
];

let failures = 0;
let checks = 0;

function check(condition, label, detail) {
  checks += 1;
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${label}${detail !== undefined ? ` :: ${detail}` : ""}`);
  }
}

function checkClose(actual, expected, label) {
  const error = Math.abs(actual - expected);
  check(error <= TOL, label, `actual=${actual} expected=${expected} error=${error}`);
}

function buildWorld(dt) {
  const world = new World({ gravity: new Vec2(0, -10), allowSleep: true });
  const bodies = {};
  Object.keys(CAGES).forEach((key) => {
    const def = CAGES[key];
    const body = world.createBody({
      type: "dynamic",
      position: new Vec2(def.x, def.y),
      linearVelocity: new Vec2(def.vx, def.vy),
    });
    if (def.limit !== undefined) {
      body.setSpeedLimit(def.limit);
    }
    body.createFixture(new BoxShape(0.3, 0.3), { density: 1, friction: 0 });
    bodies[key] = body;
  });
  return { world, bodies, dt };
}

function readState(sim, key) {
  const body = sim.bodies[key];
  const p = body.getPosition();
  const v = body.getLinearVelocity();
  return { x: p.x, y: p.y, vx: v.x, vy: v.y, mass: body.getMass() };
}

function runBeats(sim, total) {
  const states = new Map();
  for (let beat = 1; beat <= total; beat += 1) {
    sim.world.step(sim.dt);
    const at = [];
    Object.keys(CAGES).forEach((key) => at.push(readState(sim, key)));
    states.set(beat, at);
  }
  return states;
}

const BODY_ORDER = ["clamped", "free", "diagonal"];

function compare(label, points, states) {
  points.forEach((point) => {
    const state = states.get(point.beat)[BODY_ORDER.indexOf(point.body)];
    ["x", "y", "vx", "vy"].forEach((field) => {
      if (typeof point[field] === "number") {
        checkClose(state[field], point[field], `${label} beat ${point.beat} ${point.body} ${field}`);
      }
    });
  });
}

console.log("1/60 秒一拍：");
const sim60 = buildWorld(1 / 60);
const states60 = runBeats(sim60, 60);
compare("60", ORACLES_60, states60);

// 直接跑到第 60 拍时三只的质量都是 0.36。
BODY_ORDER.forEach((key) => {
  const state = states60.get(60)[BODY_ORDER.indexOf(key)];
  check(Math.abs(state.mass - 0.36) < TOL, `60 beat 60 ${key} mass 0.36`, `mass=${state.mass}`);
});

// 限速的那只停在 3、不限速的继续加快、斜的那只横竖同比例。
const clamped60 = states60.get(60)[0];
checkClose(Math.hypot(clamped60.vx, clamped60.vy), 3, "clamped speed stays at 3");
const free60 = states60.get(60)[1];
checkClose(Math.hypot(free60.vx, free60.vy), 10, "free speed keeps growing");
const diagonal60 = states60.get(60)[2];
checkClose(Math.hypot(diagonal60.vx, diagonal60.vy), 3, "diagonal speed stays at 3");

console.log("1/30 秒一拍：");
const sim30 = buildWorld(1 / 30);
const states30 = runBeats(sim30, 30);
compare("30", ORACLES_30, states30);

// 第 30 拍写工单（单独的仿真，走到第 30 拍就写）。
console.log("第 30 拍写工单 / 校验 / 打开 / 续跑：");
const simWrite = buildWorld(1 / 60);
runBeats(simWrite, 30);
const at30 = Serializer.toJson(simWrite.world);

const ajv = new (require("ajv"))();
const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8"));
const validate = ajv.compile(schema);

const valid = validate(at30);
check(valid, "work order passes the archived schema", JSON.stringify(validate.errors));

fs.writeFileSync(WORK_ORDER_PATH, JSON.stringify(at30, null, 2));
fs.writeFileSync(ROOT_WORK_ORDER_PATH, JSON.stringify(at30, null, 2));

const bodyEntries = at30.filter((entry) => entry && entry.type === "dynamic");
check(bodyEntries.length === 3, "work order carries the three cages");
const clampedEntry = bodyEntries.find((entry) => entry.position.x === 0);
const freeEntry = bodyEntries.find((entry) => entry.position.x === 5);
const diagonalEntry = bodyEntries.find((entry) => entry.position.x > 10);
check(clampedEntry.speedLimit === 3, "clamped cage keeps its limit 3 in the work order");
check(freeEntry.speedLimit === undefined, "free cage carries no limit in the work order");
check(diagonalEntry.speedLimit === 3, "diagonal cage keeps its limit 3 in the work order");
check(
  !("userData" in clampedEntry) && !("userData" in freeEntry) && !("userData" in diagonalEntry),
  "cages carry no notes in the work order",
);

const reopenedWorld = Serializer.fromJson(JSON.parse(fs.readFileSync(WORK_ORDER_PATH, "utf8")));
const reopenedBodies = (() => {
  const list = [];
  for (let body = reopenedWorld.getBodyList(); body; body = body.getNext()) list.push(body);
  return list;
})();
const reopened = { world: reopenedWorld, dt: 1 / 60, bodies: {} };
BODY_ORDER.forEach((key) => {
  const x0 = CAGES[key].x;
  let best = null;
  let bestDistance = Infinity;
  reopenedBodies.forEach((body) => {
    const distance = Math.abs(body.getPosition().x - x0);
    if (distance < bestDistance) {
      best = body;
      bestDistance = distance;
    }
  });
  reopened.bodies[key] = best;
  check(best.getUserData() === null, `reopened ${key} has no notes`);
  check(Math.abs(best.getMass() - 0.36) < TOL, `reopened ${key} keeps mass 0.36`, `mass=${best.getMass()}`);
});

for (let beat = 31; beat <= 60; beat += 1) {
  reopened.world.step(1 / 60);
}
const end = {};
BODY_ORDER.forEach((key) => {
  end[key] = readState(reopened, key);
});
checkClose(end.clamped.y, 5.30833333333332, "reopened clamped y at beat 60");
checkClose(end.clamped.vy, -3.0, "reopened clamped vy at beat 60");
checkClose(end.free.y, 2.916666666666664, "reopened free y at beat 60");
checkClose(end.free.vy, -9.999999999999998, "reopened free vy at beat 60");
checkClose(end.diagonal.x, 11.41883783882643, "reopened diagonal x at beat 60");
checkClose(end.diagonal.vy, -2.990978805421404, "reopened diagonal vy at beat 60");
BODY_ORDER.forEach((key) => {
  check(Math.abs(end[key].mass - 0.36) < TOL, `reopened ${key} mass at beat 60`, `mass=${end[key].mass}`);
  check(reopened.bodies[key].getUserData() === null, `reopened ${key} still has no notes`);
});

function collect(label, points, states) {
  const rows = [];
  points.forEach((point) => {
    const state = states.get(point.beat)[BODY_ORDER.indexOf(point.body)];
    ["x", "y", "vx", "vy"].forEach((field) => {
      if (typeof point[field] === "number") {
        rows.push({
          group: label,
          beat: point.beat,
          body: point.body,
          field,
          expected: point[field],
          actual: state[field],
          error: Math.abs(state[field] - point[field]),
        });
      }
    });
  });
  return rows;
}

fs.writeFileSync(
  RESULTS_PATH,
  JSON.stringify(
    {
      checks,
      failures,
      results: [...collect("60", ORACLES_60, states60), ...collect("30", ORACLES_30, states30)],
      reopenedEnd: end,
    },
    null,
    2,
  ),
);

console.log(`\n${checks} checks, ${failures} failure(s)`);
process.exitCode = failures === 0 ? 0 : 1;
