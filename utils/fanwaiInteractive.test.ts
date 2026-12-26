import { describe, expect, it } from 'vitest';
import {
    parseInteractiveSegment, buildStateBlock, buildRailBlock, buildInteractiveOutputBlock,
    mergeStateChanges, interactiveBodyOnly, MARK_BODY, MARK_CHOICES, MARK_STATE,
} from './fanwaiInteractive';
import type { StateField } from './fanwaiInteractive';

describe('互动番外 · 三件套解析', () => {
    it('正常三段：body / choices / state 都解析出来', () => {
        const raw = `${MARK_BODY}\n她推开门，雨还在下。\n${MARK_CHOICES}\nA. 追出去\nB. 先坐下\n${MARK_STATE}\n好感: 升温\n地点: 屋里`;
        const p = parseInteractiveSegment(raw);
        expect(p.structured).toBe(true);
        expect(p.body).toBe('她推开门，雨还在下。');
        expect(p.choices.map(c => c.label)).toEqual(['追出去', '先坐下']);
        expect(p.stateChanges).toEqual({ 好感: '升温', 地点: '屋里' });
        expect(interactiveBodyOnly(p)).toBe('她推开门，雨还在下。');
    });

    it('选项前缀兼容 数字/短横线/无前缀', () => {
        const raw = `${MARK_BODY}\n正文\n${MARK_CHOICES}\n1. 选一\n- 选二\n选三`;
        expect(parseInteractiveSegment(raw).choices.map(c => c.label)).toEqual(['选一', '选二', '选三']);
    });

    it('状态兼容全角冒号和等号', () => {
        const raw = `${MARK_BODY}\n正文\n${MARK_CHOICES}\n选项\n${MARK_STATE}\n好感：升温\n地点=天台`;
        expect(parseInteractiveSegment(raw).stateChanges).toEqual({ 好感: '升温', 地点: '天台' });
    });

    it('降级：没有任何标记 → 整段当正文，structured=false', () => {
        const p = parseInteractiveSegment('这是一段普通正文，没有标记。');
        expect(p.structured).toBe(false);
        expect(p.body).toBe('这是一段普通正文，没有标记。');
        expect(p.choices).toEqual([]);
    });

    it('降级：只有 BODY 标记 → 后面全是正文', () => {
        const p = parseInteractiveSegment(`${MARK_BODY}\n只有正文没有选项`);
        expect(p.structured).toBe(true);
        expect(p.body).toBe('只有正文没有选项');
        expect(p.choices).toEqual([]);
    });

    it('locked 字段不被模型变化覆盖，新字段追加', () => {
        const fields: StateField[] = [
            { key: '好感', value: '疏远', locked: true },
            { key: '地点', value: '屋里' },
        ];
        const next = mergeStateChanges(fields, { 好感: '升温', 地点: '天台', 秘密: '暴露了' });
        expect(next.find(f => f.key === '好感')!.value).toBe('疏远'); // 用户锁定保持
        expect(next.find(f => f.key === '地点')!.value).toBe('天台');
        expect(next.find(f => f.key === '秘密')!.value).toBe('暴露了');
        expect(fields.find(f => f.key === '好感')!.value).toBe('疏远'); // 不改原数组
    });

    it('状态块标注 locked 字段不可更改', () => {
        const block = buildStateBlock([
            { key: '好感', value: '疏远', locked: true },
            { key: '地点', value: '屋里' },
        ]);
        expect(block).toContain('好感：疏远【用户亲自设定，绝对不可更改】');
        expect(block).toContain('地点：屋里');
    });

    it('铁轨块声明强约束 + 嵌入主线原文', () => {
        const block = buildRailBlock('两人最终在车站和解');
        expect(block).toContain('强约束');
        expect(block).toContain('不可偏离');
        expect(block).toContain('两人最终在车站和解');
        expect(buildRailBlock('')).toBe('');
    });

    it('输出格式块带字数范围', () => {
        const block = buildInteractiveOutputBlock({ min: 300, max: 500 });
        expect(block).toContain('300~500 字');
        expect(block).toContain(MARK_BODY);
        expect(block).toContain(MARK_CHOICES);
        expect(block).toContain(MARK_STATE);
    });
});
