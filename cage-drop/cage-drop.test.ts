import { describe, it, expect } from "vitest";

import {
  ORACLES_30,
  ORACLES_60,
  checkOraclePoints,
  createCageWorld,
  readBody,
  runBeats,
  type CageState,
} from "./cage-drop";

function expectAllPass(checks: ReturnType<typeof checkOraclePoints>): void {
  const failures = checks.filter((c) => !c.pass);
  if (failures.length > 0) {
    const report = failures
      .map(
        (c) =>
          `[${c.group} beat ${c.beat} ${c.body} ${c.field}] expected ${c.expected}, got ${c.actual}, error ${c.error}`,
      )
      .join("\n");
    throw new Error(`oracle mismatch(es):\n${report}`);
  }
}

function statesOf(sim: ReturnType<typeof createCageWorld>, beat: number): CageState[] {
  return [readBody(sim, "clamped", beat), readBody(sim, "free", beat), readBody(sim, "diagonal", beat)];
}

describe("吊笼 cage-drop: 三只一起走（1/60 秒一拍）", () => {
  it("全部给定拍点都在机器精度内命中", () => {
    const sim = createCageWorld({ dt: 1 / 60 });
    const beats = [...new Set(ORACLES_60.map((p) => p.beat))];
    const snapshots = runBeats(sim, beats);

    expectAllPass(checkOraclePoints("60", ORACLES_60, snapshots));

    for (const beat of beats) {
      const states = snapshots.get(beat)!;
      states.forEach((state, i) => {
        expect(state.mass, `body ${i} mass at beat ${beat}`).toBeCloseTo(0.36, 12);
      });
    }
  });

  it("限速的那只在超过 3 之后停在速度大小 3", () => {
    const sim = createCageWorld();
    runBeats(sim, [30]);

    // 第 19 拍起竖向速度已经正好是 -3。
    let state = statesOf(sim, 19)[0];
    let speed = Math.hypot(state.vx, state.vy);
    expect(speed).toBeCloseTo(3, 12);
    state = statesOf(sim, 30)[0];
    speed = Math.hypot(state.vx, state.vy);
    expect(speed).toBeCloseTo(3, 12);
    expect(state.vx).toBe(0);
    expect(state.vy).toBeCloseTo(-3, 12);
  });

  it("不限速的那只继续加快（第 60 拍已达到 10）", () => {
    const sim = createCageWorld();
    runBeats(sim, [60]);
    const free = statesOf(sim, 60)[1];
    expect(free.vy).toBeCloseTo(-10, 12);
    const speed = Math.hypot(free.vx, free.vy);
    expect(speed).toBeCloseTo(10, 12);
  });

  it("斜着出发的那只横竖速度按同一个比例缩小，方向不变", () => {
    const sim = createCageWorld();

    // 第一拍走完时速度大小已经被压回 3：2.997399219277056 / -0.124891634136544。
    runBeats(sim, [1]);
    const first = statesOf(sim, 1)[2];
    const speed1 = Math.hypot(first.vx, first.vy);
    expect(speed1).toBeCloseTo(3, 12);
    // 出发速度 (4, 0)，一拍重力后 (4, -1/6)，被同比例压缩。
    const preClampVx = 4;
    const preClampVy = -1 / 6;
    const ratio = 3 / Math.hypot(preClampVx, preClampVy);
    expect(first.vx).toBeCloseTo(preClampVx * ratio, 12);
    expect(first.vy).toBeCloseTo(preClampVy * ratio, 12);
    // 横竖比例的符号与大小：vx/vy 保持在第一象限被重力拉下的方向。
    expect(first.vx / first.vy).toBeCloseTo(preClampVx / preClampVy, 12);

    // 之后每一拍速度大小都仍为 3（限速生效后不会再超过）。
    runBeats(sim, [30, 60]);
    for (const beat of [30, 60]) {
      const state = statesOf(sim, beat)[2];
      const speed = Math.hypot(state.vx, state.vy);
      expect(speed, `diagonal speed at beat ${beat}`).toBeCloseTo(3, 12);
    }
  });
});

describe("吊笼 cage-drop: 拍长改成 1/30 秒", () => {
  it("限速仍是 3，变的是到达这个速度之前走过的距离", () => {
    const sim = createCageWorld({ dt: 1 / 30 });
    const beats = [...new Set(ORACLES_30.map((p) => p.beat))];
    const snapshots = runBeats(sim, beats);

    expectAllPass(checkOraclePoints("30", ORACLES_30, snapshots));

    // 第 20 拍限速那只正好 3，第 30 拍仍是 3。
    for (const beat of [20, 30]) {
      const state = snapshots.get(beat)![0];
      expect(Math.hypot(state.vx, state.vy)).toBeCloseTo(3, 12);
    }

    // 1/30 一拍，两拍就到 3：第 20 拍已经停在 3；1/60 一拍要到第 19 拍才
    // 压到 3。两者到达时速度相同，走过的距离只随拍长变化。
    const slow = createCageWorld({ dt: 1 / 60 });
    runBeats(slow, [19]);
    const slowState = statesOf(slow, 19)[0];
    const fastState = snapshots.get(20)![0];
    expect(Math.abs(fastState.vy)).toBeCloseTo(3, 12);
    expect(Math.abs(slowState.vy)).toBeCloseTo(3, 12);

    // 出发位置都是竖 8，到达速度 3 时竖坐标不同：1/30 的每拍走得远得多。
    expect(Math.abs(slowState.y - 8)).toBeGreaterThan(0.5);
    expect(Math.abs(fastState.y - 8)).toBeGreaterThan(Math.abs(slowState.y - 8));
  });
});
