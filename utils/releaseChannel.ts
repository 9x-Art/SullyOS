/**
 * 发布通道常量 —— 从上游 #986 空间管家摘取的最小版本。
 *
 * 上游 releaseChannel.ts 有 143 行（canary 通道切换/跳转/Worker 同步整套机制），
 * 但空间管家只用到 RELEASE_CHANNEL 一个常量。本地 fork 没有 canary 通道体系，
 * 这里固定为 stable。若以后本地接入 canary，再对齐上游完整实现。
 */
export type ReleaseChannel = 'stable' | 'canary';

/** 本地 fork 目前只有 stable 通道。 */
export const RELEASE_CHANNEL: ReleaseChannel = 'stable';
