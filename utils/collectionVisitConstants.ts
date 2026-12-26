/**
 * 「逛私藏馆」常量 —— 分馆定义 + 默认间隔。
 *
 * 对应彼方的 utils/vrWorld/constants.ts（VR_ROOMS / VR_DEFAULT_INTERVAL_MIN）。
 * 这里的「分馆」跟收藏卡的 wing 字段一一对齐（见 collectionStore.ts:CollectionCardWing），
 * 所以角色逛哪个厅、卡该收进哪个厅，用的是同一套 id，不需要额外映射表。
 */

import type { CollectionCardWing } from './collectionStore';

export interface CollectionWingMeta {
    id: CollectionCardWing;
    /** 分馆名，进 prompt 和卡片标题 */
    name: string;
    /** 这个厅里放的是什么，给角色的场景说明 */
    blurb: string;
}

export const COLLECTION_WINGS: CollectionWingMeta[] = [
    {
        id: 'emotion',
        name: '情绪糖罐',
        blurb: '一句句被留下来的话，装在不同的玻璃罐子里。多是聊天里那些当时就舍不得放过的瞬间。',
    },
    {
        id: 'meeting',
        name: '见面札记',
        blurb: '线下见面时留下的对白和片段，一段一段收着，像把那天整个归了档。',
    },
    {
        id: 'pages',
        name: '私页集',
        blurb: '成篇的东西收在这里 —— 做过的卡片、写过的页面，翻起来更像一本册子。',
    },
];

export const getWing = (id: CollectionCardWing): CollectionWingMeta =>
    COLLECTION_WINGS.find(w => w.id === id) || COLLECTION_WINGS[0];

/**
 * 默认间隔 120 分钟（2 小时）。
 *
 * 跟彼方一样按 30 分钟对齐、最小 30（见 scheduler 的 clamp）。默认取 2 小时而不是更短：
 * 逛馆每次都要花一次 LLM 调用，太频繁会让批注变廉价 —— 角色天天在同几张卡上留话，
 * 那些话就不再像「今天正好翻到」，而像日常打卡。
 */
export const COLLECTION_VISIT_DEFAULT_INTERVAL_MIN = 120;

/** UI 上给用户选的间隔档位（分钟）。照彼方接入页那排按钮的形式。
 *  保留短档（小时级）+ 新增长档：1天 / 3天 / 5天 / 7天 —— 让批注更有「难得来一趟」的分量。 */
export const COLLECTION_VISIT_INTERVAL_OPTIONS = [60, 180, 360, 720, 1440, 4320, 7200, 10080];

/**
 * 一次逛馆最多带几张卡给角色看。
 *
 * 3 张是刻意压低的：一次逛完只在少数几张卡上留痕，才有「今天看到了这几张」的感觉。
 * 给多了模型倾向于每张都批一句，反而变成流水线。
 */
export const COLLECTION_VISIT_CARDS_PER_TRIP = 3;

/** 卡片正文喂给模型时的截断长度。超过就截断加省略号 —— 逛馆是「想起」，不是通读全文。 */
export const COLLECTION_VISIT_CONTENT_CLIP = 300;
