# LAYOUT-058 四人桌独立家具模块与图例

状态：实现与模拟验证完成，待用户实测
日期：2026-12-18
分支：`hxy/desk-four-person-module`

## 目标与边界

先补四人桌的独立家具模块与目录图例，对齐商品库「四人位职员台」的两种外形：柜子隐藏 2400、柜子不隐藏（中间外露 400 柜体）2800。两种外形在目录各一个图标，暂只做上述一个尺寸；对桌模块、续桌扩展、主续关系和选品匹配不在本轮。

## 实现约定

- `manualFurniture.ts` 职员桌目录新增模板：`desk-four-hidden`「四人桌（隐藏柜）」`2400×1200×750`、`desk-four-open`「四人桌（不隐藏柜）」`2800×1200×750`；均为一件家具、`seatCount: 4`。与其他职员桌一致自动生成 `-desk-only` 单桌变体。
- 新 `four-desk` 图例类型：整块矩形，横向中线虚线表示前后对坐；中间 400 宽柜条以 X 标识——隐藏柜用虚线（`reference-guide`），不隐藏柜用实线；上下各 2 个座位示意（左右两块 1200 台面各一前一后），缩略图 `viewBox` 为上下座位外扩。
- 轮廓/碰撞继续按整块矩形（与前端、后端既有矩形校验一致，不占空）。
- 3D 白模：`buildFourDesk` 隐藏柜为整块台面 + 桌下柜，不隐藏柜为左右两块 1200 台面夹中间 400 柜体；`workstationSeats` 为四人桌生成 4 把示意椅（上侧椅翻转朝向），兼容独立椅匹配。
- 后端：`OfficeFurnitureRelevance` 将两个模板映射为 `OFFICE_DESK`，使 2800×1200 四人桌能匹配四人位职员台并排除会议桌；`OfficeLayoutValidationPolicy.officeSeats` 对四人桌计 4 人（与 Y 桌计 3 人一致），固定套数仍按一件模块计。
- 未改动既有 L 图标合并、组规则、选品与报价链路。

## 验证记录

- `pnpm build`：通过（保留项目既有警告）。
- `pnpm test:furniture-footprint` / `test:furniture3d` / `test:manual-furniture-growth`：通过（含四人桌 2400/2800 模板尺寸、`seatCount=4`、`-desk-only` 座位数、矩形轮廓、4 个座位几何及 3D 占地）；另 `test:white-model`、`test:layout-planning`、`test:mixed-layout` 通过。
- `pnpm e2e:manual-desk-groups`：通过（职员桌目录现为 6 款，含两个四人桌；既有对桌/成组/扩展流程无回归）。
- `mvn -f backend/pom.xml test -Dtest=OfficeLayoutValidationPolicyTest,OfficeModuleRecommendationServiceTest`：通过（含新增四人桌 4 人计数、固定套数一件、2800×1200 匹配四人位职员台并排除会议桌）。
- 临时 Playwright 页面验证（模拟 API，已删除脚本）：画布上两个四人桌图例均显示 4 个座位、隐藏柜为虚线柜体、不隐藏柜为实线柜体；目录卡片完整显示名称与尺寸；页面无 console/page error。
- `e2e:furniture-modules`：仍停在既有旧「进入家具排版 →」入口（本轮未改该导航，详见 LAYOUT-057 记录），未记为通过；已同步其中目录计数 70→72 与新增目录项断言。
- 独立 lint/typecheck 与统一 CI 未配置，未执行；真实后端与人工业务验收待用户实测。

## 2026-12-18 对桌模块与左右续桌扩展

- 图例修正：四人桌横幅对坐虚线在柜体左右断开、不穿过柜体；隐藏柜虚线改用与对坐中线一致的 70/45 虚线段并加粗类样式，明显区分隐藏与外露柜体。
- 新增目录模块 `desk-pair`「对桌」（初名「对桌（隐藏柜）」，后按用户要求统一改名）1200×1200×750，`pair-desk` 图例、2 个上下座位（一前一后）、白模桌下隐藏柜、后端按 2 工位计数并映射办公桌匹配。对桌可独立作为主桌，也可作为四人桌的续桌。
- 四人桌（隐藏 2400 / 不隐藏 2800）与对桌均只显示左右加号，不提供上下对桌方向。四人桌左右加号按实际宽度贴边添加对桌模板作为续桌（单桌变体来源生成 `desk-pair-desk-only`，完整模板来源生成 `desk-pair`）；对桌自身左右加号继续添加对桌续桌。
- 续桌写入同一 `manualGroupId`，每张独立 `manualUnitId` 并记录 `manualParentId` / `row-left` | `row-right` 锚点；组两端保留开放加号，中间被占用方向不显示；连续数量通过右键批量弹层提交并按实际逐张贴边；组内 `manualDeskRole` 沿用现有左端主桌/其余续桌与可改选主桌规则。左右续桌、旋转后扩展和组复制/拆分沿用现有轮廓碰撞与组规范化。
- 验证：`pnpm build` 通过；`test:furniture-footprint`、`test:furniture3d`、`test:white-model`、`test:layout-planning`、`test:mixed-layout`、`test:manual-furniture-growth`（新增四人桌/对桌只显示左右加号、四人桌→对桌续桌、四人桌左右贴边、连续续桌、对桌自己的续桌、旋转后续桌、完整/单桌模板映射、续桌可改选主桌等断言）通过；`pnpm e2e:manual-desk-groups` 通过（目录 7 款）。Java `OfficeLayoutValidationPolicyTest`、`OfficeModuleRecommendationServiceTest` 通过（新增对桌 2 人计数与双人位匹配）。临时 Playwright 页面验证（已删除）确认图例中线避让、隐藏柜虚线、对桌 2 座位、UI 点击加号生成贴边续桌与主续标记、两端加号开放，页面无报错。`e2e:furniture-modules` 仍停在既有旧入口，未计通过。未提交，待用户实测。

## 2026-12-18 对桌图标更新

- 对桌目录名改为「对桌」，不再区分柜子是否隐藏。
- `pair-desk` 图例改为：外框矩形；右侧 400mm 宽柜体条（1200mm 宽时），内部以实线折线（从右上、右下两角汇聚到柜体条左边中点）表示柜子，不再使用虚线/交叉线区分隐藏状态；前后对坐虚线仅画在左侧台面区域，到柜体条为止不穿过柜体。
- 对桌座位示意与白模配椅居中到左侧台面区域（避开右侧柜体条）。
- 验证：`test:furniture-footprint`、`test:furniture3d`、`test:manual-furniture-growth` 与 `pnpm build` 通过；临时 Playwright 页面验证（已删除）确认对桌目录名、1200×1200 卡片、图标折线与虚线位置、2 个座位及画布显示，无页面报错。
- 四人桌 2400/2800 的中间柜体条同步改为两条竖边 + 两条折线（从右上、右下汇聚到柜体条左边中点），隐藏柜为虚线、不隐藏柜为实线；验证 `pnpm build`、前端三组脚本测试通过，临时 Playwright 页面验证（已删除）确认隐藏/不隐藏线条虚实与 4 个座位，无页面报错。

## 2026-12-18 柜体比例与续桌贴回重连

- 对桌右侧柜体条宽度改为沿用职员直线桌右侧柜体/折线比例：`min(w × 0.24, 340)`，1200mm 对桌约 288mm；对桌座位示意与白模配椅中心同步调整到左侧台面区域中点（456mm）。
- 手动拖动 `reconcileManualFurnitureMove` 增加“贴回重连”：拖动后脱组的独立桌件若落点与另一张可连接职员桌贴边（左右侧边），按与放置相同的接触规则重新编组并重算主续；四人桌与对桌只建立左右侧边连接，不参与上下对桌单元。原有“拉开后脱组、一次撤销恢复”行为不变。
- 验证：`test:manual-furniture-growth`（新增四人桌/对桌续桌拉开再贴回自动恢复组、主续与父级断言）、`test:furniture-footprint`、`test:furniture3d`、`pnpm build`、`pnpm e2e:manual-desk-groups` 通过；临时 Playwright 页面验证（已删除）确认对桌柜体 24% 比例与真实鼠标拉开/贴回后主续标签恢复，无页面报错。未提交，待用户实测。

## 2026-12-18 L 桌合并、对桌虚线柜体与直线桌合并对桌

- 手动目录移除「弧形职员L桌」卡片，只保留「职员L桌」（`desk-l` 更名为 `职员L桌`）；`desk-screen-l` 与 `desk-l-rounded` 模板仍保留，供自动布局与旧实例读取。新增 `manualCatalogHidden` 字段只从手动目录隐藏。
- 选品归类统一：前端 `manualFurnitureDisplayName` 将旧名称（弧形职员L桌/职员圆角 L 桌/职员 L 桌）统一显示为「职员L桌」，`catalogSelectionTemplateId` 将 `desk-screen-l` / `desk-l-rounded` 归一到 `desk-l`（保留 `-desk-only` 后缀），同尺寸 L 桌共用一个选品槽位；后端 `OfficeFurnitureRelevance` 将 `desk-screen-l` 改为与 `desk-l` 相同的 `OFFICE_DESK`，`selectionTemplateId` 用于 `sameModule` 与 `groupKey` 归并。
- 对桌（`pair-desk`）图例右侧柜体竖边与两条折线改为虚线（`stroke-dasharray: 70 45`）。
- 职员直线桌上下加号：`planManualFurnitureGrowth` 将原桌直接合并为一张对桌模块（宽不变、进深加倍；模板按来源选择 `desk-pair-desk-only` 或 `desk-pair`），不再新增第二张直线桌；独立直线桌合并后为独立对桌模块（无组角标/主续），行内直线桌合并保留原组与父子关系并沿用侧接主续规则。合并仍走实际轮廓碰撞校验、一次撤销；`growManualFurniture` 允许无新增件但有有效更新的合并计划。L 桌上下对桌仍按原规则生成两张 L 桌并支持镜像/同向组合。
- 验证：`pnpm build`、`test:manual-furniture-growth`（含目录 6 款、直线桌合并对桌尺寸/模板/独立与行内关系、L 桌同槽位选品分组）、`test:furniture-footprint`、`test:furniture3d`、`pnpm e2e:manual-desk-groups`（同步改为合并后 1 件对桌、续桌行主续与复制删除断言）通过；Java `OfficeLayoutValidationPolicyTest`、`OfficeModuleRecommendationServiceTest`（新增弧形 L 与 L 同模块计数与办公桌分类断言）通过。选品逻辑（意图识别、延伸位/主桌区分等）尚未改动。未提交，待用户实测。

## 2026-12-18 补齐对桌合并覆盖：Y 续桌、目录贴边与拖动贴回

- Y 臂/直线链末端续桌改为每张生成单件对桌模块（`desk-pair-desk-only` / `desk-pair`，1200×1200），沿径向按 1200mm 贴边，保留 `manualParentId`（首张 `y-arm-N`、后续 `y-chain`）、`manualFlowAngle`、`manualFlowStepMm`、`manualChainOrder` 与主续标记；不再生成两张分开的直线桌，右键数量按对桌张数计。
- `worldYChainTerminal` 同时识别新版单张对桌末端与旧版两张直线桌末端（按奇偶偏置还原对桌中心线）；旧版 Y 链路只读兼容、不自动改写，继续扩展时从原中心线末端追加新对桌模块。`yStraightPreview` 改为单张对桌预览参与碰撞判断。
- 共用 `planManualFurniturePlacement` / `straightPairMerge`：目录上下贴边放置与拖动贴回重连遇到两张未绑定商品的直线桌上下共边时合并为单张对桌模块（原桌保留 ID、被移动/放置件吸收），左右侧接与其他旧对桌单元保持原规则；任一方已选品时保留旧两件对桌单元，避免改动已绑定的商品/购物车数据。`reconcileManualFurnitureMove` 返回 `{ updates, removedIds }`，store 在一次 `objectUpdate` 中应用更新并移除被合并件，CanvasBoard 清理失效选中。
- 前端提示更新：Y 弹层选项「直线对桌」改为「对桌」，Y 加号标题与 store toast 文案同步。
- 验证：`test:manual-furniture-growth`（新增 Y 臂/链单张对桌位置、链路字段、数量、旋转镜像后继续、旧 Y 两张桌链路继续扩展、目录上下贴边合并、拖动贴回合并、已选品不合并等断言）、`test:furniture-footprint`、`test:furniture3d`、`pnpm build`、`pnpm e2e:manual-desk-groups`（Y 三臂 4 件、数量扩展 7 件、刷新持久化、目录上下贴边合并为单张对桌、Y 选品页扩展 1 张等）通过。未提交，待用户实测。

## 2026-12-18 职员L型对桌独立模块

- 手动目录新增独立模块 `desk-l-pair`「职员L型对桌」：1400×2800×750、2 人位，几何为两张 1400×1400 职员L桌上下镜像拼合（左侧通长台面 + 中部右侧横向台面），图例中间接缝为虚线并带参照虚线框；自动生成 `-desk-l-pair-desk-only` 无座椅变体供手动目录显示，座位与 3D 白模按上下各 1 座生成。
- 按用户明确要求，扩展规则沿用职员L桌而非对桌：`supportedKind` 将 `desk-l-pair` 归入 `l`，提供上下左右四向、镜像/同向组合与批量添加；行内新增件为独立单元并沿用主续规则。修复单件左右批量扩展以固定世界方向推进，避免镜像后第二步沿反向局部轴叠回源桌。
- 按实际凹形轮廓校验：前端 `furnitureFootprint.ts`、3D 模型、后端 `OfficeLayoutValidationPolicy` 与 `RenderPreviewScene` 统一使用两块矩形（左通长台面 + 右中段横臂），缺口可放椅、重叠拒绝；后端工位计数为 2、模板映射 `OFFICE_DESK` 参与选品匹配。
- 验证：`pnpm build` 通过；`test:manual-furniture-growth`、`test:furniture-footprint`、`test:furniture3d` 通过（含四向/组合/批量不重叠、镜像后缺口与重叠、2 座与 3D 占地）；`pnpm e2e:manual-desk-groups` 通过（目录 7 款、L 型对桌图例/虚线接缝/四向手柄/右键批量新增 2 张）；Java 定向测试使用临时修复副本 `pom.check.xml` 通过（`OfficeLayoutValidationPolicyTest`、`OfficeModuleRecommendationServiceTest`、`RenderSpatialControlTest` 含新增 L 型对桌用例），未改动当前损坏的 `backend/pom.xml`，临时副本已删除。`pnpm e2e:furniture-modules` 仍停在既有旧入口「进入家具排版 →」超时，未计通过。未提交，待用户实测。

## 2026-12-18 职员L桌上下直接合并为职员L型对桌

- 复用直线桌合并对桌逻辑：单张职员L桌向上镜像添加（数量 1）时，两张 L 桌轮廓正好拼成职员L型对桌，直接更新为一张 `desk-l-pair` / `desk-l-pair-desk-only`（进深加倍、模板/名称/翼宽保留、独立件不带组角标，行内合并保留原组），不再生成两张 L 桌；`planManualFurnitureGrowth` 返回更新件、无新增件，store 按合并提示处理。
- `planManualFurniturePlacement` / `reconcileManualFurnitureMove` 复用同一几何判定 `lPairMergeFromDesks`：目录上下贴边放置或单张 L 桌拖动贴回另一张 L 桌，两张轮廓与 L 型对桌凹形轮廓面积/包含关系一致时合并为单张对桌；旋转/镜像后的等价轮廓同样识别。同向、向下默认镜像形成外侧横条轮廓，或批量、旧版两张 L 桌对桌单元不强行合并，保持实际占地与兼容。
- 验证：`test-manual-furniture-growth`（新增 L 桌向上合并尺寸/位置/模板/独立组、四向扩展、旋转镜像八组合、向下默认不合并、同向不合并、目录贴边合并、拖动贴回 reconcile 合并、同排行内合并保留组、旧版两张 L 桌对桌继续扩展等断言）、`test-furniture-footprint`、`test-furniture3d`、`pnpm build`、`pnpm e2e:manual-desk-groups`（UI 向上镜像直接合并为 1 张、四向加号保留、移动 L 桌再贴回仍合并为对桌）通过。未提交，待用户实测。

## 2026-12-18 横向L型对桌合并、目录命名与排序调整

- 按用户截图确认：两张 L 桌左右镜像拼成顶部通长台面 + 中央翼板（图一）属于对桌，同向并排（图二）仍为主续桌。扩展 `lPairMergeFromDesks` 同时识别竖向/横向对桌轮廓，修复右侧镜像扩展直接合并为横向 `desk-l-pair`（2800×1400）；同向组合、向下/向左外侧横条轮廓、批量、旧版两张 L 桌对桌单元不强行合并；放置/拖动贴回同样识别横向贴边合并。
- 前端占地、图例（顶部通长 + 中央翼板、竖向虚线接缝、左右座位）、3D 模型/座位、后端 `OfficeLayoutValidationPolicy` 与 `RenderPreviewScene` 均支持横向 `desk-l-pair`（`w > h`）实际轮廓，后端定向测试通过（含横向 2 工位、缺口放椅/翼板重叠、预览形状与镜像）。
- 名称与目录调整：`desk-pair` 改名「职员直线对桌」（旧标签「对桌」显示归一）；四人桌不再区分隐藏/不隐藏柜，目录只保留一个「职员四人桌」2400×1200（`desk-four-open` 2800×1200 模板保留兼容并从手动目录隐藏，旧名称统一显示为「职员四人桌」）；目录顺序调整为直线桌、L桌、Y桌、直线对桌、L型对桌、职员四人桌，使两类对桌分别排在对应桌型下一行。
- 验证：`test-manual-furniture-growth`、`test-furniture-footprint`、`test-furniture3d`、`pnpm build`、`pnpm e2e:manual-desk-groups`（含目录新名称/顺序、横向镜像直接合并、同向主续、拖动贴回合并）通过；Java `OfficeLayoutValidationPolicyTest`、`RenderSpatialControlTest`、`OfficeModuleRecommendationServiceTest` 使用临时修复 `pom.check.xml` 通过，未改损坏的 `backend/pom.xml`，临时文件已删除。未提交，待用户实测。

## 2026-12-18 L桌批量镜像合并、加号固定与批量变换检查

- L 桌左右镜像批量扩展按相邻两桌轮廓逐对合并为横向 `desk-l-pair`（数量 3 → 2 张对桌，数量 2 → 对桌 + 单桌，数量 4 → 2 张对桌 + 单桌；多模块保留同一行组、主续与父级关系；同向批量不变）。
- 扩展加号移除 `title` 提示浮层；行/对桌加号位置继续跟随家具真实添加入口并随家具旋转定位，按钮本身保持正向、不参与旋转；Y 臂加号沿真实臂向。旋转预览（角度输入或尺寸弹窗旋转预览）期间对所有可扩展模块隐藏加号并取消扩展弹层，旋转提交/放弃后在确认位置重新显示。
- 批量操作检查：`rotateFurnitureGroup` 补只读拦截与通道占用校验（与镜像一致）；补齐 L 型对桌整组复制（关系重映射）、整组旋转/镜像、四人桌旋转/镜像/复制端到端断言。修复职员L型对桌 3D 模型竖向 `mirrorX` 未翻转台面侧向的问题并补 3D 断言。
- 验证：`test-manual-furniture-growth`、`test-furniture-footprint`、`test-furniture3d`、`pnpm build`、`pnpm e2e:manual-desk-groups`（含批量合并、无 title、直线/L/L型对桌/Y/四人桌/对桌旋转预览隐藏加号与确认后恢复、L 型对桌整组复制/旋转/镜像、四人桌变换、通道旋转拒绝）通过；`pnpm e2e:multi-furniture` 停在基线既有「拖动」文案断言（见 `docs/status.md` 既有记录），未计通过。未提交，待用户实测。

## PR #127 合并与评审修复

- 直线桌和 L 桌的对桌合并会核验原实例的自定义模块快照、显式高度和选品。不能用内置对桌保留原规格时，沿用两件配对，保留名称、模块快照、尺寸与高度。目录贴边、拖动贴回和加号扩展共用合并条件。
- 二维图例、白模、座位与前端占地共用 `lPairDeskGeometry`；Java 确认和效果图预览共用 `LPairDeskGeometry`。纵向 L 型对桌的侧翼宽取保存翼宽、宽度一半与进深四分之一的最小值。1400 × 1600 mm、保存翼宽 550 mm 时，图例及碰撞边界均为 400 mm。
- 浏览器回归覆盖 900 mm 高自定义桌对向扩展、撤销和重做，以及纵向对桌改尺寸后的小柜贴边摆放。前端占地、白模和 Java 回归使用同一组侧翼边界，验证贴边可放置以及跨入 1 mm 时拒绝。
- 前端生产构建、手动扩展、家具占地、3D、白模、排版规划和混合排版的六组纯逻辑检查通过。手动职员桌、空间拆分和主工作流模拟浏览器回归通过。白模模拟浏览器首轮在刷新后的排版入口超时，重跑通过。
- 启用隔离 PostgreSQL 的 Java 全量重跑 1,064 项通过，无失败、错误或跳过。首轮的项目需求摘要并发用例曾失败，重跑通过。最终版排版确认、空间渲染和模块推荐专项共 83 项通过。
- 目录模块和自定义模块的模拟浏览器脚本在基线和修复版均停在「进入家具排版」旧入口。模拟冒烟仍停在工具栏提示文案断言。人工业务验收未执行。
