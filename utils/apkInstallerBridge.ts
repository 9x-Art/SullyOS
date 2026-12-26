import { registerPlugin } from '@capacitor/core';

type ApkInstallerPlugin = {
 downloadApk(options: {
 url: string;
 fileName: string;
 }): Promise<{ ok: boolean; path: string }>;
 installApk(options: { path: string }): Promise<{ ok: boolean }>;
};

const ApkInstaller = registerPlugin<ApkInstallerPlugin>('ApkInstaller');

export async function downloadApkByNative(
 url: string,
 fileName: string,
): Promise<string> {
 const result = await ApkInstaller.downloadApk({ url, fileName });
 return result.path;
}

export async function installDownloadedApk(path: string): Promise<void> {
 await ApkInstaller.installApk({ path });
}