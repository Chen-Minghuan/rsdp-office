# LAYOUT-054 家具编辑校验修复

状态：PR #91 合并复核完成，人工业务验收待执行
更新日期：2026-12-12
基线：分支 `hxy/layout-furniture-copy-mirror`，修复作为后续提交更新到 PR #91
关联：[LAYOUT-053](LAYOUT-053-furniture-batch-copy-paste-mirror.md)、[LAYOUT-050 识别写入门禁](LAYOUT-050-recognition-write-gate.md)、[聚合 Bug 记录](../bug-records/BUG-20261212-furniture-copy-mirror.md)

## 需求与验收

修复六个已复现问题：镜像写入重叠、Java 确认忽略 `mirrorY`、识别中 Ctrl+V 绕过门禁、白模配椅朝向未翻转、窄空间复制误报无空位、复制提示未检查副本。

- [x] 镜像先校验整组候选，失败不写入、不产生修订。
- [x] Java 实际确认与前端使用相同 L 桌双轴镜像几何。
- [x] 识别中粘贴等待门禁，保持识别不写，取消后仅写一次。
- [x] 普通复制首选 `+200/+200` 不变，紧凑候选在其后尝试。
- [x] 直接复制与粘贴都检查实际副本的座椅净空。
- [x] 默认配椅位置和靠背朝向同步垂直镜像。
- [ ] 用户实测快捷键手感、镜像视觉和真实页面业务链路。

门洞贴墙曾按“新建强制，旧数据提示”实现。用户随后要求先删除该功能，本轮新增的贴墙构造、保存拦截、旧数据提示、空间校验例外及专项断言均已撤回；原有自由门洞创建、移动、改半径、换向和白模展示保持不变。

## 实现摘要

1. `office.ts` 的 `mirrorFurnitureGroup` 复用 `remaining + candidates` 校验；`planFurnitureCopies` 在原候选后追加 20mm、0mm 和边界对齐候选，去重后仍走同一硬校验。
2. `OfficeLayoutValidationPolicy.footprints` 同时读取 `mirrorX`、`mirrorY`，主台面与侧翼纵向交换后再旋转。
3. `CanvasBoard.pasteSelection` 异步等待 `gateFurnitureEdit`，复查空间、剪贴板身份和画布状态后写入。
4. `WorkstationSeat` 携带 `mirrorY`，后添加的程序化椅接收相同方向，不翻父工位 Group。
5. 新增独立 `e2e:recognition-paste`，避免依赖既有 `e2e-preview-drag` 的无关页面流程。

## TDD 与验证记录

家具新增测试均先在旧实现失败：Java 两项镜像确认、副本提示、镜像写入、紧凑复制、识别粘贴和椅位方向字段。

| 检查 | 实际结果 |
| --- | --- |
| `pnpm build` | 门洞撤回后重新执行并通过；保留项目既有 Node 版本、重复自动导入和大 chunk 警告。 |
| `test:furniture-footprint`、`test:auto-layout`、`test:white-model`、`test:furniture3d`、`test:layout-planning` | 门洞撤回后重新执行并全部通过。 |
| `test:obstacle-window`、`test:layout-channels`、`test:mixed-layout`、`test:layout-reference-task` | 门洞撤回前全部通过；撤回后另重跑 `test:obstacle-window` 通过。 |
| `e2e:multi-furniture` | 门洞撤回后重新执行并通过；含非法镜像、模块替换、紧凑复制/快捷键、直接与粘贴副本提示。 |
| `e2e:recognition-paste` | 门洞撤回后重新执行并通过；保持识别不写、取消后仅粘贴一次、迟到结果不覆盖。 |
| `e2e:space-obstacles` | 门洞撤回后重新执行并通过；原有自由门洞创建、移动、半径、换向、删除与刷新恢复通过。 |
| `e2e:channel-copy`、`e2e:delete-modules` | 通过。 |
| Java `OfficeLayoutValidationPolicyTest,RenderSpatialControlTest,RenderLayoutContextTest,RenderPreviewServiceTest` | 门洞撤回后重新执行，65 项通过，0 失败、0 错误。 |
| `e2e:furniture-modules` | 未通过：`:50` 读取到 `state=null`，在 `:123` 初始化阶段失败，未进入本次业务操作。模块替换改由 `e2e:multi-furniture` 直接覆盖并通过。 |
| `e2e:preview-drag` | 未通过：原脚本先在「家具吸附」入口等待超时，普通设计模式复跑又在「款式推荐」等待超时，未进入新增门禁场景。试探性脚本修改已全部还原；识别门禁由独立 `e2e:recognition-paste` 覆盖并通过。 |
| Browser 面板 | 只到真实登录页；未使用账号或绕过认证，未记为业务页面验收。 |

浏览器专项均使用模拟 API。未执行真实后端联调、独立 lint/typecheck、统一 CI 或全量回归；既有 `e2e:workflows`、`e2e:white-model` 失败记录不因定向通过而消除。

## 风险与交付

- 复制仍是有限确定性候选，不承诺任意拥挤空间必能找到解。
- 原有门洞仍可在自由位置创建；当前不提供强制贴墙或旧数据贴墙提示。
- 修复已更新到 PR #91，等待用户实测。

## main 合并记录

2026-12-12 将 `upstream/main`（`0299106e`）合并到当前分支，解决 `docs/status.md`、尺寸弹窗、白模预览和家具 3D 测试 4 处冲突：保留参考草稿编辑、S04 模板朝向和 main 的其他改动，同时保留正式家具双轴镜像、配椅 `mirrorY` 与识别粘贴门禁。参考草稿仅提供其实现支持的水平镜像。

合并后重新验证：前端生产构建；`test:furniture3d`、`test:white-model`、`test:layout-reference-task`、`test:mixed-layout`；`e2e:multi-furniture`、`e2e:recognition-paste`、完整 `e2e:preview-drag` 均通过。识别粘贴脚本改用 main 的紫色按钮直调识别入口。Java 定向加入 `OfficeLayoutReferenceControllerTest`、`QwenVisionClientTest`，共 107 项通过，0 失败、0 错误。


## 2026-12-14 PR #91 合并修复

- 复制、粘贴和镜像在写入前复用已保存通道规则。复制跳过通道内的候选，无法落位或镜像压占通道时保留原布局和画布修订。
- V 型会议桌的前后端占地先局部镜像再旋转，椅子活动区与垂直镜像同步，效果图立体参考统一轮廓点序后绘制可见侧面。座椅靠墙净空不足提示现场复核。
- 粘贴先核对来源空间与可落位条件，再决定是否询问取消参考原图识别。识别确认返回后重新核对当前画布及剪贴板。选中页面文字时保留浏览器原生复制。
- 整合主分支家具尺寸操作列、只读巡查、密集组号、描摹草稿保存及空间复核逻辑。尺寸弹窗保留单个复制、双轴镜像和批量尺寸的独立入口。

### 合并验证

- 前端冻结锁文件安装和生产构建通过。家具占地、家具 3D、白模几何、自动布局、布局规划和通道共六项前端逻辑测试通过。
- 十项模拟 API 浏览器回归通过，覆盖多家具、识别粘贴、角标、通道复制、管理员巡查、垫图描摹、原图预览拖动、白模、主流程和冒烟。多家具覆盖窄屏尺寸弹窗、避让通道、V 型桌碰撞和会议椅活动区。识别粘贴覆盖文字复制、跨空间与无空位时保留识别，以及有效粘贴的取消确认。
- Java 全量共 852 项，0 失败、0 错误、78 项按环境跳过。新增回归覆盖 V 型会议桌镜像前后及旋转后的碰撞、水平与垂直单轴镜像的参考图侧面。
- 浏览器通过模拟接口验证。真实数据、识别和生图服务联调及人工业务验收未执行。
