# WORKSPACE-009 顶部导航图标化与提案册入口

## 2026-12-16 全案清单改名、提案册占位与数据录入员入口调整

- 需求：顶部导航改为图标在上、文字在下；普通工作区账号按「产品库 → 项目工作台 → 空间编辑 → 提案册 → 全案清单」排序，其中提案册为新增占位入口，原「项目清单」统一改名「全案清单」。数据录入员顶部导航只保留「产品库」，不再单独提供「商品录入」按钮与界面入口；登录和受限路径默认落到产品库，本地商品管理页 `/products/local` 保留并从产品库的「管理本地商品」进入。文案改名同步覆盖页面提示、跳转按钮、报错文案与测试脚本。
- 实现：
  - `useWorkspaceNavigation.ts` 重排 5 项导航、新增 `/proposal-book` 提案册链接与高亮判断，改名 `全案清单`；`AppTopbar.vue` 改为图标+文字布局，普通账号显示 5 项，数据录入员只保留产品库并调整 logo 返回地址。
  - 新增 `TopbarNavIcon.vue`（沙发、宫格、房子、播放方框、圆圈 ¥ 内联 SVG）和 `proposal-book.vue` 占位页（提案册 · 功能敬请期待）。
  - `login.vue` 与 `auth.global.ts` 将数据录入员落点由 `/products/local` 改为 `/products`；`RenderPreviewDialog.vue`、`canvas.vue`、`quotes.vue`、`cartLineReduction.ts` 及后端 `OfficeProposalConfirmationService`、`ProjectQuotationService`、`OfficePriceStream` 的提示文案统一改名 `全案清单`。
  - 更新相关 e2e 脚本中的导航名、跳转文案与数据录入员落点断言，并新增 `scripts/e2e-topbar-nav.mjs`、`package.json` 的 `e2e:topbar-nav`。
- 验证：
  - `pnpm build` 通过。
  - `e2e-topbar-nav` 通过：5 项顺序/文案/图标在上、提案册占位页与高亮、全案清单改名、数据录入员仅产品库入口、根路径落点与产品库内「管理本地商品」入口。
  - `e2e-data-entry`、`e2e-sidebar-collapse`、`e2e-quotes`、`test-cart-line-reduction`、`test-proposal-customer-comment`、`git diff --check` 通过；后端 `mvn -DskipTests compile` 通过。
  - 真机截图核对桌面普通账号、提案册占位页、数据录入员与 390px 窄屏导航。
  - `e2e-workflows` 在既有用例等待的「进入家具排版 →」按钮处失败（当前主分支空间核对页已无该文案），`e2e-smoke` 在既有用例等待的「选择 / 缩放」按钮处失败（当前主分支工具栏已无该控件），两者均为基线既有断言漂移，与本次顶部导航改动无关；真实后端/账号与人工业务验收未执行。

## 2026-12-16 移除侧栏导入记录入口

- 需求：左侧栏不再显示「导入记录」入口（普通账号与数据录入员账号均移除），页面路由保留。
- 实现：`AppSidebar.vue` 删除「导入记录」导航链接及未使用的 `isProjectOverview`；`/products/import-records` 页面继续保留。
- 验证：`e2e-topbar-nav` 增加普通账号与数据录入员侧栏均无「导入记录」入口断言；`e2e-product-filters`、`e2e-project-floors`、`e2e-workflows` 改为通过路由跳转进入导入记录页并移除入口显示断言。基线构建先失败，移除后重建通过。

## 2026-12-16 顶栏用户信息

- `AppTopbar.vue` 在「全案清单」右侧复用 `AppUserSession`，`AppSidebar.vue` 移除原侧栏账号入口；窄屏账号信息与导航分行，数据录入员同样显示账号信息。
- `AppUserSession.vue` 新增 `topbar` 展示变体：菜单向下并与触发器右对齐，应用只挂载这一处账号菜单；权限门控、菜单内容、徽标加载与退出登录逻辑继续共用，弹层使用唯一 ID 并沿用既有测试标识。
- `e2e-topbar-nav` 增加账号名、全案清单右侧位置、菜单入口、向下 8px 定位、Esc 焦点归还及 390px 无横向溢出断言；`e2e-account-center` 改用顶栏浮层定位，`e2e-project-floors` 断言侧栏不再显示用户信息。
- 验证：`pnpm build`、`e2e:topbar-nav`、`e2e:account-center` 与 `e2e:project-floors` 通过（浏览器使用本机 Chrome，API 均为模拟）；`git diff --check` 通过。真实后端、真实账号与人工业务验收未执行。

## 2026-12-17 双轴审查修复

- 顶栏账号迁移时不得删除原设计上下文行。已恢复项目/楼层上下文、图纸文件名、「查看空间模板」入口，以及全案清单侧栏收起后的「项目导航」展开把手；新增顶栏排序下该行使用 `order-5`，不覆盖导航与账号菜单。
- `e2e:project-floors` 和 `e2e:sidebar-collapse` 修复前分别在 `workspace-topbar-context`、`sidebar-expand-handle` 等待处失败；恢复后两项均通过，`e2e:topbar-nav`、`e2e:account-center` 复测通过。生产构建通过，API 为模拟；真实账号与人工业务验收未执行。

## 2026-12-17 移除顶栏设计上下文行

- 需求：用户手动修改 `AppTopbar.vue`，移除顶栏第五行设计上下文区域，包括项目/楼层上下文、图纸文件名、「查看空间模板」入口，以及全案清单侧栏收起后的「项目导航」展开把手。顶栏仅保留品牌、主导航、用户信息与管理员巡查徽标。
- 影响：`/proposal` 桌面端进入与刷新仍默认收起侧栏，且不再提供展开入口；空间模板仍可从空间核对右栏「生成空间模板 / 查看空间模板」打开，画布与侧栏内容不受影响。
- 测试：`e2e-topbar-nav` 与 `e2e-workflows` 改为断言顶栏不存在 `workspace-topbar-context`、模板入口与 `sidebar-expand-handle`；`e2e-proposal-quote` 等待切层改用方案页楼层选择器的 `data-floor-id`；`e2e-sidebar-collapse` 移除展开把手交互断言，改为核对全案清单侧栏保持收起且不渲染展开/收起控件。
- 验证（2026-12-17，工作区 `zwx/feat-appearance`，前端生产预览 + 模拟 API）：`pnpm build`、`pnpm e2e:topbar-nav`、`pnpm e2e:sidebar-collapse`、`pnpm e2e:proposal-quote`、`pnpm e2e:workflows`、`pnpm e2e:project-floors` 与 `git diff --check` 通过。真实后端联调、真实账号与人工业务验收未执行；未提交。

## 2026-12-21 顶栏账号入口紧凑布局

- `AppTopbar.vue` 收窄顶栏 `AppUserSession` 宽度为 `w-36 sm:w-40 md:w-44`；`AppUserSession.vue` 触发器改为两端对齐并将头像移到用户名右侧，`topbar` 变体浮层宽度改为与触发器宽度一致（仍受视口宽度限制并保留右侧对齐与 8px 间距）。
- 测试：`e2e-account-center.mjs` 浮层宽度断言改为与账号入口宽度一致，并新增头像位于用户名右侧且在入口范围内的布局断言；`e2e-topbar-nav.mjs` 继续覆盖桌面菜单位置、Esc 焦点归还与 390px 窄屏无横向溢出。
- 验证：`pnpm build`、`pnpm e2e:account-center`（生产预览 + 模拟 API）、`pnpm e2e:topbar-nav`、`pnpm e2e:workflows` 通过；真实账号与人工视觉验收未执行。
