import { describe, it, expect } from 'vitest';
import { parseBirthday, hasBirthdayAnniversary } from './coreFactsBirthday';
import type { Anniversary, CharacterProfile } from '../types';

describe('coreFactsBirthday · parseBirthday', () => {
    it('识别完整年月日', () => {
        expect(parseBirthday('二十八岁，生日 1996-03-15，插画师')?.date).toBe('1996-03-15');
        expect(parseBirthday('生日是1996年3月5日')?.date).toBe('1996-03-05');
    });
    it('识别只有月日', () => {
        expect(parseBirthday('生日 3月15日，属鼠')?.date).toBe('2000-03-15');
        expect(parseBirthday('生辰 12-25')?.date).toBe('2000-12-25');
    });
    it('识别中文数字', () => {
        expect(parseBirthday('生日三月十五')?.date).toBe('2000-03-15');
    });
    it('生日关键词附近才解析，别的日期不算', () => {
        expect(parseBirthday('2020-01-01 入职，生日不详')).toBeNull();
        expect(parseBirthday('插画师，住在杭州')).toBeNull();
        expect(parseBirthday(undefined)).toBeNull();
    });
    it('非法日期不认', () => {
        expect(parseBirthday('生日 13月45日')).toBeNull();
    });
});

describe('coreFactsBirthday · hasBirthdayAnniversary', () => {
    const anni = (id: string, title: string, date: string, charId = 'c1'): Anniversary => ({ id, title, date, charId });
    it('同角色同月日的生日已存在 → true', () => {
        const list = [anni('a1', '小雪 的生日', '2000-03-15')];
        expect(hasBirthdayAnniversary(list, 'c1', '1996-03-15')).toBe(true);
    });
    it('别人的生日不算重复', () => {
        const list = [anni('a1', '别人 的生日', '2000-03-15', 'c2')];
        expect(hasBirthdayAnniversary(list, 'c1', '2000-03-15')).toBe(false);
    });
    it('非生日标题不算重复', () => {
        const list = [anni('a1', '入职纪念日', '2000-03-15')];
        expect(hasBirthdayAnniversary(list, 'c1', '2000-03-15')).toBe(false);
    });
    it('不同月日不算重复', () => {
        const list = [anni('a1', '小雪 的生日', '2000-03-16')];
        expect(hasBirthdayAnniversary(list, 'c1', '2000-03-15')).toBe(false);
    });
});
