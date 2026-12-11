# LAYOUT-054 家具方向证据与确定性角度映射

状态：已编码待验证（单元/模拟 UI 验证通过；真实模型与样本业务验收待执行）
更新日期：2026-12-11
负责人：Claude Code
基线/交付版本：`05d5dcd7`；本轮验证与修复为工作区
关联：[LAYOUT-053](LAYOUT-053-reference-scale-context.md)、[LAYOUT-043](LAYOUT-043-reference-and-mixed-layout.md)、[LAYOUT-055](LAYOUT-055-direct-reference-recognition.md)、[视觉配置](../vision-configuration.md)

> 2026-12-10 当前入口由 LAYOUT-055 提供紫色按钮直调识别；全部有效结果先进入参考草稿，低可信家具恢复逐项确认或删除，确认/拖动/旋转后记录 manual，用户显式应用时才写正式画布。方向证据与后端角度映射仍是当前契约。
>
> 2026-12-11 后续提示词约束：方向不仅用于选型，还决定固定图例宽深的旋转后占地；DOWN/UP 使用 `widthMm×depthMm`，LEFT/RIGHT 使用 `depthMm×widthMm`，NONE/UNKNOWN 继续按 longAxis 选择等效朝向。模型按实际尺度输出同中心固定尺寸 bbox，后端角度映射、响应解析和前端旋转逻辑不变；真实模型遵守情况待验收。

## 目标与验收

触发：用户在「参考原图摆位」中识别家具，模型返回方向后，后端生成现有 `FurnitureMark`，前端换算毫米几何并用标准 SVG 放置。

问题：用户样本中的纵向 L 型桌在放置结果中变成标准 0° 的横向 L 桌。此前模型同时负责可见方向判断和 SVG 数值角度换算，错误角度会直接传到画布；非法或缺失角度还可能静默回落为 0°。

方案：模型只输出可见方向证据，后端用唯一确定性规则换算角度；方向证据不足时强制低置信度。低可信项进入参考草稿，由用户逐项确认或删除；确认、拖动或旋转后记录 manual，显式应用时保留 MANUAL 证据。保持单次模型调用，不引入二次识别或额外图例图片。

- [x] 模型内部 JSON 使用 `featureDirection` 与 `longAxis`，不再要求模型计算数值 `rotation`。
- [x] 所有 L 型桌以突出部分向下为标准 0°；方形 bbox 不得替代突出方向判断。
- [x] 后端固定映射方向，非法、缺失、`UNKNOWN`、旧式仅数值角度响应及方向性家具的 `NONE` 均不得保留 high/mid；左右翼镜像尚未支持的 L 型桌也统一降为 low。
- [x] 对外 `FurnitureMark`、控制器接口、前端持久化结构与生产渲染代码不变。
- [x] 前端只在旋转后 bbox 与本地宽深之间换算一次，画布外层只旋转一次，内部仍使用标准 0° 图例。
- [ ] 使用真实 Qwen 对用户原图及旋转版本进行方向准确率验收。

## 内部协议与角度规则

模型每件家具仍返回 `templateId/categoryId/group/bbox/confidence`，将原数值 `rotation` 替换为：

- `featureDirection=DOWN/LEFT/UP/RIGHT/NONE/UNKNOWN`：L 型桌看突出部分；椅子和沙发看靠背；桌柜看正面、抽屉面或座位侧。`NONE` 表示家具本身无方向，`UNKNOWN` 表示有方向但证据不足。
- `longAxis=HORIZONTAL/VERTICAL/NONE/UNKNOWN`：描述可见占地长轴；圆形或方形使用 `NONE`。
- `bbox` 仍是 `[左,上,右,下]` 的 0..1000 归一化、旋转后图像轴对齐外框。

后端映射：

| 方向证据 | 候选 rotation | 证据可靠性 |
| --- | ---: | --- |
| DOWN / LEFT / UP / RIGHT | 0° / 90° / 180° / 270° | 普通模板可靠；L 型桌强制 low |
| NONE + HORIZONTAL / VERTICAL / NONE | 0° / 90° / 0° | 仅无方向模板可靠；方向性模板强制 low |
| UNKNOWN、非法或缺失 featureDirection | 按 longAxis 给 0°/90°，否则 0° | 不可靠，强制 low |
| NONE + UNKNOWN 或非法 longAxis | 0° | 不可靠，强制 low |
| 旧式仅含数值 rotation | 不采用该数值；按缺失证据给候选角 | 不可靠，强制 low |

`chair-meeting-mid-back` 的 S04 参考线稿以靠背向上为 0°，映射后额外增加 180°。L 型桌当前没有左右翼镜像证据和编辑能力，即使突出方向清晰也只保留候选角度并强制 low；这些项先进入参考草稿，用户须核对后逐项确认或删除，不再被自动跳过。

实际尺度上下文只用于比较图例宽深：DOWN/UP 或 HORIZONTAL 比较 `widthMm×depthMm`，LEFT/RIGHT 或 VERTICAL 比较 `depthMm×widthMm`；不得据此臆测正反面或 L 型突出部分。

## 放置链路复核

- `OfficeLayoutReferenceController` 与对外 `FurnitureMark` 未修改，仍返回归一化位置、宽深、rotation 和 confidence。
- `mixedLayout.ts#referenceFurniture` 在 90°/270° 时交换 bbox 换算出的本地宽深，保持中心不变并原样保存 rotation。
- `CanvasBoard.vue#furnitureStyle` 在外层执行一次旋转；`FurniturePreview.vue` 与 `ManualFurnitureGlyph.vue` 继续使用标准 0° L 型图例，没有二次旋转或额外 ±90° 补偿。
- 低置信度家具先进入参考草稿并阻止正式应用；用户显式确认、拖动或旋转后转为 manual，底层 low 拒绝防线仍保留。当前 LAYOUT-055 已恢复该确认编辑入口，不再自动过滤 low。

## 样本记录

用户提供两张图片用于问题定位，本轮未将其作为真实模型验收通过证据：

| 样本 | SHA-256 | 人工观察 |
| --- | --- | --- |
| 原始识别图 `3.png` | `063b914c78dd9b953004f22215fbee9d038f8f430907e13e39188a5688ae687a` | 包含需要按可见突出部分判断的纵向 L 型桌 |
| 识别放置结果 `4.png` | `a8fc5d6c58b2da1cb618c0c90e9604ffb5c5a5de1870b2eec968d27cddc36454` | 对应 L 型桌被放成标准 0° 横向，朝向不符合原图 |

当前执行 shell 未配置 `DASHSCOPE_API_KEY`，未调用真实 Qwen，也未生成原图的 90°/180°/270° 旋转识别结果。因此只能证明协议、映射和画布链路正确，不能声称该真实样本的模型识别准确率已经提升。

## 验证记录

| 日期 | 版本/环境 | 命令或操作 | 实际结果 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-10 | 工作区 / JDK 21 / 模拟模型 | `JAVA_HOME=D:/Java/jdk-21 mvn -f backend/pom.xml -Dtest=QwenVisionClientTest,OfficeLayoutReferenceControllerTest test` | 42 项通过，0 失败、0 错误、0 跳过；新增 S04 补偿、L 桌与 NONE 降级、group 防碰撞。默认 JAVA_HOME=jdk-17 的首次编译失败，切换 JDK 21 后通过 | 真实 Qwen 输出分布 |
| 2026-12-10 | 工作区 / Nuxt | `pnpm --dir frontend build` | 通过；仅有既有重复导入和 chunk 大小警告 | 运行时行为 |
| 2026-12-10 | 工作区 / 本机 Chrome / 模拟 API | `PLAYWRIGHT_EXECUTABLE_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe pnpm --dir frontend e2e:preview-drag` | 完整通过；实际断言 S04 外层 180°、内部 0° 及既有参考流程。默认 Playwright 浏览器缺失，旧构建又在既有「方案一」文案超时；指定本机 Chrome 并重建后通过 | 真实模型、真实后端 |
| 2026-12-09 | 工作区 / Java 21 / 模拟模型 | `mvn -f backend/pom.xml -Dtest=QwenVisionClientTest test` | 37 项通过，0 失败、0 错误、0 跳过；覆盖四种方向、相同正方形 bbox、无方向长轴及低置信降级 | 真实 Qwen 输出分布 |
| 2026-12-09 | 工作区 / Java 21 | `mvn -f backend/pom.xml test` | 726 项，0 失败、0 错误、67 跳过 | 真实数据库与业务验收 |
| 2026-12-09 | 工作区 / Node / 纯函数 | `pnpm --dir frontend test:mixed-layout` | 通过；90°/270° L 桌中心保持、宽深交换和 rotation 透传断言通过 | 浏览器渲染 |
| 2026-12-09 | 工作区 / Nuxt | `pnpm --dir frontend build` | 通过；仅有既有 chunk 大小警告 | 运行时行为 |
| 2026-12-09 | 工作区 / 模拟 API | `pnpm --dir frontend e2e:preview-drag` | 完整通过；实际执行外层 `rotate(270deg)`、内部标准 0° L 图例及后续参考家具应用/旋转流程 | 真实模型、真实后端 |
| 2026-12-09 | 工作区 / 文档 | `git diff --check` | 通过；仅提示提示词文件未来可能 LF→CRLF | 无 |

## 测试入口维护

`e2e-preview-drag.mjs` 原先把统一「进入家具排版」入口当作普通设计画布入口，但当前入口会先到 `view=products` 选品工作区并隐藏吸附按钮。测试现等待选品导航完成，再通过客户端路由去掉 `view`，保留复核状态进入本用例目标排版画布；同时将已改为页签的「款式推荐」断言从 `aria-pressed` 更新为 `aria-selected`。仅维护测试入口，没有修改生产 UI。

## 交付边界与后续验收

交付内容为方向证据提示词、后端角度映射与置信度降级、后端/前端回归测试及本记录。未部署，未执行独立 lint/typecheck 或统一 CI。

真实验收需在具备 Qwen 配置的环境中，对上述原图及其 90°/180°/270° 旋转版本分别识别，保存方向证据和映射后的 rotation，并核对最终画布 L 朝向。mock 测试通过不能替代该项，也不能作为正式业务验收证据。
