# 产品库三栏目录布局与收藏契约

更新日期：2026-12-30。实施与验证记录见 [CAT-026](../tasks/CAT-026-product-catalog-reference-layout.md)。

## 布局契约

`/products` 桌面端按“搜索与筛选 / 商品列表 / 自选组合与收藏夹”排列。`/products`、`/favorites`、`/products/local` 及 `/products/local/:productId` 不挂载 `AppSidebar`，因此不显示空间结构树、项目需求或项目侧栏入口；其他路由保留原工作区侧栏。

- 左栏继续使用 `form[aria-label="商品筛选"]`，包括显式搜索、描述/参考图搜款、分类和颜色、全部筛选、刷新、清空条件及智能搜款状态。
- 中栏继续使用 `ProductCatalogGrid`、`ProductCatalogCard` 和完整分页。商品列数由 container query 按实际中栏宽度决定，不能按整个视口写死列数。
- 右栏使用真实组合、个人/项目收藏和选品上下文，不能用样板静态数据替代。
- 三栏桌面高度按容器顶部到窗口底部计算；右栏及收藏内容内部滚动，不超过视口。

## 商品滚动与自动容量

桌面 `.catalog-main` 是纵向 Flex：

1. `.catalog-product-scroll` 占剩余高度并独立滚动；
2. `.catalog-pagination` `flex: none`，固定在中栏底部；
3. 页面、商品滚动区、分页及右栏底部统一白底。

自动每页容量必须读取商品滚动区的 `clientHeight` 和实际网格尺寸，不能再用右栏高度反推商品容量。布局键使用滚动容器外框宽度与窗口高度：外框包含滚动条，避免滚动条显隐被当成布局变化；搜索提示引起的临时内容高度不触发重新分页。`getBoundingClientRect()` 已包含文档滚动位置，不重复减 `scrollTop`。布局、筛选或宽度变化后沿用现有调度和缓存规则重新测量。

选品搜索的 URL 同步期间必须抑制 watcher 自动加载，只保留显式请求，直到路由 watcher 刷完。相同关键词、当前第 1 页且未退出推荐模式的重复 Enter 直接复用当前结果。`e2e:catalog-selection` 使用 `.output` 自起生产服务，修改后必须先重新 build 再验证。

`≤1024px` 时取消固定三栏高度和商品内部滚动，恢复筛选、商品、组合、收藏的纵向自然文档流。Flex 子项必须 `flex: none` 并显式拉伸，否则桌面固定高度和 shrink 会造成筛选内容外溢、商品分页覆盖按钮。

## 高级筛选

`ProductAdvancedFilterDialog` 仍是唯一高级筛选状态源。桌面打开时占用左栏并暂时隐藏快捷筛选，不增加第四条 Grid 轨道，也不覆盖商品或右栏；关闭后恢复快捷筛选。

高级筛选打开时左栏最小宽度为 320px。平板保留固定抽屉，手机为全屏弹层，Esc 和原关闭/完成按钮继续可用。

## 左右栏尺寸调整

`useHorizontalPanelResize` 是空间编辑右栏和产品库左右栏共用的横向 resize 契约：

- `side: left` 向右拖增宽，`side: right` 向左拖增宽；
- 使用 Pointer Capture，只处理主按键和启动时的 pointerId；
- 在手柄上接收 move/up/cancel/lostcapture，窗口 blur 和组件卸载必须停止；
- 停止时先清状态再释放捕获，避免 lostcapture 重入；恢复拖动前的 body cursor/user-select；
- ArrowLeft/ArrowRight 步进 16px，Shift 为 48px，Home/End 到边界；
- `canResize` 变 false 时立即终止拖拽。

产品库左栏通常 180–400px、高级筛选至少 320px；右栏通常 280–480px。两者还受视口一半及中栏至少 320px 的限制。宽度状态归三栏页面所有，不再由 `ProductComboPanel` 单独维护，也不写入 localStorage。

`≤1024px` 移除左右宽度手柄。组合/收藏之间的高度分隔条仍在桌面提供 16px 方向键步进、Home/End 边界和双方 120px 最小高度，窄屏同样禁用。

## 收藏夹事实源

`ProductCatalogFavorites` 读取完整个人文件夹、每个文件夹的商品、组合 membership 和项目收藏，不依赖当前商品页收藏切片。

- 个人商品和组合都可以属于文件夹；组合 membership 使用独立后端表。只有个人组合列表需要逐项 GET `favorite-folders`，项目组合直接使用 `projectFavoriteIds`，所以旧后端缺少该 GET 路由时只会在个人收藏暴露 404；应先核对运行 JVM 是否已重启加载新 class。
- 文件夹名称表示分组；条目标签独立存于 `office_favorite_tag`，以 `user_id + item_type + item_id + tag` 为主键，商品和组合分别使用 `PRODUCT` / `BUNDLE`。
- 新建分组、移动、取消收藏全部走真实 API；标签通过 `GET /favorites/tags` 和 `PUT /favorites/tags/{itemType}/{itemId}` 读写，保存前校验当前账号的个人收藏所有权。项目收藏仍校验项目成员权限。
- 批量写操作顺序执行，失败不抹掉已完成写入；重新回源并明确提示部分成功。
- 收藏读取、完整编辑弹窗、组合列表、保存队列、选品弹窗和 render 轮询都使用请求序号、原操作 scope 与 `sessionGeneration` 防止账号/项目切换后的迟到响应覆盖新上下文；换号先清空旧条目、弹窗、busy 和保存队列，再加载新账号。
- 收藏变化同时刷新组合列表，保证组合卡与右栏收藏状态一致。

案例、空间没有既有收藏数据源时只显示真实空态，不添加演示收藏。

## 收藏中心、编辑与标签

产品库“打开收藏中心”在顶栏下显示覆盖工作区，不跳入带空间工作树的页面。桌面为左侧范围/分组、中间条目、右侧详情三栏；窄屏纵向排列。底层三栏设置 `inert` 时，覆盖层不能位于该 inert 子树内，否则收藏中心自身也无法点击。关闭后保留原产品库搜索、筛选、页码和组合上下文。

原 `/favorites` 页面继续承担完整收藏中心路由、多分组草稿和跨项目操作；产品库覆盖层与它使用同一后端事实源，不复制业务数据。

右栏和中心条目的“编辑”都直接打开 `FavoriteFolderDialog`，不再先显示单分组“编辑收藏”中间弹窗。商品沿用原 `open()`；组合使用 `openBundle()`，个人文件夹通过组合 membership GET/PUT 读取和保存，项目收藏通过组合 favorite API 加入/取消。组合项目状态从 `projectFavoriteIds` 回显，不请求商品的项目收藏状态接口。旧组合 `personalFavorite=true` 但 membership 为空时，个人编辑默认勾选默认文件夹，与右栏默认分组语义一致。

新增个人收藏使用 `PersonalFavoriteGroupPicker`：商品卡和组合卡传入触发按钮，浮层读取真实 folder 列表，显示名称与条目数，选择后写入该商品/组合的 folder membership。浮层按视口边界定位，滚动和缩放时重新跟随锚点；Esc 与外部点击关闭，只有可见时才消费 Esc，卸载时清理全部监听器。完整收藏弹窗继续负责多分组和项目收藏。

右栏与收藏中心均保留分组展示。条目的“＋标签”以顿号或逗号分隔多个独立标签，trim、去重后保存；标签选项同时汇总原有分组标签和新增独立标签，筛选兼容 folder membership 与 `item.tags.includes(tag)`，不能在升级后隐藏旧标签。编辑已有收藏时把现有标签带入输入框，允许继续追加。相同收藏在多个分组出现时共享独立标签；最后移出个人收藏、删除组合或商品分组产生孤立标签时，后端同步清理。每个收藏最多 20 个标签，单个标签 trim 后最多 30 字符。

收藏中心左栏统一排列内容类型、收藏标签和收藏分组，中间只保留搜索与条目列表。新增项目收藏复用锚点浮层，只列出可访问项目，不显示个人收藏页签；已收藏项目仍保留完整编辑/取消入口。

收藏标签、移动/移除、组合图片等业务原生 `dialog` 必须显式 `margin: auto`，避免 Tailwind/Preflight 的零外边距把弹窗放到左上角；窄屏还需限制最大高度并允许内部滚动。高级筛选是左栏工作面板，不套用视口居中。

组合收藏条目禁用首图悬浮预览，点击后打开整组图片弹窗，列出所有商品、规格、数量和详情链接。`ProductImagePreview.hoverPreview=false` 只关闭悬浮预览，不改变普通商品卡和其他图片入口。

## 组合 AI 效果图

组合第六格是真实 AI render 入口。任务记录绑定组合和商品内容，状态与图片由受所有权保护的 API 读取。

- provider 配置校验先于商品理解及生图调用；
- 显式点击才提交，`clientChangeId` 防重复提交；
- 提交租约和 revision 复核用于崩溃/并发保护；准备完成后必须通过带 `render_id + status='PREPARING'` 条件的数据库更新才能进入收费提交，旧任务即使迟到恢复也不能调用 provider；
- 相同 `clientChangeId` 的并发 reserve 冲突必须回读并恢复原任务；provider 提交异常统一提示“结果未知，先核对平台”，不能笼统引导立即重试；
- 生图调用统一走 `RenderImageModelResolver` / `RenderImageModel`；`GET /product-bundles/render-models` 返回可用模型，组合弹窗默认不选，新建请求必须显式提交 `model`，不得自动采用列表首项或切换备用地址；同步模型进入共享 `RenderTaskScheduler`，异步任务把提交时的 `format + modelName` 写入 `manifest_json.modelRoute`，轮询必须同时核对历史 `provider_base_url`，配置变化时不得用新配置查询旧任务；
- `itemsHash` 只包含商品 ID、规格 ID、数量；重命名不作废，商品内容变化作废；
- 副本不继承原组合 AI 图。

模拟 UI 中的图片和任务只证明前端状态链路，不能作为真实 provider、计费或正式生图质量验收。
