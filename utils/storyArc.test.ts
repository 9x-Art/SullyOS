import { describe, expect, it, vi } from 'vitest';
import {
    buildArcSystemPrompt, parseArcJson, buildArcInjection, dueArcBeats,
    parseArcResultTag, applyArcResults,
} from './storyArc';
import { DB } from './db';
import type { CharacterProfile } from '../types';

const baseChar: CharacterProfile = {
    id: 'c1', name: '阿澈', avatar: '', description: '一位急诊科医生', systemPrompt: '你是急诊科医生。', memories: [],
} as CharacterProfile;

const SAMPLE = JSON.stringify({
    scale: 'full', arena: '医院急诊科', standing: 'mid',
    phases: [{
        title: '排班调整', summary: '科室换了新排班', from: '2026-12-01', to: '2026-12-31',
        beats: [
            { title: '夜班轮换', date: '2026-12-10', note: '连着三个夜班', known: true },
            { title: '突发抢救', date: '2026-12-20', known: false },
        ],
    }],
});

describe('主线 Story Arc', () => {
    it('生成提示词带人设与出处铁律', () => {
        const p = buildArcSystemPrompt(baseChar, '小雨', '2026-12-01', '2027-03-31');
        expect(p).toContain('急诊科医生');
        expect(p).toContain('不为制造戏剧另起');
        expect(p).toContain('不预写结果');
    });

    it('解析 JSON 主线并给节点打 planned', () => {
        const arc = parseArcJson(SAMPLE, '2026-12-01', '2027-03-31');
        expect(arc?.phases).toHaveLength(1);
        expect(arc?.arena).toBe('医院急诊科');
        expect(arc?.phases[0].beats[0].status).toBe('planned');
        expect(arc?.phases[0].beats[1].known).toBe(false);
    });

    it('代码围栏包裹也能解析', () => {
        expect(parseArcJson('```json\n' + SAMPLE + '\n```', 'a', 'b')).not.toBeNull();
    });

    it('无效输出返回 null', () => {
        expect(parseArcJson('不是 JSON', 'a', 'b')).toBeNull();
    });

    it('未开启主线时不注入', () => {
        expect(buildArcInjection(baseChar, '2026-12-05')).toBe('');
    });

    it('开启后只注入已知且未过期的节点', () => {
        const arc = parseArcJson(SAMPLE, '2026-12-01', '2027-03-31')!;
        const out = buildArcInjection({ ...baseChar, storyArc: arc }, '2026-12-05');
        expect(out).toContain('夜班轮换');
        expect(out).not.toContain('突发抢救'); // known=false 不提前透露
        expect(out).toContain('别人问起按你知道多少来答');
    });

    it('到期节点可被检出', () => {
        const arc = parseArcJson(SAMPLE, '2026-12-01', '2027-03-31')!;
        const due = dueArcBeats({ ...baseChar, storyArc: arc }, '2026-12-25');
        expect(due).toHaveLength(2);
    });

    it('生成提示词带已有记忆（不再只读人设）', () => {
        const c = {
            ...baseChar,
            memories: [{ id: 'm1', date: '2026-11-01', summary: '他上次抢救失败被家属投诉。' }],
        } as CharacterProfile;
        const p = buildArcSystemPrompt(c, '小雨', '2026-12-01', '2027-03-31');
        expect(p).toContain('已有生活 / 记忆');
        expect(p).toContain('他上次抢救失败被家属投诉');
    });
});

describe('主线节点结果判定', () => {
    it('到期时注入 ARC_RESULT 指令，且强调不预设成功', () => {
        const arc = parseArcJson(SAMPLE, '2026-12-01', '2027-03-31')!;
        arc.phases[0].beats[0].date = '2026-12-01'; // 已到期
        const out = buildArcInjection({ ...baseChar, storyArc: arc }, '2026-12-05');
        expect(out).toContain('ARC_RESULT');
        expect(out).toContain('beatId=');
        expect(out).toContain('不要一律成功');
    });

    it('没有到期节点时不注入判定指令（零额外 token）', () => {
        const arc = parseArcJson(SAMPLE, '2026-12-01', '2027-03-31')!;
        const out = buildArcInjection({ ...baseChar, storyArc: arc }, '2026-12-05');
        expect(out).not.toContain('ARC_RESULT');
    });

    it('解析标记并剥干净正文，标记不进消息', () => {
        const raw = '他熬了一夜，方案还是被否了。\n[[ARC_RESULT:bt_123|fail|方案被否，他低估了对手]]';
        const r = parseArcResultTag(raw);
        expect(r.results).toHaveLength(1);
        expect(r.results[0]).toEqual({ beatId: 'bt_123', outcome: 'fail', narration: '方案被否，他低估了对手' });
        expect(r.cleaned).toBe('他熬了一夜，方案还是被否了。');
        expect(r.cleaned).not.toContain('ARC_RESULT');
    });

    it('非法 outcome / 空叙述被丢弃', () => {
        const r = parseArcResultTag('[[ARC_RESULT:b1|win|赢了]] [[ARC_RESULT:b2|success|]]');
        expect(r.results).toHaveLength(0);
    });

    it('真实样例：下划线数字 beatId + 中文逗号句号也能剥干净（2026-12-12 裸显回归）', () => {
        const raw = '前面的正文。\n[[ARC_RESULT:bt_1796742809422_0_0|success|滨江展厅独立新风条款顺利签定并拿到钥匙，施工方已进场。]]';
        const r = parseArcResultTag(raw);
        expect(r.results).toHaveLength(1);
        expect(r.results[0]).toEqual({
            beatId: 'bt_1796742809422_0_0',
            outcome: 'success',
            narration: '滨江展厅独立新风条款顺利签定并拿到钥匙，施工方已进场。',
        });
        expect(r.cleaned).toBe('前面的正文。');
        expect(r.cleaned).not.toContain('ARC_RESULT');
    });

    it('一次写回多个节点，且不动已经 done 的（不翻案）', async () => {
        const arc = parseArcJson(SAMPLE, '2026-12-01', '2027-03-31')!;
        const b0 = arc.phases[0].beats[0].id;
        const b1 = arc.phases[0].beats[1].id;
        arc.phases[0].beats[1].status = 'done';
        const char = { ...baseChar, storyArc: arc } as CharacterProfile;
        const spyGet = vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([char] as any);
        const spySave = vi.spyOn(DB, 'saveCharacter').mockResolvedValue(undefined as any);
        try {
            const n = await applyArcResults('c1', [
                { beatId: b0, outcome: 'fail', narration: '方案被否' },
                { beatId: b1, outcome: 'success', narration: '不该覆盖' },
            ]);
            expect(n).toBe(1);
            expect(spySave).toHaveBeenCalledTimes(1); // 批量：只读一次库、只写一次
            const savedArc = spySave.mock.calls[0][0].storyArc!;
            expect(savedArc.phases[0].beats[0].result).toContain('[fail]');
            expect(savedArc.phases[0].beats[1].result).toBeUndefined();
        } finally {
            spyGet.mockRestore();
            spySave.mockRestore();
        }
    });
});
