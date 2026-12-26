#!/usr/bin/env node
/**
 * SullyOS Android 发布助手 —— 一条命令改完所有版本号。
 *
 * 用法：
 *   node scripts/release-android.mjs            # versionCode +1，versionName 补丁位 +0.0.1
 *   node scripts/release-android.mjs 1.1.0      # 指定版本名（versionCode 仍然 +1）
 *   node scripts/release-android.mjs 1.1.0 --code 7
 *
 * 做完之后跟着提示走：构建 APK → 上传 → 更新 Vercel 上的 version.json。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const versionFile = path.join(root, 'utils', 'appVersion.ts');
const gradleFile = path.join(root, 'android', 'app', 'build.gradle');

const read = p => fs.readFileSync(p, 'utf8');

// ── 解析参数 ──────────────────────────────────────────────
const argv = process.argv.slice(2);
let versionArg = argv.find(a => /^\d+\.\d+\.\d+$/.test(a)) || null;
const codeArgIdx = argv.indexOf('--code');
let codeArg = codeArgIdx >= 0 ? parseInt(argv[codeArgIdx + 1], 10) : NaN;

// ── 当前状态 ──────────────────────────────────────────────
const appVersionSrc = read(versionFile);
const currentVersion = (appVersionSrc.match(/APP_VERSION = '([^']+)'/) || [])[1];
if (!currentVersion) { console.error('✗ utils/appVersion.ts 里找不到 APP_VERSION'); process.exit(1); }

const gradleSrc = read(gradleFile);
const currentCode = parseInt((gradleSrc.match(/versionCode (\d+)/) || [])[1], 10);
const currentGradleName = (gradleSrc.match(/versionName "([^"]+)"/) || [])[1];
if (!Number.isSafeInteger(currentCode)) { console.error('✗ android/app/build.gradle 里找不到 versionCode'); process.exit(1); }

// ── 计算新版本 ────────────────────────────────────────────
const nextCode = Number.isSafeInteger(codeArg) ? codeArg : currentCode + 1;
const nextVersion = versionArg || (() => {
    const [a, b, c] = currentVersion.split('.').map(n => parseInt(n, 10) || 0);
    return `${a}.${b}.${c + 1}`;
})();

console.log(`当前版本: v${currentVersion} (versionCode ${currentCode}, gradle versionName "${currentGradleName}")`);
console.log(`目标版本: v${nextVersion} (versionCode ${nextCode})`);

// ── 写 utils/appVersion.ts ────────────────────────────────
fs.writeFileSync(versionFile, appVersionSrc.replace(/APP_VERSION = '[^']+'/, `APP_VERSION = '${nextVersion}'`));
console.log('✓ utils/appVersion.ts');

// ── 写 android/app/build.gradle ───────────────────────────
let newGradle = gradleSrc
    .replace(/versionCode \d+/, `versionCode ${nextCode}`)
    .replace(/versionName "[^"]+"/, `versionName "${nextVersion}"`);
fs.writeFileSync(gradleFile, newGradle);
console.log('✓ android/app/build.gradle');

// ── 生成 release/version.json 模板 ────────────────────────
const releaseDir = path.join(root, 'release');
fs.mkdirSync(releaseDir, { recursive: true });
const manifest = {
    version: nextVersion,
    // APK 附件随 Release 一起传，链接用 versioned 下载地址（指向本版，不用 latest）
    apkUrl: `https://github.com/9x-Art/OS-apk/releases/download/v${nextVersion}/app-release.apk`,
    notes: [
        // TODO: 本版更新说明（会显示在设置-检查更新里）
        '问题修复与体验优化',
    ],
};
fs.writeFileSync(path.join(releaseDir, 'version.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('✓ release/version.json（notes 记得改成本版更新说明）');

// ── 后续步骤提示 ──────────────────────────────────────────
console.log(`
下一步（手动）：
 1. npm run build && npx cap sync android && cd android && gradlew.bat assembleRelease
 2. 到 https://github.com/9x-Art/OS-apk/releases 新建 Release（tag: v${nextVersion}）
    上传两个附件：release/app-release.apk 和 release/version.json
    —— App 永远拉「最新 Release」的 version.json，所以两个都要传！
 3. commit + push（版本号变更入库）

App 内：设置 → 检查更新，就能看到新版本并下载安装。
`);
