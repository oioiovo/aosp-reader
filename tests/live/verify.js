import assert from "node:assert/strict";
// Acceptance oracles only. This module is never imported by the MCP server.
const checks = [
  [
    "Handler.sendMessageDelayed",
    "Handler.sendMessageAtTime",
    "Handler.enqueueMessage",
  ],
  ["Handler.dispatchMessage"],
  ["View.onMeasure"],
  ["Service.onCreate"],
  ["BroadcastReceiver.onReceive"],
  [
    "ActivityThread.performPauseActivity",
    "Instrumentation.callActivityOnPause",
    "Activity.performPause",
  ],
  ["ContextImpl.startServiceCommon", "IActivityManager"],
  ["IActivityManager"],
  ["virtual", "PhoneWindow.setContentView"],
  [
    "ContentProviderProxy.query",
    "QUERY_TRANSACTION",
    "ContentProviderNative.onTransact",
    "Transport.query",
  ],
  [
    "IActivityManager",
    "ActiveServices.startServiceLocked",
    "ActiveServices.realStartServiceLocked",
    "IApplicationThread",
    "CREATE_SERVICE",
    "ActivityThread.handleCreateService",
  ],
  [
    "IActivityManager",
    "ActivityManagerService.broadcastIntentLocked",
    "IApplicationThread",
    "RECEIVER",
    "ActivityThread.handleReceiver",
  ],
  [
    "Instrumentation.execStartActivity",
    "IActivityTaskManager",
    "ActivityStarter.executeRequest",
    "TaskFragment.resumeTopActivity",
    "ActivityTaskSupervisor.realStartActivityLocked",
    "ClientTransaction.schedule",
    "IApplicationThread",
    "EXECUTE_TRANSACTION",
    "LaunchActivityItem.execute",
    "ActivityThread.performLaunchActivity",
    "Activity.performCreate",
  ],
];
export function verify(v, i) {
  assert(v.found && v.edges.length, "No candidate");
  const edges = v.edges;
  assert.equal(v.ref, "refs/tags/android-14.0.0_r1");
  assert.equal(edges[0].from, v.from);
  assert.equal(edges.at(-1).to, v.to);
  for (const [j, e] of edges.entries()) {
    if (j) assert.equal(edges[j - 1].to, e.from);
    for (const x of [e.site, e.definition, e.aidl, e.factory].filter(Boolean)) {
      assert(
        x.startsWith(
          "https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/",
        ),
      );
      assert(/#\d+$/.test(x));
      assert(v.files.includes(x.split("#")[0]));
    }
  }
  const sequence = edges.flatMap((e) => [e.kind, e.code, e.interface, e.to]);
  let last = -1;
  for (const expected of checks[i]) {
    last = sequence.indexOf(expected, last + 1);
    assert(last >= 0, "Missing or misplaced " + expected);
  }
  if (i === 12) {
    assert(
      edges.some(
        (e) =>
          e.callback === "LaunchActivityItem" && e.factory?.endsWith("#923"),
      ),
    );
    assert(
      edges.at(-1).site.endsWith("#8595") &&
        edges.at(-1).definition.endsWith("#1698"),
    );
  }
}
// Site oracles are intentionally confined to the acceptance test.
export function verifyBranches(v, i) {
  assert(["high", "medium", "low"].includes(v.confidence));
  assert(v.analysis.blocks > 0);
  if (i === 10) {
    const e = v.edges.find((x) => x.site.endsWith("ActiveServices.java#5151"));
    assert(e && e.otherSites.some((s) => s.endsWith("#5181")));
    assert(e.guards.some((x) => x.test.includes("!isolated") && x.value));
    assert.equal(e.confidence, "medium");
  }
  if (i === 11) {
    const origin = v.edges.find((x) =>
      x.site.endsWith("ActivityManagerService.java#15130"),
    );
    assert(origin?.objects.some((x) => x.at.endsWith("#15121")));
    const submit = v.edges.find((x) =>
      x.site.endsWith("BroadcastQueueImpl.java#285"),
    );
    assert(
      submit?.evidence.some(
        (x) => x.kind === "write" && x.field === "mDispatcher",
      ),
    );
    assert(
      submit.evidence.some(
        (x) => x.kind === "element-test" && x.required === "ResolveInfo",
      ),
    );
    assert(
      v.edges.some((e) =>
        e.evidence?.some((x) => x.kind === "read" && x.field === "mDispatcher"),
      ),
    );
  }
}
