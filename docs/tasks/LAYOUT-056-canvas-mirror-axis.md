# LAYOUT-056 旋转家具按画布方向镜像

状态：已编码，定向自动化通过，待用户实测
更新日期：2026-12-15
分支：`hxy/mirror-axis`（从同步后的 `dev/hxy` 切出），修复通过当前任务分支提交 PR，目标 `upstream/main`
关联：[聚合 Bug 记录](../bug-records/BUG-20261215-canvas-mirror-axis.md)

## 问题与目标

家具旋转 90° 后，工具条的“水平镜像”呈现垂直镜像效果，“垂直镜像”呈现水平镜像效果。用户预期是始终对当前画布画面做左右或上下翻转，而不是沿家具默认正向的局部轴翻转。

## 根因与方案比较

`mirrorFurnitureGroup` 原来只切换 `mirrorX / mirrorY`，保留 `rotation`。2D、3D、占地、座椅净空和 Java 均按 `R(θ) × S`（先局部镜像、后旋转）解释这些字段，因此镜像轴会随家具旋转。

比较两种方案：

1. 全局改成先旋转、后镜像：会改变自动排版、配椅、既有数据和前后端公共几何语义，影响面过大。
2. 仅在用户镜像操作中转换参数：利用 `M × R(θ) × S = R(-θ) × M × S`，将角度取反并切换对应局部镜像字段。采用此方案。

## 实际修改

`frontend/app/stores/office.ts` 的 `mirrorFurnitureGroup`：

- 候选对象的 `rotation` 统一为 `(360 - rotation) % 360`。
- 水平镜像切换 `mirrorX`，垂直镜像切换 `mirrorY`。
- 实际写入直接采用通过校验的候选角度和镜像字段，继续一次原子写入、一次撤销。
- 位置、尺寸、批量逐件镜像和底层局部几何语义不变，无数据迁移、无 Java 修改。

## TDD 与验证

新增回归先在旧实现失败：`旋转 90° 后水平镜像应反向旋转`，实际 `90 !== 270`。实现后通过。

`e2e:multi-furniture` 新增：

- `0° / 90° / 180° / 270° / 45°` 下，两个方向的实际变换矩阵都等于对原画面做世界镜像。
- 保留已有镜像字段的场景。
- 连续两次同向镜像恢复原几何。
- 工具条实际 CSS 变换、一次撤销恢复原角度和镜像字段。

| 检查 | 结果 |
| --- | --- |
| `pnpm build` | 通过；仅有项目既有 Node、重复自动导入、sourcemap 和大 chunk 警告。 |
| `e2e:multi-furniture` | 通过。 |
| `test:furniture-footprint`、`test:auto-layout`、`test:white-model`、`test:furniture3d`、`test:layout-planning` | 全部通过。 |
| `e2e:recognition-paste`、`e2e:channel-copy`、`e2e:delete-modules`、`e2e:preview-drag` | 全部通过，均使用模拟 API。 |

未执行真实后端联调、独立 lint/typecheck、统一 CI 或全量回归。Java 未运行：本次没有后端修改，且工作区既有 `backend/pom.xml` 含异常文本，未擅自修复或纳入本任务。

## 待实测

重点验证沙发旋转 90° 后的左右/上下镜像、任意角度视觉、批量镜像和撤销。镜像后角度从 90° 变为 270° 是实现画布镜像的预期数据表现，不是额外旋转一次。

## PR #105 评审修复：场景视图旋转

评审指出：家具旋转 90° 后，再把场景视图转到 90° 或 270°，屏幕上的水平/垂直镜像仍会互换。根因是首次修复只处理了家具 `rotation`，没有处理整个画布的 `viewRotation`。

补充 `canvasMirrorAxisForView`：场景视图按 90° 步进旋转，奇数次旋转交换屏幕轴对应的画布轴，0°/180° 保持原轴。`CanvasBoard` 工具条和 `CanvasFurnitureSizeDialog` 都在调用 store 前换算；弹窗由 `canvas.vue` 接收同一 `viewRotation`。store、占地校验和保存仍使用换算后的画布镜像候选，不改变首次修复公式。

新增用例先在旧实现以“视图 90° 下屏幕水平镜像应换算为画布 y 轴”失败（`mirrorY` 实际为 `undefined`）。修复后覆盖视图 90°/180°/270° 的工具条，以及视图 270° 的尺寸弹窗。`pnpm build`、`e2e:multi-furniture`、`test:layout-references`、`test:auto-layout`、`test:mixed-layout`、`test:furniture-footprint`、`e2e:layout-references`、`e2e:preview-drag` 全部通过；浏览器仍使用模拟 API，真实视觉待复验。
