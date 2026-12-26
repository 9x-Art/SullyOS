import { describe, it, expect } from 'vitest';
import {
    stickerScopeOf, isStickerVisibleToChar, stickerScopeLabel, stickerScopeHint, targetToScope,
    stickerScopedName, resolveCharStickerForUse,
} from './stickerScope';
import { ChatParser } from './chatParser';
import type { CustomSticker } from '../types';

describe('贴纸归属三态', () => {
    it('targetToScope: both → couple，char/user 原样', () => {
        expect(targetToScope('char')).toBe('char');
        expect(targetToScope('user')).toBe('user');
        expect(targetToScope('both')).toBe('couple');
    });

    it('新 scope 字段优先', () => {
        expect(stickerScopeOf({ scope: 'couple', global: false, ownerCharId: 'c1' })).toBe('couple');
        expect(stickerScopeOf({ scope: 'user', global: false, ownerCharId: 'c1' })).toBe('user');
    });

    it('旧数据兼容：global=true → user；global=false → char（含 owner 为空的脏数据，保持旧可见性等价）', () => {
        expect(stickerScopeOf({ global: true, ownerCharId: '' })).toBe('user');
        expect(stickerScopeOf({ global: true, ownerCharId: 'c1' })).toBe('user');
        expect(stickerScopeOf({ global: false, ownerCharId: 'c1' })).toBe('char');
        expect(stickerScopeOf({ global: false, ownerCharId: '' })).toBe('char');
    });

    it('可见性：user 所有角色可见，char/couple 仅绑定角色', () => {
        const userSticker = { global: true, ownerCharId: '' };
        const charSticker = { global: false, ownerCharId: 'c1', scope: 'char' as const };
        const coupleSticker = { global: false, ownerCharId: 'c1', scope: 'couple' as const };
        expect(isStickerVisibleToChar(userSticker, 'c9')).toBe(true);
        expect(isStickerVisibleToChar(charSticker, 'c1')).toBe(true);
        expect(isStickerVisibleToChar(charSticker, 'c9')).toBe(false);
        expect(isStickerVisibleToChar(coupleSticker, 'c1')).toBe(true);
        expect(isStickerVisibleToChar(coupleSticker, 'c9')).toBe(false);
        expect(isStickerVisibleToChar(coupleSticker, '')).toBe(false);
    });

    it('可见性与旧逻辑 global||ownerCharId===charId 完全等价（旧数据）', () => {
        const samples = [
            { global: true, ownerCharId: '' },
            { global: true, ownerCharId: 'c1' },
            { global: false, ownerCharId: 'c1' },
            { global: false, ownerCharId: 'c2' },
            { global: false, ownerCharId: '' },
        ];
        const chars = ['c1', 'c2', 'c3', ''];
        for (const s of samples) {
            for (const c of chars) {
                const legacy = s.global === true || s.ownerCharId === c;
                expect(isStickerVisibleToChar(s, c), `${JSON.stringify(s)} / ${c}`).toBe(legacy);
            }
        }
    });

    it('归属标签给 prompt 用', () => {
        expect(stickerScopeLabel('user')).toContain('用户');
        expect(stickerScopeLabel('char')).toContain('你');
        expect(stickerScopeLabel('couple')).toContain('二人');
        expect(stickerScopeHint({ global: false, ownerCharId: 'c1', scope: 'couple' }, '小雪')).toContain('小雪');
        expect(stickerScopeHint({ global: false, ownerCharId: 'c1', scope: 'char' }, '小雪')).toContain('小雪');
    });

    it('char 使用权限：user 通用，char/couple 仅绑定角色', () => {
        const stickers = [
            { name: '招手', mediaRef: 'blobref:a', ownerCharId: '', global: true, scope: 'user' },
            { name: '我的笑', mediaRef: 'blobref:b', ownerCharId: 'c1', global: false, scope: 'char' },
            { name: '我们的抱抱', mediaRef: 'blobref:c', ownerCharId: 'c1', global: false, scope: 'couple' },
        ] as CustomSticker[];
        expect(resolveCharStickerForUse(stickers, 'c1', '招手')?.mediaRef).toBe('blobref:a');
        expect(resolveCharStickerForUse(stickers, 'c9', '招手')?.mediaRef).toBe('blobref:a'); // user 通用
        expect(resolveCharStickerForUse(stickers, 'c1', '我的笑')?.mediaRef).toBe('blobref:b');
        expect(resolveCharStickerForUse(stickers, 'c9', '我的笑')).toBeNull(); // 别的角色专属不可用
        expect(resolveCharStickerForUse(stickers, 'c1', '我们的抱抱')?.scope).toBe('couple');
        expect(resolveCharStickerForUse(stickers, 'c9', '我们的抱抱')).toBeNull();
        expect(resolveCharStickerForUse(stickers, 'c1', '不存在')).toBeNull();
        expect(resolveCharStickerForUse(stickers, 'c1', '  招手  ')?.mediaRef).toBe('blobref:a'); // trim
    });

    it('归属前缀：命名带 user-/char-/情侣-，同名贴纸按前缀精确消歧', () => {
        const stickers = [
            { name: '早安', mediaRef: 'blobref:u', ownerCharId: '', global: true, scope: 'user' },
            { name: '早安', mediaRef: 'blobref:c', ownerCharId: 'c1', global: false, scope: 'char' },
            { name: '早安', mediaRef: 'blobref:cp', ownerCharId: 'c1', global: false, scope: 'couple' },
        ] as CustomSticker[];
        expect(stickerScopedName(stickers[0])).toBe('user-早安');
        expect(stickerScopedName(stickers[1])).toBe('char-早安');
        expect(stickerScopedName(stickers[2])).toBe('情侣-早安');
        // 同名三张，靠前缀精确命中归属
        expect(resolveCharStickerForUse(stickers, 'c1', 'user-早安')?.mediaRef).toBe('blobref:u');
        expect(resolveCharStickerForUse(stickers, 'c1', 'char-早安')?.mediaRef).toBe('blobref:c');
        expect(resolveCharStickerForUse(stickers, 'c1', '情侣-早安')?.mediaRef).toBe('blobref:cp');
        // 大小写不敏感前缀
        expect(resolveCharStickerForUse(stickers, 'c1', 'USER-早安')?.mediaRef).toBe('blobref:u');
        // 无前缀保持旧行为（取可见集合第一张）
        expect(resolveCharStickerForUse(stickers, 'c1', '早安')?.mediaRef).toBe('blobref:u');
        // 前缀对不上该归属 → 不误命中
        expect(resolveCharStickerForUse(stickers, 'c1', 'char-不存在')).toBeNull();
        // 别的角色不能用自己的 char/couple 前缀贴纸
        expect(resolveCharStickerForUse(stickers, 'c9', 'char-早安')).toBeNull();
        expect(resolveCharStickerForUse(stickers, 'c9', 'user-早安')?.mediaRef).toBe('blobref:u');
    });

    it('ChatParser.splitResponse 识别 SEND_STICKER 与 SEND_EMOJI 混排', () => {
        const parts = ChatParser.splitResponse('你好[[SEND_STICKER: 招手]]中间[[SEND_EMOJI: 笑哭]]结束');
        expect(parts).toEqual([
            { type: 'text', content: '你好' },
            { type: 'sticker', content: '招手' },
            { type: 'text', content: '中间' },
            { type: 'emoji', content: '笑哭' },
            { type: 'text', content: '结束' },
        ]);
    });
});
