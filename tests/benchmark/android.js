// Predeclared Android 14 holdout. The third column is an ordered list of
// checkpoints (method, transfer kind or interface), never sent to the server.
export const cases = [
  ["View.draw", "View.onDraw", ["call"]],
  ["View.layout", "View.onLayout", ["call"]],
  [
    "View.performClick",
    "View.OnClickListener.onClick",
    ["OnClickListener.onClick"],
  ],
  [
    "Choreographer.postFrameCallback",
    "Choreographer.postCallbackDelayedInternal",
    ["Choreographer.postFrameCallbackDelayed"],
  ],
  [
    "WindowManagerImpl.addView",
    "ViewRootImpl.setView",
    ["WindowManagerGlobal.addView"],
  ],
  ["ViewRootImpl.requestLayout", "ViewRootImpl.scheduleTraversals", ["call"]],
  ["Dialog.show", "Dialog.onStart", ["Dialog.onStart"]],
  ["TextView.setText", "TextView.onTextChanged", ["TextView.onTextChanged"]],
  [
    "LayoutInflater.inflate",
    "LayoutInflater.rInflate",
    ["LayoutInflater.rInflate"],
  ],
  [
    "Toast.show",
    "NotificationManagerService.enqueueToast",
    ["INotificationManager"],
  ],
  [
    "Activity.finish",
    "ActivityClientController.finishActivity",
    ["ActivityClient.finishActivity", "IActivityClientController"],
  ],
  [
    "ActivityThread.handleDestroyActivity",
    "Activity.onDestroy",
    [
      "ActivityThread.performDestroyActivity",
      "Instrumentation.callActivityOnDestroy",
    ],
  ],
  [
    "Instrumentation.callApplicationOnCreate",
    "Application.onCreate",
    ["Application.onCreate"],
  ],
  [
    "ActivityThread.handleStopService",
    "Service.onDestroy",
    ["Service.onDestroy"],
  ],
  [
    "ContextImpl.bindService",
    "ActivityManagerService.bindServiceInstance",
    ["ContextImpl.bindServiceCommon", "IActivityManager"],
  ],
  [
    "ContextImpl.stopService",
    "ActivityManagerService.stopService",
    ["ContextImpl.stopServiceCommon", "IActivityManager"],
  ],
  [
    "PendingIntent.send",
    "ActivityManagerService.sendIntentSender",
    ["IActivityManager"],
  ],
  [
    "ContentResolver.insert",
    "ContentProvider.insert",
    ["ContentProviderNative.onTransact", "Transport.insert"],
  ],
  [
    "Handler.sendEmptyMessage",
    "MessageQueue.enqueueMessage",
    ["Handler.sendEmptyMessageDelayed", "Handler.enqueueMessage"],
  ],
  [
    "AsyncTask.execute",
    "AsyncTask.doInBackground",
    ["AsyncTask.executeOnExecutor"],
  ],
  ["UserManager.getUsers", "UserManagerService.getUsers", ["IUserManager"]],
  [
    "AppOpsManager.checkOpNoThrow",
    "AppOpsService.checkOperation",
    ["IAppOpsService"],
  ],
  [
    "DevicePolicyManager.isAdminActive",
    "DevicePolicyManagerService.isAdminActive",
    ["IDevicePolicyManager"],
  ],
  [
    "StatusBarManager.expandNotificationsPanel",
    "StatusBarManagerService.expandNotificationsPanel",
    ["IStatusBarService"],
  ],
  ["UsbManager.getDeviceList", "UsbService.getDeviceList", ["IUsbManager"]],
  [
    "NetworkPolicyManager.getUidPolicy",
    "NetworkPolicyManagerService.getUidPolicy",
    ["INetworkPolicyManager"],
  ],
  [
    "ConnectivityManager.getActiveNetwork",
    "ConnectivityService.getActiveNetwork",
    ["IConnectivityManager"],
  ],
  [
    "WifiManager.setWifiEnabled",
    "WifiServiceImpl.setWifiEnabled",
    ["IWifiManager"],
  ],
  ["AudioTrack.play", "AudioTrack.native_start", ["AudioTrack.startImpl"]],
  [
    "BitmapFactory.decodeFile",
    "BitmapFactory.nativeDecodeStream",
    ["BitmapFactory.decodeStream"],
  ],
];
