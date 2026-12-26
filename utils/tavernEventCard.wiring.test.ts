import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('酒馆随机事件卡接入（wiring）', () => {
    const app = read('apps/TavernApp.tsx');
    const types = read('types.ts');

    it('会话 settings 有 eventCardMode 字段与类型', () => {
        expect(types).toContain("export type TavernEventCardMode = 'off' | 'rare' | 'normal' | 'often';");
        expect(types).toContain('eventCardMode?: TavernEventCardMode;');
    });

    it('导入预设或启用正则时内置卡让位', () => {
        expect(app).toContain('const builtinEventCardsAllowed = !activePreset && !regexRules.some(r => r.enabled);');
    });

    it('只给 assistant 楼层抽卡，按楼层 id，受档位控制', () => {
        expect(app).toContain('pickTavernEventCard(m.id, eventCardMode)');
        expect(app).toContain("m.role === 'assistant' && builtinEventCardsAllowed && !isEditing");
    });

    it('随机卡紫色调渲染，纯文本无 HTML 注入', () => {
        expect(app).toContain('border-violet-400/20 bg-violet-500/[0.07]');
        expect(app).toContain('EVENT · {eventCard.label}');
        expect(app).not.toContain('dangerouslySetInnerHTML');
    });

    it('顶栏有彩蛋档位开关，可调 off/rare/normal/often', () => {
        expect(app).toContain("updateSessionSetting('eventCardMode', e.target.value)");
        for (const v of ['off', 'rare', 'normal', 'often']) expect(app).toContain(`<option value="${v}">`);
    });
});
