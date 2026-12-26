import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('酒馆楼层编辑/删除/reroll（wiring）', () => {
    const app = read('apps/TavernApp.tsx');
    const db = read('utils/db.ts');

    it('DB 有单条删除方法，按主键 delete，走 readwrite 事务', () => {
        const fn = db.slice(db.indexOf('deleteTavernMessage:'));
        expect(fn).toContain(".delete(id)");
        expect(fn).toContain("'readwrite'");
        expect(fn).toContain('tx.oncomplete = () => resolve()');
    });

    it('编辑态 state + startEdit/saveEdit：save 用 put 覆盖、只改 content', () => {
        expect(app).toContain('const [editingId, setEditingId] = useState<string | null>(null);');
        expect(app).toContain('const [editText, setEditText] = useState(\'\');');
        const save = app.slice(app.indexOf('const saveEdit = async () => {'), app.indexOf('/** 删除单条楼层'));
        expect(save).toContain('{ ...target, content: editText }');
        expect(save).toContain('DB.saveTavernMessage(updated)');
        expect(save).toContain('prev.map(m => m.id === updated.id ? updated : m)');
    });

    it('deleteFloor 调单条删除，只过滤这一条（后面的保留）', () => {
        const del = app.slice(app.indexOf('const deleteFloor = async (id: string)'), app.indexOf('const reroll = async () => {'));
        expect(del).toContain('DB.deleteTavernMessage(id)');
        expect(del).toContain('prev.filter(m => m.id !== id)');
        expect(del).not.toContain('slice('); // 不连带删除后面的楼层
    });

    it('reroll 仅末尾 assistant 可用，删旧 assistant + 用最近 user 重跑，复用 generateReply', () => {
        const rr = app.slice(app.indexOf('const reroll = async () => {'), app.indexOf('const canReroll ='));
        expect(rr).toContain("if (!last || last.role !== 'assistant') return;");
        expect(rr).toContain('DB.deleteTavernMessage(last.id)');
        expect(rr).toContain("kept[i].role === 'user'");
        expect(rr).toContain('generateReply(activeSession, activeChar, history, userMsg.content, userMsg)');
        expect(app).toContain("const canReroll = !busy && messages.length > 0 && messages[messages.length - 1]?.role === 'assistant';");
    });

    it('楼层 UI 挂了编辑/删除按钮，末尾 assistant 挂了重生按钮，编辑态渲染 textarea', () => {
        expect(app).toContain('✎ 编辑');
        expect(app).toContain('✕');
        expect(app).toContain('↻ 重生');
        expect(app).toContain('{isEditing ? (');
        expect(app).toContain('onClick={saveEdit}');
    });
});
