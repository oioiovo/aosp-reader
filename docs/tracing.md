# Java 调用链分析

## 仅输入两个方法名

调用 `aosp_auto_trace`，或省略 files 调用 `aosp_trace`。以下请求不需要版本、仓库、路径、行号或中间节点。

```json
{"from":"startActivity","to":"Activity.onCreate"}
```

默认 android-14.0.0_r1。推荐两个端点均写 Class.method。单个裸方法名沿用另一个端点的类名，两个都省略类名会提示歧义。可选 ref、line、toLine 用来固定版本、入口与终点重载。成功返回 found、edges、traceId，可继续用 aosp_cite 和 aosp_diagram。每条边含调用行 site、目标 definition、静态接收者类型 inferred，跨边界会附 AIDL、消息常量或回调装入位置。使用 `node tests/live/auto-live.js > report.md` 可复现联网验证，诊断输出写到 stderr。

### 复现 Android 14 回归

在项目目录执行 `npm run --silent test:extended > results.jsonl` 验证 [28 条流程](regression-1.6.0.md)，或执行 `npm run test:flows` 仅验证最初的 13 条。每次只传 from 和 to，依次使用同一进程的内存缓存。进度输出到 stderr，失败时退出码非零。tests/live/verify.js 仅用于评估，服务端不加载测试用例、预期节点或源码行号。公开接口可能限流，工具等待后重试，持续失败会标记 errors。

### 分支与置信度

调用样例（分别执行，无需其他参数）：

```json
{"from":"ContextImpl.startService","to":"Service.onCreate"}
```

```json
{"from":"ContextImpl.sendBroadcast","to":"BroadcastReceiver.onReceive"}
```

- src/trace/cfg.js 从 Tree-sitter Java 语法树生成方法内普通控制流图，包括条件、循环、switch、提前退出和部分 try 路径。按调用点计算必须满足的分支和可达赋值。存在多个定义时保留未知值。
- src/trace/flow.js 在候选方法序列上组合调用点，传递可解析的布尔值、整数、null、局部别名及构造器字段。new 的源码位置是抽象对象标识，同一位置运行多次可能产生多个真实对象。方法返回表达式、对象字段和容器读写仅提供静态证据。跨 Binder 传递的是参数摘要，不等同于跨进程对象身份。
- 每一步 edges 包含 guards（条件及预期真值，confirmed 为静态求值，unknown 为待满足的前提）、objects（分配位置和字段）、carried（向下一方法传递的常量）、evidence（读写位置、生产者和类型线索）及 reasons。decisions 列出同目标备选分支和 extraCost。analysis 汇总参与分析的节点、矛盾候选数、保留组合数和未确认条件数。
- 已知条件冲突或已知实例类型不符时丢弃候选。保留代价最低的至多 24 种调用点组合。每个未知条件加 1，同一容器写入和后续取出减 8，来源不符加 8，集合元素类型存在匹配转换时减 5，已声明不同元素类型时加 6。仅用于同一路径内部排序。较少的前置条件不等同于更高的实际发生频率。
- 置信度 high、medium、low 是证据等级，没有统计概率含义。直接且无未知条件的步骤为 high；存在动态分派、候选调用点、多个重载或未知条件时为 medium；同分候选、未建模调用为 low。整条路径取最弱等级。仍需检查 errors、partial 与设备配置。
- 不保证遍历全部可行路径。方法图有界，分析在候选路径上执行。异常、finally、反射、跨线程时序、动态队列实现、复杂循环和别名仅部分建模。对多分支结果，应参考条件与备选项。仅凭两个方法名无法确定运行时布尔开关或已创建的进程。

### 自动查找如何工作

1. [目录发现](../src/trace/catalog.js) 从 Gitiles 递归读取 `frameworks/base` 下 core/java、services、apex、media/java 的文件名和路径。找不到端点时，按类名中的词匹配其他顶层目录。对固定标签也读取 manifest，最多再查询三个匹配的 packages/modules 项目，遵循其 revision。只按需读取 Java 和 AIDL 正文，不拉取完整仓库。discovery.roots 列出查过的根，classes 是短文件名去重数。目录索引和 manifest 不计入 44 个源码文件预算。
2. 从起点正向扩展。解析作用域、局部变量、参数、外部类、字段、返回类型、继承与接口。识别部分字段赋值和嵌套类。反向从终点沿已加载的可确定直接调用建立路径后缀，再与正向搜索相接。reverseVisited 表示反向访问方法数，meet 表示采用后缀。
3. [分派分析](../src/trace/dispatch.js) 根据参数写入字段、后续读取、工厂返回类型和容器提交推导部分回调。直接传给 switch 形参的常量可以选择分支。[平台模型](../src/trace/platform.js) 保留 Handler、调度 API 等约定。Binder 识别使用 AIDL 与 Stub，或手写 Proxy 与同一 Java 文件内共享接口的 Binder 实现、事务码及 case。Handler 通过消息常量和分支匹配。注册的事务回调需要构造与提交证据。otherSites 表示到同一目标的备选调用位置。
4. 首选参数最少的入口和普通非异常分支。若未命中则尝试其他入口重载，entryFallback 标记采用了扩展搜索，可检查第一条边的 origin 定位实际重载。遇到互斥的重载调用可优先参数较少者。未求解完整的分支条件、对象别名和动态分派。相同短类名、未知 switch 选择器、反射和复杂跨线程调度可能产生漏报或误报。接口回调的静态路径不代表设备实测。仅覆盖 Java/AIDL 的有限范围，未覆盖全部仓库、Kotlin、JNI 与 Native 的自动调用链。
5. 单次查找最多 44 个文件、1850 万字符、55 层。网络预算 115 秒，客户端建议至少 125 秒。可检查 found、errors、partial、diagnostic 和 files。读取的文件数包含缓存复用和辅助依赖，不等于网络请求数。更精确的文件与分支约束可使用显式 files 模式。

### 泛化范围与限制

搜索优先考虑参数转发、声明类型、反向可达方法、父类、已解析的接口实现和端点词汇重合度，不使用固定的业务动词列表。类型命名约定仍用于候选文件排序。Binder 的自动边需要匹配 AIDL 与 Stub，或手写事务码及实现。匿名类以外部类、基类和声明行合成显示名。

文件索引不含所有声明。若短类名冲突，明确的包路径和 import 可以帮助定位，但存在歧义时仍可能选择错误文件。仓库名与端点没有词汇关联时可能找不到独立模块。不能保证发现所有接口实现。字段别名、异步顺序、注册覆盖和集合读写是近似建模。置信度仍是启发式分级，不能当作准确率。Java 中的 native 声明可作终点，但不会自动穿透到 JNI。

## 指定文件与跨边界分析

以下五个工具按需获取 Java、AIDL 文件。每次最多 20 个文件、650 万字符。指定 files 时仅对明确给出的文件建临时图，适合按阶段分析。使用 npm run test:trace 可联网复现 Android 14 三段示例。tests/live/trace-live.js 中有完整的 MCP SDK 调用方式。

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

## 搜索诊断

v1.5.1 的自动追踪仍只需 `from` 和 `to`。每次重新构图都会重新搜索，`search` 描述最后一轮图搜索和本次调用的源码发现预算。显式指定文件的旧追踪接口不受影响。

| search.outcome | 解读 |
| --- | --- |
| candidate | 已找到静态候选。仍需检查是否裁剪了其他可能路径 |
| incomplete | 有读取错误或文件解析不完整，查看 errors、partial |
| unresolved_endpoint | 未能定位入口或终点声明 |
| truncated | 未命中且有预算裁剪，不能据此排除调用关系 |
| no_match | 在当前已加载代码及支持的语义范围内没有匹配，未发现预算裁剪 |

`search.truncated` 独立于上述结果。只要发生预算裁剪就为 true。每一项 `search.reasons` 含 kind、limit、observed 和 dropped。例如 27 个可行状态竞争 24 个位置时，states 的 observed 为 27，dropped 为 3。未超限时 reasons 为空。partial 仍仅列出解析不完整的文件。

| kind | 默认上限 | observed 的含义 |
| --- | ---: | --- |
| depth | 55 | 候选路径最大深度，包含尝试越界的一步 |
| queue | 55000 | 累计尝试入队数，enqueued 为实际入队数 |
| visited | 12000 | 不同上下文的访问尝试数，含首次超限项 |
| states | 24 | 单步排序前同时可行的状态峰值 |
| reverse | 2500 | 反向后缀遍历发现的方法数 |
| files | 44 | 尝试加载的文件数，撞限时计入待加载候选 |
| characters | 18500000 | 已请求源码的字符总数，包含超限文件 |

dropped 统计因限制舍弃的候选或超额量，按各自单位计。visited 在首次超限后停止，无法推算未探索的子图规模。merged 是合并的等价状态数，infeasible 是前向展开时被排除的不可行路径数。主动找到短路径后停止不算超限。

前向搜索先用控制流和实参检查可行性，再按方法声明、消息、回调载荷类型与参数事实集合合并状态。事实包括布尔、整数、null、分配位置和有限深度的构造字段。不同事实允许重访同一方法，等价事实可终止递归。未知值仍会合并，不能据此证明运行时对象相同。visited 计数口径已改变，不是耗时指标。
