/*
 * 吊笼（cage-drop）场景核心。
 *
 * 物理设定（与工单描述一致）：
 *   - 世界重力 (0, -10)：场地把吊笼往下拉，加速度大小 10，横向没有加速度。
 *   - 三只吊笼都是动态体，半宽半高均为 0.3 的 BoxShape，密度 1、摩擦 0：
 *     面积 0.6×0.6 = 0.36 -> 质量 0.36。
 *   - 第一只中心 (0, 8)，出发速度 0，限速 3（每拍走完后速度大小压回 3）；
 *   - 第二只中心 (5, 8)，出发速度 0，不限速；
 *   - 第三只中心 (10, 8)，出发横向速度 4、竖向速度 0，限速 3。
 *     压速度时横竖分量按同一个比例缩小（方向不变）。
 *
 * 积分顺序与给定拍点一致（半隐式欧拉，限速在整拍结束之后才生效）：
 *     每拍开始：v ← v + dt·g（G = 10 向下）
 *     位置：    x ← x + dt·vx,  y ← y + dt·vy
 *     拍结束后：若 |v| > 3，则 v ← v × (3 / |v|)（横竖同比例）
 * 所以限速的那只在超过 3 的那一拍仍按未限速的速度走完位移，下一拍起才以
 * 速度大小 3 继续；不限速的那只持续加速；斜着出发的那只先被压到 3，
 * 之后横竖分量随重力按比例变化。
 */

import { World } from "../src/dynamics/World";
import { Body } from "../src/dynamics/Body";
import { Vec2 } from "../src/common/Vec2";
import { BoxShape } from "../src/collision/shape/BoxShape";
import { Serializer } from "../src/serializer/index";
import type { SerializedType } from "../src/serializer/index";

/** 一拍的状态快照，坐标/速度均为世界坐标。 */
export interface CageState {
  beat: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  mass: number;
}

/** 给定的拍点期望值（未给出的字段从略）。 */
export interface OraclePoint {
  beat: number;
  body: "clamped" | "free" | "diagonal";
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
}

/** 一组参数（三个拍长组、存档续跑都从这里派生）。 */
export interface CageConfig {
  /** 拍长（秒），默认 1/60。 */
  dt?: number;
  /** 向下加速度大小，默认 10。 */
  gravity?: number;
  /** 吊笼半宽半高，默认 0.3。 */
  halfSize?: number;
  /** 密度，默认 1（0.6×0.6 的盒 -> 质量 0.36）。 */
  density?: number;
  /** 摩擦，默认 0。 */
  friction?: number;
  /** 限速值，默认 3；写成 Infinity 表示不限速。 */
  speedLimit?: number;
}

export const DEFAULT_CONFIG: Required<CageConfig> = {
  dt: 1 / 60,
  gravity: 10,
  halfSize: 0.3,
  density: 1,
  friction: 0,
  speedLimit: 3,
};

/** 三只吊笼的出生点与出发速度。 */
export const CAGES = {
  clamped: { x: 0, y: 8, vx: 0, vy: 0 },
  free: { x: 5, y: 8, vx: 0, vy: 0 },
  diagonal: { x: 10, y: 8, vx: 4, vy: 0 },
} as const;

export type CageKey = keyof typeof CAGES;

/** 一次仿真的句柄：世界 + 三只吊笼 + 配置。 */
export interface CageSim {
  world: World;
  bodies: Record<CageKey, Body>;
  config: Required<CageConfig>;
}

/** 题目给出的全部拍点 oracle（逐字常量），1/60 秒一拍。 */
export const ORACLES_60: OraclePoint[] = [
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

/** 1/30 秒一拍的那组拍点。 */
export const ORACLES_30: OraclePoint[] = [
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

/** 建世界：重力向下，三只动态吊笼（半宽半高 0.3、密度 1、摩擦 0）。 */
export function createCageWorld(config: CageConfig = {}): CageSim {
  const cfg: Required<CageConfig> = { ...DEFAULT_CONFIG, ...config };
  const world = new World({ gravity: new Vec2(0, -cfg.gravity), allowSleep: true });

  const bodies = {} as Record<CageKey, Body>;
  for (const key of Object.keys(CAGES) as CageKey[]) {
    const def = CAGES[key];
    const body = world.createBody({
      type: "dynamic",
      position: new Vec2(def.x, def.y),
      linearVelocity: new Vec2(def.vx, def.vy),
    });
    if (key === "clamped" || key === "diagonal") {
      body.setSpeedLimit(cfg.speedLimit);
    }
    body.createFixture(new BoxShape(cfg.halfSize, cfg.halfSize), {
      density: cfg.density,
      friction: cfg.friction,
    });
    bodies[key] = body;
  }

  return { world, bodies, config: cfg };
}

/** 读一只吊笼当前状态。 */
export function readBody(sim: CageSim, key: CageKey, beat: number): CageState {
  const body = sim.bodies[key];
  const p = body.getPosition();
  const v = body.getLinearVelocity();
  return { beat, x: p.x, y: p.y, vx: v.x, vy: v.y, mass: body.getMass() };
}

/** 走一拍并从给定拍号的 body 读状态（拍号 = 走完后的拍数）。 */
export function advanceBeat(sim: CageSim): number {
  sim.world.step(sim.config.dt);
  return Math.round((sim.world as any).m_t / sim.config.dt);
}

/** 走到目标拍，返回途中每个目标拍的快照。 */
export function runBeats(sim: CageSim, targets: number[]): Map<number, CageState[]> {
  const pick = new Set(targets);
  const snapshots = new Map<number, CageState[]>();
  let beat = 0;
  const total = targets.length ? Math.max(...targets) : 0;
  while (beat < total) {
    sim.world.step(sim.config.dt);
    beat += 1;
    if (pick.has(beat) && beat > 0) {
      const states: CageState[] = [];
      for (const key of Object.keys(CAGES) as CageKey[]) {
        states.push(readBody(sim, key, beat));
      }
      snapshots.set(beat, states);
    }
  }
  return snapshots;
}

/** 一条比对结果。 */
export interface OracleCheck {
  group: string;
  beat: number;
  body: string;
  field: string;
  expected: number;
  actual: number;
  error: number;
  pass: boolean;
}

/** 把期望拍点 vs 实际快照逐字段比对（机器精度：误差 <= 1e-12）。 */
export function checkOraclePoints(
  group: string,
  points: OraclePoint[],
  states: Map<number, CageState[]>,
  tolerance = 1e-12,
): OracleCheck[] {
  const keys: CageKey[] = ["clamped", "free", "diagonal"];
  const checks: OracleCheck[] = [];
  for (const point of points) {
    const snapshot = states.get(point.beat);
    if (!snapshot) {
      throw new Error(`[${group}] missing snapshot for beat ${point.beat}`);
    }
    const state = snapshot[keys.indexOf(point.body)];
    for (const field of ["x", "y", "vx", "vy"] as const) {
      const expected = point[field];
      if (typeof expected !== "number") {
        continue;
      }
      const actual = state[field];
      const error = Math.abs(actual - expected);
      checks.push({
        group,
        beat: point.beat,
        body: point.body,
        field,
        expected,
        actual,
        error,
        pass: Number.isFinite(actual) && error <= tolerance,
      });
    }
  }
  return checks;
}

/** 第 30 拍写工单：Serializer 存档（三只吊笼都在世界里的当前状态）。 */
export function writeWorkOrder(sim: CageSim): SerializedType {
  return Serializer.toJson(sim.world);
}

/** 世界里的全部 body，按链表顺序（planck 的 body 链表是后建的在前）。 */
export function listBodies(world: World): Body[] {
  const list: Body[] = [];
  for (let b = world.getBodyList(); b; b = b.getNext()) {
    list.push(b);
  }
  return list;
}

/**
 * 打开后按出生点认人：三只吊笼的出发横坐标是 0 / 5 / 10，存档里的
 * `position.x` 保留着（只是竖坐标和速度变了），据此把恢复的 body 对上号。
 * 用横坐标区分，避免依赖链表的先后顺序。
 */
export function openWorkOrder(json: SerializedType): CageSim {
  const world = Serializer.fromJson(json);
  const bodies = listBodies(world);
  const names: CageKey[] = ["clamped", "free", "diagonal"];
  const restored = {} as Record<CageKey, Body>;
  const x0: Record<CageKey, number> = { clamped: 0, free: 5, diagonal: 10 };
  for (const key of names) {
    let best: Body | null = null;
    let bestDistance = Infinity;
    for (const body of bodies) {
      const distance = Math.abs(body.getPosition().x - x0[key]);
      if (distance < bestDistance) {
        best = body;
        bestDistance = distance;
      }
    }
    restored[key] = best as Body;
  }
  return { world, bodies: restored, config: { ...DEFAULT_CONFIG } };
}

/** 打开后接着走拍：返回从第 30 拍到第 60 拍的末态。 */
export function resumeBeats(sim: CageSim, steps: number): CageSim {
  for (let i = 0; i < steps; i += 1) {
    sim.world.step(sim.config.dt);
  }
  return sim;
}

/** 三只吊笼都没有夹带备注（userData 为 null）。 */
export function hasNotes(sim: CageSim): boolean {
  for (const key of Object.keys(CAGES) as CageKey[]) {
    if (sim.bodies[key].getUserData() !== null) {
      return true;
    }
  }
  return false;
}
