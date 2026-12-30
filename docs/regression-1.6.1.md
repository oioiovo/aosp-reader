# v1.6.1 调用链评测

实测服务为 v1.6.0（05b1b00），v1.6.1 仅增加评测、文档与版本信息。src 树 922f2dd9dc8237eb9aa5b9703dd6997e458089d8，server.js 对象 d75475bfb412cb3272e6f3cd8fb365b43ca28d71。

## Android 14 盲测

在 2781a80 预先提交[样本](../tests/benchmark/android.js)和[判分器](../tests/benchmark/evaluate.js)，再按固定顺序跑 android-14.0.0_r1。自选留出集，未根据结果替换样本。仅输入 from、to。27/30 返回候选且通过检查，2 条端点缺失，1 条无路径。两轮逐条边数据相同。命中中高置信 2、中 24、低 1。判分检查首尾、连续性、按序检查点、官方标签链接及文件清单，排除截断、错误和部分解析。未逐行确认所有成功路径或在设备上验证分支，90% 是样本通过率，不能当作通用准确率。点击边数查看首个调用点，完整证据在 [60 次 MCP 结果](benchmarks/android-1.6.1.jsonl)。

编号|起点 → 终点|预期检查点|结果|边数|置信度|首次 / 重复 ms|请求数 首 / 重
---|---|---|---|---:|---|---:|---:
1|View.draw → View.onDraw|call|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/view/View.java#23889)|low|2831.2 / 44.06|5 / 0
2|View.layout → View.onLayout|call|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/view/View.java#24421)|medium|12.27 / 8.49|0 / 0
3|View.performClick → View.OnClickListener.onClick|OnClickListener.onClick|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/view/View.java#7659)|medium|8.24 / 7.67|0 / 0
4|Choreographer.postFrameCallback → Choreographer.postCallbackDelayedInternal|Choreographer.postFrameCallbackDelayed|pass|[2](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/view/Choreographer.java#603)|medium|422.19 / 9.73|1 / 0
5|WindowManagerImpl.addView → ViewRootImpl.setView|WindowManagerGlobal.addView|pass|[2](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/view/WindowManagerImpl.java#150)|medium|1128.87 / 13.62|3 / 0
6|ViewRootImpl.requestLayout → ViewRootImpl.scheduleTraversals|call|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/view/ViewRootImpl.java#2084)|medium|31.31 / 7.66|0 / 0
7|Dialog.show → Dialog.onStart|Dialog.onStart|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/Dialog.java#333)|medium|406.49 / 12.11|1 / 0
8|TextView.setText → TextView.onTextChanged|TextView.onTextChanged|pass|[3](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/widget/TextView.java#6946)|medium|7333.04 / 26.44|2 / 0
9|LayoutInflater.inflate → LayoutInflater.rInflate|LayoutInflater.rInflate|pass|[2](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/view/LayoutInflater.java#505)|medium|424.26 / 10.04|1 / 0
10|Toast.show → NotificationManagerService.enqueueToast|INotificationManager|unresolved_endpoint|0|–|2628.53 / 34.08|2 / 0
11|Activity.finish → ActivityClientController.finishActivity|ActivityClient.finishActivity → IActivityClientController|pass|[3](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/Activity.java#6993)|medium|1359.6 / 19.21|4 / 0
12|ActivityThread.handleDestroyActivity → Activity.onDestroy|ActivityThread.performDestroyActivity → Instrumentation.callActivityOnDestroy|pass|[4](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/ActivityThread.java#5645)|high|2461.24 / 20.38|7 / 0
13|Instrumentation.callApplicationOnCreate → Application.onCreate|Application.onCreate|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/Instrumentation.java#1316)|high|7473.52 / 15.09|2 / 0
14|ActivityThread.handleStopService → Service.onDestroy|Service.onDestroy|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/ActivityThread.java#4851)|medium|456.08 / 16.87|1 / 0
15|ContextImpl.bindService → ActivityManagerService.bindServiceInstance|ContextImpl.bindServiceCommon → IActivityManager|pass|[2](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/ContextImpl.java#1989)|medium|3311.63 / 35.99|4 / 0
16|ContextImpl.stopService → ActivityManagerService.stopService|ContextImpl.stopServiceCommon → IActivityManager|pass|[2](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/ContextImpl.java#1912)|medium|15.2 / 13.36|0 / 0
17|PendingIntent.send → ActivityManagerService.sendIntentSender|IActivityManager|pass|[3](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/PendingIntent.java#858)|medium|418.44 / 19.77|1 / 0
18|ContentResolver.insert → ContentProvider.insert|ContentProviderNative.onTransact → Transport.insert|pass|[5](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/content/ContentResolver.java#2171)|medium|1599.17 / 23.01|5 / 0
19|Handler.sendEmptyMessage → MessageQueue.enqueueMessage|Handler.sendEmptyMessageDelayed → Handler.enqueueMessage|pass|[5](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/os/Handler.java#655)|medium|424.03 / 10.36|2 / 0
20|AsyncTask.execute → AsyncTask.doInBackground|AsyncTask.executeOnExecutor|no_match|0|–|383.76 / 15.01|1 / 0
21|UserManager.getUsers → UserManagerService.getUsers|IUserManager|pass|[2](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/os/UserManager.java#4481)|medium|7999.55 / 24.56|5 / 0
22|AppOpsManager.checkOpNoThrow → AppOpsService.checkOperation|IAppOpsService|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/AppOpsManager.java#8681)|medium|1198 / 23.04|3 / 0
23|DevicePolicyManager.isAdminActive → DevicePolicyManagerService.isAdminActive|IDevicePolicyManager|pass|[2](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/admin/DevicePolicyManager.java#4198)|medium|1926.65 / 20.03|3 / 0
24|StatusBarManager.expandNotificationsPanel → StatusBarManagerService.expandNotificationsPanel|IStatusBarService|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/app/StatusBarManager.java#703)|medium|7074.07 / 19.36|4 / 0
25|UsbManager.getDeviceList → UsbService.getDeviceList|IUsbManager|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/hardware/usb/UsbManager.java#844)|medium|1887.23 / 20.66|3 / 0
26|NetworkPolicyManager.getUidPolicy → NetworkPolicyManagerService.getUidPolicy|INetworkPolicyManager|pass|[1](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/net/NetworkPolicyManager.java#370)|medium|1219 / 18.37|3 / 0
27|ConnectivityManager.getActiveNetwork → ConnectivityService.getActiveNetwork|IConnectivityManager|pass|[1](https://android.googlesource.com/platform/packages/modules/Connectivity/+/refs/tags/android-14.0.0_r1/framework/src/android/net/ConnectivityManager.java#1373)|medium|5992.19 / 26.66|6 / 0
28|WifiManager.setWifiEnabled → WifiServiceImpl.setWifiEnabled|IWifiManager|pass|[1](https://android.googlesource.com/platform/packages/modules/Wifi/+/refs/tags/android-14.0.0_r1/framework/java/android/net/wifi/WifiManager.java#5015)|medium|2715.93 / 22.56|7 / 0
29|AudioTrack.play → AudioTrack.native_start|AudioTrack.startImpl|pass|[2](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/media/java/android/media/AudioTrack.java#2991)|medium|1022.22 / 7.36|1 / 0
30|BitmapFactory.decodeFile → BitmapFactory.nativeDecodeStream|BitmapFactory.decodeStream|unresolved_endpoint|0|–|9.71 / 9.28|0 / 0

### 三条未命中

- 10 [Toast 发起调用](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/widget/Toast.java#217)，[实现](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/services/core/java/com/android/server/notification/NotificationManagerService.java#3306)属于[匿名 Stub](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/services/core/java/com/android/server/notification/NotificationManagerService.java#3293)。外层服务类名作为终点有歧义，起点 1、终点 0。保留失败，不能据此断言 Binder 搜索失败。建议展示匿名实现候选及归属依据。
- 20 两个入口和一个终点均被发现。[执行器](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/os/AsyncTask.java#727)收到 [FutureTask](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/os/AsyncTask.java#406)，其中包装的匿名 Worker [调用目标](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/java/android/os/AsyncTask.java#394)。优先检查构造期间的字段赋值、任务包装与回调对象传递。具体丢边位置仍待隔离。
- 30 起终点均为 0，首次也没有网络请求。[decodeFile](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/graphics/java/android/graphics/BitmapFactory.java#529) 和 [nativeDecodeStream 调用](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/graphics/java/android/graphics/BitmapFactory.java#803) 位于 graphics/java，超出本次返回的默认发现目录。应先扩展按标签索引，再单独评估 native 声明解析。

## 性能基线

macOS arm64，Node 24.16.0，stdio 启动握手约 98 ms，另计。单进程串行，每对首次后立即重复，共享缓存。计时覆盖 MCP 工具调用至客户端返回。请求数来自 undici 诊断事件，含目录访问及可能的重试。分位数按升序第 ceil(p×n) 项。包含失败样本，另列通过子集。单位 ms。

样本|数量|均值|P50|P95|最大|累计|请求数
---|---:|---:|---:|---:|---:|---:|---:
首次|30|2139.121|1198|7473.52|7999.55|64173.62|77
首次通过|27|2264.875|1219|7473.52|7999.55|61151.62|74
重复|30|18.494|18.37|35.99|44.06|554.83|0
重复通过|27|18.387|19.21|35.99|44.06|496.46|0
首次有网络请求|25|2563.876|1599.17|7473.52|7999.55|64096.89|77
Java 片段|260|0.516|0.475|1.024|2.474|134.19|–

首次查询可能复用先前文件，不能等同于独立冷启动。每对只测一轮，网络和 JIT 波动会影响尾延迟。Java 片段只计解析和搜索，不含 JVM 编译、运行或 MCP。后续比较应固定样本顺序，并另测多轮隔离缓存。

## 30 条反例与 30 条正对照

[合成 Java 样本](../tests/benchmark/fixtures.js)各替换一处，JVM 实测目标调用次数分别为 0 和 1。引擎直接解析单文件并搜索。负例排除 14/30，误报 16/30（53.3%），正对照命中 29/30，同时判对 13/30。该集合刻意覆盖边界，不代表 Android 线上误报率。静态候选可能保守地包含运行时不会走到的路径。

编号|场景|负例找到|正例找到|判定
---|---|---|---|---
N1|布尔实参|False|True|discriminated
N2|取反|False|True|discriminated
N3|整数等值|False|True|discriminated
N4|空值|False|True|discriminated
N5|合取|False|True|discriminated
N6|多层别名|False|True|discriminated
N7|提前退出|False|True|discriminated
N8|整数范围|True|True|false_positive
N9|析取|True|True|false_positive
N10|位掩码|True|True|false_positive
N11|零次循环|True|True|false_positive
N12|算术表达式|True|True|false_positive
N13|局部覆写|False|True|discriminated
N14|跨方法字段|True|True|false_positive
N15|函数返回值|True|True|false_positive
N16|同名重载|True|True|false_positive
N17|对象别名|True|True|false_positive
N18|集合读取|True|True|false_positive
N19|同名不同类|False|True|discriminated
N20|接口字段绑定|False|True|discriminated
N21|虚分派重写|False|True|discriminated
N22|接口参数|False|True|discriminated
N23|互斥 switch|False|True|discriminated
N24|递归不进入|True|True|false_positive
N25|未调用的延迟任务|True|True|false_positive
N26|未执行的回调|True|True|false_positive
N27|异步同名空实现|True|True|false_positive
N28|异常分支|False|False|both_missed
N29|短路求值|True|True|false_positive
N30|条件表达式|True|True|false_positive

N8–12 的范围、析取、位运算、循环和算术全部误报。N14–18 的字段、返回值、重载和别名也全部误报。N25–27 即使任务不执行仍产生边。N28 两侧均漏掉目标，负例无法证明异常分支处理正确。N24、N29、N30 分别应检查递归条件、短路和条件表达式。

## 100 组随机重命名

固定种子 0x161a05，10 个模板各 10 次，保留 Java 关键字和 Runnable.run 等外部约定。每组原版与改名版均编译执行，目标各调用一次。还原名称后比较有序的来源、边类型和目标。100/100 的 found 一致，90/100 两侧找到，80/100 两侧找到且签名相同（命中组内 88.9%）。同模板重复不构成独立业务样本。详见 [130 组逐项结果](benchmarks/synthetic-1.6.1.jsonl)。

组号|模板|稳定命中|路径改变|两侧漏检
---|---|---:|---:|---:
R1–R10|直接调用|10|0|0
R11–R20|跨层参数|10|0|0
R21–R30|字段接口|10|0|0
R31–R40|匿名重写|10|0|0
R41–R50|switch 常量|10|0|0
R51–R60|字段回调|10|0|0
R61–R70|同步执行器|0|10|0
R71–R80|自定义投递|0|0|10
R81–R90|整数重载|10|0|0
R91–R100|对象转交|10|0|0

R61–70 的同步执行器改名后从 callback 变为 call。[边分类](../src/trace/graph.js#L131)使用调度方法名，说明仅比较可达性会掩盖名称依赖。R71–80 的方法引用两侧都漏检。下一版优先按任务对象及实际调用点验证回调，再处理条件传播和端点索引。保留本批作为回归集，另设新盲测集。

## 复现

安装项目依赖并准备完整 JDK（可设置 JAVA_HOME）。第一条评测需要联网读取官方源码，第二条只执行仓库内固定 Java 样本。输出依次为 Android 查询和合成配对的 JSON Lines。

```sh
npm ci
npm run --silent bench:android > android.jsonl
npm run --silent bench:synthetic > synthetic.jsonl
npm test
```
