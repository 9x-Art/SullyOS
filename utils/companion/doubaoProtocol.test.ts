import { describe, it, expect } from 'vitest';
import { asrPacket, asrStartPacket, AsrTranscript, speechToneHint } from './doubaoProtocol';

describe('doubaoProtocol', () => {
  it('asrPacket builds v3 header with big-endian length', () => {
    const data = new Uint8Array([1, 2, 3]);
    const buf = asrPacket(2, data, true);
    const bytes = new Uint8Array(buf);
    const view = new DataView(buf);
    expect(bytes[0]).toBe(0x11);
    expect(bytes[1]).toBe((2 << 4) | 2); // type=2 full client request, last flag=2
    expect(view.getUint32(4)).toBe(3);
    expect(Array.from(bytes.slice(8))).toEqual([1, 2, 3]);
  });

  it('asrStartPacket declares 16k mono pcm bigmodel', () => {
    const buf = asrStartPacket();
    const json = new TextDecoder().decode(new Uint8Array(buf, 8));
    const cfg = JSON.parse(json);
    expect(cfg.audio).toMatchObject({ format: 'pcm', codec: 'raw', rate: 16000, bits: 16, channel: 1 });
    expect(cfg.request.model_name).toBe('bigmodel');
  });

  it('AsrTranscript accumulates definite segments and ignores duplicates', () => {
    const t = new AsrTranscript();
    const first = t.consume({ result: { utterances: [
      { text: '你好', start_time: 0, end_time: 100, definite: true },
    ] } });
    expect(first.finals).toEqual(['你好']);
    // 同一个 end_time 的片段重复推送 → 不再产出
    const dup = t.consume({ result: { utterances: [
      { text: '你好', start_time: 0, end_time: 100, definite: true },
    ] } });
    expect(dup.finals).toEqual([]);
  });

  it('AsrTranscript keeps non-definite text as partial', () => {
    const t = new AsrTranscript();
    const r = t.consume({ result: { utterances: [
      { text: '我正', start_time: 0, end_time: 50 },
    ] } });
    expect(r.finals).toEqual([]);
    expect(r.partial).toContain('我正');
  });

  it('asrStartPacket declares emotion detection only when asked', () => {
    const off = JSON.parse(new TextDecoder().decode(new Uint8Array(asrStartPacket(), 8)));
    expect(off.request.enable_emotion_detection).toBeUndefined();
    const on = JSON.parse(new TextDecoder().decode(new Uint8Array(asrStartPacket(true), 8)));
    expect(on.request.enable_emotion_detection).toBe(true);
  });

  it('AsrTranscript collects tones from definite utterance additions', () => {
    const t = new AsrTranscript();
    const r = t.consume({ result: { utterances: [
      { text: '你好呀', start_time: 0, end_time: 100, definite: true, additions: { emotion: 'happy' } },
    ] } });
    expect(r.finals).toEqual(['你好呀']);
    expect(r.tones?.length).toBe(1);
    expect(r.tones?.[0]).toMatchObject({ start: 0, end: 3, emotion: 'happy' });
    // 已提交的 tones 随一次 finalize 清空，不会泄漏到下一轮
    expect(t.consume({ result: { utterances: [] } }).tones).toBeUndefined();
  });

  it('speechToneHint renders a soft system-note, empty for no tones', () => {
    expect(speechToneHint()).toBe('');
    expect(speechToneHint([])).toBe('');
    const hint = speechToneHint([
      { start: 0, end: 2, emotion: 'happy' },
      { start: 3, end: 5, emotion: 'sad' },
    ]);
    expect(hint).toContain('第1～2字');
    expect(hint).toContain('偏开心');
    expect(hint).toContain('偏难过');
    expect(hint).toContain('以对方说的话为准');
  });
});
