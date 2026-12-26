import { describe, expect, it } from 'vitest';
import {
    TAVERN_EVENT_POOL, hashFloorId, pickTavernEventCard, type TavernEventCardMode,
} from './tavernRandomCards';

describe('酒馆随机事件卡', () => {
    it('hash 确定性：同 id 同值，不同 id 一般不同', () => {
        expect(hashFloorId('tv-abc')).toBe(hashFloorId('tv-abc'));
        expect(hashFloorId('tv-abc')).not.toBe(hashFloorId('tv-xyz'));
    });

    it('同一楼层固定抽到同一张（normal 档下有触发的样本）', () => {
        // 找一个 normal 档会触发的 id
        const id = Array.from({ length: 200 }, (_, i) => `tv-floor-${i}`)
            .find(x => pickTavernEventCard(x, 'normal') !== null)!;
        expect(id).toBeTruthy();
        const a = pickTavernEventCard(id, 'normal');
        const b = pickTavernEventCard(id, 'normal');
        expect(a).toEqual(b);
        expect(a).not.toBeNull();
    });

    it('off 档恒不触发，空 id 不触发', () => {
        expect(pickTavernEventCard('tv-any', 'off')).toBeNull();
        expect(pickTavernEventCard('', 'normal')).toBeNull();
    });

    it('抽出的卡一定在内置池里（label + text 对齐）', () => {
        for (let i = 0; i < 300; i++) {
            const card = pickTavernEventCard(`tv-${i}`, 'often');
            if (!card) continue;
            const pool = TAVERN_EVENT_POOL.find(p => p.kind === card.kind)!;
            expect(pool).toBeTruthy();
            expect(pool.label).toBe(card.label);
            expect(pool.lines).toContain(card.text);
        }
    });

    it('概率单调：rare ≤ normal ≤ often 触发数', () => {
        const ids = Array.from({ length: 400 }, (_, i) => `tv-p-${i}`);
        const count = (m: TavernEventCardMode) => ids.filter(x => pickTavernEventCard(x, m) !== null).length;
        expect(count('rare')).toBeLessThanOrEqual(count('normal'));
        expect(count('normal')).toBeLessThanOrEqual(count('often'));
    });
});
