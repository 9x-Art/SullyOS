import { describe, it, expect } from 'vitest';
import { buildPlaceBlock, switchPlace, findPlaceByName } from './placeState';
import type { CharacterProfile, CharacterPlace } from '../types';

const place = (id: string, name: string): CharacterPlace => ({ id, name });
const base = (places: CharacterPlace[], currentPlaceId?: string, lastPlaceId?: string): CharacterProfile => ({
    id: 'c1', name: '阿澈', avatar: '', description: '', systemPrompt: '', memories: [],
    places, currentPlaceId, lastPlaceId, placeChangedAt: lastPlaceId ? Date.now() : undefined,
});

describe('placeState · buildPlaceBlock', () => {
    it('没设当前地点时返回空串（不注入位置提示）', () => {
        expect(buildPlaceBlock(base([place('p1', '家')]))).toBe('');
    });

    it('只注入当前地点，不带整份清单', () => {
        const out = buildPlaceBlock(base([place('p1', '家'), place('p2', '公司'), place('p3', '咖啡店')], 'p1'));
        expect(out).toContain('你们此刻在「家」');
        expect(out).not.toContain('公司');
        expect(out).not.toContain('咖啡店');
    });

    it('切换那一轮补一句来处，之后不提', () => {
        const switched = base([place('p1', '家'), place('p2', '公司')], 'p2', 'p1');
        expect(buildPlaceBlock(switched)).toContain('刚从「家」来到这里');
        // 清掉 lastPlaceId（下一轮）→ 过渡句消失
        expect(buildPlaceBlock({ ...switched, lastPlaceId: undefined })).not.toContain('刚从');
    });

    it('切换超过 10 分钟后过渡句自动消失', () => {
        const stale = {
            ...base([place('p1', '家'), place('p2', '公司')], 'p2', 'p1'),
            placeChangedAt: Date.now() - 11 * 60 * 1000,
        };
        expect(buildPlaceBlock(stale)).not.toContain('刚从');
    });

    it('告诉模型 [[PLACE]] 报备方式', () => {
        expect(buildPlaceBlock(base([place('p1', '家')], 'p1'))).toContain('[[PLACE:新地点名]]');
    });
});

describe('placeState · switchPlace', () => {
    it('切到已有地点，记 lastPlaceId 为旧地点', () => {
        const char = base([place('p1', '家'), place('p2', '公司')], 'p1');
        const r = switchPlace(char, '公司');
        expect(r).not.toBeNull();
        expect(r!.place.id).toBe('p2');
        expect(r!.lastPlaceId).toBe('p1');
        expect(r!.from?.name).toBe('家');
        expect(r!.created).toBe(false);
    });

    it('清单里没有的地点自动新建再切', () => {
        const char = base([place('p1', '家')], 'p1');
        const r = switchPlace(char, '图书馆');
        expect(r!.created).toBe(true);
        expect(r!.places).toHaveLength(2);
        expect(r!.place.name).toBe('图书馆');
        expect(findPlaceByName({ ...char, places: r!.places }, '图书馆')?.id).toBe(r!.place.id);
    });

    it('已经在当前地点 → 幂等返回 null', () => {
        const char = base([place('p1', '家')], 'p1');
        expect(switchPlace(char, '家')).toBeNull();
        expect(switchPlace(char, ' 家 ')).toBeNull();
    });

    it('空地点名返回 null', () => {
        expect(switchPlace(base([], undefined), '   ')).toBeNull();
    });
});
