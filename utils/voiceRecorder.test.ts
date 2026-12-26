import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isRecorderSupported, startRecording } from './voiceRecorder';

describe('voiceRecorder', () => {
  const OriginalMR = (globalThis as any).MediaRecorder;
  let stopTrack: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    stopTrack = vi.fn();
    (globalThis as any).MediaRecorder = undefined;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn() }, configurable: true,
    });
  });
  afterEach(() => {
    (globalThis as any).MediaRecorder = OriginalMR;
  });

  it('isRecorderSupported false when MediaRecorder missing', () => {
    expect(isRecorderSupported()).toBe(false);
  });

  it('startRecording throws friendly error when unsupported', async () => {
    await expect(startRecording({})).rejects.toThrow('当前环境不支持录音');
  });

  it('collects chunks into a Blob and stops tracks on stop()', async () => {
    let instance: any;
    class FakeMR {
      static isTypeSupported = () => true;
      mimeType = 'audio/webm';
      state = 'recording';
      ondataavailable: ((e: any) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: ((e: any) => void) | null = null;
      constructor() { instance = this; }
      start() { /* noop */ }
      stop() { this.state = 'inactive'; }
    }
    (globalThis as any).MediaRecorder = FakeMR;
    (navigator.mediaDevices!.getUserMedia as any) = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });

    const onBlob = vi.fn();
    const session = await startRecording({ onBlob });
    // 模拟浏览器推来一段音频数据，然后停录并触发 onstop
    instance.ondataavailable?.({ data: new Blob(['audio-bytes'], { type: 'audio/webm' }) });
    await session.stop();
    instance.onstop?.();

    expect(onBlob).toHaveBeenCalledTimes(1);
    const blob = onBlob.mock.calls[0][0] as Blob;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it('cancel() never delivers a blob', async () => {
    let instance: any;
    class FakeMR {
      static isTypeSupported = () => true;
      mimeType = 'audio/webm';
      state = 'recording';
      ondataavailable: ((e: any) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: ((e: any) => void) | null = null;
      constructor() { instance = this; }
      start() { /* noop */ }
      stop() { this.state = 'inactive'; }
    }
    (globalThis as any).MediaRecorder = FakeMR;
    (navigator.mediaDevices!.getUserMedia as any) = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });

    const onBlob = vi.fn();
    const session = await startRecording({ onBlob });
    instance.ondataavailable?.({ data: new Blob(['x']) });
    session.cancel();
    instance.onstop?.();

    expect(onBlob).not.toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });
});
