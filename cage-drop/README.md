# 吊笼 cage-drop

场景里三只吊笼同时下落：第一只限速、第二只不限速、第三只斜着出发也限速。实现与验收都在
本目录，所有给定拍点（1/60 秒一拍与 1/30 秒一拍）都在机器精度（误差 ≤ 1e-12）内复现，
并完成「第 30 拍写工单 → 原来那步存档格式检查收下 → 打开 → 走到第 60 拍」的闭环。

## 运行

```bash
# 一键验收：两组拍长全部拍点比对 + 写工单 + schema 校验 + 第 30→60 拍重开续跑
node cage-drop/run.cjs

# 仓库原生 vitest 套件（7 个用例）
npx vitest run cage-drop
```

`run.cjs` 直接用仓库已构建的 `dist/planck.js`（已用本任务新增的限速代码重新构建），
schema 校验使用仓库 devDependency `ajv`（需先 `npm install`）。

产物：

- `cage-drop/work-order.json` —— 第 30 拍结束时的工单（Serializer 存档数组）
- 仓库根目录 `work-order.json` —— 同一份工单的副本
- `cage-drop/results.json` —— 全部拍点实测值、期望值、误差与通过标志

## 物理模型

| 要素 | 建模 |
| --- | --- |
| 场地 | `World` 重力 `(0, -10)`：向下的加速度 10，横向没有加速度 |
| 三只吊笼 | 动态 `Body`，`BoxShape(0.3, 0.3)`（半宽半高 0.3），`density=1 → 质量 0.36`，`friction=0` |
| 第一只 | 中心 `(0, 8)`，出发速度 0，限速 3 |
| 第二只 | 中心 `(5, 8)`，出发速度 0，不限速 |
| 第三只 | 中心 `(10, 8)`，出发横向速度 4、竖向速度 0，限速 3 |

限速是引擎扩展：`Body` 新增 `speedLimit`（`getSpeedLimit()` / `setSpeedLimit()`；
别名 `maxSpeed` / `maxLinearSpeed` / `velocityLimit`，建体时也可直接写进定义）。
`World.step` 在**整拍走完之后**对每只动态体做一次速度大小限制：

```
每拍开始： v ← v + dt·g            （g = (0, -10)）
位置：     x ← x + dt·vx,  y ← y + dt·vy
拍结束后： 若 |v| > limit，v ← v × (limit / |v|)   （横竖同比例，方向不变）
```

所以：

- 限速的那只超过 3 的那一拍仍按未限速的速度走完位移，从下一拍起以速度大小 3 继续；
  第一只在第 19 拍到达 3，之后一直保持 `vy = -3`。
- 不限速的那只继续加快，第 60 拍竖向速度达到 -10。
- 斜着出发的那只第一拍就被同比例压到 3（横竖比例不变），之后横竖分量随重力按比例
  变化，速度大小始终为 3。

**拍长与到达速度 3 之前走过的距离**：拍长从 1/60 改到 1/30，限速的数字仍是 3；变的
只是每拍开始叠加的 `dt·g` 和每拍走出的 `dt·v`，所以到达 3 之前走过的距离按拍长变化。

## 第 30 → 60 拍续跑

第 30 拍写工单（`Serializer.toJson`），用原来的 Ajv + `src/serializer/schema.json` 校验
（schema 是 `additionalProperties: false`，为此在`Body`定义里补了 `speedLimit` 等字段）。

从落盘工单经 `Serializer.fromJson` 打开后，三只吊笼都没有夹带备注（`userData === null`），
质量仍是 0.36；按出发横坐标（0 / 5 / 10）认回三只，再走 30 拍：

- 第一只 `y = 5.30833333333332`，`vy = -3.0`
- 第二只 `y = 2.916666666666664`，`vy = -9.999999999999998`
- 第三只 `x = 11.41883783882643`，`vy = -2.990978805421404`

与不存档直接跑到第 60 拍的结果完全一致。

## 引擎改动

- 新增 `src/dynamics/SpeedLimit.ts`：限速的归一化、别名读取与同比例压缩；
- `src/dynamics/Body.ts`：`BodyDef.speedLimit`，`m_speedLimit`，`get/setSpeedLimit` 与
  别名，`_enforceSpeedLimit()`；`_serialize` 只在配置了限速时写出 `speedLimit`（不设
  限速的旧存档格式一字节不变）；
- `src/dynamics/World.ts`：`step` 末尾调用 `_enforceBodySpeedLimits()`（非静态体）；
- `src/serializer/schema.json`：`Body` 增加 `speedLimit` / `maxSpeed` / `maxLinearSpeed` /
  `maximumSpeed` / `velocityLimit`；
- `src/index.ts` 导出 `SpeedLimit` 辅助函数；`dist/` 已用同一源码重新构建。

## 文件

- `cage-drop.ts` —— 场景核心（直接用 `src/` 引擎）：配置、建世界、步进、拍点 oracle、
  工单写入/打开/续跑、逐点比对；
- `cage-drop.test.ts` —— 三只行为 + 两组拍长的验收（5 用例）；
- `work-order.test.ts` —— 工单格式、落盘、打开续跑（2 用例）；
- `run.cjs` —— 零 TS 构建的 Node 验收/产物生成脚本（用 `dist/planck.js`）；
- `work-order.json` / `results.json` —— 生成产物。
