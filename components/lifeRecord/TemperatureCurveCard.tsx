import { useMemo, useState } from 'react';
import type { LifeRecord } from '../../types';

const ACCENT = '#a34a5e';
const SOFT = '#e7c3ca';
const INK = '#3c3236';
const FADE = 'rgba(60,50,54,.66)';
const FAINT = 'rgba(60,50,54,.44)';
const SERIF = "'Songti SC', 'STSong', Georgia, serif";
const OVU_GOLD = '#cfa75f';
const OVU_WINDOW_BG = '#f4e9d2aa';

const DAYS = 14;

interface TemperatureCurveCardProps {
 temperatureRecords: LifeRecord[];
 periodDaySet: Set<string>;
 predictedDaySet: Set<string>;
 ovulationDaySet: Set<string>;
 ovulationDate?: string;
}

function toDateStr(d: Date): string {
 const y = d.getFullYear();
 const m = String(d.getMonth() + 1).padStart(2, '0');
 const day = String(d.getDate()).padStart(2, '0');
 return `${y}-${m}-${day}`;
}
function addDaysStr(dateStr: string, days: number): string {
 const [y, m, d] = dateStr.split('-').map(Number);
 return toDateStr(new Date(y, m - 1, d + days));
}
function todayStr(): string {
 return toDateStr(new Date());
}

interface DaySlot {
 date: string;
 temp?: number;
 isPeriod: boolean;
 isPredicted: boolean;
 isOvuWindow: boolean;
 isOvuDay: boolean;
}

function buildDaySlots(
 temperatureRecords: LifeRecord[],
 periodDaySet: Set<string>,
 predictedDaySet: Set<string>,
 ovulationDaySet: Set<string>,
 ovulationDate?: string,
): DaySlot[] {
 const tempByDate = new Map<string, number>();
 temperatureRecords.forEach(r => {
 const v = Number(r.payload?.value);
 if (!Number.isNaN(v)) tempByDate.set(r.date, v);
 });
 const end = todayStr();
 const start = addDaysStr(end, -(DAYS - 1));
 const slots: DaySlot[] = [];
 let cur = start;
 for (let i = 0; i < DAYS; i++) {
 const isPeriod = periodDaySet.has(cur);
 slots.push({
 date: cur,
 temp: tempByDate.get(cur),
 isPeriod,
 isPredicted: predictedDaySet.has(cur) && !isPeriod,
 isOvuWindow: ovulationDaySet.has(cur) && !isPeriod,
 isOvuDay: cur === ovulationDate,
 });
 cur = addDaysStr(cur, 1);
 }
 return slots;
}

function TemperatureChart({ slots }: { slots: DaySlot[] }) {
 const withTemp = slots.filter(s => s.temp !== undefined);
 if (withTemp.length === 0) {
 return (
 <div style={{ padding: '22px 0', textAlign: 'center', fontSize: 11, color: FAINT, fontFamily: SERIF }}>
 还没有体温记录，量了就会在这里长出一条线
 </div>
 );
 }
 const w = 300;
 const h = 120;
 const padX = 14;
 const padTop = 14;
 const padBottom = 22;
 const temps = withTemp.map(s => s.temp as number);
 let minT = Math.min(...temps) - 0.15;
 let maxT = Math.max(...temps) + 0.15;
 if (maxT - minT < 0.4) {
 minT -= 0.2;
 maxT += 0.2;
 }
 const stepX = (w - padX * 2) / Math.max(1, slots.length - 1);
 const yOf = (t: number) => h - padBottom - ((t - minT) / (maxT - minT)) * (h - padTop - padBottom);
 const xOf = (i: number) => padX + i * stepX;

 const pointsStr = withTemp
 .map(s => {
 const i = slots.indexOf(s);
 const x = xOf(i);
 const y = yOf(s.temp as number);
 return x + ',' + y;
 })
 .join(' ');

 return (
 <svg viewBox={'0 0 ' + w + ' ' + h} style={{ width: '100%', display: 'block', margin: '4px 0' }}>
 {slots.map((s, i) => {
 let fill: string | null = null;
 if (s.isPeriod) {
 fill = ACCENT + '22';
 } else if (s.isOvuWindow) {
 fill = OVU_WINDOW_BG;
 } else if (s.isPredicted) {
 fill = ACCENT + '12';
 }
 if (!fill) return null;
 return (
 <rect
 key={'b' + i}
 x={xOf(i) - stepX / 2}
 y={0}
 width={stepX}
 height={h}
 fill={fill}
 />
 );
 })}
 {pointsStr && (
 <polyline fill="none" stroke={ACCENT} strokeWidth={2} strokeLinecap="round" points={pointsStr} />
 )}
 {slots.map((s, i) => {
 if (s.temp === undefined) return null;
 const cx = xOf(i);
 const cy = yOf(s.temp);
 if (s.isOvuDay) {
 return (
 <g key={'p' + i}>
 <circle cx={cx} cy={cy} r={7} fill={OVU_WINDOW_BG} />
 <circle cx={cx} cy={cy} r={3.5} fill="#fff" stroke={OVU_GOLD} strokeWidth={1.5} />
 </g>
 );
 }
 return <circle key={'p' + i} cx={cx} cy={cy} r={2.6} fill={ACCENT} />;
 })}
 </svg>
 );
}

export function TemperatureCurveCard(props: TemperatureCurveCardProps) {
 const { temperatureRecords, periodDaySet, predictedDaySet, ovulationDaySet, ovulationDate } = props;
 const [open, setOpen] = useState(false);

 const slots = useMemo(
 () => buildDaySlots(temperatureRecords, periodDaySet, predictedDaySet, ovulationDaySet, ovulationDate),
 [temperatureRecords, periodDaySet, predictedDaySet, ovulationDaySet, ovulationDate],
 );

 const recentWithTemp = useMemo(() => {
 const list = slots.filter(s => s.temp !== undefined);
 list.reverse();
 return list.slice(0, 7);
 }, [slots]);

 const todayValue = todayStr();

 return (
 <div
 style={{
 borderRadius: 18,
 border: '1px solid ' + SOFT,
 background: 'linear-gradient(160deg,#fdf8f6 0%,#faeef0 100%)',
 padding: '13px 14px',
 marginTop: 12,
 }}
 >
 <button
 onClick={() => setOpen(!open)}
 className="w-full flex items-center justify-between"
 style={{ background: 'none', border: 0, padding: 0 }}
 >
 <span style={{ fontSize: 12, fontWeight: 700, fontFamily: SERIF, color: INK }}>体温曲线</span>
 <span style={{ fontSize: 10, color: FADE, fontFamily: SERIF }}>
 {open ? '收起 ▴' : '最近' + DAYS + '天 · 展开 ▾'}
 </span>
 </button>

 {open ? (
 <div style={{ marginTop: 10 }}>
 <TemperatureChart slots={slots} />

 {recentWithTemp.length > 0 ? (
 <div style={{ marginTop: 8, marginBottom: 4 }}>
 {recentWithTemp.map(s => {
 let tag = '';
 if (s.isPeriod) {
 tag = '　经期';
 } else if (s.isOvuDay) {
 tag = '　排卵日';
 } else if (s.isOvuWindow) {
 tag = '　排卵期';
 }
 return (
 <div
 key={s.date}
 className="flex items-center justify-between"
 style={{
 padding: '5px 2px',
 borderBottom: '1px dashed ' + SOFT,
 fontSize: 11,
 fontFamily: SERIF,
 }}
 >
 <span style={{ color: FADE }}>
 {s.date.slice(5).replace('-', '/')}
 {s.date === todayValue ? '　今天' : ''}
 </span>
 <span style={{ color: INK, fontWeight: 700 }}>
 {(s.temp as number).toFixed(1)}°C{tag}
 </span>
 </div>
 );
 })}
 </div>
 ) : null}

 <div
 className="flex flex-wrap justify-center gap-x-3 gap-y-1 mt-2"
 style={{ fontSize: 8, color: FADE, fontFamily: SERIF }}
 >
 <span>
 <span
 className="inline-block w-2 h-2 rounded-full align-[-1px] mr-1"
 style={{ background: ACCENT }}
 />
 生理期
 </span>
 <span>
 <span
 className="inline-block w-2 h-2 rounded-full align-[-1px] mr-1"
 style={{ border: '1.5px dashed ' + ACCENT + '88' }}
 />
 预测
 </span>
 <span>
 <span
 className="inline-block w-2 h-2 rounded-full align-[-1px] mr-1"
 style={{ border: '1.5px solid ' + OVU_GOLD }}
 />
 排卵日
 </span>
 <span>
 <span
 className="inline-block w-2 h-2 rounded-full align-[-1px] mr-1"
 style={{ background: '#f4e9d2' }}
 />
 排卵期
 </span>
 </div>

 <p style={{ fontSize: 8, textAlign: 'center', marginTop: 6, color: FAINT, fontFamily: SERIF }}>
 预测为日历法估算，仅供参考
 </p >
 </div>
 ) : null}
 </div>
 );
}