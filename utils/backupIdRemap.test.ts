/**
 * 叠加导入 · 角色 id 冲突预检与重映射 的单元测试
 *
 * 重点钉死 remapCharId 的引用改写完整性：换 id 时角色本体、四种外键名的数组表、
 * 以 char id 为 key 的映射表都必须一起改，漏一处就会出现孤儿数据（验收清单第 4 项）。
 */
import { describe, it, expect } from 'vitest';
import { findIdConflicts, remapCharId, remapCharKeyMaps, genNewCharId } from './backupIdRemap';

describe('findIdConflicts · 冲突预检', () => {
    it('包内角色与库中角色同 id 时报冲突，带双方名字', () => {
        const conflicts = findIdConflicts(
            [{ id: 'char-1', name: '谢聿舟' }, { id: 'char-2', name: '别人' }],
            [{ id: 'char-1', name: '谢聿舟(库里)' }],
        );
        expect(conflicts).toHaveLength(1);
        expect(conflicts[0]).toMatchObject({ id: 'char-1', incomingName: '谢聿舟', existingName: '谢聿舟(库里)' });
    });

    it('无冲突/包里 characters 不是数组 → 空数组', () => {
        expect(findIdConflicts(undefined, [{ id: 'a' }])).toEqual([]);
        expect(findIdConflicts([{ id: 'new' }], [{ id: 'a' }])).toEqual([]);
    });

    it('包里名字缺省时兜底为 (未命名)', () => {
        const conflicts = findIdConflicts([{ id: 'char-1' }], [{ id: 'char-1', name: 'x' }]);
        expect(conflicts[0].incomingName).toBe('(未命名)');
    });
});

describe('remapCharId · 换 id 连带改引用', () => {
    const OLD = 'char-old';
    const NEW = 'char-new';

    it('a) 角色本体 id 被替换', () => {
        const data = { characters: [{ id: OLD, name: 'A' }, { id: 'char-other', name: 'B' }] };
        remapCharId(data, OLD, NEW);
        expect(data.characters[0].id).toBe(NEW);
        expect(data.characters[1].id).toBe('char-other'); // 别的角色不动
    });

    it('b) 四种外键名全部认得', () => {
        const data = {
            characters: [{ id: OLD }],
            messages: [{ id: 'm1', charId: OLD }],
            memories: [{ id: 'mm', characterId: OLD }],
            schedules: [{ id: 's', character_id: OLD }],
            lifeRecords: [{ id: 'l', char_id: OLD }],
        };
        remapCharId(data, OLD, NEW);
        expect(data.messages[0].charId).toBe(NEW);
        expect(data.memories[0].characterId).toBe(NEW);
        expect(data.schedules[0].character_id).toBe(NEW);
        expect(data.lifeRecords[0].char_id).toBe(NEW);
    });

    it('c) 以 char id 为 key 的映射表被递归改写（socialAppData.charHandles 形态）', () => {
        const data: any = {
            socialAppData: {
                charHandles: {
                    [OLD]: { handle: 'xie_yz' },
                    'char-keep': { handle: 'other' },
                },
            },
        };
        remapCharId(data, OLD, NEW);
        expect(data.socialAppData.charHandles[NEW]).toEqual({ handle: 'xie_yz' });
        expect(data.socialAppData.charHandles[OLD]).toBeUndefined();
        expect(data.socialAppData.charHandles['char-keep']).toEqual({ handle: 'other' });
    });

    it('d) 不相关数组与外键值不受影响；非法输入静默返回', () => {
        const data = {
            messages: [{ charId: 'char-other' }],
            tags: ['a', 'b'],
            gallery: [{ id: 'g1' }],
        };
        const before = JSON.stringify(data);
        remapCharId(data, OLD, NEW);
        expect(JSON.stringify(data)).toBe(before);
        expect(() => remapCharId(null as any, OLD, NEW)).not.toThrow();
        expect(() => remapCharId({}, '', '')).not.toThrow();
        expect(() => remapCharId({}, OLD, OLD)).not.toThrow(); // 同 id no-op
    });

    it('e) 深层嵌套映射表也能兜住（key 是 char id 的树结构）', () => {
        const data = { nested: { deep: { [OLD]: { count: 3 } } } };
        remapCharId(data, OLD, NEW);
        expect((data.nested.deep as any)[NEW]).toEqual({ count: 3 });
        expect((data.nested.deep as any)[OLD]).toBeUndefined();
    });
});

describe('remapCharKeyMaps · 递归护栏', () => {
    it('数组不在递归路径上（数组由外键扫描负责），普通对象照常下钻', () => {
        const obj: any = { a: { [ 'x' ]: 1 }, list: [{ y: 2 }] };
        remapCharKeyMaps(obj, 'x', 'z');
        expect(obj.a.z).toBe(1);
        expect(obj.a.x).toBeUndefined();
        expect(obj.list).toEqual([{ y: 2 }]); // 数组内容原样
    });
});

describe('genNewCharId · 新 id 格式', () => {
    it('形如 char-<ts>-<random>，且与旧 id 不同', () => {
        const id = genNewCharId(1780000000000);
        expect(id).toMatch(/^char-\d+-[a-z0-9]+$/);
        expect(id.startsWith('char-1780000000000-')).toBe(true);
    });
});
