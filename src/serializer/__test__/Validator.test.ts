/* eslint-disable @typescript-eslint/no-unused-expressions */
import Ajv from "ajv";
import { describe, it, expect } from "vitest";

import { Vec2 } from "../../common/Vec2";
import { CircleShape } from "../../collision/shape/CircleShape";
import { BoxShape } from "../../collision/shape/BoxShape";
import { DistanceJoint } from "../../dynamics/joint/DistanceJoint";
import { World } from "../../dynamics/World";

import { Serializer } from "..";

import schema from "../schema.json";

describe("Serializer", function () {
  var ajv = new Ajv();
  var validate = ajv.compile(schema);

  it("produces valid schema", function () {
    var world = new World();

    var circle = new CircleShape(1);
    var box = new BoxShape(1, 1);

    var b1 = world.createBody({
      position: new Vec2(0, 0),
      type: "dynamic",
    });

    b1.createFixture(circle);

    var b2 = world.createBody({
      position: new Vec2(2, 0),
      type: "dynamic",
    });
    b2.createFixture(box);

    world.createJoint(
      new DistanceJoint({
        bodyA: b1,
        localAnchorA: new Vec2(6, 0),
        bodyB: b2,
        localAnchorB: new Vec2(0, -1),
      }),
    );

    var json = Serializer.toJson(world);

    // console.log(JSON.stringify(json, null, " "));

    var valid = validate(json);
    console.log(valid || validate.errors);
    expect(valid).be.true;
  });

  it("accepts a work order with speed-limited bodies", function () {
    var world = new World({ gravity: new Vec2(0, -10) });

    // clamped and diagonal cages are limited to 3, the free cage is not
    [
      { x: 0, vx: 0, limit: 3 },
      { x: 5, vx: 0 },
      { x: 10, vx: 4, limit: 3 },
    ].forEach(function (def) {
      var body = world.createBody({
        position: new Vec2(def.x, 8),
        linearVelocity: new Vec2(def.vx, 0),
        type: "dynamic",
      });
      body.createFixture(new BoxShape(0.3, 0.3), { density: 1, friction: 0 });
      if (def.limit !== undefined) {
        body.setSpeedLimit(def.limit);
      }
    });

    var json = Serializer.toJson(world);

    var speeds = json
      .filter(function (entry: any) {
        return entry.type === "dynamic";
      })
      .map(function (entry: any) {
        return entry.speedLimit;
      });
    expect(speeds).to.deep.equal([3, undefined, 3]);

    var valid = validate(json);
    console.log(valid || validate.errors);
    expect(valid).be.true;
  });
});
