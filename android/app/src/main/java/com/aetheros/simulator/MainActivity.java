package com.aetheros.simulator;

import android.content.Intent;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
 @Override
 public void onCreate(Bundle savedInstanceState) {
 registerPlugin(ApkInstallerPlugin.class);
 registerPlugin(AppUsagePlugin.class);
 registerPlugin(ShareTargetPlugin.class);
 super.onCreate(savedInstanceState);
 // 系统分享冷启动：ACTION_SEND 打到本 Activity 时从这里进暂存区
 ShareTargetPlugin.handleIncomingIntent(getIntent());
 }

 @Override
 protected void onNewIntent(Intent intent) {
 super.onNewIntent(intent);
 // 系统分享热启动（app 已在后台，singleTask 走 onNewIntent）
 ShareTargetPlugin.handleIncomingIntent(intent);
 }
}
