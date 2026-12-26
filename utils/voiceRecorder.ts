/**
 * 本地语音条录音层（2026-12-06，SullyOS fork）。
 *
 * 上游私聊语音条的录音来自豆包 ASR 的 PCM 流（server/worker 代理），本地没有那条链路；
 * 这里用浏览器/原生 WebView 都支持的 MediaRecorder 直接采麦克风，产出一个可播放的 Blob。
 * 识别仍走本地 `utils/speechToText.ts`（Web = webkitSpeechRecognition，APK = Capacitor 插件），
 * 两者并行启动、共用一次授权。
 *
 * 格式：Web 通常 audio/webm;codecs=opus，原生 WebView 通常 audio/mp4 —— 都可直接塞 <audio src>。
 */

export interface RecordingSession {
  /** 停录。resolve 时 blob 已通过 onBlob 回调交出（若采到数据）。 */
  stop: () => Promise<void>;
  /** 取消：停录且不交付 blob。 */
  cancel: () => void;
}

export interface RecorderCallbacks {
  /** 录音数据就绪（通常在 stop() 后触发）。 */
  onBlob?: (blob: Blob) => void;
  onError?: (message: string) => void;
}

const pickMimeType = (): string | undefined => {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const type of candidates) {
    try { if (MediaRecorder.isTypeSupported(type)) return type; } catch { /* ignore */ }
  }
  return undefined;
};

export const isRecorderSupported = (): boolean => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

/**
 * 开始录音。调用方需在用户手势里调用（麦克风授权要求）。
 * 返回 session；无论有没有识别结果，stop() 后都会把录音 Blob 交给 onBlob。
 */
export async function startRecording(cb: RecorderCallbacks): Promise<RecordingSession> {
  if (!isRecorderSupported()) throw new Error('当前环境不支持录音');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = pickMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: BlobPart[] = [];
  let cancelled = false;
  let finished = false;

  recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
  recorder.onerror = () => {
    if (cancelled) return;
    cb.onError?.('录音出错了，请重试');
  };
  recorder.onstop = () => {
    if (finished) return;
    finished = true;
    stream.getTracks().forEach(t => t.stop());
    if (cancelled) return;
    if (!chunks.length) { cb.onError?.('没录到声音，请重试'); return; }
    cb.onBlob?.(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }));
  };

  recorder.start();
  return {
    stop: async () => {
      if (recorder.state === 'inactive') return;
      recorder.stop();
    },
    cancel: () => {
      cancelled = true;
      if (recorder.state !== 'inactive') recorder.stop();
      else stream.getTracks().forEach(t => t.stop());
    },
  };
}
