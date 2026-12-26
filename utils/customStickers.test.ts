import { describe, it, expect } from 'vitest';
import { parseStickerLines, groupFromFileName } from './customStickers';

describe('DIY 贴纸批量导入解析（三种语法，逐字移植 sleepy parseLines）', () => {
    it('解释：URL（全角冒号）→ URL 在前在后都认', () => {
        const r = parseStickerLines('招手：https://x.test/hi.gif');
        expect(r.items).toEqual([{ name: '招手', url: 'https://x.test/hi.gif' }]);
        expect(r.bad).toEqual([]);
    });

    it('解释:URL（半角冒号）也能解析', () => {
        const r = parseStickerLines('大哭:http://x.test/cry.png');
        expect(r.items).toEqual([{ name: '大哭', url: 'http://x.test/cry.png' }]);
    });

    it('URL 解释（URL 在前）→ 名字取后面的文本', () => {
        const r = parseStickerLines('https://x.test/hi.gif 招手 small');
        expect(r.items).toEqual([{ name: '招手 small', url: 'https://x.test/hi.gif' }]);
    });

    it('⚠️ 网址自带 https: 冒号——绝不能按冒号切（回归 sleepy 踩过的坑）', () => {
        const r = parseStickerLines('小熊打招呼 https://x.test/hi.gif');
        expect(r.items).toHaveLength(1);
        expect(r.items[0]!.url).toBe('https://x.test/hi.gif');
        expect(r.items[0]!.name).toBe('小熊打招呼');
    });

    it('无协议域名：x.test/a.gif 解释', () => {
        const r = parseStickerLines('开心 x.test/a.gif');
        expect(r.items).toEqual([{ name: '开心', url: 'x.test/a.gif' }]);
    });

    it('兜底语法：解释:带斜杠的网址', () => {
        const r = parseStickerLines('害羞：img.test/s/1');
        expect(r.items).toEqual([{ name: '害羞', url: 'img.test/s/1' }]);
    });

    it('注释行 # / // 与空行跳过', () => {
        const r = parseStickerLines('# 这是注释\n// 这也是\n\n招手：https://x.test/hi.gif');
        expect(r.items).toHaveLength(1);
        expect(r.bad).toEqual([]);
    });

    it('无法识别的行进 bad，不影响其他行', () => {
        const r = parseStickerLines('这行没网址\n招手：https://x.test/hi.gif');
        expect(r.items).toHaveLength(1);
        expect(r.bad).toEqual(['这行没网址']);
    });

    it('名字为空时回退 URL 末段', () => {
        const r = parseStickerLines('https://x.test/cute/hello.gif');
        expect(r.items[0]!.name).toBe('hello');
    });

    it('多行混合解析', () => {
        const text = '招手：https://x.test/1.gif\n大笑 https://x.test/2.gif\n晕 http://x.test/3.gif';
        const r = parseStickerLines(text);
        expect(r.items).toHaveLength(3);
        expect(r.items.map(i => i.name)).toEqual(['招手', '大笑', '晕']);
    });
});

describe('文件名猜分组名', () => {
    it('去扩展名', () => {
        expect(groupFromFileName('小熊.txt')).toBe('小熊');
    });
    it('空文件名兜底', () => {
        expect(groupFromFileName('')).toBe('批量导入');
    });
});
