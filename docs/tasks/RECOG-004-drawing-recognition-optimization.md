# RECOG-004 图纸识别预检、提示词与非阻塞尺寸优化

日期：2026-12-29
原开发分支：`yxj/optimize-drawing`（交付分支 `yxj/vision-dimension-async`，已合并最新 `upstream/main`）

## 目标与范围

优化 PNG/JPG/PDF 空间识别质量和空间草稿速度。图纸识别默认模型最终按用户最新要求切换为 `gpt-6.2-astra`（此前 Gemini 试跑记录保留为历史证据），优先使用 `RSDP_VISION_API_KEY/BASE_URL`，为空回退 `DASHSCOPE_*`；不改 CAD 内核、不新增模型自动重试、不新增尺寸 UI、不自动换算画布，功能分区仍同步执行。

设计与实施步骤见：
- `docs/superpowers/specs/2026-12-29-drawing-recognition-optimization-design.md`
- `docs/superpowers/plans/2026-12-29-drawing-recognition-optimization.md`

## 已实现

1. 五份图纸视觉提示词带独立版本头，按角色、任务、上下文、输出格式、约束组织：空间、房名、尺寸、功能分区、家具图例；空间提示词当前为 `1.2.2`，房名定位为 `1.1.2`，其余为 `1.0.0`。
2. 页面预检因额外模型耗时，经用户最新要求完整删除：独立接口、提示词、上传时调用、识别任务二次预检和警告展示均已移除。选择图纸不再产生预检模型请求。
3. 空间主请求只发送空间提示词和标准底图，不再携带尺寸提示词、尺寸子图、`dimensionText` / `dimensionReferences` 输出任务，也不再内联生成尺寸报告。
4. 公司/Logo/企业文化背景墙、展示柜等非空间标签在主结果和 labels-only 归一化中过滤；接待区、展厅不按关键词误删。
5. 独立房名定位与主请求并发。主响应后额外等待上限由 `rsdp.vision.label-grounding-grace-ms` 控制，默认 15000ms；超时取消并使用主请求文字框，记录 `labelGroundingTimedOut` 与复核警告。辅助请求提交失败同样不阻断主识别。
6. 尺寸任务与空间任务独立。空间落库后先进入 DONE，尺寸结果再通过 revision CAS 补充；`processing.supplement.dimensions` 记录 READY/FAILED 和耗时。版本、revision 状态或底图哈希不一致时丢弃， rooms、单位与画布不变。尺寸提交失败、模型失败或保存失败不影响已完成空间草稿。
7. 保存提示词版本、模型、请求 ID、原图/标准图哈希和阶段耗时；功能分区增加 `functionalZoneTimingMs` 与 `functionalZonePromptVersion`，调用方式未改。
8. 仅 Qwen 请求携带 `enable_thinking=false`，GPT/Gemini 均不传；Gemini 使用独立 token 预算，GPT 沿用标准预算。当前默认 `gpt-6.2-astra`。
9. 楼梯、楼梯间、电梯、电梯间、电梯厅、过道、走廊、走道及用户点名的强电、断风井不作为排版空间。主提示词和房名定位提示词同步排除，后端对主结果与独立定位做确定性过滤；门厅和实际功能房间保留。

## 自动化验证（已实际执行）

- 本轮相关测试：75 项，0 失败、0 错误。
- Java 最终全量：`mvn -f backend/pom.xml test`，**1149 项，0 失败、0 错误，148 项跳过**，`BUILD SUCCESS`。
- 前端：`pnpm build`、`e2e:overview-upload` 与 `e2e:workflows` 通过；模拟验证正常选择/拖放上传、手动识别，且预检请求数为 0。workflows 首次在 3001 Nuxt 开发服的 `/products` reload 因 networkidle 超时；换独立生产预览 55875 后完整通过，未改业务代码。
- 新增红绿测试覆盖：提示词版本与五段结构、预检小图与三类阻止、低置信/异常放行、主请求无尺寸输入、独立尺寸比例、房名 15 秒降级与迟到结果、非空间过滤、空间 DONE 先于尺寸补充、尺寸提交失败降级、revision CAS、功能分区外置提示词和计时。

这些测试使用 MockRestServiceServer、Mockito 或既有冻结响应，证明代码契约与并发行为，不等于真实模型准确率或真实页面验收。

## 真实 Gemini 3 张试跑（历史记录，预检功能现已删除）

| 样本 | 预检 | 空间/尺寸结果 | 从准备到草稿 |
| --- | --- | --- | --- |
| FL053 同页原始与布置对照 | `MULTI_SCHEME / high / BLOCK` | 未继续空间或尺寸请求，符合拦截预期 | 17.497s（预检 16.469s） |
| BL030 多楼层原始平面组合 | `UNCLEAR / mid / REVIEW`，模型无法区分多方案或多楼层 | 36 rooms + 4 unnamed；尺寸 INSUFFICIENT | 187.024s |
| FL046 正常单层 PDF | `SINGLE_FLOOR_PLAN / high / PASS` | 15 rooms；尺寸 READY；房名未超时 | 172.681s |

原始结果暂存于 `C:\Users\34717\AppData\Local\Temp\rsdp-drawing-eval\gemini\`。本次只验证真实模型链路和预检行为，未做旧版同图基线、逐空间人工轮廓核验或 P50/P90 对比，不能据此宣称准确率提升或提速 20%。BL030 说明“已知多楼层但模型不确定”会按约定放行，而不是为了提高拦截率伪造高置信。

## GPT 开放空间提示词 A/B（已执行）

空间提示词 `1.1.0` 增加开放/半开放区域必须输出低置信候选、仅完全无边界才留空；`1.1.1` 补充房名逐字抄录、禁止翻译和中英文拼接。

| 样本 | 旧提示词 | 新提示词 | 判断 |
| --- | --- | --- | --- |
| FL017 | 17 rooms + 6 unresolved；主请求 39.193s | 23 rooms + 0 unresolved；主请求 49.053s | 6 个空轮廓全部补出，开放区域覆盖明显改善；主请求变慢约 10s，不能宣称提速 |
| FL014 | 16 rooms + 2 unresolved；总耗时 73.203s | 1.1.1 为 16 rooms + 0 unresolved；总耗时 65.825s | 空轮廓消除，但小字房名仍有漏读/错读，不能算整图准确验收通过 |

FL017 新旧总耗时还受预检删除影响，不作为纯提示词速度对照。两次尺寸请求均 HTTP 400，尺寸链仍待单独诊断。原始结果保存在 `C:\Users\34717\AppData\Local\Temp\rsdp-drawing-eval\gpt-prompt-*\`，FL017 新版叠加图位于 `gpt-prompt-1-1/FL017-overlay.png`。

后续空间 `1.2.1` / 房名 `1.1.1` 加入楼梯、电梯和通道排除。真实 FL017 复测为 19 rooms + 1 unnamed + 0 unresolved，小型会议室、开放办公区、接待区、门厅、样品间等保留，楼梯间、1电梯、过道和干区过道不再进入结果。新增排除规则定向测试 3 项通过；未重复执行无关全量套件。

## 待验收

- 真实模型：3 张链路试跑已完成；下一步为旧版同图基线与 12～18 张人工基准精测，未获用户确认不扩大 52 组。
- 质量目标：不使用页面预检，明确非空间误圈 0、房名编造 0、真实空间漏检不增加且整组漏检多检总数下降。
- 速度目标：从点击识别到空间草稿可复核的完整耗时，P50 比基线快至少 20%，P90 不回退。
- 前端仅新增上传时预检拦截/警告，现有画布应用、人工复核和两点校准流程不变；真实后端与真实账号浏览器联调未执行。
