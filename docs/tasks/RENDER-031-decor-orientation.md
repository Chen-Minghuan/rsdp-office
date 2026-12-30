# RENDER-031 Gemini 装修底图＋已选商品朝向核对

2026-12-27，已实现并完成本地模拟验证，待真实成图验收。接续 [RENDER-021](RENDER-021-decor-render.md) 与 [RENDER-030](RENDER-030-unified-prompt-compiler.md)。

目标：仅 `gemini-nano-banana-3` 的装修选品模式在原三图后提交带 F 编号的平面核对图。图与提示词从同一份已保存家具快照推导使用方向，不依据商品照片猜测。历史记录按实际清单展示。

验收：核对旋转、镜像、特殊图例及多向桌，核对提交顺序、哈希、逐件提示词和弹窗；真实成图需另行授权后对照布局检查。

## 实现与验证

- 通过实际模型名派生 `decorOrientationPlan`，仅在 `DECOR_PRODUCTS` 下追加 `SEMANTIC_PLAN`。仍使用 `GUIDE_PRODUCT` 请求参数，后台从实际输入清单读取四图。提示词版本 `decor-orientation-v1`。参考图上限不足四张时拒绝提交。
- `RenderFurnitureOrientation` 先按图例区分使用侧，再应用本地镜像和画布顺时针旋转。箭头和逐件提示词使用同一规则。对桌和四人桌按坐人侧标记，横向 L 对桌两席同侧，Y 桌按三个凹口标记。未选款实例也进清单。无正面信息时仅标轴向。
- JDK 21：首轮 `Render*Test` 174 项，1 项旧模型能力字段数断言失败，1 跳过。更新断言并补充缺图和 旧异步供应商 上限测试后，`mvn -f backend/pom.xml test` 1186 项，1042 通过、144 跳过、0 失败、0 错误。模拟后台提交核对四图顺序、哈希、箭头像素和已选/未选实例提示词。
- 前端 `pnpm build` 和 `pnpm e2e:render-preview` 通过，模拟 API 覆盖 MiniMax 三图、切换 Gemini 后旧记录不误标及新任务图4展示。
- 未执行真实账号、供应商计费生图或业务验收。后续使用相向工位、不同朝向座椅及柜体逐件对照图4核验。
