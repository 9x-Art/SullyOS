/**
 * 贴纸工坊切片器 —— 从 sleepy (D:/projects/sleepy/sticker-cut.js) 移植。
 *
 * 主流程：固定 3×2 网格切 6 格 → 每格独立四角近白 flood-fill 去背景
 *   → 每格单独 alpha bbox（可配置外扩）→ 输出 PNG。
 *
 * ⚠️ 禁止全局「近白→透明」：那会把 die-cut 白边一起抠掉 ——
 *    只清除与四角/四边连通的近白区域。
 * ⚠️ 空格 / 全透明 / 面积过小 → empty 状态，绝不静默产出空贴纸。
 *
 * 纯函数区（可单测，吃 {data,width,height} 形状的 imageData，不碰 DOM）：
 *   removeOuterBackground / trimStickerCell / splitStickerSheet3x2
 * 浏览器包装区（非纯函数）：
 *   cutSheet3x2(blob, options) → Promise<6 格结果>
 */

export interface RawImageData {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

export interface StickerCutOptions {
    /** 近白阈值（三通道都 >= 该值视为背景），clamp 到 [128,255]，默认 235 */
    threshold?: number;
    /** bbox 外扩像素，clamp 到 [0,64]，默认 4 */
    padding?: number;
    /** 有效贴纸最少不透明像素，clamp 到 [1,1e9]，默认 144 */
    minPixels?: number;
}

export interface BBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface SplitCell {
    sliceIndex: number;
    empty: boolean;
    bbox: BBox | null;
    imageData: RawImageData | null;
    opaque: number;
}

export interface CutResult {
    sliceIndex: number;
    empty: boolean;
    blob: Blob | null;
    width: number;
    height: number;
    bbox: BBox | null;
}

function clamp(v: number, lo: number, hi: number): number {
    return v < lo ? lo : (v > hi ? hi : v);
}

/* 近白判定：三通道都 >= threshold。a===0（已透明）= 背景。
   注：sleepy 源码注释提到 maxSpread，但实际实现未使用，这里保持等价。 */
function nearWhite(r: number, g: number, b: number, a: number, threshold: number): boolean {
    if (a === 0) return true;
    return r >= threshold && g >= threshold && b >= threshold;
}

/**
 * 四角 flood-fill：把与四边近白像素连通的背景全部置 alpha=0。
 * ⚠️ 就地修改 imageData.data（调用方传克隆或明确接受改写）。
 */
export function removeOuterBackground(imageData: RawImageData, options: StickerCutOptions = {}): RawImageData {
    const threshold = clamp(options.threshold == null ? 235 : options.threshold, 128, 255);
    const w = imageData.width;
    const h = imageData.height;
    const d = imageData.data;
    const visited = new Uint8Array(w * h);
    const stack: number[] = [];

    const pushIfBg = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        const idx = y * w + x;
        if (visited[idx]) return;
        const p = idx * 4;
        if (!nearWhite(d[p]!, d[p + 1]!, d[p + 2]!, d[p + 3]!, threshold)) return;
        visited[idx] = 1;
        stack.push(idx);
    };

    // 种子 = 四条边上的近白像素（覆盖贴纸贴到格子边缘时的缺口）
    for (let i = 0; i < w; i++) { pushIfBg(i, 0); pushIfBg(i, h - 1); }
    for (let i = 0; i < h; i++) { pushIfBg(0, i); pushIfBg(w - 1, i); }

    while (stack.length) {
        const idx = stack.pop()!;
        const x = idx % w;
        const y = (idx - x) / w;
        d[idx * 4 + 3] = 0;
        pushIfBg(x - 1, y); pushIfBg(x + 1, y);
        pushIfBg(x, y - 1); pushIfBg(x, y + 1);
    }
    return imageData;
}

/**
 * 每格 alpha bbox：返回 {x,y,w,h,empty}；padding 外扩并 clamp 进格子。
 * 不修改 imageData。
 */
export function trimStickerCell(cellImageData: RawImageData, options: StickerCutOptions = {}):
    { empty: true; opaque: number } | ({ empty: false; opaque: number } & BBox) {
    const padding = clamp(options.padding == null ? 4 : options.padding, 0, 64);
    const minPixels = clamp(options.minPixels == null ? 144 : options.minPixels, 1, 1e9);
    const w = cellImageData.width;
    const h = cellImageData.height;
    const d = cellImageData.data;
    let minX = w, minY = h, maxX = -1, maxY = -1, opaque = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (d[(y * w + x) * 4 + 3]! > 8) {
                opaque++;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < 0 || opaque < minPixels) return { empty: true, opaque };
    minX = clamp(minX - padding, 0, w - 1);
    minY = clamp(minY - padding, 0, h - 1);
    maxX = clamp(maxX + padding, 0, w - 1);
    maxY = clamp(maxY + padding, 0, h - 1);
    return {
        empty: false, opaque,
        x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1,
    };
}

/**
 * 主流程：3×2 网格 → 6 格结果。不修改传入的 imageData。
 * 每格元素：{sliceIndex, empty, bbox(整版坐标), imageData(已去背+裁到bbox), opaque}
 * empty 格的 imageData 为 null。
 */
export function splitStickerSheet3x2(imageData: RawImageData, options: StickerCutOptions = {}): SplitCell[] {
    const W = imageData.width;
    const H = imageData.height;
    const cellW = Math.floor(W / 3);
    const cellH = Math.floor(H / 2);
    if (cellW < 8 || cellH < 8) {
        throw new Error(`整版太小，切不出 3×2（${W}x${H}）`);
    }
    const out: SplitCell[] = [];
    for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 3; col++) {
            const sliceIndex = row * 3 + col;
            const cx = col * cellW;
            const cy = row * cellH;
            // 克隆格子区域（不改原图）
            const cell: RawImageData = { width: cellW, height: cellH, data: new Uint8ClampedArray(cellW * cellH * 4) };
            for (let y = 0; y < cellH; y++) {
                const src = ((cy + y) * W + cx) * 4;
                cell.data.set(imageData.data.subarray(src, src + cellW * 4), y * cellW * 4);
            }
            removeOuterBackground(cell, options);
            const t = trimStickerCell(cell, options);
            if (t.empty) {
                out.push({ sliceIndex, empty: true, bbox: null, imageData: null, opaque: t.opaque });
                continue;
            }
            // 裁到 bbox（逐行拷贝，源行起点随 yy 平移）
            const cw = t.w;
            const ch = t.h;
            const cut: RawImageData = { width: cw, height: ch, data: new Uint8ClampedArray(cw * ch * 4) };
            for (let yy = 0; yy < ch; yy++) {
                const s2 = ((t.y + yy) * cellW + t.x) * 4;
                cut.data.set(cell.data.subarray(s2, s2 + cw * 4), yy * cw * 4);
            }
            out.push({
                sliceIndex, empty: false,
                bbox: { x: cx + t.x, y: cy + t.y, w: cw, h: ch },
                imageData: cut, opaque: t.opaque,
            });
        }
    }
    return out;
}

/* -------------------- 浏览器包装区（非纯函数） -------------------- */

export function blobToImageData(blob: Blob): Promise<ImageData> {
    if (typeof createImageBitmap !== 'function') {
        return Promise.reject(new Error('当前环境不支持 createImageBitmap，无法切片'));
    }
    return createImageBitmap(blob).then(bmp => {
        const cv = document.createElement('canvas');
        cv.width = bmp.width;
        cv.height = bmp.height;
        const cx = cv.getContext('2d');
        if (!cx) throw new Error('无法创建 2D canvas 上下文');
        cx.drawImage(bmp, 0, 0);
        const data = cx.getImageData(0, 0, bmp.width, bmp.height);
        if (bmp.close) bmp.close();
        return data;
    });
}

function imageDataToBlob(imageData: RawImageData): Promise<Blob> {
    const cv = document.createElement('canvas');
    cv.width = imageData.width;
    cv.height = imageData.height;
    // splitStickerSheet3x2 返回裸 {data,width,height}；putImageData 只认真 ImageData 实例
    const real = new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height);
    const ctx = cv.getContext('2d');
    if (!ctx) return Promise.reject(new Error('无法创建 2D canvas 上下文'));
    ctx.putImageData(real, 0, 0);
    return new Promise((resolve, reject) => {
        cv.toBlob(b => {
            if (b) resolve(b);
            else reject(new Error('切片导出 PNG 失败'));
        }, 'image/png');
    });
}

/**
 * 工坊主入口：整版 blob → 6 格 {sliceIndex, blob, width, height, empty, bbox}。
 * 重切 = 换 options.threshold 重新调用（不碰任何已入库数据）。
 */
export async function cutSheet3x2(blob: Blob, options: StickerCutOptions = {}): Promise<CutResult[]> {
    const imgData = await blobToImageData(blob);
    const cells = splitStickerSheet3x2(imgData, options);
    return Promise.all(cells.map(async c => {
        if (c.empty || !c.imageData) {
            return { sliceIndex: c.sliceIndex, empty: true, blob: null, width: 0, height: 0, bbox: null };
        }
        const b = await imageDataToBlob(c.imageData);
        return {
            sliceIndex: c.sliceIndex, empty: false, blob: b,
            width: c.imageData.width, height: c.imageData.height, bbox: c.bbox,
        };
    }));
}
