# aosp-reader

通过 MCP 按需只读访问 [AOSP 官方源码](https://android.googlesource.com/)，搜索符号、比较版本、追踪 Java 调用链并生成带行号链接的时序图。无需下载整套 Android 源码。

## 快速开始

使用 Node.js 22 或 24，在项目根目录执行。最后一行适用于 Codex CLI。

```sh
npm ci --ignore-scripts
npm test
codex mcp add aosp-reader -- "$(command -v node)" "$PWD/server.js"
```

新建会话后试试下面的问题。其他 MCP 客户端使用 stdio，命令填 Node 的绝对路径，参数填根目录下 `server.js` 的绝对路径。

> 用 aosp-reader 追踪 Android 14 从 startActivity 到 Activity.onCreate 的调用链，画时序图，标出分支条件和官方源码链接。

对应的 `aosp_auto_trace` 请求只需两个端点。

```json
{"from":"startActivity","to":"Activity.onCreate"}
```

默认使用 `android-14.0.0_r1`。至少一个端点需带类名，另一端省略时沿用该类。自动追踪覆盖 `frameworks/base` 和按 manifest 发现的部分模块中的 Java/AIDL，结果是静态候选路径。遇到歧义请核对分支证据，未找到路径时先检查 [搜索诊断](docs/tracing.md#搜索诊断) 中的 `search.outcome` 和 `search.truncated`，再核对 `partial` 与 `errors`。

## 问题反馈

工具发现异常时，模型可调用 [aosp_feedback](docs/feedback.md)。默认 `confirm`，由支持表单的客户端展示脱敏预览并请求确认。没有令牌时只提供手动提交入口。源码查询不会自行发布 Issue。设置 `AOSP_FEEDBACK_MODE=off` 可关闭反馈。

## 文档与验证

- [使用参考](docs/reference.md) 包含工具参数、索引、续查和网络隐私说明。
- [调用链分析](docs/tracing.md) 说明分支、对象、置信度和跨进程调用的验证方法。
- `npm test` 运行离线测试。联网执行 `npm run test:live` 检查接口，或用 `npm run --silent test:extended > results.jsonl` 复现 [Android 14 的 28 条流程](docs/regression-1.6.0.md)。
- [v1.6.1 冻结引擎评测](docs/regression-1.6.1.md) 包含 Android 14 新增 30 条盲测、30 条配对反例、100 组随机重命名和性能基线。

实现分为 [MCP 接口](src/mcp)、[源码访问与索引](src/source)、[调用链分析](src/trace) 和 [反馈](src/feedback)。[离线测试](tests/unit) 与 [联网回归](tests/live) 分开维护。
