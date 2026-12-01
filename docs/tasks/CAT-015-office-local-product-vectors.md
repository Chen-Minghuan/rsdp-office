# CAT-015 Office 本地商品向量

Office 工作区商品可以在「商品库」中选择「本地商品」进行描述或参考图搜款。公共库关闭时，搜款直接使用本地商品。目录继续支持原有名称、型号、分类和颜色查询。

## 入库与检索

- 单件保存、Excel 确认导入和历史商品使用同一批持久化的 Office 图片。后台读取已提交且仍显示的图片，每张图片和向量配置对应一个编码结果。同一图片的排序调整复用向量，换图产生新的图片 ID，移除的图片退出搜索并清理向量。领取任务使用数据库锁和超时，失败后会重试，保存走原有事务和回执。
- 复用 RSDP 的 DashScope `multimodal-embedding-v1` 模型，结果为 1024 维。Office 直接调用配置的编码服务，JPG、PNG 图片先采样并转为长边最多 1024 像素的 JPEG，WebP 沿用原格式。本地商品图和向量存于 Office，编码服务接收图片内容或当前查询描述。商品发布与审核沿用各自权限。见 [DashScope 多模态编码文档](https://www.alibabacloud.com/help/en/model-studio/multimodal-embedding-api-reference)。
- `POST /api/v1/products/browse/search` 传 `scope=local` 和描述或单张参考图，返回 `local-` 开头的查询 ID。ID 在当前实例有效 30 分钟，同时绑定发起用户和工作区。分页只传查询 ID。当前工作区按分类和颜色先筛选，再按名称／型号命中及任一当前商品图的最小余弦距离排序，最多返回 60 件。适用于公共库的筛选仍只作用于公共库。无可用向量或编码失败时，描述搜索沿用名称和型号匹配。
- 描述最多 120 字，JPG、PNG 参考图最多 10 MB，WebP 最多 3 MB。商品原有图片保存上限为单张 2 MB。

## 启用

PostgreSQL 16 需提供 `vector` 扩展。现有 Alpine 数据库可使用 `docker build -f backend/postgres-vector.Dockerfile -t rsdp-office-postgres-vector:pg16-alpine backend` 构建同发行版镜像。Docker Compose 可通过 `RSDP_OFFICE_POSTGRES_IMAGE` 选择带扩展的镜像。替换已有库镜像前备份并确认 PostgreSQL 主版本和系统发行版一致。镜像的扩展安装基础见 [pgvector 官方项目](https://github.com/pgvector/pgvector)。

设置 `RSDP_OFFICE_LOCAL_PRODUCT_VECTORS_ENABLED=true` 后重启 Office。编码服务使用 `RSDP_OFFICE_LOCAL_PRODUCT_EMBEDDING_URL`，默认是百炼原生多模态编码接口。`RSDP_OFFICE_LOCAL_PRODUCT_EMBEDDING_KEY` 可单独配置，默认沿用 `DASHSCOPE_API_KEY`。扩展或权限缺失时 Office 仍可启动并提供名称和型号搜索。可在 `office_product_image_embedding` 查询编码配置、有效向量数和下次尝试时间。

## 2026-11-27 验证

| 环境 | 结果 |
| --- | --- |
| Java 与前端构建 | Maven `package` 527 项，0 失败、0 错误、14 项环境门控跳过。`corepack pnpm build` 及带本机预览 API 地址的构建均通过。 |
| 模拟浏览器 | 商品筛选专项、工作流和 `MOCK_API=1` 冒烟通过。专项覆盖关闭公共库后的本地描述搜款和公共库筛选兼容。 |
| 真实索引 | 隔离 Office 和 PostgreSQL 通过真实 DashScope 验证手工保存、Excel 预览与确认、PNG/WebP 编码、文字及参考图查找、分类和颜色、不同工作区的查询重放、重启保留和换图。Excel 确认后自动编码，并通过参考图与颜色找到导入商品。 |
| 本机存量 | 先备份 Office 数据库，再安装并验证 PostgreSQL 16 Alpine 的 pgvector 0.8.6。Office 10 件商品中有图的 9 件已全部回填，13 张有效图均为 1024 维。本机配置已选用兼容镜像并启用向量处理。3002 预览已更新，后端确认保留登录要求。 |

生产部署待执行。
