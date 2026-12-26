import { describe, it, expect } from 'vitest';
import { parseLenientJSON } from './parseJson';

describe('parseLenientJSON', () => {
  it('解析标准 JSON', () => {
    expect(parseLenientJSON('{"a":1}')).toEqual({ a: 1 });
  });

  it('剥掉 markdown 代码块', () => {
    const s = '```json\n{"occupation":"程序员","cards":[]}\n```';
    expect(parseLenientJSON(s).occupation).toBe('程序员');
  });

  it('剥掉多余文字后解析（提取花括号对象）', () => {
    const s = '好的，这是你的钱包：\n{"occupation":"设计师"} 以上~';
    expect(parseLenientJSON(s).occupation).toBe('设计师');
  });

  it('修复：元素间缺逗号', () => {
    // 模拟报错场景：数组元素间缺逗号（如 cards 数组）
    const s = '{"occupation":"程序员","cards":[{"name":"工资卡"} {"name":"日常卡"}]}';
    const r = parseLenientJSON(s);
    expect(r.cards.length).toBe(2);
  });

  it('修复：尾随逗号', () => {
    const s = '{"occupation":"程序员","cards":[{"name":"工资卡"},]}';
    expect(parseLenientJSON(s).cards.length).toBe(1);
  });

  it('修复：key 未加引号', () => {
    const s = '{occupation: "程序员", cards: []}';
    expect(parseLenientJSON(s).occupation).toBe('程序员');
  });

  it('解析数组（wantArray=true）', () => {
    const s = '```json\n[{"name":"草莓","price":28}]\n```';
    const r = parseLenientJSON(s, true);
    expect(Array.isArray(r)).toBe(true);
    expect(r[0].name).toBe('草莓');
  });

  it('完全无法解析返回 undefined', () => {
    expect(parseLenientJSON('完全不是 JSON')).toBeUndefined();
  });
});
