# SPACE-005 文档解析楼层功能分区排序

## 需求

- 用户不上传图纸、在空间结构树上传文档并解析出的楼层，其文档解析功能分区（自定义功能分区）排在内置五类（办公区、会议区、接待区、后勤区、其他区）前面。
- 非文档解析楼层保持原顺序：内置四类在前、自定义居中、其他区最后。
- 排序在房间设置功能分区下拉、结构树分组/空间下拉、全案清单分组中保持一致。

## 实现

- `spaceCategories.ts`：`functionalZoneOrder` 与 `displayCategoryOptions` 支持 `customFirst`，自定义分区优先、内置五类顺序保留、「其他区」仍固定最后；默认行为不变。
- `SpaceReview.vue` 房间设置下拉按当前楼层 `spaceMode === 'DOCUMENT_MANUAL'` 启用自定义优先。
- `spaceStructureDraft.ts`：草稿楼层保留 `spaceMode`，文档解析合并后标记为 `DOCUMENT_MANUAL`；`groupSpacesByFunctionalZone` 支持 `customFirst`。
- `SpaceStructureTreeEditor.vue` 按楼层模式分组并排序功能分区下拉；`proposalZoneGrouping.ts` 与 `proposal.vue` 全案清单及空间搜索按楼层模式使用自定义优先。

## 验证

- `node scripts/test-space-categories.mjs`、`test-space-structure.mjs`、`test-proposal-zone-grouping.mjs` 通过（含新增自定义优先排序断言）。
- `pnpm build`、`e2e:space-structure` 通过；真实页面视觉核对与人工验收未执行。
