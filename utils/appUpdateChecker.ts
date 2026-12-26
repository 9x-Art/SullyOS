import { APP_VERSION, isNewerVersion } from './appVersion';

/**
 * 应用内更新检查（Android APK）。
 *
 * 发布流程见 docs/app-release.md：清单和 APK 都挂在公开仓库
 * 9x-Art/OS-apk 的 Release 上；用 releases/latest/download/ 的
 * 官方重定向，永远指向「最新一个 Release」里的 version.json——
 * 发新版只要把两个附件传上新 Release，App 端零改动。
 */
export interface UpdateManifest {
    version: string;
    apkUrl: string;
    notes?: string;
}

export const VERSION_JSON_URL = 'https://github.com/9x-Art/OS-apk/releases/latest/download/version.json';

export { APP_VERSION, isNewerVersion };

/** 拉取远端清单；有新版本返回 manifest，已是最新返回 null。失败抛错由调用方展示。 */
export async function checkForUpdate(): Promise<UpdateManifest | null> {
    const url = `${VERSION_JSON_URL}?_=${Date.now()}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`检查更新失败（HTTP ${res.status}）`);
    const manifest = await res.json() as UpdateManifest;
    if (!manifest || typeof manifest.version !== 'string' || typeof manifest.apkUrl !== 'string') {
        throw new Error('更新清单格式无效');
    }
    return isNewerVersion(manifest.version, APP_VERSION) ? manifest : null;
}
