/// <reference types="vite/client" />

// 圣诞特别时光等独立活动请求里透传的输出上限标记（本地 safeFetchJson 忽略，仅为编译兼容）。
interface RequestInit {
  __sullyFixedOutputLimit?: boolean;
  __sullyHandlesFailure?: boolean;
  __sullyMeta?: Record<string, unknown>;
}

declare const __BUILD_BRANCH__: string;
declare const __BUILD_COMMIT__: string;
declare const __APP_BUILD_ID__: string;
declare const __BUILD_BADGE_VISIBLE__: boolean;

// 动态 import 的 CDN 模块（运行时按需拉取，无本地类型）。
declare module 'https://esm.sh/html2canvas@1.4.1';

// @capacitor/file-transfer 在 Capacitor 6 已废弃且未安装；utils/appUpdateInstaller.ts
// 当前无调用方（APK 下载走 apkInstallerBridge 原生通道），补声明仅为编译通过。
declare module '@capacitor/file-transfer' {
  export interface FileTransferProgress {
    contentLength?: number;
    bytes: number;
  }
  export const FileTransfer: {
    addListener(
      event: 'progress',
      cb: (p: FileTransferProgress) => void,
    ): Promise<{ remove(): Promise<void> }>;
    downloadFile(opts: { url: string; path: string; progress?: boolean }): Promise<unknown>;
  };
}
