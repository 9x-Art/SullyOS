// 一次性给全角色铺默认相处画像（P0）
//
// 解析管线配套：Tier0 作者已写 → 跳过；Tier1/Tier3 没人写 → resolveComfort 走关键词 / 基线写回角色卡。
// 幂等可重跑。Tier2（LLM 提取）留 P1。

import { DB } from './db';
import type { CharacterProfile } from '../types';
import { resolveComfort } from './comfortStyle';

export async function seedComfortTags(force = false): Promise<{ seeded: number; skipped: number }> {
    const chars = await DB.getAllCharacters();
    let seeded = 0;
    let skipped = 0;
    for (const c of chars) {
        if (!force && (c.comfortStyle || c.temperament)) {
            skipped++;
            continue;
        }
        const { comfortStyle, temperament } = resolveComfort(c);
        const updated: CharacterProfile = {
            ...c,
            comfortStyle: c.comfortStyle || comfortStyle,
            temperament: c.temperament || temperament,
        };
        await DB.saveCharacter(updated);
        seeded++;
    }
    return { seeded, skipped };
}
