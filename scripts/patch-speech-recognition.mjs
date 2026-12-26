/**
 * SullyOS patch for @capacitor-community/speech-recognition v6.0.1 (2026-12-16)
 *
 * 问题：partialResults 模式下 start() 已经 call.resolve()（Java 第 202 行），
 * 之后识别器 onError 又对同一个 call 二次 call.reject()（第 295 行）。
 * Capacitor bridge 在 resolve 后已删除 callback，迟到的 reject 走 native-bridge.js:976
 * 的 console.warn，JS 的 start().catch() 收不到 —— 于是那句 Java 写死的英文原文
 * "Didn't understand, please try again." 直接冒出来，且 12-12 加的 friendlyError 静默
 * 逻辑完全够不着。
 *
 * 修法：partialResults 模式下不再 call.reject()，改发自定义事件 "recognitionError"，
 * JS 层（utils/speechToText.ts startNative）监听该事件做静默收尾。
 * 非 partialResults（popup）路径保持原样。
 *
 * 幂等：文件里已有 recognitionError 标记就跳过。
 * 触发：package.json 的 postinstall（重装依赖自动重打），也可手动 `node scripts/patch-speech-recognition.mjs`。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const REL = path.join(
  'android', 'src', 'main', 'java', 'com', 'getcapacitor', 'community',
  'speechrecognition', 'SpeechRecognition.java',
);

// pnpm 的 hash 目录名会变，动态找；同时兼容直连路径（npm / yarn）。
const candidates = [];
try {
  for (const name of fs.readdirSync(path.join(ROOT, 'node_modules', '.pnpm'))) {
    if (name.startsWith('@capacitor-community+speech')) {
      candidates.push(path.join(ROOT, 'node_modules', '.pnpm', name, 'node_modules', '@capacitor-community', 'speech-recognition', REL));
    }
  }
} catch { /* .pnpm 不存在 */ }
candidates.push(path.join(ROOT, 'node_modules', '@capacitor-community', 'speech-recognition', REL));

const OLD = `        public void onError(int error) {
            SpeechRecognition.this.stopListening();
            String errorMssg = getErrorText(error);

            if (this.call != null) {
                call.reject(errorMssg);
            }
        }`;

const NEW = `        public void onError(int error) {
            SpeechRecognition.this.stopListening();
            String errorMssg = getErrorText(error);

            // SullyOS patch (2026-12-16): partialResults 模式下 start() 已 call.resolve()，
            // 这里再 call.reject() 会变成无人接收的迟到 reject —— Capacitor 只 console.warn
            // 英文原文 "Didn't understand, please try again."，JS 的 catch 收不到。
            // 改发自定义事件，由 JS 层静默收尾；非 partialResults（popup）路径保持原样。
            if (this.partialResults) {
                JSObject ret = new JSObject();
                ret.put("message", errorMssg);
                SpeechRecognition.this.notifyListeners("recognitionError", ret);
            } else if (this.call != null) {
                call.reject(errorMssg);
            }
        }`;

let patched = 0;
let skipped = 0;
for (const file of candidates) {
  if (!fs.existsSync(file)) continue;
  const src = fs.readFileSync(file, 'utf8');
  if (src.includes('recognitionError')) { skipped += 1; continue; }
  if (!src.includes(OLD)) {
    console.warn(`[stt-patch] 未找到预期的 onError 代码块（插件版本可能已变），跳过: ${file}`);
    continue;
  }
  fs.writeFileSync(file, src.replace(OLD, NEW), 'utf8');
  patched += 1;
  console.log(`[stt-patch] 已打补丁: ${file}`);
}

if (patched === 0 && skipped === 0) {
  console.warn('[stt-patch] 未定位到语音插件 Android 源码，补丁未生效。检查 node_modules 是否已安装。');
} else {
  console.log(`[stt-patch] 完成：新打 ${patched}，已存在 ${skipped}。`);
}
