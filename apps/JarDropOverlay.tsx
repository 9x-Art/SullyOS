import React, { useEffect, useMemo, useRef } from 'react';
import type { AccentTone } from './collectionHallMock';

export type { AccentTone };

/** 收藏情绪标签 → 糖果/罐体主色。跟 collectionHallMock 的 MOCK_JARS accent 对齐。 */
export const TAG_TO_ACCENT: Record<string, AccentTone> = {
  温柔: 'rose',
  想念: 'blue',
  安心: 'sage',
  心动: 'cranberry',
  委屈: 'teal',
};

/** 取一张收藏卡首个可识别标签对应的主色；无标签/未识别标签用中性色。 */
export function getTagAccent(tags?: string[]): AccentTone {
  if (!tags?.length) return 'neutral';
  const hit = tags.find((tag) => TAG_TO_ACCENT[tag]);
  return hit ? TAG_TO_ACCENT[hit] : 'neutral';
}

/* 罐内已有糖果铺层数量上限：罐子尺寸有限，数量再多也只铺这么多示意糖。 */
const JAR_FILL_CAP = 14;

/* 罐内铺底糖循环使用的 accent 色（与 MOCK_JARS 的情绪主色呼应）。 */
const FILL_ACCENTS: AccentTone[] = ['rose', 'blue', 'sage', 'cranberry', 'teal'];

/* 罐内铺底糖的随机错落偏移 [x, y, 旋转角度]：按 index 循环，营造自然的堆积感而非整齐排布。 */
const FILL_JITTER: Array<[number, number, number]> = [
  [-3, 1, -9], [2, -1, 6], [-2, 0, 11], [3, -2, -5], [-1, 2, 8],
  [2, -3, -7], [-3, -1, 4], [1, 1, -12], [-2, -2, 9], [3, -4, -6],
  [-1, -3, 5], [2, 2, -8], [-3, 2, 10], [1, -1, -4],
];

/* 整个动画（入罐 → 盖盖 → 淡出）的总时长，与 collectionHall.css 的 keyframes 时长对齐。 */
const JAR_DROP_DURATION_MS = 4100;

interface JarDropOverlayProps {
  accent: AccentTone;
  fillCount: number;
  onDone: () => void;
}

/**
 * 情绪糖罐入罐动画：全屏半透明模糊遮罩上出现一只玻璃糖罐，
 * 罐内已铺上 `fillCount` 对应数量（超阈值则示意铺层）的带糖纸小糖果，
 * 一颗 accent 色的新糖从上方落入，盖子移开又盖回，最后整体淡出。
 * 约 4.1s 后调用 onDone 卸载。纯 CSS keyframes 驱动，不阻塞页面渲染。
 */
export function JarDropOverlay(props: JarDropOverlayProps) {
  const { accent, fillCount, onDone } = props;
  const timerRef = useRef<number | null>(null);

  // mount 后由 CSS keyframes 自动播放：入罐 → 淡出，约 4.1s 后卸载
  useEffect(() => {
    const exitTimer = window.setTimeout(() => {
      onDone();
    }, JAR_DROP_DURATION_MS);
    timerRef.current = exitTimer;
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 罐内已有糖果：数量少时尽量对应；数量多/超阈值时按固定阵型铺一层示意
  const fillCandies = useMemo(() => {
    if (fillCount <= 0) return [];
    const n = Math.min(fillCount, JAR_FILL_CAP);
    return Array.from({ length: n }, (_, i) => i);
  }, [fillCount]);

  return (
    <div className="jar-overlay" role="presentation" aria-hidden="true">
      <div className="jar-scene">
        <div className="jar-lid-wrapper">
          <div className="jar-lid-animator">
            <div className="lid-wood" />
          </div>
        </div>
        <div className="jar-neck" />
        <div className="jar-body">
          <div className="jar-fill">
            {fillCandies.map((i) => {
              const jitter = FILL_JITTER[i % FILL_JITTER.length];
              return (
                <span
                  key={i}
                  className={`jar-fill-candy wrapped-candy candy-accent-${FILL_ACCENTS[i % FILL_ACCENTS.length]}`}
                  style={{ transform: `translate(${jitter[0]}px, ${jitter[1]}px) rotate(${jitter[2]}deg)` }}
                >
                  <span className="tail left" />
                  <span className="core" />
                  <span className="tail right" />
                </span>
              );
            })}
          </div>
          <div className="sugar-wrapper">
            <div className={`wrapped-candy candy-accent-${accent}`}>
              <span className="tail left" />
              <span className="core" />
              <span className="tail right" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
