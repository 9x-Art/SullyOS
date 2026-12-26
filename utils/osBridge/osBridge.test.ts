/**
 * OS-Bridge · CSY ↔ SullyOS 映射逻辑单测
 *
 * 钉死移植自独立桥工具的核心映射：记忆三件套、房间推断、表名映射、
 * 单角色筛选、key 映射表递归筛选、CSY 残留字段剔除（导入端拒收纪律）。
 */
import { describe, it, expect } from 'vitest';
import { buildSullyDataFromCsy } from './csyToSully';
import { buildCsyJsonFromSully, getVector, parseSullyZip, sullyNodeToCsyMemory } from './sullyToCsy';
import { filterByChar, filterCharMap, inferRoom, splitTitleContent, stripCsy } from './shared';
import { parseRoomAssignments } from './roomRefine';
import JSZip from 'jszip';

const noopLog = () => {};
const allOpt = { charId: 'all', dropOrphan: false, dropSecret: false, dropTheme: false };

describe('inferRoom · 房间推断（对齐官方七房间语义）', () => {
    it('deprecated → attic；各类内容按官方语义分房；兜底 living_room', () => {
        expect(inferRoom({ deprecated: true })).toBe('attic');
        expect(inferRoom({ content: '我们约定以后一起去看海' })).toBe('windowsill');
        expect(inferRoom({ content: '最近在准备期末考试' })).toBe('study');
        expect(inferRoom({ content: '她生日是冬天，家人住在南方' })).toBe('user_room');
        expect(inferRoom({ content: '你妈妈上次住院的事后来怎么样了' })).toBe('user_room'); // 用户家人 → user_room
        expect(inferRoom({ content: '经历了这些后对自己的身份有了新的反思' })).toBe('self_room');
        expect(inferRoom({ content: '那天拥抱之后和好了' })).toBe('bedroom');
        expect(inferRoom({ content: '今天天气不错' })).toBe('living_room');
    });

    it('attic 收未解决的矛盾/困惑/伤害（不再全塞给卧室）', () => {
        expect(inferRoom({ content: '那天吵架之后一直耿耿于怀' })).toBe('attic');
        expect(inferRoom({ content: '心里很难过，一直放不下' })).toBe('attic');
    });

    it('角色的自身喜好不再被关键词误塞进用户房间', () => {
        expect(inferRoom({ content: '我喜欢下雨天，讨厌吵闹的地方' })).toBe('living_room');
    });

    it('windowsill 优先于 bedroom（顺序有意义：期盼先判）', () => {
        expect(inferRoom({ content: '想要一个拥抱' })).toBe('windowsill');
    });
});

describe('splitTitleContent / stripCsy', () => {
    it('短标题冒号拆分；超 30 字符的标题不拆', () => {
        expect(splitTitleContent('她的名字: 叫小雪')).toEqual({ title: '她的名字', content: '叫小雪' });
        const longTitle = '这是一个超过三十个字符的超长标题所以绝对不应该被冒号拆分啦真的';
        expect(longTitle.length).toBeGreaterThan(30);
        expect(splitTitleContent(longTitle + ': 后文')).toEqual({ title: (longTitle + ': 后文').slice(0, 24), content: longTitle + ': 后文' });
    });
    it('stripCsy 去掉 csy_ 前缀，其它原样', () => {
        expect(stripCsy('csy_m1')).toBe('m1');
        expect(stripCsy('plain')).toBe('plain');
        expect(stripCsy(42)).toBe(42);
    });
});

describe('buildSullyDataFromCsy · CSY → SullyOS', () => {
    const csy = {
        characters: [{ id: 'char-1', name: '谢聿舟' }],
        messages: [{ id: 'm1', charId: 'char-1', content: 'hi' }],
        vectorMemories: [
            { id: 'vm1', charId: 'char-1', title: '约定', content: '一起去看海', importance: 8, vector: [0.1, 0.2], createdAt: 111, lastMentioned: 222, mentionCount: 3, source: 'chat' },
            { id: 'vm2', charId: 'char-gone', title: '孤儿', content: '已删除角色', vector: [] },
        ],
        graphData: { relations: [
            { source_id: 'vm1', target_id: 'vm2', relation: 'temporal_adjacent', weight: 0.9 },
            { source_id: 'vm1', target_id: 'nope', relation: 'x', weight: 0.5 },
        ] },
        character_groups: [{ id: 'g1', name: '分组' }],
        userProfile: { name: '用户' },       // 单条记录表 → 应跳过
        themes: [{ id: 't1' }],              // FIELD_MAP → customThemes
        extraLocalStorageConfig: { sub_api_key: 'sk-x', sub_api_base_url: 'https://x', sub_api_model: 'm' },
    };

    it('记忆三件套：vm → memoryNodes(csy_ 前缀/room/tags/legacyCsy) + 向量内联；悬空边剔除', async () => {
        const r = await buildSullyDataFromCsy(csy, 'src.json', allOpt, noopLog);
        expect(r.data.memoryNodes).toHaveLength(2); // 不剔孤儿时两条都进
        const n1 = r.data.memoryNodes[0];
        expect(n1.id).toBe('csy_vm1');
        expect(n1.content).toBe('约定: 一起去看海');
        expect(n1.room).toBe('windowsill');
        expect(n1.legacyCsy.originalId).toBe('vm1');
        expect(r.data.memoryVectors).toHaveLength(1);
        expect(r.data.memoryVectors[0].memoryId).toBe('csy_vm1');
        expect(r.data.memoryVectors[0].vector).toEqual([0.1, 0.2]);
        // vm1↔nope 是悬空边，被剔除
        expect(r.data.memoryLinks).toHaveLength(1);
        expect(r.data.memoryLinks[0].sourceId).toBe('csy_vm1');
        expect(r.data.memoryLinks[0].type).toBe('temporal');
    });

    it('表名映射 + 单条记录表跳过 + 副 API 注入 + CSY 残留字段绝不外泄', async () => {
        const r = await buildSullyDataFromCsy(csy, 'src.json', allOpt, noopLog);
        expect(r.data.characterGroups).toEqual(csy.character_groups); // FIELD_MAP
        expect(r.data.character_groups).toBeUndefined();
        expect(r.data.userProfile).toBeUndefined();                   // SINGLETON_KEYS
        expect(r.data.characters[0].emotionConfig.api.apiKey).toBe('sk-x'); // 副 API 注入
        // 导入端拒收纪律
        expect(r.data.vectorMemories).toBeUndefined();
        expect(r.data.extraLocalStorageConfig).toBeUndefined();
        expect(r.data.graphData).toBeUndefined();
        expect(r.data.version).toBe(3);
    });

    it('单角色范围：角色/消息/记忆都只留该角色的；范围外一律剔（含孤儿）', async () => {
        const r1 = await buildSullyDataFromCsy(csy, 'src.json', { ...allOpt, charId: 'char-1', dropOrphan: true }, noopLog);
        expect(r1.data.characters).toHaveLength(1);
        expect(r1.data.messages).toHaveLength(1);
        expect(r1.data.memoryNodes).toHaveLength(1); // char-gone 的孤儿记忆被剔
        expect(r1.data.memoryLinks ?? []).toHaveLength(0); // 另一端被剔后边悬空
        expect(r1.filename).toContain('谢聿舟');
        expect(r1.filename.endsWith('_SullyOS.zip')).toBe(true);
    });

    it('dropSecret：副 API 不注入；embedding 写入 memoryPalaceConfig', async () => {
        const csy2 = {
            ...csy,
            characters: [{ id: 'char-1', name: 'A' }],
            vectorMemories: [],
            extraLocalStorageConfig: { sub_api_key: 'sk-x', embedding_api_key: 'ek', embedding_base_url: 'https://e', embedding_model: 'em' },
        };
        const r = await buildSullyDataFromCsy(csy2, 's.json', { ...allOpt, dropSecret: true }, noopLog);
        expect(r.data.characters[0].emotionConfig).toBeUndefined();
        expect(r.data.memoryPalaceConfig).toBeUndefined(); // dropSecret 时不带 embedding

        const r2 = await buildSullyDataFromCsy(csy2, 's.json', allOpt, noopLog);
        expect(r2.data.memoryPalaceConfig.embedding).toEqual({ baseUrl: 'https://e', apiKey: 'ek', model: 'em', dimensions: 1024 });
    });
});

describe('getVector / sullyNodeToCsyMemory · SullyOS → CSY', () => {
    it('getVector 按 index 从 bin 切 Float32（小端）；找不到返回空', () => {
        const f32 = new Float32Array([0.25, -0.5, 2]);
        const bin = new Uint8Array(f32.buffer);
        const idx = [{ memoryId: 'm1', byteOffset: 0, byteLength: bin.byteLength }];
        expect(getVector('m1', bin, idx)).toEqual([0.25, -0.5, 2]);
        expect(getVector('nope', bin, idx)).toEqual([]);
        expect(getVector('m1', null, idx)).toEqual([]);
    });

    it('sullyNodeToCsyMemory：有 legacyCsy 还原原文，无则内容直出', () => {
        const withLegacy = sullyNodeToCsyMemory({
            id: 'csy_vm1', charId: 'c1', content: '约定: 一起去看海', importance: 8,
            accessCount: 3, lastAccessedAt: 222, createdAt: 111,
            legacyCsy: { originalId: 'vm1', title: '约定', originalContent: '一起去看海', source: 'chat', salienceScore: 0.5 },
        }, [0.1]);
        expect(withLegacy.id).toBe('vm1');
        expect(withLegacy.title).toBe('约定');
        expect(withLegacy.content).toBe('一起去看海');
        expect(withLegacy.vector).toEqual([0.1]);
        expect(withLegacy.evidenceStatus).toBe('legacy');

        const plain = sullyNodeToCsyMemory({ id: 'n9', charId: 'c1', content: '纯文本记忆', createdAt: 1 }, []);
        expect(plain.title).toBe('纯文本记忆');
        expect(plain.source).toBe('import');
    });
});

describe('buildCsyJsonFromSully · SullyOS → CSY 往返', () => {
    it('记忆与关联反解为 CSY 形态；表字段名保持 SullyOS 驼峰输出给 CSY 的同名表', () => {
        const parsed = {
            manifest: { createdAt: 555 },
            stores: {
                characters: [{ id: 'char-1', name: '谢聿舟' }],
                messages: [{ id: 'm1', charId: 'char-1' }],
                memoryNodes: [
                    { id: 'csy_vm1', charId: 'char-1', content: '约定: 一起去看海', importance: 8, accessCount: 3, lastAccessedAt: 222, createdAt: 111, legacyCsy: { originalId: 'vm1', title: '约定', originalContent: '一起去看海', source: 'chat', salienceScore: 0.5 } },
                    { id: 'csy_vm2', charId: 'char-1', content: '另一条: 记忆', importance: 5, accessCount: 1, lastAccessedAt: 333, createdAt: 222, legacyCsy: { originalId: 'vm2', title: '另一条', originalContent: '记忆', source: 'chat', salienceScore: 0 } },
                ],
                memoryLinks: [{ id: 'ml_1', sourceId: 'csy_vm1', targetId: 'csy_vm2', type: 'temporal', strength: 0.9 }],
            },
            vectors: null,
            vectorsIndex: null,
            meta: { apiConfig: { baseUrl: 'https://a' } },
        };
        const r = buildCsyJsonFromSully(parsed as any, 's.json', allOpt, noopLog)!;
        const out = JSON.parse(r.json);
        expect(out.version).toBe(3);
        expect(out.timestamp).toBe(555);
        expect(out.vectorMemories).toHaveLength(2);
        expect(out.vectorMemories[0].id).toBe('vm1');           // legacy 原始 id 还原
        expect(out.graphData.relations).toHaveLength(1);
        expect(out.graphData.relations[0].relation).toBe('temporal_adjacent'); // 类型反解
        expect(out.messages).toEqual([{ id: 'm1', charId: 'char-1' }]);
        expect(out.apiConfig).toEqual({ baseUrl: 'https://a' });
        expect(r.filename.endsWith('_CSY.zip')).toBe(true);
    });
});

describe('parseSullyZip · v2 分片解析', () => {
    it('stores 分片按名字聚合、跳过 memory_vectors 分片', async () => {
        const zip = new JSZip();
        zip.file('manifest.json', JSON.stringify({ createdAt: 1 }));
        zip.file('stores/characters.0.json', JSON.stringify([{ id: 'char-1' }]));
        zip.file('stores/messages.0.json', JSON.stringify([{ id: 'm1' }]));
        zip.file('stores/messages.1.json', JSON.stringify([{ id: 'm2' }]));
        zip.file('stores/memory_vectors.0.json', JSON.stringify([{ memoryId: 'x' }]));
        const parsed = await parseSullyZip(zip as any, noopLog);
        expect(parsed.stores.characters).toEqual([{ id: 'char-1' }]);
        expect(parsed.stores.messages).toEqual([{ id: 'm1' }, { id: 'm2' }]);
        expect(parsed.stores.memory_vectors).toBeUndefined();
    });
});

describe('parseRoomAssignments · AI 精分结果解析', () => {
    it('标准 JSON 数组解析；非法房间名与越界 index 由调用方校验/丢弃', () => {
        const m = parseRoomAssignments('[{"i":0,"room":"attic"},{"i":2,"room":"windowsill"},{"i":3,"room":"bogus"}]');
        expect(m.get(0)).toBe('attic');
        expect(m.get(2)).toBe('windowsill');
        expect(m.has(3)).toBe(false); // 非法房间名被丢
    });
    it('markdown 包裹与逐行散落的对象都能兜住', () => {
        const m = parseRoomAssignments('```json\n[{"i":1,"room":"study"}]\n```\n{"i":4,"room":"user_room"}');
        expect(m.get(1)).toBe('study');
        expect(m.get(4)).toBe('user_room');
    });
    it('完全不是 JSON 时返回空表（调用方保留规则版结果）', () => {
        expect(parseRoomAssignments('模型拒绝输出').size).toBe(0);
    });
});

describe('filterByChar / filterCharMap · 单角色筛选', () => {
    const known = new Set(['char-1', 'char-2']);
    it('数组表：all 模式下孤儿按选项剔除；单角色模式范围外一律剔', () => {
        const rows = [{ charId: 'char-1' }, { charId: 'char-2' }, { id: 'x' }, { charId: 'char-gone' }];
        // all 模式：无归属行保留，孤儿由 dropOrphan 控制
        expect(filterByChar(rows, 'all', known, false)).toHaveLength(4);
        expect(filterByChar(rows, 'all', known, true)).toHaveLength(3); // char-gone 被剔
        // 单角色模式：范围外一律剔（char-2/char-gone 都不要），无归属行保留
        expect(filterByChar(rows, 'char-1', known, false)).toHaveLength(2);
        expect(filterByChar(rows, 'char-1', known, true)).toHaveLength(2);
    });
    it('key 映射表：char key 按范围筛；非 char key 原样下钻', () => {
        expect(filterCharMap({ 'char-1': 1, 'char-2': 2 }, 'char-1', known, false)).toEqual({ 'char-1': 1 });
        expect(filterCharMap({ a: [{ charId: 'char-1' }, { charId: 'char-2' }] }, 'char-1', known, false))
            .toEqual({ a: [{ charId: 'char-1' }] });
    });
});
