# SPACE-003 空间结构树与空间编辑同步

## 需求

- 画布空间是图纸识别、空白手画楼层的唯一空间名单；空间结构树和「编辑项目与楼层」只按功能分区分组展示同一份空间，不另存独立副本。
- 重新识别/覆盖识别不增加重复空间：同名空间沿用原结构空间记录，不再生成带 ` (2)` 的旧副本；画布删除空间后结构树同步删除。
- 图纸识别楼层的结构树仍可「新增空间」，新增后为待画状态，点击或进入画布画出轮廓后自动绑定画布空间。
- 结构树内删除已绑定画布的空间时，画布空间连同其内对象、家具、选品清单一起删除；共享选品行按保留家具拆分；已锁定空间拒绝删除并保持原状。
- 文档手画楼层未绑定画布的规划空间保留；在画布删除已画空间后回到待画规划状态。
- 功能分区两边共用同一份项目级自定义分类：任一侧新增、改名、删除分区，或将空间移动到其他分区，另一侧同步显示；自动分组两路径沿用现有规则。
- 清理旧同步遗留的未绑定重复副本，修复现有项目无需重新识别。

## 实现

- `SpaceStructureCanvasSynchronizer.syncFloorFromCanvas` 先按 `structureSpaceId`、画布绑定 ID 匹配，再对非文档手画楼层按名称复用未匹配空间（含旧绑定的重识别场景）；删除画布已不存在的旧绑定记录与旧版同名/带序号未绑定副本，保留树内新增的待画规划空间；随后按画布顺序对齐空间名称、功能分区与排序。
- 新增 `deleteCanvasZones`：结构树删除已绑定空间时，在最新画布移除对应空间及其中对象、清理或拆分 `office_cart` 共享行，追加画布修订并轮换方案令牌；锁定空间抛出业务错误。
- `SpaceStructureService.save` 移除“绑定空间必须先到画布删除”的拒绝逻辑，按楼层调用画布删除同步。
- `SidebarSpacesForFloor` 将任意未绑定结构空间的 `pendingManual` 置为真，结构树删除按钮对所有空间开放并提示画布空间会一起删除；`ProjectSettingsDialog` 在结构保存删除绑定空间后刷新当前画布。
- 新增启动迁移 `20261222_space_structure_dedupe.sql`：清理非文档手画楼层中与最新画布同名或带 `(N)` 后缀重复的未绑定副本，并安全对齐绑定空间的名称、功能分区与排序。

## 验证

- 后端：`SpaceStructureServiceTest`（14 项）、`SpaceStructurePostgresTest`（15 项）通过；覆盖重识别复用/清理、保留待画空间、画布删除空间、结构树删除绑定空间联动画布与共享清单拆分、锁定空间拒绝。
- 前端：`pnpm build`、`node scripts/test-space-structure.mjs`、`node scripts/test-space-categories.mjs`、`e2e:space-structure`、`e2e:functional-zones`、`e2e:space-dialog-interaction` 通过（UI 为模拟 API）。
- 迁移 SQL 在临时 schema 中验证：删除同名/序号重复副本、对齐绑定空间名称并保留待画空间。
- 后端全量测试：1,110 项中 1 项环境错误（`LocalCatalogReaderPostgresTest` 删除 `pg_trgm` 被本地 `office` 公共 schema 索引依赖），其余通过；真实后端/数据库联调与人工业务验收未执行。
