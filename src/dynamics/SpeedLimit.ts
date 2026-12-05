/*
 * Planck.js
 *
 * Copyright (c) Erin Catto, Ali Shakiba
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Vec2 } from "../common/Vec2";

/**
 * Keywords accepted when a per-body speed limit (限速) is read from a body
 * definition or scene data. The canonical field is `speedLimit`; the aliases
 * cover the wording used by scene files and other physics APIs.
 *
 * @internal
 */
export const SPEED_LIMIT_KEYS = [
  "speedLimit",
  "maxSpeed",
  "maxLinearSpeed",
  "maximumSpeed",
  "maximumLinearSpeed",
  "linearSpeedLimit",
  "maxVelocity",
  "maxLinearVelocity",
  "maximumVelocity",
  "velocityLimit",
  "speedCap",
  "speedClamp",
  "limitSpeed",
] as const;

/**
 * Normalize a configured speed limit to a non-negative finite number in
 * meters per second. `undefined`, `null`, non-numbers, `NaN` and negative
 * values mean "no limit" (`Number.POSITIVE_INFINITY`). A value of `0` is a
 * valid limit that stops the body at every step.
 */
export function normalizeSpeedLimit(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * Read a speed limit from a body definition, checking the canonical
 * `speedLimit` field and the accepted aliases.
 */
export function readSpeedLimitDef(def: unknown): number {
  if (!def || typeof def !== "object") {
    return Number.POSITIVE_INFINITY;
  }
  const data = def as Record<string, any>;
  for (const key of SPEED_LIMIT_KEYS) {
    if (typeof data[key] === "number") {
      return normalizeSpeedLimit(data[key]);
    }
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * Clamp a linear velocity to the given speed `limit`, keeping its direction:
 * the horizontal and vertical components are scaled by the same ratio.
 * Velocities whose magnitude is already within the limit are left untouched.
 *
 * @internal
 */
export function enforceSpeedLimit(v: Vec2, limit: number): void {
  if (!Number.isFinite(limit)) {
    return;
  }
  v.clamp(limit);
}
