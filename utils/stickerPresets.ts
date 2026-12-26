/**
 * DIY 贴纸工坊 —— 情绪词库 + 生图定稿词（从 sleepy 移植）。
 *
 * 蓝本：D:/projects/sleepy/page-collection.js 的 SK_PRESETS/skCompose
 *       D:/projects/sleepy/imggen.js 的 STICKER_PROMPTS（版本 c2-v1）
 *
 * ⚠️ 英文定稿词逐字移植，含 6 格网格 / die-cut 白边 / 纯白底 / 无道具等模板级约束，
 *    禁止自行改写或叠加聊天拍照那套风格槽位——贴纸整版必须按格切得出来。
 */

/** 情绪词条：30 个中英对照，分类 日常/情绪/搞怪/爱意。中文用于展示与切片默认名。 */
export interface StickerPreset {
    cat: '日常' | '情绪' | '搞怪' | '爱意';
    en: string;
    zh: string;
}

export const SK_PRESETS: StickerPreset[] = [
    { cat: '日常', en: 'waving excitedly', zh: '招手' },
    { cat: '日常', en: 'doing a good-morning stretch with arms up', zh: '伸懒腰' },
    { cat: '日常', en: 'sleepy yawning', zh: '困困' },
    { cat: '日常', en: 'nodding vigorously', zh: '狂点头' },
    { cat: '日常', en: 'shaking head firmly', zh: '摇头' },
    { cat: '日常', en: 'shrugging with palms up', zh: '摊手' },
    { cat: '日常', en: 'thinking with a finger on the chin', zh: '思考' },
    { cat: '日常', en: 'thumbs up with sparkling eyes', zh: '点赞' },
    { cat: '情绪', en: 'crying with big teardrops', zh: '大哭' },
    { cat: '情绪', en: 'tearing up with watery eyes', zh: '委屈' },
    { cat: '情绪', en: 'puffing cheeks angrily', zh: '生气' },
    { cat: '情绪', en: 'steaming with anger', zh: '暴怒' },
    { cat: '情绪', en: 'laughing out loud with closed eyes', zh: '大笑' },
    { cat: '情绪', en: 'smiling through tears', zh: '又哭又笑' },
    { cat: '情绪', en: 'shy blushing', zh: '害羞' },
    { cat: '情绪', en: 'pouting sulkily', zh: '嘟嘴' },
    { cat: '情绪', en: 'surprised with wide eyes', zh: '惊' },
    { cat: '情绪', en: 'smug smirk with raised chin', zh: '得意' },
    { cat: '情绪', en: 'dizzy with swirling eyes', zh: '晕' },
    { cat: '情绪', en: 'loving heart-shaped eyes', zh: '花痴' },
    { cat: '搞怪', en: 'blowing a raspberry playfully', zh: '吐舌' },
    { cat: '搞怪', en: 'making a silly face', zh: '鬼脸' },
    { cat: '搞怪', en: 'peeking with one curious eye', zh: '偷看' },
    { cat: '搞怪', en: 'dramatically fainting backward', zh: '晕倒' },
    { cat: '搞怪', en: 'wiggling eyebrows playfully', zh: '挑眉' },
    { cat: '搞怪', en: 'spinning around with joy', zh: '转圈' },
    { cat: '爱意', en: 'making a finger heart with one hand', zh: '比心' },
    { cat: '爱意', en: 'blowing a kiss with one hand', zh: '飞吻' },
    { cat: '爱意', en: 'asking for a hug with open arms', zh: '要抱抱' },
    { cat: '爱意', en: 'hugging itself tightly with sparkling happy eyes', zh: '自抱' },
];

/** 按首次出现顺序取分类（下拉 optgroup 用）。 */
export function skPresetCats(): StickerPreset['cat'][] {
    const seen: StickerPreset['cat'][] = [];
    for (const p of SK_PRESETS) if (!seen.includes(p.cat)) seen.push(p.cat);
    return seen;
}

// ── 生图定稿词（逐字移植，STICKER_PROMPT_VERSION = c2-v1） ──

export const STICKER_PROMPT_VERSION = 'c2-v1';

const BOTH_BASE = "masterpiece, best quality, cute chibi couple sticker sheet, exactly 6 separate mini die-cut stickers arranged in a clean 3 by 2 grid, all six stickers fully visible with generous empty margins on every side, no sticker touching or crossing the canvas edge. Use the two reference characters consistently in every sticker. Preserve only their recognizable facial features, hairstyles, hair colors, clothing colors, and character identities from the reference images. Do not add animal traits unless they are explicitly present in the character design. The characters are ordinary human chibi characters by default, with normal human ears and no animal features. Keep the same two people throughout the entire sheet. Cute 2.5-head-tall chibi proportions, clean anime lineart, soft pastel colors, expressive faces, simple uncluttered compositions. Each sticker must have its own completely separate thick smooth white die-cut outline. The outlines must not merge between stickers. Pure solid white background. Focus on emotion, facial expression, and clear body language. Keep every hand, arm, leg, and foot anatomically separate and clearly visible.";

const BOTH_SLICES = [
    'Sticker 1, "big hug": the girl jumps into the boy\'s arms, the boy supports her with both arms, the girl wraps both arms around his neck, no props, no extra limbs.',
    'Sticker 2, "cheek pinch": the boy uses exactly one hand to gently pinch one of the girl\'s cheeks, his other hand stays clearly visible beside his body, the girl\'s hands stay down, no props, no extra hands.',
    'Sticker 3, "good morning": both characters have messy sleepy hair and cheerful sleepy faces, the girl waves with one hand, the boy yawns with one hand covering his mouth, no cups, no food, no objects.',
    'Sticker 4, "good night": both characters sleep peacefully side by side under one simple fluffy blanket, only their upper bodies and faces are visible above the blanket, no extra legs, no duplicated bodies, no objects.',
    'Sticker 5, "super happy": both characters stand side by side with both arms raised in celebration, eyes closed in joyful smiles, surrounded by a few small hearts and sparkles, no props, no complicated overlapping poses.',
    'Sticker 6, "pouting and head pat": the girl stands with both arms crossed and puffed cheeks, the boy uses exactly one hand to gently pat the top of her head, his other hand stays down beside his body, both faces clearly visible, no extra hands.',
    'Clean separation between all six stickers, complete bodies where applicable, natural hand and foot structure, readable silhouette, polished stationery sticker pack design, soft cute romantic atmosphere.',
].join(' ');

const SINGLE_BASE = "masterpiece, best quality, cute chibi sticker sheet, exactly 6 separate mini die-cut stickers arranged in a clean 3 by 2 grid, all six stickers fully visible with generous empty margins on every side, no sticker touching or crossing the canvas edge. Use the reference character consistently in every sticker. Preserve only their recognizable facial features, hairstyle, hair color, clothing colors, and character identity from the reference image. Do not add animal traits unless they are explicitly present in the character design. Ordinary human chibi character by default, with normal human ears and no animal features. Cute 2.5-head-tall proportions, clean anime lineart, soft pastel colors, expressive face, simple uncluttered compositions. Each sticker must have its own completely separate thick smooth white die-cut outline. Pure solid white background. Focus on emotion, facial expression, and clear body language. Keep every hand, arm, leg, and foot anatomically separate and clearly visible.";

const MALE_SLICES = [
    'Sticker 1, "good morning": messy bedhead, sleepy but gentle expression, rubbing one eye with exactly one hand, the other hand clearly visible beside his body, no cup and no props.',
    'Sticker 2, "good night": sleeping peacefully while hugging one simple soft pillow, only the upper body is visible, no extra legs, no duplicated body.',
    'Sticker 3, "hug request": standing with both arms opened toward the viewer, looking forward with an affectionate expectant expression, no extra arms and no props.',
    'Sticker 4, "pouting angry": arms crossed, puffed cheeks, slightly narrowed eyes, tiny steam lines above his head, no objects.',
    'Sticker 5, "super happy": both arms raised in celebration, eyes closed in a bright joyful smile, a few small hearts and sparkles only.',
    'Sticker 6, "gentle comfort": one hand giving a small friendly wave while the other hand rests clearly beside his body, soft reassuring smile, no complicated pose.',
    'Clean separation between all six stickers, complete readable silhouettes, natural human anatomy, polished stationery sticker pack design, soft cute romantic atmosphere.',
].join(' ');

const FEMALE_SLICES = [
    'Sticker 1, "good morning": slightly messy hair, sleepy cheerful expression, waving with exactly one hand, the other hand clearly visible beside her body, no cup and no props.',
    'Sticker 2, "good night": sleeping peacefully while hugging one simple soft pillow, only the upper body is visible, no extra legs, no duplicated body.',
    'Sticker 3, "hug request": standing with both arms opened toward the viewer, looking up with an affectionate expectant expression, no extra arms and no props.',
    'Sticker 4, "pouting angry": arms crossed, puffed cheeks, cute frustrated expression, tiny steam lines above her head, no objects.',
    'Sticker 5, "super happy": both arms raised in celebration, eyes closed in a bright joyful smile, a few small hearts and sparkles only.',
    'Sticker 6, "shy blush": both hands held near her cheeks, visible blush, bashful smile, hands not covering or merging with the face, no complicated pose.',
    'Clean separation between all six stickers, complete readable silhouettes, natural human anatomy, polished stationery sticker pack design, soft cute romantic atmosphere.',
].join(' ');

/** both 版比 single 版多「characters fused together, overlapping stickers」双人项，不合并。 */
const NEG_BOTH = 'photorealistic, realistic human proportions, 3d render, complex detailed background, noisy background, gradient background, broken white border, merged borders, extra arms, extra hands, extra legs, extra feet, duplicated limbs, missing limbs, fused limbs, tangled arms, twisted wrists, malformed fingers, hand merged with face, hand merged with hair, hand merged with clothing, duplicated face, duplicated body, deformed anatomy, impossible pose, unclear silhouette, characters fused together, overlapping stickers, cropped sticker, cut-off body, sticker touching canvas edge, sticker outside the canvas, partial sticker, cat ears, animal ears, fox ears, rabbit ears, furry ears, animal tail, horns, fantasy creature traits, prop duplication, cup, mug, food, complicated background, text, watermark, blurry, low resolution';

const NEG_SINGLE = 'photorealistic, realistic human proportions, 3d render, complex detailed background, noisy background, gradient background, broken white border, merged borders, extra arms, extra hands, extra legs, extra feet, duplicated limbs, missing limbs, fused limbs, tangled arms, twisted wrists, malformed fingers, hand merged with face, hand merged with hair, hand merged with clothing, duplicated face, duplicated body, deformed anatomy, impossible pose, unclear silhouette, cropped sticker, cut-off body, sticker touching canvas edge, sticker outside the canvas, partial sticker, cat ears, animal ears, fox ears, rabbit ears, furry ears, animal tail, horns, fantasy creature traits, prop duplication, cup, mug, food, complicated background, text, watermark, blurry, low resolution';

const CUSTOM_TAIL = 'Clean separation between all six stickers, complete readable silhouettes, natural human anatomy, polished stationery sticker pack design, soft cute romantic atmosphere.';

/** 自定义六段拼接：lines = 6 句单行英文动作描述（UI 已限 80 字符/句、无换行）。 */
function customSlices(lines: (string | null)[]): string {
    const out: string[] = [];
    for (let i = 0; i < 6; i++) {
        const t = String(lines[i] || '').trim().replace(/\s+/g, ' ');
        out.push('Sticker ' + (i + 1) + ': ' + (t || 'a simple cheerful chibi expression') + ', no props.');
    }
    out.push(CUSTOM_TAIL);
    return out.join(' ');
}

export const STICKER_PROMPTS = {
    VERSION: STICKER_PROMPT_VERSION,
    BOTH_BASE, BOTH_SLICES, SINGLE_BASE, MALE_SLICES, FEMALE_SLICES,
    NEG_BOTH, NEG_SINGLE,
    customSlices,
    composeBoth: () => `${BOTH_BASE} ${BOTH_SLICES}`,
    composeMale: () => `${SINGLE_BASE} ${MALE_SLICES}`,
    composeFemale: () => `${SINGLE_BASE} ${FEMALE_SLICES}`,
};

/** 工坊目标：char=角色本人 / user=用户本人 / both=两人。 */
export type StickerTarget = 'char' | 'user' | 'both';
/** 造型模式：builtin=内置套系 / custom=自定义六格。 */
export type StickerMode = 'builtin' | 'custom';
/** 性别：male / female（both 也有人形版式选择）。 */
export type StickerGender = 'male' | 'female';

/**
 * 组提示词（对齐 sleepy skCompose）：
 * - both：内置 = BOTH_BASE + BOTH_SLICES；自定义 = BOTH_BASE + customSlices(lines)；负面 NEG_BOTH。
 * - single：性别 = gender 优先；内置 = composeMale/Female；自定义 = SINGLE_BASE + customSlices(lines)（不按性别换 base）。
 *   负面 NEG_SINGLE。
 * 定稿词原样直发，不进任何风格槽位/导演增强。
 */
export function composeStickerPrompt(params: {
    target: StickerTarget;
    mode: StickerMode;
    gender: StickerGender;
    customLines: (string | null)[];
}): { prompt: string; negative: string } {
    const P = STICKER_PROMPTS;
    if (params.target === 'both') {
        return {
            prompt: params.mode === 'custom'
                ? `${P.BOTH_BASE} ${P.customSlices(params.customLines)}`
                : P.composeBoth(),
            negative: P.NEG_BOTH,
        };
    }
    const base = params.mode === 'custom'
        ? `${P.SINGLE_BASE} ${P.customSlices(params.customLines)}`
        : (params.gender === 'female' ? P.composeFemale() : P.composeMale());
    return { prompt: base, negative: P.NEG_SINGLE };
}

/** 自定义模式下首个空槽序号（1-6），全填满返回 0；非 custom 恒返回 0。 */
export function firstEmptyCustomSlot(mode: StickerMode, lines: (string | null)[]): number {
    if (mode !== 'custom') return 0;
    for (let i = 0; i < 6; i++) {
        if ((lines[i] || '').trim() === '') return i + 1;
    }
    return 0;
}

/** 单张切片默认名：custom 取预设中文/自定义文案前 8 字，内置按 target+gender 取固定六词。 */
export function sliceName(params: {
    target: StickerTarget;
    mode: StickerMode;
    gender: StickerGender;
    customPicks: (number | null)[];
    customLines: (string | null)[];
    sliceIndex: number;
}): string {
    const i = params.sliceIndex;
    if (params.mode === 'custom') {
        const pick = params.customPicks[i];
        if (pick != null && SK_PRESETS[pick]) return SK_PRESETS[pick]!.zh;
        const line = (params.customLines[i] || '').trim().slice(0, 8);
        return line || `贴纸 ${i + 1}`;
    }
    if (params.target === 'both') return ['抱抱', '捏脸', '早安', '晚安', '好耶', '摸头'][i] || `贴纸 ${i + 1}`;
    if (params.gender === 'female') return ['早安', '晚安', '要抱抱', '生气', '好耶', '害羞'][i] || `贴纸 ${i + 1}`;
    return ['早安', '晚安', '要抱抱', '生气', '好耶', '摸摸'][i] || `贴纸 ${i + 1}`;
}

/** 单张情绪 key（入库 emotion 字段）。 */
export function sliceEmotionKey(params: { target: StickerTarget; gender: StickerGender; sliceIndex: number }): string {
    const i = params.sliceIndex;
    if (params.target === 'both') {
        return ['big_hug', 'cheek_pinch', 'good_morning', 'good_night', 'super_happy', 'head_pat'][i] || '';
    }
    const arr = params.gender === 'female'
        ? ['good_morning', 'good_night', 'hug_request', 'pouting_angry', 'super_happy', 'shy_blush']
        : ['good_morning', 'good_night', 'hug_request', 'pouting_angry', 'super_happy', 'gentle_comfort'];
    return arr[i] || '';
}
