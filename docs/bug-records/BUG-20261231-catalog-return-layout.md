# BUG-20261231 商品库返回布局空白与导航下划线失效

日期：2026-12-31
分支：`hxy/catalog-filter-pagination`
范围：商品库三栏布局、顶部导航选中态（纯前端）

## 现象

1. 离开产品库再点回产品库，页面下方出现一大片空白，只有改变窗口大小（如退出全屏）才恢复满屏。
2. 顶部导航选中项按参考原型应显示「淡紫底 + 紫字 + 紫色下横线」，实际只有淡紫底紫字，没有下横线。

## 根因

1. `pages/products/index.vue` 的 `updateCatalogViewportHeight()` 用 `window.innerHeight - catalogSplit顶部位置 - 20` 计算三栏高度，但只在 `onMounted` 与 window `resize` 时执行。`.catalog-split` 位于 `v-if="!catalogStatusReady"` 的 `v-else` 分支内，SPA 返回产品库时 `catalogStatusReady` 初始为 `false`，`onMounted` 执行时 split 尚未渲染，函数提前 `return`，`catalogViewportHeight` 一直停在默认值 680px，三栏只有 680px 高，下方留白；`resize` 后重算所以恢复。`app.vue` 使用 `<NuxtPage :key="pageKey">` 且没有 `KeepAlive`，每次返回都是全新组件实例，因此必然复现。
2. `app/assets/css/main.css` 有全局重置 `*, *::before, *::after { border-radius: 0 !important; box-shadow: none !important; }`。参考原型用 `box-shadow: inset 0 -2px 0` 画下横线，在这里被强制清掉。

## 修复

1. 高度重算改为响应式：`watch` 监听 `catalogSplit` 及影响顶部偏移的状态（`catalogStatusReady`、`localOnly`、各类提示与加载状态），`flush: 'post'` 并在回调中 `nextTick(updateCatalogViewportHeight)`，保证 split 与上方提示区渲染完成后重算；保留 `resize` 监听与原高度公式，1024px 以下仍走 CSS 自适应。
2. 下划线改用伪元素：`.topbar-link { position: relative }` + `.topbar-link[aria-current='page']::after { content:''; position:absolute; left/right/bottom:0; height:2px; background:var(--color-accent) }`，不使用 `box-shadow`，也不与全局规则 `!important` 对抗。

## 验证

- `frontend/scripts/e2e-workflows.mjs` 新增回归：进入产品库 → 离开 → SPA 返回（全程不改视口），断言三栏实际高度与 `innerHeight - top - 20` 误差 ≤ 2px、分页区紧贴商品区底部。修复前该断言必然超时。
- `frontend/scripts/e2e-topbar-nav.mjs` 新增断言：选中项 `::after` 已生成、高度 2px、颜色为 accent 紫，其余 5 个入口无下划线。
- `pnpm build`、`e2e-workflows`、`e2e-topbar-nav`、`e2e-product-filters`、`e2e-catalog-selection`、`e2e-product-combos` 均通过。

## 关键收获

- 依赖 DOM 测量的布局值必须跟随目标元素的渲染时机重算，只在 `onMounted`/`resize` 测量会在 `v-if` 分支与 SPA 往返下失效。
- 本项目全局 `box-shadow: none !important` 会静默吞掉阴影式下划线/边框效果，此类视觉需求优先用伪元素或 `border`；同理全局 `border-radius: 0 !important` 下，需要圆形（如颜色色块）时必须显式 `border-radius: 50% !important`。
