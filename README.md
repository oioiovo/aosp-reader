# aosp-reader 1.4

## 1.4 · 仅输入两个方法名

调用 `aosp_auto_trace`，或省略 files 调用 `aosp_trace`。以下请求不需要版本、仓库、路径、行号或中间节点。

```json
{"from":"startActivity","to":"Activity.onCreate"}
```

默认 android-14.0.0_r1。推荐两个端点均写 Class.method。单个裸方法名沿用另一个端点的类名，两个都省略类名会提示歧义。可选 ref、line、toLine 用来固定版本、入口与终点重载。成功返回 found、edges、traceId，可继续用 aosp_cite 和 aosp_diagram。每条边含调用行 site、目标 definition、静态接收者类型 inferred，跨边界会附 AIDL、消息常量或回调装入位置。使用 `node auto-live.js > report.md` 可复现联网验证，诊断输出写到 stderr。

### 复现 13 条 Android 14 回归

在项目目录执行 `node regression.js > results.jsonl`。每次只传 from 和 to，依次使用同一进程的内存缓存。进度输出到 stderr，失败时退出码非零。verify.js 仅用于评估，服务端不加载测试用例、预期节点或源码行号。公开接口可能限流，工具等待后重试，持续失败会标记 errors。

### 分支与置信度

调用样例（分别执行，无需其他参数）：

```json
{"from":"ContextImpl.startService","to":"Service.onCreate"}
```

```json
{"from":"ContextImpl.sendBroadcast","to":"BroadcastReceiver.onReceive"}
```

- cfg.js 从 Tree-sitter Java 语法树生成方法内普通控制流图，包括条件、循环、switch、提前退出和部分 try 路径。按调用点计算必须满足的分支和可达赋值。存在多个定义时保留未知值。
- flow.js 在候选方法序列上组合调用点，传递可解析的布尔值、整数、null、局部别名及构造器字段。new 的源码位置是抽象对象标识，同一位置运行多次可能产生多个真实对象。方法返回表达式、对象字段和容器读写仅提供静态证据。跨 Binder 传递的是参数摘要，不等同于跨进程对象身份。
- 每一步 edges 包含 guards（条件及预期真值，confirmed 为静态求值，unknown 为待满足的前提）、objects（分配位置和字段）、carried（向下一方法传递的常量）、evidence（读写位置、生产者和类型线索）及 reasons。decisions 列出同目标备选分支和 extraCost。analysis 汇总参与分析的节点、矛盾候选数、保留组合数和未确认条件数。
- 已知条件冲突或已知实例类型不符时丢弃候选。保留代价最低的至多 24 种调用点组合。每个未知条件加 1，同一容器写入和后续取出减 8，来源不符加 8，集合元素类型存在匹配转换时减 5，已声明不同元素类型时加 6。仅用于同一路径内部排序。较少的前置条件不等同于更高的实际发生频率。
- 置信度 high、medium、low 是证据等级，没有统计概率含义。直接且无未知条件的步骤为 high；存在动态分派、候选调用点、多个重载或未知条件时为 medium；同分候选、未建模调用为 low。整条路径取最弱等级。仍需检查 errors、partial 与设备配置。
- 不保证遍历全部可行路径。方法图有界，分析在候选路径上执行。异常、finally、反射、跨线程时序、动态队列实现、复杂循环和别名仅部分建模。对多分支结果，应参考条件与备选项。仅凭两个方法名无法确定运行时布尔开关或已创建的进程。

### 自动查找如何工作

1. 在 platform/frameworks/base 中索引 8 个常用包的文件名，包含 app、servertransaction、os、content、view、internal/policy、server/am 和 server/wm。根据 Java import 补充候选，按声明、可达调用、接口名及方法词汇排序。名字只影响搜索优先级。
2. 从起点正向扩展。解析作用域、局部变量、参数、外部类、字段、返回类型、继承与接口。识别部分字段赋值和嵌套类。反向从终点沿已加载的可确定直接调用建立路径后缀，再与正向搜索相接。reverseVisited 表示反向访问方法数，meet 表示采用后缀。
3. Binder 识别使用 AIDL 与 Stub，或手写 Proxy 与同一 Java 文件内共享接口的 Binder 实现、事务码及 case。Handler 通过消息常量和分支匹配。注册的事务回调需要构造与提交证据。otherSites 表示到同一目标的备选调用位置。
4. 首选参数最少的入口和普通非异常分支。遇到互斥的重载调用可优先参数较少者。未求解完整的分支条件、对象别名和动态分派。相同短类名、未知 switch 选择器、反射和复杂跨线程调度可能产生漏报或误报。接口回调的静态路径不代表设备实测。仅覆盖 Java/AIDL 的有限范围，未覆盖全部仓库、Kotlin、JNI 与 Native 的自动调用链。
5. 单次查找最多 44 个文件、1850 万字符、55 层。网络预算 115 秒，客户端建议至少 125 秒。可检查 found、errors、partial、diagnostic 和 files。读取的文件数包含缓存复用和辅助依赖，不等于网络请求数。更精确的文件与分支约束可使用显式 files 模式。

只读 stdio MCP 服务，直接访问 https://android.googlesource.com 。无需安装 Android SDK、Git 或 repo。默认匿名读取，不在本地保存源码文件，不依赖第三方源码服务。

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

## 1.1 · Java 调用链和跨边界分析

以下五个工具按需获取 Java、AIDL 文件。每次最多 20 个文件、650 万字符。仅对明确给出的文件建临时图，适合按阶段分析。使用 npm run test:trace 可联网复现 Android 14 三段示例。trace-live.js 中有完整的 MCP SDK 调用方式。

### 1. aosp_trace

```json
{
  "ref":"14",
  "repo":"platform/frameworks/base",
  "files":[
    "core/java/android/app/Activity.java",
    "core/java/android/app/Instrumentation.java",
    "core/java/android/app/IActivityTaskManager.aidl",
    "services/core/java/com/android/server/wm/ActivityTaskManagerService.java"
  ],
  "from":"Activity.startActivity",
  "line":6011,
  "to":"ActivityTaskManagerService.startActivity",
  "depth":6
}
```

返回最短候选路径和 traceId。省略 to 时按广度优先列出最多 60 条边。line、toLine 可指定入口及终点定义行，支持注解起始行。指定 sites 可约束中间方法的调用点，例如下面的普通 Bundle 分支。definition 可选，用于限制约束只应用于某一重载的定义行。

```json
{
  "ref":"14",
  "repo":"platform/frameworks/base",
  "files":["core/java/android/app/ActivityThread.java","core/java/android/app/Instrumentation.java","core/java/android/app/Activity.java"],
  "from":"ActivityThread.handleLaunchActivity",
  "to":"Activity.onCreate",
  "toLine":1698,
  "sites":[{"method":"ActivityThread.performLaunchActivity","line":3764}]
}
```

### 2. aosp_binder

复用第一个示例的 ref、repo、files，额外传 query 为 startActivity。declarations 给出 AIDL 声明、oneway 属性和继承接口 Stub 的实现候选。edges 包含调用点、接口声明和实现位置。缺少 AIDL 文件时不能标记 Binder。只匹配常见 AIDL 形式，不验证实际 Binder 对象或跨进程行为。

### 3. aosp_async

```json
{"ref":"14","repo":"platform/frameworks/base","files":["core/java/android/app/ClientTransactionHandler.java","core/java/android/app/ActivityThread.java"],"query":"EXECUTE_TRANSACTION"}
```

匹配 sendMessage、obtainMessage 等参数与 handleMessage 或 dispatchMessage 的 case 常量。也识别 post、execute、submit 等调用中的内联 lambda 和方法引用。消息构造不保证入队，同名常量可能属于其他 Handler，变量中转的 Runnable 和外部线程池不保证可追踪。binder、async 使用 offset 和 next 翻页。

### 4. aosp_cite

传入 traceId 返回每一步的 Markdown 链接。也可以直接传 ref、path、lines 数组，工具会先校验行号。可移动分支的链接内容可能发生变化。

### 5. aosp_diagram

传入 traceId 和 format，支持 sequence 和 flowchart。返回 Mermaid 文本和 Markdown 源码索引。traceId 只在同一进程有效，保留最近 24 组非空结果。时序图按遍历顺序排列，建议只对指定起止点的路径生成时序图。

### 如何核对

检查 errors、partial 和 starts。候选调用以简单类名、方法名、参数数量和部分接收者信息匹配，不做完整类型推导或控制流分析。最短路径可能跨越互斥条件，必要时用 sites 选择分支。同名类、反射、继承、回调和动态分派都可能产生漏报或误报。无匹配仅表示当前文件与深度中没找到路径。原有 Java、Kotlin 和 C/C++ 符号工具仍可独立使用。
