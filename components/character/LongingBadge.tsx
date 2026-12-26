import React, { useState, useEffect } from 'react';
import { computeLongingValue } from '../../utils/proactiveChat';

const LongingBadge: React.FC<{ lastRealInteractionAt?: number }> = ({ lastRealInteractionAt }) => {
 const [now, setNow] = useState(Date.now());

 useEffect(() => {
 const t = setInterval(() => setNow(Date.now()), 60000);
 return () => clearInterval(t);
 }, []);

 if (!lastRealInteractionAt) return null;

 const longing = computeLongingValue(lastRealInteractionAt, now);
 const hours = (now - lastRealInteractionAt) / (1000 * 60 * 60);

 // 分档：颜色 + 一句话
 let color = '#c4b5fd', label = '刚聊过';
 if (longing >= 85) { color = '#e07a7a'; label = '很想你'; }
 else if (longing >= 60) { color = '#d894a8'; label = '想你'; }
 else if (longing >= 35) { color = '#b8a0d9'; label = '有点想'; }
 else if (longing >= 15) { color = '#c4b5fd'; label = '还好'; }

 const timeText = hours < 1
 ? Math.round(hours * 60) + '分钟前'
 : hours < 24
 ? hours.toFixed(0) + '小时前'
 : (hours / 24).toFixed(1) + '天前';

 return (
 <span
 className="inline-flex items-center gap-1.5 shrink-0"
 title={`思念值 ${Math.round(longing)}/100 · 上次互动 ${timeText}`}
 >
 {/* 小圆点 */}
 <span
 className="w-1.5 h-1.5 rounded-full shrink-0"
 style={{ background: color }}
 />
 {/* 迷你进度条 */}
 <span
 className="relative h-1 rounded-full overflow-hidden shrink-0"
 style={{ width: '28px', background: 'rgba(140,120,200,0.13)' }}
 >
 <span
 className="absolute inset-y-0 left-0 rounded-full transition-all duration-700"
 style={{ width: Math.max(6, longing) + '%', background: color }}
 />
 </span>
 {/* 文字 */}
 <span className="text-[10px] font-medium shrink-0" style={{ color }}>
 {label}
 </span>
 </span>
 );
};

export default LongingBadge;