# Android 14 调用链回归 · v1.5.0 → v1.5.1

两个版本分别启动独立 MCP stdio 进程，顺序调用 13 次 aosp_auto_trace，每次仅传 from 和 to。默认标签为 android-14.0.0_r1，版本内允许内存缓存。基线提交为 71a8688。两轮均通过 tests/live/verify.js 的关键节点、官方链接和分支断言。流程有重叠，结果不代表全库准确率。

## 实际结果

两个版本均达到 13/13。逐边比对 79 个调用，来源方法、目标方法、边类型、调用点和定义链接全部一致，路径置信度无变化。两轮文件错误和解析警告均为零。v1.5.1 未报告预算裁剪，旧版本无此诊断，无法回推旧版是否裁剪。累计文件数包含缓存复用。visited 从 1781 变为 2020，新版按参数上下文计数，旧版按方法及消息等计数。该差异不能直接换算为速度变化。

| 两个输入 | 两版步数 | 文件数 旧 → 新 | visited 旧 → 新 | 新版单步状态峰值 | 两版置信度 |
|---|---:|---:|---:|---:|---|
| Handler.post → MessageQueue.enqueueMessage | 4 | 2 → 2 | 6 → 5 | 1 | medium |
| Looper.loopOnce → Handler.dispatchMessage | 1 | 6 → 6 | 2 → 1 | 1 | medium |
| View.measure → View.onMeasure | 1 | 1 → 1 | 2 → 1 | 1 | medium |
| ActivityThread.handleCreateService → Service.onCreate | 1 | 2 → 2 | 2 → 1 | 1 | high |
| ActivityThread.handleReceiver → BroadcastReceiver.onReceive | 1 | 2 → 2 | 2 → 2 | 1 | high |
| ActivityThread.handlePauseActivity → Activity.onPause | 5 | 6 → 6 | 24 → 23 | 2 | medium |
| ContextImpl.startService → ActivityManagerService.startService | 2 | 6 → 6 | 4 → 4 | 1 | medium |
| ContextImpl.sendBroadcast → ActivityManagerService.broadcastIntentWithFeature | 1 | 6 → 6 | 2 → 2 | 1 | medium |
| Activity.setContentView → PhoneWindow.setContentView | 1 | 2 → 2 | 3 → 3 | 1 | medium |
| ContentResolver.query → ContentProvider.query | 4 | 6 → 6 | 19 → 17 | 2 | medium |
| ContextImpl.startService → Service.onCreate | 14 | 22 → 22 | 307 → 322 | 10 | medium |
| ContextImpl.sendBroadcast → BroadcastReceiver.onReceive | 13 | 23 → 23 | 188 → 212 | 20 | medium |
| startActivity → Activity.onCreate | 31 | 37 → 37 | 1220 → 1427 | 8 | medium |

## 关键分支

- [ActiveServices.java L5151](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/services/core/java/com/android/server/am/ActiveServices.java#5151) · 普通进程分支，保留 5181 作为候选。
- [ActivityManagerService.java L15130](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/services/core/java/com/android/server/am/ActivityManagerService.java#15130) · 选择包含清单接收器证据的广播记录。
- [BroadcastQueueImpl.java L285](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/services/core/java/com/android/server/am/BroadcastQueueImpl.java#285) · 串行分发，保留 mDispatcher 写入与读取证据。
- [Activity.java L8595](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/Activity.java#8595) · 目标进程已绑定的 Activity 创建路径。

## 区分新旧行为的独立实验

同一份合成 Java 输入分别交给 71a8688 和 v1.5.1 引擎。下表不计入 13 条 Android 流程。

| 场景 | v1.5.0 | v1.5.1 |
|---|---|---|
| false 路径先到，true 路径后到 | 漏报 | 命中 true 路径 |
| true 路径先到 | 命中 | 命中 |
| 两条路径都传 false，分别交换顺序 | 均未命中 | 均未命中 |
| 直接递归把 false 改为 true | 漏报 | 命中 |
| 27 个调用点竞争 24 个状态 | 保留 24，未提示 | 保留 24，报告裁剪 3 个 |

测试另覆盖相同参数递归终止、深度、队列、访问量、反向遍历和候选上限。未超限的 no_match 仅限已加载代码与支持的静态语义。未知值仍可能被合并，反射、异常与复杂跨线程行为无法完整覆盖。未做设备运行时验证。

## 复现

在相应版本执行 `npm ci --ignore-scripts` 和 `npm test`，然后执行 `npm run --silent test:flows > results.jsonl`。联网时可能遇到 Gitiles 限流。新版的通用反例见 tests/unit/search.test.js，诊断字段见 docs/tracing.md。
