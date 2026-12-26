/**
 * Unified speech-to-text (STT).
 *
 * 策略（2026-12-06 豆包 ASR 同步后）：
 *   - 豆包流式识别（provider='doubao'）：AudioWorklet 采 PCM → 本应用代理 Worker → 火山引擎。
 *     边说边转写、产出 WAV 录音（onRecording），Key 留在服务端转发，不进前端日志。
 *   - Web 平台  → native `webkitSpeechRecognition` / `SpeechRecognition`（零依赖，streams interim）。
 *   - Capacitor app → `@capacitor-community/speech-recognition`（设备端），动态 import 不进 web bundle。
 *
 * 向后兼容：`startStt(lang, cb)` 两参数签名继续可用（Call App 在用），第三参数 apiConfig 可选。
 * 用户默认中文，识别语言固定 zh-CN 与角色 TTS 输出语言无关。
 */
import { Capacitor } from '@capacitor/core';
import type { APIConfig, SttProvider } from '../types';
import { startDoubaoListening, canUseDoubaoListening } from './companion/doubaoListening';
import type { SpeechTone } from './companion/doubaoProtocol';

export interface SttCallbacks {
  /** Fired repeatedly with the best-so-far transcript (interim + final). */
  onPartial?: (text: string) => void;
  /** Fired once with the final transcript when recognition settles. */
  onFinal?: (text: string) => void;
  /** 豆包情绪识别（仅 doubao provider）：本轮各语段的语气估计。本地识别分支从不触发。 */
  onTones?: (tones: SpeechTone[]) => void;
  /** Fired on any recognition error (already turned into a friendly message). */
  onError?: (message: string) => void;
  /** Fired when the session ends for any reason (success, error, or stop). */
  onEnd?: () => void;
  /** 上游兼容：麦克风开始收音（豆包分支）；Web/原生分支不触发。 */
  onListening?: () => void;
  /** 上游兼容：转写中状态（豆包分支）；Web/原生分支不触发。 */
  onTranscribing?: (active: boolean) => void;
  /** 上游兼容：产出的录音 WAV（豆包分支，_pcmWave 编码）；本地识别分支无此回调。 */
  onRecording?: (blob: Blob) => void;
}

export interface SttSession {
  /** Stop listening. Safe to call multiple times. */
  stop: () => void;
  /** 上游兼容：取消（豆包分支立即中止；本地分支等同 stop）。 */
  cancel?: () => void;
}

export interface SttProviderOption {
  id: SttProvider;
  label: string;
  shortLabel: string;
  desc: string;
  keyHint: string;
}

/** 语音转文字平台选项（设置页展示用，照搬上游口径）。 */
export const STT_PROVIDER_OPTIONS: SttProviderOption[] = [
  { id: 'doubao', label: '豆包流式语音识别 2.0', shortLabel: '豆包', desc: '边说边转写', keyHint: '请先填写豆包语音 Key' },
  { id: 'minimax', label: 'MiniMax ASR', shortLabel: 'MiniMax', desc: '海螺官方 asr-1.0', keyHint: '需先填写 MiniMax API Key' },
  { id: 'fishaudio', label: '鱼声 Fish ASR', shortLabel: '鱼声 Fish', desc: '官方 transcribe-1-pro', keyHint: '需先填写鱼声 Fish Audio Key' },
];

const isNative = (): boolean => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};

const getWebCtor = (): any =>
  (typeof window !== 'undefined' && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)) || null;

/** Whether voice input is usable in the current environment. */
export const isSttSupported = (): boolean => {
  if (isNative()) return true; // plugin present; actual availability resolved at start()
  return !!getWebCtor();
};

/** 豆包配置是否填了 Key（provider 决策用）。 */
export const isSttProviderConfigured = (provider: SttProvider, apiConfig?: Partial<APIConfig> | null): boolean => {
  if (provider === 'doubao') return !!apiConfig?.companionStt?.apiKey?.trim();
  if (provider === 'minimax') return !!(apiConfig as any)?.minimaxApiKey?.trim();
  if (provider === 'fishaudio') return !!(apiConfig as any)?.fishAudioApiKey?.trim();
  return false;
};

/** 解析当前生效的 STT provider：显式 sttProvider 优先，未配置回落浏览器识别（保持旧行为）。 */
export const resolveSttProvider = (apiConfig?: Partial<APIConfig> | null): SttProvider | null => {
  const explicit = apiConfig?.sttProvider;
  if (!explicit || explicit === 'browser') return null;
  if (explicit === 'doubao') return isSttProviderConfigured('doubao', apiConfig) ? 'doubao' : null;
  return isSttProviderConfigured(explicit, apiConfig) ? explicit : null;
};

/** 供设置页展示当前 provider 的短名。 */
export const getSttProviderLabel = (provider: SttProvider | null): string =>
  STT_PROVIDER_OPTIONS.find(o => o.id === provider)?.shortLabel ?? '浏览器识别';

/** PCM ArrayBuffer 片段拼成 16-bit 单声道 WAV Blob（豆包 onRecording 用）。 */
function pcmWave(chunks: ArrayBuffer[], dstRate = 16000): Blob {
  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, dstRate, true);
  view.setUint32(28, dstRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, size, true);
  return new Blob([header, ...chunks], { type: 'audio/wav' });
}

const MAX_RECORDING_MS = 60_000;

const friendlyError = (raw: string): string => {
  if (/not-allowed|denied|permission/i.test(raw)) return '麦克风权限被拒绝，去系统设置里允许一下';
  if (/no-speech/i.test(raw)) return '没听清，再说一次？';
  if (/network/i.test(raw)) return '语音识别服务连不上，检查下网络';
  // 静默类：用户按住但没说话 / native 静音超时 / 主动取消。这些不算错误，
  // 交给 onEnd 走「没识别到说话声」的常规收尾即可，别把英文原文弹给用户
  // （2026-12-12：Android 插件的 "Didn't understand, please try again." 刷了两条 error 日志）。
  if (/aborted|didn'?t understand|no match|no speech input|matches zero|silent/i.test(raw)) return '';
  return raw || '语音识别出错了';
};

// 看门狗时长：开麦后这么久还没有任何音频/语音/结果信号，就判定这个浏览器的
// 在线识别后端不可用（国内套壳浏览器常见：有 webkitSpeechRecognition 对象、
// 麦克风也亮，但永远不返回结果、也不报错）。
const STT_WATCHDOG_MS = 7000;

/**
 * native 语音开麦后「完全没有任何声音信号」时的收尾宽限（2026-12-12）。
 * 比 Web 看门狗略长：Android 系统识别器插入式启动 + 用户可能只是还没开口。
 * 只在这段时间内一次 partial 都没出现时触发；一旦用户开口就撤销，之后想说多久说多久。
 */
const STT_NATIVE_WATCHDOG_MS = 9000;

const startWeb = (lang: string, cb: SttCallbacks): SttSession => {
  const Ctor = getWebCtor();
  if (!Ctor) throw new Error('当前浏览器不支持语音识别');
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  // 持续聆听到用户手动停（贴合 UI 的「点麦克风结束」），别一遇停顿就自己断。
  rec.continuous = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  let ended = false;
  // 是否收到过识别器「活着」的信号（音频开始 / 检测到说话 / 出结果）。
  let gotSignal = false;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  const clearWatchdog = () => { if (watchdog) { clearTimeout(watchdog); watchdog = null; } };
  const markAlive = () => { gotSignal = true; clearWatchdog(); cb.onListening?.(); };

  rec.onaudiostart = markAlive;
  rec.onspeechstart = markAlive;
  rec.onresult = (e: any) => {
    markAlive();
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i += 1) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    cb.onPartial?.((finalText + interim).trim());
  };
  rec.onerror = (e: any) => {
    const msg = friendlyError(String(e?.error || ''));
    if (msg) cb.onError?.(msg);
  };
  rec.onend = () => {
    if (ended) return;
    ended = true;
    clearWatchdog();
    const f = finalText.trim();
    if (f) cb.onFinal?.(f);
    cb.onEnd?.();
  };
  rec.start();
  // 若在看门狗时限内识别器毫无生命迹象，多半是这个浏览器没有可用的在线识别
  // 服务（套壳浏览器/缺 Google 服务的 WebView）。明确告诉用户，别让麦克风空亮。
  watchdog = setTimeout(() => {
    if (gotSignal || ended) return;
    cb.onError?.('这个浏览器识别不到语音，多半不支持在线语音识别（国内套壳浏览器常见）。换 Chrome / Edge，或者直接打字吧。');
    try { rec.stop(); } catch { /* ignore */ }
  }, STT_WATCHDOG_MS);
  return { stop: () => { clearWatchdog(); try { rec.stop(); } catch { /* ignore */ } } };
};

const startNative = async (lang: string, cb: SttCallbacks): Promise<SttSession> => {
  const { SpeechRecognition } = await import('@capacitor-community/speech-recognition');

  const perm = await SpeechRecognition.checkPermissions().catch(() => ({ speechRecognition: 'prompt' as const }));
  if (perm.speechRecognition !== 'granted') {
    const req = await SpeechRecognition.requestPermissions();
    if (req.speechRecognition !== 'granted') throw new Error('麦克风权限被拒绝');
  }

  let lastPartial = '';
  let ended = false;
  let everPartial = false;
  const handles: Array<{ remove: () => void | Promise<void> }> = [];

  const partialHandle = await SpeechRecognition.addListener('partialResults', (data: any) => {
    const m = data?.matches?.[0];
    if (m) { lastPartial = m; everPartial = true; cb.onPartial?.(m); }
  });
  handles.push(partialHandle);

  // native 静音兜底（2026-12-12）：按住后若长时间没有任何 partial 信号，插件的
  // Android 端会自己 DNS 超时并报 "Didn't understand"（就是那两条 Application error）。
  // 这里给一个看门狗：开麦 N 秒还没吐过任何 partial → 主动收尾（拿到什么算什么）。
  // 有 partial 之后就不再看门狗——之后用户想说多久说多久，交给用户松手 stop() 结束。
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  const clearWatchdog = () => { if (watchdog) { clearTimeout(watchdog); watchdog = null; } };

  const finish = (finalText: string, errMsg?: string) => {
    if (ended) return;
    ended = true;
    clearWatchdog();
    handles.forEach(h => { try { h.remove(); } catch { /* ignore */ } });
    const msg = errMsg ? friendlyError(errMsg) : '';
    // 静默类错误（no-speech / Didn't understand / No match）msg='' → 不弹错，只收尾。
    if (msg) cb.onError?.(msg);
    else if (finalText) cb.onFinal?.(finalText);
    cb.onEnd?.();
  };

  // SullyOS 补丁（2026-12-16）：原生 onError 事件通道。
  // partialResults 模式下 start() 早已 resolve，原生识别器超时/无匹配时插件原本对同一
  // 个 call 二次 reject → Capacitor 只 console.warn 英文原文 "Didn't understand,
  // please try again."，JS 的 start().catch() 收不到，12-12 的 friendlyError 也够不着。
  // 插件 Java 补丁把那条错误改发 "recognitionError" 事件；这里静默收尾：有 partial 文本
  // 就用它落字，没有就走 onEnd 的常规「没识别到」提示，绝不弹英文原文。
  try {
    const errHandle = await (SpeechRecognition as any).addListener('recognitionError', () => {
      finish(lastPartial.trim());
    });
    handles.push(errHandle);
  } catch { /* 插件未打补丁/旧版无此事件，忽略 */ }

  // ⚠️ 关键修复：partialResults:true 时 start() 会**立刻 resolve**（插件文档明说
  // "respond directly without result"），旧代码把这个 resolve 当识别完成 → finish('')
  // → onEnd → UI 立刻报「没有识别到说话声」并结束。这正是「一按下去不动就自动结束」。
  // 现在 start() 只负责开麦，真正结束只认两种信号：
  //   ① 用户松手 → 本 session 的 stop()（下面的 stop 方法）
  //   ② 上面看门狗判定 native 静音超时（无 partial 且超时）
  SpeechRecognition.start({ language: lang, partialResults: true, popup: false, maxResults: 1 })
    .then(() => {
      // 开麦成功，仅设置看门狗；绝不 finish。
      if (!ended) {
        watchdog = setTimeout(() => { if (!ended && !everPartial) finish(''); }, STT_NATIVE_WATCHDOG_MS);
      }
    })
    .catch((e: any) => finish('', e?.message || 'native-error'));

  return {
    stop: () => {
      clearWatchdog();
      // 松手 → 把累积到的部分/最终结果作为最终文本收尾，不再等 native（它此时可能还挂着）。
      SpeechRecognition.stop().catch(() => { /* ignore */ });
      finish(lastPartial.trim());
    },
  };
};

/** 豆包流式识别分支（照搬上游 startStt 的 provider==='doubao' 段）。 */
const startDoubao = (apiConfig: Partial<APIConfig>, cb: SttCallbacks): SttSession => {
  const stt = apiConfig.companionStt;
  if (!stt?.apiKey?.trim()) throw new Error('请先在「设置 → 语音与写歌」填写豆包语音 Key');
  if (!canUseDoubaoListening()) throw new Error('此浏览器不支持豆包连续收音，请使用新版浏览器或文字输入');
  let confirmed = '';
  let partial = '';
  let ended = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const chunks: ArrayBuffer[] = [];
  const complete = (snapshot?: string) => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    const text = (snapshot || confirmed + partial).trim();
    if (text && (!cb.onRecording || chunks.length)) {
      if (cb.onRecording) cb.onRecording(pcmWave(chunks, 16000));
      cb.onFinal?.(text);
    } else if (cb.onRecording) cb.onError?.('没听清刚才那句话，请再试一次');
    cb.onEnd?.();
  };
  const publish = () => cb.onPartial?.(confirmed + partial);
  const release = startDoubaoListening(stt, {
    speech() {},
    state(label) { if (label === '豆包正在听') cb.onListening?.(); },
    partial(text) { if (!ended) { partial = text; publish(); } },
    final(text, tones) { if (!ended) { confirmed += text; publish(); if (tones?.length) cb.onTones?.(tones); } },
    error(message) {
      if (ended) return;
      ended = true; clearTimeout(timer); cb.onError?.(message); cb.onEnd?.();
    },
  }, cb.onRecording ? {
    detectEmotion: true,
    onPcm: bytes => chunks.push(bytes),
    onFinished: complete,
  } : undefined);
  const stop = () => {
    if (ended) return;
    if (cb.onRecording) { cb.onTranscribing?.(true); release.finish(); }
    else { release(); complete(); }
  };
  if (cb.onRecording) timer = setTimeout(stop, MAX_RECORDING_MS);
  return { stop, cancel() { ended = true; clearTimeout(timer); release(); } };
};

/**
 * Start a speech-to-text session. Resolves to a handle you can `stop()`.
 * All transcripts arrive via the callbacks.
 *
 * 第三参数 apiConfig 可选：传了且 sttProvider='doubao'（有 Key）走豆包流式识别；
 * 不传或浏览器识别则维持原有 Web/Capacitor 行为（Call App 旧签名零回归）。
 */
export const startStt = async (lang: string, cb: SttCallbacks, apiConfig?: Partial<APIConfig> | null): Promise<SttSession> => {
  const language = lang || 'zh-CN';
  if (apiConfig && resolveSttProvider(apiConfig) === 'doubao') return startDoubao(apiConfig, cb);
  if (isNative()) return startNative(language, cb);
  return startWeb(language, cb);
};
