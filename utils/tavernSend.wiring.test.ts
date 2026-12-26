import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('酒馆 send 连点去重 + 失败重试（wiring）', () => {
    const app = read('apps/TavernApp.tsx');

    it('同步发送锁在组件顶部定义', () => {
        expect(app).toContain('const sendLockRef = useRef(false);');
    });

    it('send 的同步占位检查在第一个 await 之前，且置于 setBusy 之前', () => {
        const send = app.slice(app.indexOf('const send = async () => {'), app.indexOf('const retry = async () => {'));
        const check = send.indexOf('sendLockRef.current) return;');
        const lock = send.indexOf('sendLockRef.current = true;');
        const setBusy = send.indexOf('setBusy(true);');
        const firstAwait = send.indexOf('await ');
        expect(check).toBeGreaterThanOrEqual(0);
        expect(lock).toBeGreaterThan(check);
        expect(setBusy).toBeGreaterThan(lock);
        expect(firstAwait).toBeGreaterThan(lock);
        // finally 里放开锁
        expect(send).toContain('sendLockRef.current = false;');
    });

    it('generateReply 被 send 与 retry 共用', () => {
        expect(app).toContain('const generateReply = async (');
        const send = app.slice(app.indexOf('const send = async () => {'), app.indexOf('const retry = async () => {'));
        const retry = app.slice(app.indexOf('const retry = async () => {'), app.indexOf('const canRetry ='));
        expect(send).toContain('await generateReply(');
        expect(retry).toContain('await generateReply(');
    });

    it('retry 复用最后一条 user 楼层，history 去掉该楼层，不重复落库用户输入', () => {
        const retry = app.slice(app.indexOf('const retry = async () => {'), app.indexOf('const canRetry ='));
        expect(retry).toContain("if (!last || last.role !== 'user') return;");
        expect(retry).toContain('messages.slice(0, -1)');
        expect(retry).toContain('generateReply(activeSession, activeChar, history, last.content, last)');
        // retry 里不得再次 saveTavernMessage(userMsg) 之类重复落库用户输入
        expect(retry).not.toContain('DB.saveTavernMessage');
    });

    it('canRetry 仅在末尾是 user 楼层且非 busy 时为真，UI 挂了重试按钮', () => {
        expect(app).toContain("const canRetry = !busy && messages.length > 0 && messages[messages.length - 1]?.role === 'user';");
        expect(app).toContain('{canRetry && (');
        expect(app).toContain('↻ 重试');
    });
});
