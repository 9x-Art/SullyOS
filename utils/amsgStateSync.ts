/**
 * 主动消息 2.0 前端状态同步层 —— 本地 fork 未启用 amsg2，这里提供 no-op 兼容桩。
 *
 * 上游生活记录面板（照搬自 6b0d10d61，2026-12-15）在改待办/记录后会调
 * markAmsgStateDirtyForAll() 打脏云端 fire_pack；本 fork 没有 worker 侧 amsg2 快照机制，
 * 故空实现即可，保留签名以让照搬的 UI 代码零改动编译通过。
 * 若将来启用 amsg2，再按上游同名文件替换本桩。
 */
import type { CharacterProfile } from '../types';

export const markAmsgStateDirtyForAll = (_scope: {
    characters: CharacterProfile[];
    [key: string]: any;
}): void => {
    // no-op：本地无 amsg2 client_state 同步
};

export const markAmsgStateDirty = (_args: Record<string, any>): void => {
    // no-op
};

export default markAmsgStateDirtyForAll;
