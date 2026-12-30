// Extended regression cases. Only the first two fields are sent to the MCP server.
// Third field is the expected contract or intermediate method.
export const extra = [
  [
    "PowerManager.goToSleep",
    "PowerManagerService.goToSleepInternal",
    "IPowerManager",
  ],
  [
    "ApplicationPackageManager.getPackageInfo",
    "IPackageManagerBase.getPackageInfo",
    "IPackageManager",
  ],
  ["AlarmManager.setExact", "AlarmManagerService.setImpl", "IAlarmManager"],
  [
    "JobSchedulerImpl.schedule",
    "JobSchedulerService.scheduleAsPackage",
    "IJobScheduler",
  ],
  [
    "NotificationManager.notify",
    "NotificationManagerService.enqueueNotificationInternal",
    "INotificationManager",
  ],
  [
    "ClipboardManager.setPrimaryClip",
    "ClipboardService.setPrimaryClipInternalLocked",
    "IClipboard",
  ],
  [
    "DisplayManager.getDisplay",
    "DisplayManagerGlobal.getCompatibleDisplay",
    "DisplayManager.getOrCreateDisplay",
  ],
  [
    "AudioManager.adjustVolume",
    "AudioService.adjustSuggestedStreamVolume",
    "IAudioService",
  ],
  [
    "InputManager.injectInputEvent",
    "InputManagerService.injectInputEventToTarget",
    "IInputManager",
  ],
  ["Vibrator.vibrate", "SystemVibrator.vibrate", "virtual"],
  [
    "SensorManager.registerListener",
    "SystemSensorManager.registerListenerImpl",
    "virtual",
  ],
  [
    "LocationManager.requestLocationUpdates",
    "LocationManagerService.registerLocationListener",
    "ILocationManager",
  ],
  [
    "ConnectivityManager.requestNetwork",
    "ConnectivityService.requestNetwork",
    "IConnectivityManager",
  ],
  [
    "CameraManager.openCamera",
    "CameraManager.openCameraDeviceUserAsync",
    "CameraManager.openCameraForUid",
  ],
  ["MediaPlayer.start", "MediaPlayer._start", "MediaPlayer.startImpl"],
];

// Android 14 call site assertions, never passed to the server.
// Require every step, including both Binder hops and posted work in audio.
export const sites = [
  [1474, 1508, 5891],
  [216, 251, 10930, 934, 10916, 10903],
  [808, 1044, 1084, 3006],
  [87, 4497],
  [619, 643, 693, 3521],
  [182, 469, 557],
  [629, 715],
  [1076, 192, 736, 1949, 2215, 2231, 8317, 6068],
  [989, 1227, 1217],
  [463, 501],
  [820],
  [1579],
  [4480, 4502, 4364, 4345],
  [899, 1101, 1079],
  [1393, 1419],
];
