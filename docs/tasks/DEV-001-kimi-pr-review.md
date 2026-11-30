# DEV-001 Kimi PR 自动初审

- 状态：已编码待验证
- 更新日期：2026-11-30
- 关联：[开发规范](../development.md)、[测试环境流水线](DEPLOY-006-test-auto-deploy.md)

## 目标与验收

首轮只审目标分支为 `test` 的 PR。非草稿 PR 新建、重新打开、转为待审或改以 `test` 为目标时，机器人可发一次 `Comment` 类型的 GitHub review。总结显示在 Conversation，有有效定位的问题显示在 Files changed。作者后续 push 不触发新一轮，维护者复核并决定是否合并。

## 启用和试跑

1. 在仓库 **Settings → Secrets and variables → Actions** 添加 `MOONSHOT_API_KEY`，使用 Kimi 开放平台的国内 API Key。工作流调用 `kimi-k2.6`，按开放平台用量计费。
2. 将 [发布工作流](../../.github/workflows/kimi-pr-review.yml) 和 [审查脚本](../../.github/scripts/kimi_pr_review.py) 合入默认分支 `main`，再将 [触发工作流](../../.github/workflows/kimi-pr-review-trigger.yml) 同步到 `test`。GitHub 从默认分支运行 `workflow_run`，PR 触发流程按目标分支 `test` 筛选。`test` 的 Jenkins 测试发布按现有配置运行。
3. 打开指向 `test` 的非草稿样例 PR。检查 Actions 中的 `Kimi PR review trigger` 和 `Kimi PR initial review`，然后到该 PR 的 Conversation、Files changed 核对输出。样例应能触发一个明确的回归，如删除已有边界校验，并由人工复核；测试该回归的样例 PR 无需合并。
4. 推送一个修订，确认没有再次触发模型。重新运行已发布的审查任务时，检查报告数量不增加。失败的审查任务可在 Actions 重跑，日志会标出缺失密钥或 API 状态。

[GitHub 工作流事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run) · [Kimi API 请求](https://platform.kimi.com/docs/api/chat)

## 实施范围

- 触发流程没有密钥和写权限。发布流程读取默认分支固定提交中的脚本，通过 GitHub API 取得 PR 差异。PR 内容只作为审查数据；发布流程不下载触发工作流的文件，也不运行 PR 代码。
- 每轮最多读取 GitHub 文件列表的前 100 个文件，总差异输入控制在约 80 KB，最多发布 8 条有效行内评论。总结注明覆盖范围和审查提交，二进制、过大的差异及 GitHub 未提供完整补丁的文件由人工检查。
- 评论行必须对应已送审差异中的新增行或删除行。若 GitHub 不接收行内定位，工作流将原提交的文件、行号和问题列在总结里。相同 PR 已有机器人初审后，即使重新打开也不会再次调用模型。
- 仓库若对 fork 工作流要求维护者审批，先在 GitHub 批准触发运行。机器人只提交审查评论；审查结果不作为必过检查。

## 验证记录

- `actionlint` 检查两个 workflow；`python3 -m py_compile .github/scripts/kimi_pr_review.py` 检查 Python 语法。
- `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s .github/scripts -v` 通过 6 项。模拟验证 PR 匹配、去重、总结和行内评论、补丁行号、缺 Key、差异竞态及行内评论回退。
- GitHub 与 Kimi 真实联调待执行。未运行业务构建、UI 回归、Java 或 CAD 测试，本次改动限 GitHub 审查流程。
