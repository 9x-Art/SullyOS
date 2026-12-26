/** 世界书 txt / md / docx 导入解析（2026-12-08） */
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { parsePlainTextWorldbook, readDocxAsText } from './worldbook';

describe('parsePlainTextWorldbook', () => {
    it('按 # 标题切条，标题与正文分离', () => {
        const raw = '# 超能力\n这个世界有超能力，但普通人不知道。\n\n# 宿敌\nA 和 B 是宿敌，见面必吵。';
        const books = parsePlainTextWorldbook(raw, '测试书', 1000);
        expect(books).toHaveLength(2);
        expect(books[0].title).toBe('超能力');
        expect(books[0].content).toContain('普通人不知道');
        expect(books[1].title).toBe('宿敌');
        expect(books[1].category).toBe('测试书');
    });

    it('没有标题行时按空行切段', () => {
        const raw = '第一段内容，讲世界的规则。\n\n第二段内容，讲另一件事。';
        const books = parsePlainTextWorldbook(raw, '测试书', 1000);
        expect(books).toHaveLength(2);
        expect(books[0].content).toContain('第一段内容');
        expect(books[1].content).toContain('第二段内容');
        expect(books[0].title).toBe('条目 1');
    });

    it('纯文本导入默认常驻、无关键词（导入即生效）', () => {
        const books = parsePlainTextWorldbook('一段世界设定', '测试书', 1000);
        expect(books[0].constant).toBe(true);
        expect(books[0].key).toEqual([]);
        expect(books[0].disable).toBe(false);
    });

    it('空文件抛错', () => {
        expect(() => parsePlainTextWorldbook('   \n\n  ', '测试书')).toThrow();
    });
});

describe('readDocxAsText', () => {
    it('从 OOXML 抽出段落文字（node 环境走正则兜底）', async () => {
        const zip = new JSZip();
        zip.file('word/document.xml',
            '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            + '<w:body><w:p><w:r><w:t>第一段</w:t></w:r></w:p>'
            + '<w:p><w:r><w:t>第二段 &amp; 更多</w:t></w:r></w:p></w:body></w:document>');
        const buffer = await zip.generateAsync({ type: 'arraybuffer' });
        const text = await readDocxAsText(buffer);
        expect(text).toContain('第一段');
        expect(text).toContain('第二段 & 更多');
    });

    it('缺 word/document.xml 时报错', async () => {
        const zip = new JSZip();
        zip.file('hello.txt', 'not a docx');
        const buffer = await zip.generateAsync({ type: 'arraybuffer' });
        await expect(readDocxAsText(buffer)).rejects.toThrow('word/document.xml');
    });
});
