# BUG-20261212 家具复制、镜像与确认链路六项问题

日期：2026-12-12
状态：已修复，定向测试通过，待用户实测
关联：[LAYOUT-054](../tasks/LAYOUT-054-furniture-validation-door-wall.md)

## 问题与根因

| 优先级 | 问题 | 根因 |
| --- | --- | --- |
| P0 | 镜像后出现家具重叠 | `mirrorFurnitureGroup` 未构造候选并校验，直接写入 `mirrorX/mirrorY`。 |
| P0 | 前端与 Java 对垂直镜像确认结果相反 | Java `OfficeLayoutValidationPolicy.footprints` 只读取 `mirrorX`，效果图支持不代表实际确认支持。 |
| P0 | 识别中 Ctrl+V 直接写入 | `CanvasBoard.pasteSelection` 同步调用 store，未经过异步 `gateFurnitureEdit`。 |
| P1 | 窄空间存在合法位置却提示无空位 | 复制候选最小间距固定为 200mm，有限候选未覆盖紧凑位置。 |
| P1 | 副本座椅净空不足没有提示 | 复制和粘贴后对复制前的 `current` 调 `officeFurnitureMoveWarning`，没有检查 `copies`。 |
| P2 | 白模配椅位置翻了、靠背没翻 | 椅位只计算镜像坐标，后添加椅子的程序化模型未收到 `mirrorY`。 |

## 修复

- 镜像以“未选项 + 全部候选”逐件硬校验，通过后才原子写入。
- Java 主台面和侧翼按 `mirrorY` 交换纵向位置，补真实 `requireConfirmedValid` 金样本。
- 粘贴等待识别门禁，并在等待后复查空间、剪贴板引用和画布上下文。
- 保留原候选顺序，之后追加 20mm、0mm 和边界对齐候选。
- 软提示只检查实际生成的副本；模块替换继续使用当前布局，已在差异审查中复核。
- 椅位数据携带 `mirrorY`，仅后添加的配椅翻转，不翻父 Group。

## 验证证据

- `e2e:multi-furniture` 覆盖镜像失败草稿不变、2500×650mm 紧凑复制/粘贴、两种复制入口的副本提示和模块替换。
- 独立 `e2e:recognition-paste` 覆盖未回答不写、保持识别不写、取消后写一次和迟到结果保护。
- Java 定向 65 项通过，其中实际确认覆盖垂直镜像和双轴镜像等价几何。
- `test:white-model` 与 `test:furniture3d` 覆盖椅位镜像字段和靠背方向。

## 关键收获

1. 写操作必须遵循“候选 → 完整校验 → 原子写入 → 对实际变化对象提示”。
2. 显示字段进入新业务维度时，要追踪实际确认链路，而不是只验证渲染。
3. 异步门禁返回后仍需核对上下文，避免等待期间的旧操作写入新方案。
4. 启发式候选间距不是硬合法条件；测试应包含小于首选间距但仍合法的空间。
