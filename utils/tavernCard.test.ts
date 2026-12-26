import { describe, expect, it } from 'vitest';
import {
    detectTavernCharacterCard,
    parseTavernCharacterCardJson,
    convertTavernCharacterCard,
    importTavernCharacterCard,
} from './tavernCard';

/** 酒馆 V3 全字段样本（含世界书 4 条、Jinja/随机宏、开场白、备选开场白、示例对话） */
const SAMPLE_V3 = {
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
        name: '雾都侦探 林澈',
        description:
            '{{char}} 是雾都的私家侦探，擅长推理。深夜总在「灯塔」咖啡馆写案件笔记。\n玩家 {{user}} 是他的委托人。',
        personality: '冷静克制，嘴上不饶人，其实心软。',
        scenario: '雾都常年大雾，案件多与雾中失踪有关。',
        first_mes: '（合上笔记本，抬眼）新委托人？坐吧，咖啡凉之前把话说清楚。{{random::A,B}}',
        mes_example: '<START>\n{{user}}: 你能查这起失踪案吗？\n{{char}}: 雾里丢的人，最后都会从灯塔回来。',
        system_prompt: '永远不要替 {{user}} 做决定。{{time}} 现在的时间。{{random::hi,bye}}',
        post_history_instructions: '{{user}} 说话时放下笔，看着他。{{#if true}}保持沉默{{/if}}',
        alternate_greetings: ['（在雨里点烟）你就是介绍人说的那位？', '（头也不抬）门没锁，自己进来。'],
        character_book: {
            entries: {
                '0': {
                    uid: 100,
                    key: ['灯塔', 'lighthouse'],
                    comment: '灯塔咖啡馆',
                    content: '灯塔是雾都唯一 24 小时营业的咖啡馆，侦探的常驻据点。{{char}} 在这里见过所有委托人。',
                    constant: false,
                    selective: true,
                    order: 10,
                    position: 1,
                },
                '1': {
                    uid: 101,
                    key: ['雾'],
                    comment: '雾的规则',
                    content: '雾都在凌晨三点会起能见度不足一米的浓雾，传说雾里有「回声」。',
                    constant: true,
                    order: 20,
                    position: 0,
                },
                '2': {
                    uid: 102,
                    key: ['委托人'],
                    comment: '委托人铁律',
                    content: '{{char}} 从不接撒谎的委托。',
                    constant: false,
                    order: 30,
                    position: 2,
                },
                '3': {
                    uid: 103,
                    key: [],
                    comment: '坏条目（无 content）',
                    constant: true,
                },
            },
        },
        tags: ['detective', '雾都', '长篇'],
        creator: '雾都作者',
        character_version: '1.2.0',
        extensions: {},
        assets: [],
    },
};

const SAMPLE_V2 = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
        name: '短卡二号',
        description: '只有人设，没有别的。',
    },
};

const SAMPLE_V1 = {
    spec: 'chara_card_v1',
    data: {
        name: '老卡一号',
        description: 'V1 时代的卡。',
        personality: '直来直去。',
    },
};

describe('detectTavernCharacterCard', () => {
    it('识别 V1 / V2 / V3', () => {
        expect(detectTavernCharacterCard(SAMPLE_V3)).toBe(true);
        expect(detectTavernCharacterCard(SAMPLE_V2)).toBe(true);
        expect(detectTavernCharacterCard(SAMPLE_V1)).toBe(true);
    });

    it('spec 大小写不敏感', () => {
        expect(detectTavernCharacterCard({ spec: 'CHARA_CARD_V3', data: { name: 'x' } })).toBe(true);
    });

    it('自家 sully_character_card 不算酒馆卡', () => {
        expect(detectTavernCharacterCard({ type: 'sully_character_card', version: 1, name: 'x' })).toBe(false);
    });

    it('无 spec / spec 不认识 / 无 data 都拒绝', () => {
        expect(detectTavernCharacterCard({ name: 'x', description: 'y' })).toBe(false);
        expect(detectTavernCharacterCard({ spec: 'chara_card_v9', data: { name: 'x' } })).toBe(false);
        expect(detectTavernCharacterCard({ spec: 'chara_card_v3' })).toBe(false);
        expect(detectTavernCharacterCard('chara_card_v3')).toBe(false);
        expect(detectTavernCharacterCard(null)).toBe(false);
    });
});

describe('parseTavernCharacterCardJson', () => {
    it('解析合法 JSON 文本', () => {
        const card = parseTavernCharacterCardJson(JSON.stringify(SAMPLE_V3));
        expect(card.spec).toBe('chara_card_v3');
        expect(card.data?.name).toBe('雾都侦探 林澈');
    });

    it('非酒馆 JSON 抛错', () => {
        expect(() => parseTavernCharacterCardJson(JSON.stringify({ type: 'sully_character_card' })))
            .toThrow(/无法识别/);
    });

    it('非法 JSON 抛错', () => {
        expect(() => parseTavernCharacterCardJson('{oops')).toThrow();
    });
});

describe('convertTavernCharacterCard', () => {
    it('V3 全字段：人设合入 systemPrompt，不进 description', () => {
        const out = convertTavernCharacterCard(SAMPLE_V3 as never, '雾都侦探 林澈 的世界书');
        expect(out.name).toBe('雾都侦探 林澈');
        // 结果里压根没有 description 出口（SullyOS 的 description 是用户备注语义，绝不能放人设）
        expect('description' in out).toBe(false);
        // systemPrompt 包含人设正文 + 性格 + 系统提示 + 历史后指令
        expect(out.systemPrompt).toContain('私家侦探，擅长推理');
        expect(out.systemPrompt).toContain('【性格 Personality】');
        expect(out.systemPrompt).toContain('冷静克制');
        expect(out.systemPrompt).toContain('【系统提示 System Prompt】');
        expect(out.systemPrompt).toContain('永远不要替');
        expect(out.systemPrompt).toContain('【历史后指令 Post-History Instructions】');
        expect(out.systemPrompt).toContain('放下笔');
        // {{char}}/{{user}} 保留，交给组装器展开
        expect(out.systemPrompt).toContain('{{char}}');
        expect(out.systemPrompt).toContain('{{user}}');
        // ST 专属宏已清理：{{time}} → {{timeContext}}，{{random::…}} 删掉
        expect(out.systemPrompt).not.toContain('{{random');
        expect(out.systemPrompt).toContain('{{timeContext}}');
        expect(out.systemPrompt).not.toContain('{{#if');
    });

    it('scenario 进 worldview，并清理 ST 宏', () => {
        const out = convertTavernCharacterCard(SAMPLE_V3 as never);
        expect(out.worldview).toBe('雾都常年大雾，案件多与雾中失踪有关。');
    });

    it('世界书：4 条里 3 条有效，id 稳定、关键字/位置正确', () => {
        const out = convertTavernCharacterCard(SAMPLE_V3 as never, '雾都侦探 林澈 的世界书');
        expect(out.worldbooks).toHaveLength(3);
        const titles = out.worldbooks.map(w => w.title);
        expect(titles).toEqual(['灯塔咖啡馆', '雾的规则', '委托人铁律']);
        const lighthouse = out.worldbooks[0];
        expect(lighthouse.key).toEqual(['灯塔', 'lighthouse']);
        expect(lighthouse.content).toContain('{{char}}'); // 世界书宏保留，运行时展开
        expect(lighthouse.id).toMatch(/^tavern-[0-9a-z]+$/);
        const fog = out.worldbooks[1];
        expect(fog.constant).toBe(true);
        expect(fog.position).toBe(0);
        expect(fog.category).toBe('雾都侦探 林澈 的世界书');
        expect(out.meta.worldbookSkipped).toBe(false);
    });

    it('同一张卡重复导入，世界书 id 一致（不会重复建书）', () => {
        const a = convertTavernCharacterCard(SAMPLE_V3 as never, '分类A', 'fallback', 1);
        const b = convertTavernCharacterCard(SAMPLE_V3 as never, '分类B', 'fallback', 2);
        expect(a.worldbooks.map(w => w.id)).toEqual(b.worldbooks.map(w => w.id));
        // 不同角色名 → 不同 id 前缀（同名不同 uid 也能区分）
        const c = convertTavernCharacterCard({
            ...SAMPLE_V3,
            data: { ...SAMPLE_V3.data, name: '另一个侦探' },
        } as never);
        expect(c.worldbooks.map(w => w.id)).not.toEqual(a.worldbooks.map(w => w.id));
    });

    it('开场白全量输出：不进 systemPrompt（避免污染指令）', () => {
        const out = convertTavernCharacterCard(SAMPLE_V3 as never);
        expect(out.greetings[0]).toContain('新委托人');
        expect(out.greetings[0]).not.toContain('{{random');
        // first_mes 不进 systemPrompt
        expect(out.systemPrompt).not.toContain('新委托人');
    });

    it('元信息：作者 / 版本 / 标签 / 示例对话跳过标记', () => {
        const out = convertTavernCharacterCard(SAMPLE_V3 as never);
        expect(out.meta.creator).toBe('雾都作者');
        expect(out.meta.characterVersion).toBe('1.2.0');
        expect(out.meta.tags).toContain('雾都');
        expect(out.meta.mesExampleSkipped).toBe(true);
        expect(out.meta.alternateGreetingCount).toBe(2);
    });

    it('V2 短卡：无多余段落', () => {
        const out = convertTavernCharacterCard(SAMPLE_V2 as never);
        expect(out.systemPrompt).toBe('只有人设，没有别的。');
        expect(out.worldview).toBe('');
        expect(out.worldbooks).toHaveLength(0);
        expect(out.greetings).toHaveLength(0);
    });

    it('V1 老卡同样支持', () => {
        const out = convertTavernCharacterCard(SAMPLE_V1 as never);
        expect(out.spec).toBe('chara_card_v1');
        expect(out.systemPrompt).toContain('【性格 Personality】');
        expect(out.systemPrompt).toContain('直来直去。');
    });

    it('缺名字时用 fallback', () => {
        const out = convertTavernCharacterCard(
            { spec: 'chara_card_v3', data: { description: '无名氏' } },
            'cat',
            '来自文件.json',
        );
        expect(out.name).toBe('来自文件.json');
    });

    it('世界书全是坏条目时静默跳过不抛错', () => {
        const card = {
            spec: 'chara_card_v3',
            data: {
                name: '坏书卡',
                description: '正文',
                character_book: { entries: { '0': { uid: 1 } } },
            },
        };
        const out = convertTavernCharacterCard(card as never);
        expect(out.worldbooks).toHaveLength(0);
        expect(out.meta.worldbookSkipped).toBe(true);
        expect(out.systemPrompt).toBe('正文');
    });

    it('avatar：只收 http(s)/data:image', () => {
        const good = convertTavernCharacterCard({
            spec: 'chara_card_v3',
            data: { name: 'a', avatar: 'https://img.example.com/avatar.png' },
        } as never);
        expect(good.avatar).toBe('https://img.example.com/avatar.png');

        const dataUrl = convertTavernCharacterCard({
            spec: 'chara_card_v3',
            data: { name: 'a', extensions: { avatar: 'data:image/png;base64,AAAA' } },
        } as never);
        expect(dataUrl.avatar).toMatch(/^data:image\//);

        const bad = convertTavernCharacterCard({
            spec: 'chara_card_v3',
            data: { name: 'a', avatar: '/relative/path.png' },
        } as never);
        expect(bad.avatar).toBe('');
    });
});

describe('greetings（全部可选开场白）', () => {
    it('V3 样本：first_mes + 备选全量保序输出', () => {
        const out = convertTavernCharacterCard(SAMPLE_V3 as never);
        expect(out.greetings).toHaveLength(3);
        expect(out.greetings[0]).toContain('新委托人');            // first_mes
        expect(out.greetings[1]).toContain('在雨里点烟');           // alternate 1
        expect(out.greetings[2]).toContain('头也不抬');             // alternate 2
    });

    it('重复开场白去重（同文本不重复列出）', () => {
        const card = {
            spec: 'chara_card_v3',
            data: {
                name: 'x',
                description: 'd',
                first_mes: '一样的开场',
                alternate_greetings: ['一样的开场', '第二版'],
            },
        };
        const out = convertTavernCharacterCard(card as never);
        expect(out.greetings).toEqual(['一样的开场', '第二版']);
    });

    it('没有开场白时为空数组', () => {
        const out = convertTavernCharacterCard(SAMPLE_V2 as never);
        expect(out.greetings).toHaveLength(0);
    });

    it('备选开场里的 ST 宏被清理（{{random}} 删掉）', () => {
        const card = {
            spec: 'chara_card_v3',
            data: {
                name: 'x',
                description: 'd',
                first_mes: '你好{{random::A,B}}。',
                alternate_greetings: [],
            },
        };
        const out = convertTavernCharacterCard(card as never);
        expect(out.greetings[0]).toBe('你好。');
    });

    it('市售坑卡：data 层为空、顶层字段被零宽字符填充、开场白是空标签/注释体', () => {
        const zw = '‌'.repeat(30); // U+200C 串，模拟防盗填充
        const card = {
            spec: 'chara_card_v3',
            spec_version: '3.0',
            name: '管家在上',
            description: zw,
            personality: zw,
            scenario: zw,
            first_mes: '<开场白></开场白>' + zw,
            mes_example: zw,
            tags: ['fmt-opt', 'fmt-MTQ2'],
            data: {
                name: '管家在上',
                description: '',
                personality: '',
                scenario: '',
                first_mes: '<开场白></开场白>',
                mes_example: '',
                alternate_greetings: ['<!-- desc: 晨间，阳光洒进客厅。 -->'],
            },
        };
        const out = convertTavernCharacterCard(card as never);
        expect(out.name).toBe('管家在上');
        // 零宽填充被洗净 → 人设为空，而不是把不可见字符当人设灌进 systemPrompt
        expect(out.systemPrompt).toBe('');
        // 空标签开场白被丢弃；注释体里的正文被提取
        expect(out.greetings).toEqual(['晨间，阳光洒进客厅。']);
    });

    it('data 层为空时回退顶层 V1 风格正文', () => {
        const card = {
            spec: 'chara_card_v3',
            name: '顶层卡',
            description: '顶层人设正文',
            scenario: '顶层世界观',
            first_mes: '顶层开场白',
            data: { name: '顶层卡', description: '', scenario: '' },
        };
        const out = convertTavernCharacterCard(card as never);
        expect(out.systemPrompt).toContain('顶层人设正文');
        expect(out.worldview).toBe('顶层世界观');
        expect(out.greetings).toEqual(['顶层开场白']);
    });

    it('世界书 entries 为数组形态（v3）也能全部导入（「管家在上」回归）', () => {
        const card = {
            spec: 'chara_card_v3',
            name: '数组世界书卡',
            description: '',
            data: {
                name: '数组世界书卡',
                description: '',
                character_book: {
                    entries: [   // 数组，不是对象——v3 常见形态
                        { keys: ['a'], comment: '条目A', content: '条目A内容', enabled: true, insertion_order: 1 },
                        { keys: ['b'], comment: '条目B', content: '条目B内容', enabled: true, insertion_order: 2 },
                    ],
                },
            },
        };
        const out = convertTavernCharacterCard(card as never);
        expect(out.worldbooks).toHaveLength(2);
        expect(out.worldbooks[0].content).toContain('条目A内容');
        expect(out.meta.worldbookSkipped).toBe(false);
    });

    it('开场白正文里的 <!-- desc: ... --> 元数据注释被剥离', () => {
        const card = {
            spec: 'chara_card_v3',
            name: '注释卡',
            data: {
                name: '注释卡',
                alternate_greetings: ['<!-- desc: 晨间流程 -->\n清晨的阳光洒进客厅。'],
            },
        };
        const out = convertTavernCharacterCard(card as never);
        expect(out.greetings).toEqual(['清晨的阳光洒进客厅。']);
    });
});

describe('importTavernCharacterCard', () => {
    it('一站式 JSON 文本转换', () => {
        const out = importTavernCharacterCard(
            JSON.stringify(SAMPLE_V3),
            '导入 的世界书',
            '未命名卡',
            1234567890000,
        );
        expect(out.name).toBe('雾都侦探 林澈');
        expect(out.worldbooks[0].id).toMatch(/^tavern-[0-9a-z]+$/);
        expect(out.greetings[0]).toContain('新委托人');
    });
});
