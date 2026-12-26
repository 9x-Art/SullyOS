// 用户空间（#806 本地自写接线）：必须作为第一个静态依赖求值，
// 让 installSpaceStorage 在任何其它模块读 localStorage 之前装好按空间的视图。
// 不整文件搬上游 appEntry.tsx —— 它 import 了 unifiedPushRuntime / nativeAmsgPush
// 等 2.0 推送模块；按约定 2.0 本轮攒置，这里只接空间视图层。
import './utils/installUserSpace';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installTranslateCrashGuard } from './utils/translateCrashGuard';
import { ActiveMsgRuntime } from './utils/activeMsgRuntime';
import { KeepAlive } from './utils/keepAlive';
import { ProactiveChat } from './utils/proactiveChat';
import { VRScheduler } from './utils/vrWorld/scheduler';
import { CollectionVisitScheduler } from './utils/collectionVisitScheduler';
import { installIOSStandaloneWorkaround } from './utils/iosStandalone';
import { normalizeFontScale } from './utils/fontScaleNormalizer';
import { installWakeListener } from './utils/proactivePushConfig';

// Register the keep-alive Service Worker early so it's ready before any AI calls
KeepAlive.init().then(() => {
  // Resume any active proactive schedule after SW is ready
  ProactiveChat.resume();
  // Resume 「彼方」 autonomous-login schedules
  VRScheduler.resume();
  // Resume 「逛私藏馆」 autonomous-visit schedules
  CollectionVisitScheduler.resume();
  void ActiveMsgRuntime.init();
  // Record every wake the SW reports so the diagnostic panel can show "last received".
  installWakeListener();
});

installIOSStandaloneWorkaround();
normalizeFontScale();

// 浏览器自动翻译 (Chrome/Edge 等) 会改动 React 托管的 DOM，导致 reconcile 时
// insertBefore/removeChild 抛 NotFoundError 白屏。挂载前先打护栏。详见该 util 注释。
installTranslateCrashGuard();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
