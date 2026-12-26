import { describe, it, expect } from 'vitest';
import { filterDateCliche, DEFAULT_CLICHE_RULES } from './dateFilterCliche';

describe('dateFilterCliche', () => {
  it('替换高频八股词为朴素表达', () => {
    const out = filterDateCliche('他的喉结滚动了一下。', [], () => 0);
    expect(out).not.toContain('喉结滚动');
    expect(out).toContain('呼吸顿了顿');
  });

  it('补充的词库也生效（眸光一暗）', () => {
    const out = filterDateCliche('他的眸光一暗。', [], () => 0);
    expect(out).not.toContain('眸光一暗');
    expect(out).toContain('神色暗了暗');
  });

  it('无规则时用默认词库，且补充词库已并入', () => {
    expect(DEFAULT_CLICHE_RULES.length).toBeGreaterThan(200); // 71 基础 + 补充约 170+
  });

  it('to 为空数组则删除', () => {
    const out = filterDateCliche('深邃的眼眸看着她。', [{ from: '深邃的眼眸', to: [] }], () => 0);
    expect(out).not.toContain('深邃的眼眸');
  });

  it('自定义规则优先于默认', () => {
    const out = filterDateCliche('他眸光一暗。', [{ from: '眸光一暗', to: ['神色淡了淡'] }], () => 0);
    expect(out).toContain('神色淡了淡');
  });

  it('清理多余标点与句首孤立逗号', () => {
    const out = filterDateCliche('，。他走过来。', [{ from: '，', to: [] }], () => 0);
    expect(out).not.toMatch(/^[，,]/);
  });

  it('用户指定：居高临下 / 幼兽 / 不容置疑 / 理智的弦 / 绝望 / 猎物', () => {
    const cases: [string, string][] = [
      ['他居高临下地看着她。', '居高临下'],
      ['像一只幼兽一样缩着。', '幼兽'],
      ['语气不容置疑。', '不容置疑'],
      ['理智的弦瞬间崩断。', '理智的弦'],
      ['她陷入绝望。', '绝望'],
      ['她像待宰的猎物。', '猎物'],
    ];
    for (const [input, bad] of cases) {
      const out = filterDateCliche(input, [], () => 0);
      expect(out, `「${bad}」应被替换: ${input} → ${out}`).not.toContain(bad);
    }
  });
});
