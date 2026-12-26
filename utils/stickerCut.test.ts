import { describe, it, expect } from 'vitest';
import {
    removeOuterBackground, trimStickerCell, splitStickerSheet3x2,
    type RawImageData,
} from './stickerCut';

// 锁住从 sleepy 移植的 3×2 切片算法：
// ① 四角 flood-fill 只清「与边连通」的近白，保留被主体包围的白（die-cut 白边）
// ② 空格/过小 → empty，绝不静默产空贴纸
// ③ 3×2 切 6 格 + bbox 是整版坐标 + 不修改原图

const THRESHOLD = 235;

function makeImage(w: number, h: number, paint?: (x: number, y: number) => [number, number, number, number]): RawImageData {
    const data = new Uint8ClampedArray(w * h * 4);
    if (paint) {
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const [r, g, b, a] = paint(x, y);
                const p = (y * w + x) * 4;
                data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = a;
            }
        }
    }
    return { width: w, height: h, data };
}

const alphaAt = (img: RawImageData, x: number, y: number) => img.data[(y * img.width + x) * 4 + 3];

describe('removeOuterBackground 四角 flood-fill 去背', () => {
    it('清掉与四边连通的近白背景', () => {
        // 5x5：整块近白
        const img = makeImage(5, 5, () => [255, 255, 255, 255]);
        removeOuterBackground(img, { threshold: THRESHOLD });
        for (let y = 0; y < 5; y++) {
            for (let x = 0; x < 5; x++) expect(alphaAt(img, x, y)).toBe(0);
        }
    });

    it('保留被非白主体包围的内部白块（die-cut 白边不被抠掉）', () => {
        // 7x7：外圈白，中间一圈黑墙，墙心一个白点 → 墙心白点不与边连通，应保留 alpha
        const img = makeImage(7, 7, (x, y) => {
            if (x >= 2 && x <= 4 && y >= 2 && y <= 4) {
                const border = x === 2 || x === 4 || y === 2 || y === 4;
                return border ? [0, 0, 0, 255] : [255, 255, 255, 255];
            }
            return [255, 255, 255, 255];
        });
        removeOuterBackground(img, { threshold: THRESHOLD });
        expect(alphaAt(img, 3, 3)).toBe(255); // 墙心白点保留
        expect(alphaAt(img, 0, 0)).toBe(0);   // 外圈白清掉
        expect(alphaAt(img, 3, 2)).toBe(255); // 黑墙不是背景（alpha 不变）
    });

    it('阈值 clamp 生效：threshold 传 50 按 128 算', () => {
        // 灰度 200：按 128 算算近白（会被清），按 235 算不是近白（保留）
        const img = makeImage(3, 3, () => [200, 200, 200, 255]);
        removeOuterBackground(img, { threshold: 50 });
        expect(alphaAt(img, 1, 1)).toBe(0);
    });
});

describe('trimStickerCell bbox', () => {
    it('算出不透明区域 bbox 并外扩 padding', () => {
        // 10x10，(3,3)~(5,5) 不透明，padding=1 → bbox x2 y2 w5 h5
        const cell = makeImage(10, 10, (x, y) =>
            (x >= 3 && x <= 5 && y >= 3 && y <= 5) ? [100, 100, 100, 255] : [255, 255, 255, 0]);
        const t = trimStickerCell(cell, { padding: 1, minPixels: 1 });
        expect(t.empty).toBe(false);
        if (!t.empty) {
            expect(t).toMatchObject({ x: 2, y: 2, w: 5, h: 5, opaque: 9 });
        }
    });

    it('全透明 → empty', () => {
        const cell = makeImage(10, 10, () => [0, 0, 0, 0]);
        const t = trimStickerCell(cell);
        expect(t.empty).toBe(true);
    });

    it('不透明像素少于 minPixels → empty', () => {
        const cell = makeImage(10, 10, (x, y) =>
            (x === 5 && y === 5) ? [100, 100, 100, 255] : [0, 0, 0, 0]);
        const t = trimStickerCell(cell, { minPixels: 144 });
        expect(t.empty).toBe(true);
    });
});

describe('splitStickerSheet3x2', () => {
    it('切出 6 格，bbox 用整版坐标，且不修改原图', () => {
        const W = 60, H = 40; // cell 20x20
        const paint = (x: number, y: number): [number, number, number, number] => {
            // 只在第 0 格中心放一块不透明主体，其余全白背景
            if (x >= 5 && x <= 12 && y >= 5 && y <= 12) return [80, 60, 40, 255];
            return [255, 255, 255, 255];
        };
        const img = makeImage(W, H, paint);
        const snapshot = new Uint8ClampedArray(img.data);

        const cells = splitStickerSheet3x2(img, { threshold: THRESHOLD, padding: 0, minPixels: 1 });
        expect(cells).toHaveLength(6);
        expect(cells.map(c => c.sliceIndex)).toEqual([0, 1, 2, 3, 4, 5]);
        // 第 0 格有主体，其余 5 格全白 → empty
        expect(cells[0]!.empty).toBe(false);
        expect(cells.slice(1).every(c => c.empty)).toBe(true);
        // bbox 是整版坐标（第0格中心，不超 20x20）
        expect(cells[0]!.bbox!.x).toBeGreaterThanOrEqual(0);
        expect(cells[0]!.bbox!.x).toBeLessThan(20);
        expect(cells[0]!.bbox!.y).toBeLessThan(20);
        // 原图没被改（flood-fill 只改了克隆的格子）
        expect(Array.from(img.data)).toEqual(Array.from(snapshot));
    });

    it('整版太小抛错', () => {
        expect(() => splitStickerSheet3x2(makeImage(20, 12))).toThrow(/切不出 3×2/);
    });
});
