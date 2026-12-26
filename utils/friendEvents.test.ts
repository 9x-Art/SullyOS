/**
 * 聊天回写关系网（friendEvents）测试。
 * 场景：角色在聊天里说「我把老张骂了一顿」→ 该人的近况要推进、悬置线程要关闭，
 * 而不是像旧版那样永远卡在「打算骂他」。
 */
import { describe, it, expect } from 'vitest';
import { matchAccount, deriveAccountFeedFromEvents } from './friendEvents';
import { RelationshipAccount } from '../types';

const acc = (id: string, name: string, over: Partial<RelationshipAccount> = {}): RelationshipAccount => ({
    id, charId: 'char-1', name, createdAt: 0, ...over,
});

describe('matchAccount', () => {
    const accounts = [acc('a1', '老张'), acc('a2', '小李')];

    it('精确名命中', () => {
        expect(matchAccount(accounts, '老张')?.id).toBe('a1');
    });
    it('互相包含也算（LLM 可能带称呼/全名）', () => {
        expect(matchAccount(accounts, '张叔老张')?.id).toBe('a1');
        expect(matchAccount(accounts, '李')?.id).toBe('a2');
    });
    it('名单外的人不硬配（绝不凭空指认）', () => {
        expect(matchAccount(accounts, '王五')).toBeNull();
        expect(matchAccount(accounts, '')).toBeNull();
    });
});

describe('deriveAccountFeedFromEvents', () => {
    const accounts = [
        acc('a1', '老张', {
            currentState: '打算找老张骂一顿',
            openThreads: [
                { id: 'oth-1', title: '和老张的矛盾', open: true, tone: 'bad', createdAt: 0 },
                { id: 'oth-2', title: '早就翻篇的事', open: false, createdAt: 0 },
            ],
        }),
        acc('a2', '小李'),
    ];

    it('说「骂完了」→ 近况推进 + resolved 关掉 open 线程', () => {
        const feed = deriveAccountFeedFromEvents(accounts, [
            { name: '老张', state: '把那口气出了，骂完了', resolved: true },
        ]);
        expect(feed).toHaveLength(1);
        expect(feed[0].accountId).toBe('a1');
        expect(feed[0].currentState).toContain('骂完了');
        expect(feed[0].openThreads).toEqual([]); // advanceAccounts 收敛后 oth-1 关闭，oth-2 本来就关着
    });

    it('只是聊到（没 resolve）→ 只推进近况，不动线程', () => {
        const feed = deriveAccountFeedFromEvents(accounts, [
            { name: '小李', state: '昨天陪小李去了趟医院' },
        ]);
        expect(feed).toHaveLength(1);
        expect(feed[0].currentState).toBeTruthy();
        expect(feed[0].openThreads).toBeUndefined();
    });

    it('名单外的人 / 空事件跳过；同人多条取最新', () => {
        const feed = deriveAccountFeedFromEvents(accounts, [
            { name: '王五', state: '不认识' },
            { name: '老张' }, // 无 state 也无 resolved → 跳过
            { name: '小李', state: '第一版' },
            { name: '小李', state: '最新版' },
        ]);
        expect(feed).toHaveLength(1);
        expect(feed[0].accountId).toBe('a2');
        expect(feed[0].currentState).toBe('最新版');
    });
});
