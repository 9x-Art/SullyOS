/**
 * 私聊语音条输入弹窗（2026-12-06）。
 * UI/交互/文案/样式逐字照搬上游 b9b6decf8 ChatVoiceInput.tsx + chatVoiceInput.css；
 * 识别层按配置分流：sttProvider='doubao'(有 Key) → 豆包流式识别（PCM 直出 WAV 录音，走代理 Worker）；
 * 否则回落本地识别（Web=webkitSpeechRecognition / APK=Capacitor 插件）+ MediaRecorder 录音。
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Microphone, PaperPlaneTilt, X } from '@phosphor-icons/react';
import type { APIConfig } from '../../types';
import { isSttSupported, resolveSttProvider, startStt, type SttCallbacks, type SttSession } from '../../utils/speechToText';
import type { SpeechTone } from '../../utils/companion/doubaoProtocol';
import { startRecording, type RecordingSession } from '../../utils/voiceRecorder';
import { countVoiceInput } from '../../utils/chatVoiceUsage';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import './chatVoiceInput.css';

interface Take {
  stt?: SttSession;
  recorder?: RecordingSession;
  released?: boolean;
  recording?: Blob;
  transcript?: string;
  tones?: SpeechTone[];
  sending?: boolean;
}

interface VoiceDialogProps {
  /** 是否可用识别（本地 isSttSupported）。不传=可用。 */
  listen?: () => boolean;
  /** 豆包配置：有 provider=doubao 时走豆包识别（onRecording 产 WAV）。 */
  config?: APIConfig;
  onSend(text: string, recording?: Blob, tones?: SpeechTone[]): Promise<void>;
  onClose(): void;
}

export default function ChatVoiceInput({ config, ...actions }: Omit<VoiceDialogProps, 'listen'> & { config: APIConfig }) {
  const provider = resolveSttProvider(config);
  const canListen = provider === 'doubao' || isSttSupported();
  return <ChatVoiceDialog {...actions} config={config} listen={() => canListen} />;
}

export function ChatVoiceDialog({ listen, config, onSend, onClose }: VoiceDialogProps) {
  const [label, setLabel] = useState('按住说话');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const take = useRef<Take | null>(null);
  const down = useRef<number | 'keyboard' | null>(null);
  const canListen = listen ? listen() : false;
  const mode: '录音' | '文字' = canListen ? '录音' : '文字';
  const dialogRef = useRef<HTMLDialogElement>(null);
  useLocalBackHandler(() => { onClose(); return true; }, 40);
  useEffect(() => {
    countVoiceInput(mode, '打开');
  }, [mode]);
  useEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      dialog.close?.();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  // APK 防御：打开弹窗时清掉可能残留的按压状态，避免上一轮异常导致后续长按被静默吞掉。
  useEffect(() => {
    down.current = null;
    take.current = null;
  }, []);
  const cancel = () => {
    const current = take.current;
    take.current = null;
    down.current = null;
    if (current && !current.sending) countVoiceInput(mode, '取消');
    // 豆包 session 有 cancel（立即中止、不发 WAV）；本地识别 session 只有 stop
    if (current?.stt?.cancel) current.stt.cancel();
    else current?.stt?.stop();
    current?.recorder?.cancel();
  };
  useEffect(() => {
    const leave = () => { if (document.hidden) { cancel(); setLabel('按住说话'); } };
    document.addEventListener('visibilitychange', leave);
    return () => { document.removeEventListener('visibilitychange', leave); cancel(); };
  }, []);
  const send = async (current: Take, text: string) => {
    current.sending = true; setLabel('正在发送…');
    try {
      await onSend(text, current.recording, current.tones);
      countVoiceInput(mode, '发出');
      if (take.current === current) setDraft('');
    } catch {
      countVoiceInput(mode, '保存失败');
      if (take.current === current) setError('语音条未能保存，请重试。');
    } finally {
      if (take.current === current) { take.current = null; setLabel('按住说话'); }
    }
  };
  const begin = async (pointer: number | 'keyboard') => {
    if (!canListen || take.current || down.current !== null) return;
    down.current = pointer;
    const current: Take = {};
    take.current = current;
    countVoiceInput(mode, '尝试');
    setError(''); setLabel('正在打开麦克风…');
    let capturing = false;
    const fail = (message: string, reason: '无文本' | '转写失败' | '收音失败' = capturing ? '转写失败' : '收音失败') => {
      if (take.current !== current) return;
      take.current = null; down.current = null;
      setError(message); setLabel('按住说话'); countVoiceInput(mode, reason);
      current.recorder?.cancel();
    };
    try {
      // 汇合逻辑：录音(blob) 与转写(text) 都到齐、且用户已松手 → 发送
      const onBlob = (blob: Blob) => {
        current.recording = blob;
        if (current.transcript && current.released && !current.sending) void send(current, current.transcript);
      };
      const callbacks: SttCallbacks = {
        onPartial(text) {
          if (text) capturing = true;
          if (take.current === current && !current.released) setLabel('松开发送');
        },
        onListening() { capturing = true; if (take.current === current && !current.released) setLabel('松开发送'); },
        onTranscribing() { if (take.current === current) setLabel('正在转文字…'); },
        onRecording: onBlob,
        onTones(tones) { if (take.current === current) current.tones = tones; },
        onFinal(text) {
          if (take.current !== current) return;
          current.transcript = text;
          // 录音可能还没 stop 完，等 onRecording/onBlob 汇合再发
          if (current.recording && current.released && !current.sending) void send(current, text);
          else if (current.released) setLabel('正在整理录音…');
          else setLabel('录音已结束，松开发送');
        },
        onError: fail,
        onEnd() { if (take.current === current && !current.transcript && !current.sending) fail('没有识别到说话声，请重试。', '无文本'); },
      };
      const isDoubao = !!config && resolveSttProvider(config) === 'doubao';
      if (isDoubao) {
        // 豆包分支：startStt 内部用 AudioWorklet 采 PCM，onRecording 直接产 WAV，无需 MediaRecorder
        const stt = await startStt('zh-CN', callbacks, config);
        current.stt = stt;
        if (take.current !== current) stt.stop?.();
        else if (current.released) stt.stop?.();
      } else {
        // 本地识别分支：MediaRecorder 录音 + 浏览器/插件识别并行
        const recPromise = startRecording({
          onBlob,
          onError(msg) { if (take.current === current) fail(msg, '收音失败'); },
        });
        const sttPromise = startStt('zh-CN', callbacks);
        const [recorder, stt] = await Promise.all([recPromise, sttPromise]);
        current.recorder = recorder;
        current.stt = stt;
        if (take.current !== current) { stt.stop(); recorder.cancel(); }
        else if (current.released) { stt.stop(); void recorder.stop(); }
      }
    } catch (cause) { fail(cause instanceof Error ? cause.message : '麦克风未能启动'); }
  };
  const release = (pointer: number | 'keyboard') => {
    if (down.current !== pointer) return;
    down.current = null;
    const current = take.current;
    if (current && !current.released && !current.sending) {
      current.released = true;
      if (current.transcript && current.recording) void send(current, current.transcript);
      else { setLabel('正在转文字…'); current.stt?.stop(); void current.recorder?.stop(); }
    }
  };
  const discard = (pointer: number | 'keyboard') => {
    if (down.current === pointer) { cancel(); setLabel('按住说话'); }
  };
  // window 级兜底用最新回调，避免闭包捕获旧引用。
  const releaseRef = useRef(release);
  const discardRef = useRef(discard);
  releaseRef.current = release;
  discardRef.current = discard;
  useEffect(() => {
    // APK / Android WebView：setPointerCapture 在 <dialog> 内可能秒丢并触发
    // lostpointercapture，导致按钮的 pointerup 收不到。用 window 级松手兜底；
    // release/discard 本身按 down.current 幂等，重复触发无害。
    const onUp = (e: PointerEvent) => releaseRef.current(e.pointerId);
    const onCancel = (e: PointerEvent) => discardRef.current(e.pointerId);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, []);
  return createPortal(<dialog ref={dialogRef} className="chat-voice-dialog" aria-modal="true" aria-labelledby="chat-voice-title"
    onCancel={e => { e.preventDefault(); onClose(); }}
    onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="chat-voice-card">
      <header className="chat-voice-header">
        <h2 id="chat-voice-title">发送语音条</h2>
        <button type="button" aria-label="关闭语音输入" className="chat-voice-dismiss" onClick={onClose}><X size={19}/></button>
      </header>
      {canListen ? <div className="chat-voice-recorder"><button type="button" aria-label="按住说话，松开发送"
        className="chat-voice-hold" data-live={label === '松开发送'}
        onPointerDown={e => {
          // 触屏 pointerdown 的 button 在部分 Android WebView 上可能为 -1，不能只认 0。
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (down.current !== null || take.current) return;
          e.preventDefault();
          // setPointerCapture 在 WebView 里可能抛异常；即使捕获失败，window 级 pointerup 也能兜底结束。
          try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* 捕获不可用，靠 window 兜底 */ }
          void begin(e.pointerId);
        }}
        onPointerUp={e => release(e.pointerId)} onPointerCancel={e => discard(e.pointerId)}
        onContextMenu={e => e.preventDefault()}
        onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) void begin('keyboard'); } }}
        onKeyUp={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release('keyboard'); } }}
        onBlur={() => discard('keyboard')}>
        <Microphone size={32} weight="regular" aria-hidden />
      </button><span role="status">{label}</span></div> : <>
        <p className="chat-voice-note">尚未配置语音识别，可以用文字发语音条。</p>
        <form className="chat-voice-form" onSubmit={event => {
          event.preventDefault();
          if (!draft.trim() || take.current) return;
          countVoiceInput(mode, '尝试');
          const current: Take = {};
          take.current = current; setError(''); void send(current, draft.trim());
        }}>
          <textarea aria-label="语音条文字" placeholder="想说点什么？" rows={3} value={draft} onChange={e => setDraft(e.target.value)} />
          <div className="chat-voice-footer"><button type="submit" disabled={!draft.trim() || label === '正在发送…'}>
            <span>{label === '正在发送…' ? '发送中' : '发送'}</span><PaperPlaneTilt size={16} aria-hidden />
          </button></div>
        </form>
      </>}
      {error && <p role="alert" className="chat-voice-error">{error}</p>}
    </section>
  </dialog>, document.body);
}
