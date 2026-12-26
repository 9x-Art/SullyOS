/**
 * 叠加导入 · 角色 id 冲突预检与重映射
 *
 * 背景：importFullData 的 put 是「有则更新」语义，同 id 的角色叠加导入时天然是
 * 「新的赢」——会把库里的同名角色整条替换掉。因此在走 merge 导入前先预检冲突，
 * 让用户选「覆盖」或「作为新角色导入」；选后者时用 remapCharId 给包里的角色换新 id，
 * 并连带改所有引用（消息/记忆/日程等外键 + 以 char id 为 key 的映射表），避免孤儿数据。
 *
 * 外键名不统一，四种都要认：charId / characterId / character_id / char_id。
 */

/** 包内角色与库中角色同 id 的冲突项（供弹窗展示）。 */
export interface IdConflict {
    id: string;
    /** 包里角色的名字 */
    incomingName: string;
    /** 库中已有角色的名字 */
    existingName: string;
}

export type IdConflictDecision = 'cancel' | 'overwrite' | 'asNew';

/** 换 id 时要一起认的外键字段名。 */
const CHAR_FK_FIELDS = ['charId', 'characterId', 'character_id', 'char_id'] as const;

/** 生成一个不与 oldId 相同的新角色 id（沿用项目里 `char-时间戳-随机` 的格式）。 */
export function genNewCharId(now = Date.now()): string {
    return `char-${now}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 找出包里与库中角色撞 id 的冲突项。
 * @param incomingCharacters 备份包里的角色数组
 * @param existingCharacters 库里现有角色数组
 */
export function findIdConflicts(
    incomingCharacters: unknown,
    existingCharacters: Array<{ id: string; name?: string }>,
): IdConflict[] {
    if (!Array.isArray(incomingCharacters)) return [];
    const existingById = new Map(existingCharacters.map(c => [c.id, c]));
    const conflicts: IdConflict[] = [];
    for (const c of incomingCharacters) {
        if (!c || typeof c !== 'object') continue;
        const id = (c as any).id;
        if (typeof id !== 'string' || !id) continue;
        const existing = existingById.get(id);
        if (existing) {
            conflicts.push({
                id,
                incomingName: String((c as any).name || '(未命名)'),
                existingName: String(existing.name || '(未命名)'),
            });
        }
    }
    return conflicts;
}

/**
 * 给包里 oldId 的角色换成 newId，并连带改所有引用：
 * a) 角色本体 id
 * b) 顶层所有数组表里四种外键字段的值
 * c) 递归改所有以 oldId 为 key 的映射表（如 socialAppData.charHandles）
 *
 * 只改传入的备份 data 对象（导入尚未写库），不动任何库内数据。
 */
export function remapCharId(data: Record<string, any>, oldId: string, newId: string): void {
    if (!data || typeof data !== 'object' || !oldId || !newId || oldId === newId) return;

    // a) 角色本体
    if (Array.isArray(data.characters)) {
        for (const c of data.characters) {
            if (c && typeof c === 'object' && c.id === oldId) c.id = newId;
        }
    }

    // b) 所有带角色外键的数组表
    for (const val of Object.values(data)) {
        if (!Array.isArray(val)) continue;
        for (const row of val) {
            if (!row || typeof row !== 'object') continue;
            for (const fk of CHAR_FK_FIELDS) {
                if ((row as any)[fk] === oldId) (row as any)[fk] = newId;
            }
        }
    }

    // d) 以 char id 作为 key 的映射表（递归兜住 socialAppData.charHandles 等所有结构）
    remapCharKeyMaps(data, oldId, newId);
}

/** 递归把对象里 key === oldId 的项改成 newId（只沿普通对象下钻，数组由外键扫描处理）。 */
export function remapCharKeyMaps(obj: any, oldId: string, newId: string, depth = 0): void {
    if (!obj || typeof obj !== 'object' || depth > 12) return; // 深度护栏，防循环引用
    for (const [k, v] of Object.entries(obj)) {
        if (k === oldId) {
            obj[newId] = v;
            delete obj[oldId];
            continue;
        }
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            remapCharKeyMaps(v, oldId, newId, depth + 1);
        }
    }
}
