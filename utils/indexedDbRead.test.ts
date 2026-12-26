import { describe, expect, it } from 'vitest';
import { isLargeValueReadError } from './indexedDbRead';

describe('大值读取错误识别（isLargeValueReadError）', () => {
    it('识别 Chromium 的 UnknownError + Failed to read large IndexedDB value', () => {
        expect(isLargeValueReadError({ name: 'UnknownError', message: 'Failed to read large IndexedDB value' })).toBe(true);
    });

    it('带序号的变体也认', () => {
        expect(isLargeValueReadError({ name: 'UnknownError', message: 'Failed to read large IndexedDB value [3]' })).toBe(true);
    });

    it('沿 cause 链找（exportSystem 包装过的错误）', () => {
        const wrapped = new Error('导出失败: xxx', { cause: { name: 'UnknownError', message: 'Failed to read large IndexedDB value' } });
        expect(isLargeValueReadError(wrapped)).toBe(true);
    });

    it('name 为空或 Error 也认', () => {
        expect(isLargeValueReadError({ message: 'Failed to read large IndexedDB value' })).toBe(true);
        expect(isLargeValueReadError({ name: 'Error', message: 'Failed to read large IndexedDB value' })).toBe(true);
    });

    it('不误认别的错误（拒绝授权修复/删除）', () => {
        expect(isLargeValueReadError(new Error('Failed to read large IndexedDB value'))).toBe(true); // Error 名字符合，认
        expect(isLargeValueReadError({ name: 'UnknownError', message: 'Something else' })).toBe(false);
        expect(isLargeValueReadError({ name: 'DataError', message: 'Failed to read large IndexedDB value' })).toBe(false);
        expect(isLargeValueReadError({ name: 'Error', message: '写盘失败: Failed to read large IndexedDB value' })).toBe(false); // 前缀拼接不认
    });

    it('非对象/null 安全返回 false', () => {
        expect(isLargeValueReadError(null)).toBe(false);
        expect(isLargeValueReadError('Failed to read large IndexedDB value')).toBe(false);
        expect(isLargeValueReadError(42)).toBe(false);
    });
});
