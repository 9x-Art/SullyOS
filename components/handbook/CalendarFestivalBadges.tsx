/**
 * 手账月历节日徽标
 *
 * 给 CalendarView 的 renderBadge 提供：某日期格正下方的一行小字节日标记。
 * 视觉：
 *  - 法定放假 → 暖红（statutory）
 *  - 法定补班 → 灰（workday）"班"
 *  - 农历传统节日 → 紫金（traditional）节日短名
 *
 * 数据来源 getFestivalBadges(date)（在线优先 + 离线兜底 + 农历纯算法）。
 * 组件只负责把"某个日期该显示什么"翻译成视觉小字，不持有月份状态。
 */
import React from 'react';
import { getFestivalBadges } from '../../utils/calendarFestivals';
import { CUTE_STACK } from './paper';

// 节日配色（与手账奶油粉基调协调）
const FESTIVAL_COLORS = {
    statutory: '#C2545A',     // 暖红：放假
    workday: '#9A8F86',       // 灰：补班
    traditional: '#8A6FB0',   // 紫金：农历传统节日
};

const CalendarFestivalBadges: React.FC<{ date: string; tick?: number }> = ({ date, tick }) => {
    // tick 用于外部（在线数据拉取完成）后强制重算缓存结果
    const badges = React.useMemo(() => getFestivalBadges(date), [date, tick]);
    if (badges.length === 0) return null;

    const badge = badges[0]; // 一天最多一个（法定优先，传统兜底，已去重）

    const color = FESTIVAL_COLORS[badge.kind];
    const text = badge.kind === 'workday' ? '班' : badge.shortName;

    return (
        <span
            style={{
                ...CUTE_STACK,
                fontSize: 8,
                lineHeight: 1,
                color,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
            }}
            title={badge.name}
        >
            {text}
        </span>
    );
};

export default CalendarFestivalBadges;
