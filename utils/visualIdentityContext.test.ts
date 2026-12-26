import { describe, it, expect, beforeEach } from 'vitest';
import { buildVisualIdentityContext } from './visualIdentityContext';
import type { CharacterProfile, UserProfile, Emoji, Message } from '../types';

const char = { id: 'char_vi_test', name: '阿白', avatar: 'data:image/png;base64,CHARAVATAR' } as CharacterProfile;
const userBase = { name: '我', avatar: 'data:image/png;base64,USERAVATAR', bio: '' } as UserProfile;
const emoji = (name: string, url: string): Emoji => ({ name, url } as Emoji);

const msg = (id: number, role: 'user' | 'assistant', url: string): Message => ({
    id, charId: char.id, role, type: 'emoji', content: url, timestamp: id,
});

describe('角色视觉拓展 · 身份视觉上下文', () => {
    beforeEach(() => { localStorage.clear(); });

    it('开关关闭时返回空，不采集任何图', async () => {
        const r = await buildVisualIdentityContext({
            char, userProfile: { ...userBase, visualIdentityEnabled: false },
            emojis: [], historyMsgs: [],
        });
        expect(r.text).toBe('');
        expect(r.images).toEqual([]);
        expect(r.fingerprint).toBe('');
    });

    it('四类图都采集，表情包按 role 分且各取最近 3 张', async () => {
        const emojis = [
            emoji('笑哭', 'data:image/gif;base64,U1'),
            emoji('点赞', 'data:image/gif;base64,U2'),
            emoji('爱心', 'data:image/gif;base64,C1'),
        ];
        const history = [
            msg(1, 'user', 'data:image/gif;base64,U0'),
            msg(2, 'assistant', 'data:image/gif;base64,C0'),
            ...[3, 4, 5, 6].map(i => msg(i, 'user', `data:image/gif;base64,U${i}`)),
            ...[7, 8, 9, 10].map(i => msg(i, 'assistant', `data:image/gif;base64,C${i}`)),
        ];
        const r = await buildVisualIdentityContext({ char, userProfile: userBase, emojis, historyMsgs: history });
        const labels = r.images.map(i => i.label);
        // 用户头像 + 3 用户表情 + 3 角色表情 + 角色头像
        expect(labels[0]).toBe('用户头像');
        expect(labels.filter(l => l.startsWith('用户表情包·')).length).toBe(3);
        expect(labels.filter(l => l.startsWith('我的表情包·')).length).toBe(3);
        expect(labels[labels.length - 1]).toBe('我的头像');
        expect(r.images.length).toBe(8);
        // 取的是最近的：用户 U6/U5/U4，角色 C10/C9/C8
        expect(labels).toContain('用户表情包·未知表情');
        expect(r.text).toContain('[视觉线索·身份]');
    });

    it('同图第二次标「一直如此」，换头像才标「刚换过」', async () => {
        const input = { char, userProfile: userBase, emojis: [], historyMsgs: [] };
        const first = await buildVisualIdentityContext(input);
        expect(first.text).not.toContain('刚换过'); // 首次不喊换图

        const same = await buildVisualIdentityContext(input);
        expect(same.text).toContain('一直如此');
        expect(same.text).not.toContain('刚换过');
        expect(same.fingerprint).toBe(first.fingerprint);

        // 用户真的换了头像 → 指纹变、标注刚换过
        const changed = await buildVisualIdentityContext({
            char, userProfile: { ...userBase, avatar: 'data:image/png;base64,NEWAVATAR' },
            emojis: [], historyMsgs: [],
        });
        expect(changed.fingerprint).not.toBe(first.fingerprint);
        expect(changed.text).toContain('刚换过');
    });

    it('perCharAvatars 优先于整体头像（私聊按角色取）', async () => {
        const withPerChar: UserProfile = {
            ...userBase,
            perCharAvatars: { [char.id]: 'data:image/png;base64,PERCHAR' },
        };
        const r = await buildVisualIdentityContext({ char, userProfile: withPerChar, emojis: [], historyMsgs: [] });
        expect(r.images[0].url).toBe('data:image/png;base64,PERCHAR');
    });

    it('DIY 贴纸作为视觉线索采集，带归属标签（couple/char/user）', async () => {
        const sticker = (id: number, scope: any, ownerCharId: string): Message => ({
            id, charId: char.id, role: 'user', type: 'sticker', content: 'data:image/png;base64,STK' + id,
            timestamp: id, metadata: { name: '贴纸' + id, scope, ownerCharId },
        });
        const r = await buildVisualIdentityContext({
            char, userProfile: userBase, emojis: [],
            historyMsgs: [
                sticker(1, 'couple', char.id),
                sticker(2, 'char', char.id),
                sticker(3, 'user', ''),
            ],
        });
        const labels = r.images.map(i => i.label);
        expect(labels.filter(l => l.startsWith('贴纸·')).length).toBe(3);
        expect(r.text).toContain('二人专属表情');
        expect(r.text).toContain('阿白的专属表情');
        expect(r.text).toContain('用户的专属表情');
        // 图 URL 原样带 data URL（支持视觉时直传）；标签带归属前缀消歧
        expect(r.images.some(i => i.label === '贴纸·情侣-贴纸1' && i.url === 'data:image/png;base64,STK1')).toBe(true);
        expect(labels).toContain('贴纸·char-贴纸2');
        expect(labels).toContain('贴纸·user-贴纸3');
    });

    it('老贴纸无 scope：按 ownerCharId 兜底归属', async () => {
        const legacy = {
            id: 9, charId: char.id, role: 'assistant', type: 'sticker',
            content: 'data:image/png;base64,LEGACY', timestamp: 9,
            metadata: { name: '老贴纸', ownerCharId: char.id }, // 无 scope
        } as Message;
        const r = await buildVisualIdentityContext({ char, userProfile: userBase, emojis: [], historyMsgs: [legacy] });
        expect(r.text).toContain('阿白的专属表情'); // 兜底成 char
    });
});
