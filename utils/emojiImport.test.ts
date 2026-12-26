/** 表情包多格式导入解析（2026-12-08） */
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { parseEmojiLines, parseEmojiJson, parseEmojiFile } from './emojiImport';

describe('parseEmojiLines', () => {
    it('兼容 SullyOS 的 Name--URL', () => {
        expect(parseEmojiLines('猫猫--https://example.com/a.png')).toEqual([
            { name: '猫猫', url: 'https://example.com/a.png' },
        ]);
    });

    it('兼容「名称: URL」且不被 URL 里的冒号劈开', () => {
        const out = parseEmojiLines('小狗: https://example.com:8080/b.gif');
        expect(out).toHaveLength(1);
        expect(out[0].name).toBe('小狗');
        expect(out[0].url).toBe('https://example.com:8080/b.gif');
    });

    it('兼容「URL 名称」和中文冒号', () => {
        expect(parseEmojiLines('https://x.com/c.png 小兔')).toEqual([
            { name: '小兔', url: 'https://x.com/c.png' },
        ]);
        expect(parseEmojiLines('小熊：https://x.com/d.png')[0].name).toBe('小熊');
    });

    it('跳过注释和没有 URL 的行', () => {
        const out = parseEmojiLines('# 分组名\n// 注释\n随便一行文字\n猫猫--https://x.com/e.png');
        expect(out).toHaveLength(1);
        expect(out[0].name).toBe('猫猫');
    });
});

describe('parseEmojiJson', () => {
    it('认 [{name,url}] 数组', () => {
        expect(parseEmojiJson('[{"name":"猫猫","url":"https://x.com/a.png"}]')).toEqual([
            { name: '猫猫', url: 'https://x.com/a.png' },
        ]);
    });

    it('认 {emojis:[...]} 包装', () => {
        expect(parseEmojiJson('{"emojis":[{"name":"小狗","url":"https://x.com/b.gif"}]}')).toHaveLength(1);
    });

    it('认 {"名字": "URL"} 映射，跳过非 URL 值', () => {
        const out = parseEmojiJson('{"猫猫":"https://x.com/c.png","版本":1}');
        expect(out).toEqual([{ name: '猫猫', url: 'https://x.com/c.png' }]);
    });

    it('坏 JSON 返回空数组', () => {
        expect(parseEmojiJson('不是 json')).toEqual([]);
    });
});

describe('parseEmojiFile 分派', () => {
    it('docx 抽文本后按行清单解析', async () => {
        const zip = new JSZip();
        zip.file('word/document.xml',
            '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            + '<w:body><w:p><w:r><w:t>猫猫--https://x.com/a.png</w:t></w:r></w:p>'
            + '<w:p><w:r><w:t>小狗--https://x.com/b.gif</w:t></w:r></w:p></w:body></w:document>');
        const buffer = await zip.generateAsync({ type: 'arraybuffer' });
        const file = { name: '表情.docx', arrayBuffer: async () => buffer } as File;
        const out = await parseEmojiFile(file);
        expect(out).toHaveLength(2);
        expect(out[1].name).toBe('小狗');
    });

    it('图片文件返回空数组（走 importEmojiImages）', async () => {
        const file = { name: 'a.png', type: 'image/png' } as File;
        expect(await parseEmojiFile(file)).toEqual([]);
    });
});
