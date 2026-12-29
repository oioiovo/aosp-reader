# 使用参考

## 安装

使用 Node.js 22 或 24，在包含 server.js 的目录执行以下命令。需要支持 ast-grep 原生预编译包的平台。本项目在 macOS 和 Node 24 验证。

```sh
npm ci --ignore-scripts
npm test
npm run test:live
codex mcp add aosp-reader -- "$(command -v node)" "$PWD/server.js"
codex mcp get aosp-reader
```

已注册的机器无需重复添加。新建会话加载工具，必要时重启客户端。目录和 Node 路径应保持稳定，移动后需重新注册。移除用 `codex mcp remove aosp-reader`。其他 MCP 客户端选择 stdio，command 填 node 的绝对路径，args 填只包含 server.js 绝对路径的数组。npm start 只启动连接进程，没有交互界面。离线单元测试用 npm test，联网集成测试用 npm run test:live，后者在历史接口要求登录时会单独报告。

## 向 AI 提问

> 用 aosp-reader 查看 API 34 的 android.app.Activity，提取 onCreate 的重载，核对源码后解释生命周期。每个结论附官方行号链接。

> 比较 android-13.0.0_r1 和 android-14.0.0_r1 的 frameworks/base/core/java/android/app/Activity.java，只总结 diff 中实际看到的差异。

> 只对 Activity.java 和 Instrumentation.java 建索引，列出 startActivity 的调用者和被调用方法。确认同名调用的对象类型，标出未证实的推断。

## 参数和结果

ref 接受明确的 refs/tags/android-14.0.0_r1、android-14.0.0_r1、refs/heads/main。14 和 api-34 是 Android 14 首个 r1 标签的简写，API 21–37 整数映射仅作便利入口。要指定补丁版本请使用完整标签。精确提交用 repo 和该项目的 SHA，省略 repo 时 SHA 指向 manifest 仓库。推荐固定标签，分支可能移动。

省略 repo 时 path 为完整工作区路径，例如 frameworks/base/core/java/android/app/Activity.java。指定 repo 为 platform/frameworks/base 时，path 改为 core/java/android/app/Activity.java。Manifest 解析支持 default、project、include 和最长路径匹配，不模拟 repo 的所有语义。遇到移除或扩展项目的覆盖规则时需明确给出仓库和修订。结果作为 JSON 文本返回，行号从 1 开始。

|工具|示例参数或说明|
|---|---|
|aosp_versions|{"filter":"android-14.0.0_"}，按标签子串筛选|
|aosp_projects|{"ref":"14","filter":"frameworks/base"}|
|aosp_resolve|{"ref":"14","className":"android.app.Activity"}，检查常见 Java、Kotlin、AIDL 文件名。自定义 roots 可指定源码根。直接传 path 仅映射，不检查存在性|
|aosp_list|{"ref":"14","path":"frameworks/base/core/java/android/app"}|
|aosp_read|ref、path、start、count，每页默认 60 行，上限 150 行或约 18000 字符，超长单行截断|
|aosp_find|ref、path、query，区分大小写的单文件字面量匹配，含注释，每页 30 行|
|aosp_symbol|ref、path、可选 query 精确名称。body=true 读取本页第一项定义，长方法按 end 用 read 续读|
|aosp_search|ref、query、扫描范围，mode 取 text 或 symbol|
|aosp_references|同上，mode 取 references（含声明）或 calls（调用）|
|aosp_index|ref 和扫描范围，建立进程内定义及调用索引|
|aosp_lookup|ref、mode 和可选 query。files 列索引覆盖，definitions 查定义，incoming 查谁调用它，outgoing 查它调用谁|
|aosp_diff|ref、path、toRef，可用 toPath 指定移动后的文件。两端文件均须存在。统一差异每页 80 行，单行最多 500 字符|
|aosp_commit|{"ref":"14","repo":"platform/frameworks/base"}，读取提交和父提交|
|aosp_log|ref、path 或 repo、limit，可把 next 传给 cursor|
|aosp_blame|ref、path、start、count，返回与区间重叠的归属块|

普通分页将 next 传回 offset，read 和 find 传回 start。源码和注释都是待分析的数据。语法分析通过 ast-grep 和 Tree-sitter 支持 Java、Kotlin、C/C++ 常见定义和调用。位置来自语法树，不解析重载、继承、动态分派或 Binder 跨进程路由，同名结果需要用源码核对。parseErrors 或 partial 表示解析或容量限制可能影响完整性。

## 可续查的扫描

对 aosp_index 传入以下对象，随后调用 aosp_lookup 查询同一 ref。

```json
{
  "ref":"14",
  "files":[
    "frameworks/base/core/java/android/app/Activity.java",
    "frameworks/base/core/java/android/app/Instrumentation.java"
  ]
}
```

```json
{"ref":"14","mode":"outgoing","query":"startActivity"}
```

也可传 roots 目录数组或单个目录 path。global=true 从 Manifest 的全部项目开始，成本很高，默认不启用。扫描依次访问各目录和文件，默认扩展名 java、kt、c、cpp、cc、h、hpp。文本搜索可传 extensions 扩展到 aidl、xml 等。budget 每页默认 8 个任务，上限 24。返回 cursor 时，对同一个工具只传 {"cursor":"返回的值"}。游标一次性使用，15 分钟有效，最多保留 8 个。遇到 HTTP 429 请稍后续查。每页检查 errors、parseWarnings 和累计 failed。exhausted 只表示队列已清空。

全局扫描没有预建的全量索引。请优先缩小目录或文件范围。索引按版本分组，最多保留 500 个文件、10 万个定义和调用，超限淘汰旧条目。单文件索引限制 200 万字符、5000 个定义、10000 个调用。使用 lookup 的 files 核对实际覆盖范围。重启会丢失所有索引和游标。

## 网络与隐私

- Gitiles 按整文件下载再裁剪，单次响应上限 8 MiB（含 Base64），只读 UTF-8 文本。单次 HTTP 超时 15 秒，普通工具网络预算 45 秒，自动追踪 115 秒。仅请求固定官方域名并禁止重定向。
- 进程缓存最多 100 项、约 32M 字符，标签链接缓存 15 分钟，其他链接 60 秒。自动追踪额外缓存最多 80 份解析结果（含用于按需构图的方法文本）。索引另存于内存，含短源码预览。客户端可能记录工具返回内容。关键词匹配在本机进行，仓库、版本、路径会发送给官方。
- 本次匿名测试中 +log 和 +blame 均要求登录。若已有官方允许的访问凭据，可在服务的安全启动环境中设置 AOSP_AUTHORIZATION 为完整 Authorization 请求头值。该值将用于官方域名下的所有请求。不要把凭据写入聊天、源码或提交到配置库。认证后是否有权限由服务端决定。未授权时仍可读取 commit 和 diff。
