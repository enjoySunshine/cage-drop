/* eslint-disable @typescript-eslint/no-unused-expressions */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import Ajv from "ajv";
import { describe, it, expect } from "vitest";

import schema from "../src/serializer/schema.json";
import {
  ORACLES_60,
  checkOraclePoints,
  createCageWorld,
  hasNotes,
  listBodies,
  openWorkOrder,
  readBody,
  resumeBeats,
  runBeats,
  writeWorkOrder,
} from "./cage-drop";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORK_ORDER_PATH = path.join(__dirname, "work-order.json");

const ajv = new Ajv();
const validateSchema = ajv.compile(schema as any);

describe("吊笼 cage-drop: 第 30 拍写工单 -> 校验 -> 打开 -> 走到第 60 拍", () => {
  it("工单通过原来的存档格式检查，且写着两只限速的极限值", () => {
    const sim = createCageWorld();
    runBeats(sim, [30]);

    const json = writeWorkOrder(sim);

    // 原来的存档格式检查（Ajv + schema.json，additionalProperties:false）。
    const valid = validateSchema(json);
    if (!valid) {
      // eslint-disable-next-line no-console
      console.log(validateSchema.errors);
    }
    expect(valid).toBe(true);

    // 三只吊笼都在工单里，第二只不带 limit，其余两只带着 3。
    const bodyEntries = json.filter((entry: any) => entry && entry.type === "dynamic");
    expect(bodyEntries.length).toBe(3);
    const clampedEntry = bodyEntries.find((entry: any) => entry.position.x === 0 && entry.speedLimit === 3);
    const freeEntry = bodyEntries.find((entry: any) => entry.position.x === 5);
    const diagonalEntry = bodyEntries.find((entry: any) => entry.position.x > 10);
    expect(clampedEntry).toBeDefined();
    expect(clampedEntry.position.y).toBeCloseTo(6.891666666666661, 12);
    expect(clampedEntry.linearVelocity).toEqual({ x: 0, y: -3 });
    expect(freeEntry).toBeDefined();
    expect(freeEntry.speedLimit).toBeUndefined();
    expect(freeEntry.position.y).toBeCloseTo(6.708333333333331, 12);
    expect(freeEntry.linearVelocity).toEqual({ x: 0, y: -5 });
    expect(diagonalEntry).toBeDefined();
    expect(diagonalEntry.speedLimit).toBe(3);
    expect(diagonalEntry.position.x).toBeCloseTo(11.12404976001241, 12);
    expect(diagonalEntry.linearVelocity.x).toBeCloseTo(1.136091345888397, 12);
    expect(diagonalEntry.linearVelocity.y).toBeCloseTo(-2.776561984504846, 12);
  });

  it("工单落盘、重新打开、续跑到第 60 拍与直接跑一致", () => {
    // 直接跑到第 60 拍（不存档）作为对照。
    const direct = createCageWorld();
    const directSnapshots = runBeats(direct, [...new Set(ORACLES_60.map((p) => p.beat))]);
    checkOraclePoints("direct", ORACLES_60, directSnapshots).forEach((check) => {
      expect(check.pass, `[beat ${check.beat} ${check.body} ${check.field}]`).toBe(true);
    });

    // 第 30 拍写工单并落盘，再打开续跑。
    const sim = createCageWorld();
    runBeats(sim, [30]);
    const json = writeWorkOrder(sim);
    fs.writeFileSync(WORK_ORDER_PATH, JSON.stringify(json, null, 2));

    const reopened = openWorkOrder(JSON.parse(fs.readFileSync(WORK_ORDER_PATH, "utf8")));
    resumeBeats(reopened, 30);

    // 三只吊笼都没有夹带备注，打开之后也没有。
    expect(hasNotes(sim)).toBe(false);
    expect(hasNotes(reopened)).toBe(false);

    for (const key of ["clamped", "free", "diagonal"] as const) {
      const state = readBody(reopened, key, 60);
      expect(state.mass, `${key} mass`).toBeCloseTo(0.36, 12);
    }

    const clamped = readBody(reopened, "clamped", 60);
    expect(clamped.y).toBeCloseTo(5.30833333333332, 12);
    expect(clamped.vy).toBeCloseTo(-3, 12);

    const free = readBody(reopened, "free", 60);
    expect(free.y).toBeCloseTo(2.916666666666664, 12);
    expect(free.vy).toBeCloseTo(-9.999999999999998, 12);

    const diagonal = readBody(reopened, "diagonal", 60);
    expect(diagonal.x).toBeCloseTo(11.41883783882643, 12);
    expect(diagonal.y).toBeCloseTo(5.500681568165948, 12);
    expect(diagonal.vx).toBeCloseTo(0.2324774946525962, 12);
    expect(diagonal.vy).toBeCloseTo(-2.990978805421404, 12);

    // 打开后的世界仍只含三只吊笼。
    expect(listBodies(reopened.world).length).toBe(3);
  });
});
