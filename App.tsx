
import React from 'react';
import { OSProvider } from './context/OSContext';
import { MusicProvider } from './context/MusicContext';
import PhoneShell from './components/PhoneShell';
import VRBroadcast from './components/VRBroadcast';
import ChatBroadcast from './components/ChatBroadcast';
import DevDebugPanel from './components/DevDebugPanel';
import { isIOSStandaloneWebApp } from './utils/iosStandalone';
import { installDevDebugLifecycleCapture } from './utils/devDebug';
import { purgeLegacyApologyLetters } from './utils/letterbox';

const App: React.FC = () => {
  React.useEffect(() => {
    // 常驻监听前后台 / 焦点 / 网络事件；抓不抓由 devDebug 的 lifecycle 类勾选决定
    installDevDebugLifecycleCapture();
    // 道歉信功能已下线：一次性清理历史误判生成的道歉信（幂等闸门，失败下次重试）
    purgeLegacyApologyLetters();
  }, []);

  const useAbsoluteShell = typeof window !== 'undefined' && isIOSStandaloneWebApp();
  const shellClassName = useAbsoluteShell
    ? 'fixed inset-0 w-full h-full bg-transparent overflow-hidden'
    : 'relative w-full bg-transparent overflow-hidden';
  const shellStyle = useAbsoluteShell
    ? { height: 'var(--app-height, 100lvh)', minHeight: 'var(--app-height, 100lvh)' }
    : { height: 'var(--app-height, 100lvh)', minHeight: 'var(--app-height, 100lvh)' };

  return (
    <>
      <div
        className={shellClassName}
        style={shellStyle}
      >
        <div
          className={`${useAbsoluteShell ? 'absolute' : 'fixed'} inset-0 w-full h-full z-0 bg-transparent`}
          style={{ transform: 'translateZ(0)' }}
        >
          <OSProvider>
            <MusicProvider>
              <PhoneShell />
            </MusicProvider>
          </OSProvider>
        </div>
      </div>
      <VRBroadcast />
      <ChatBroadcast />
      {/* 调试浮球（非 prod 常显；正式版由设置页连点版本号 5 下解锁）—— 挂在全局覆盖层 */}
      <DevDebugPanel />
    </>
  );
};

export default App;
