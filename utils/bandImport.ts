/**
 * 手环 / 健康 App 截图 → 结构化健康数据。
 *
 * 从上游 canary 的 lifeAiParser.parseBandScreenshotWithAi 精简而来：本地没有独立生活
 * 记录 App 那套 lifeAiParser / vision 端点，这里直接用主 API 的 OpenAI 兼容多模态入口
 * （safeFetchJson + extractContent），解析结果落进本地 LifeRecord 的 payload。
 *
 * 兼容小米运动健康、华为运动健康、Apple 健身圆环、Zepp、Keep、三星健康等常见截图。
 */
import type { APIConfig } from '../types';
import { extractContent, safeFetchJson } from './safeApi';

export interface ParsedBandSummary {
    date: string;
    sourceApp: string;
    steps?: number;
    activeKcal?: number;
    exerciseMinutes?: number;
    activityName?: string;
    sleepDurationMin?: number;
    sleepAt?: string;
    wakeAt?: string;
}

/** 从模型可能带 ```json 围栏的输出里抠出第一个 JSON 对象。 */
function extractLooseJsonObject(raw: string): Record<string, any> | null {
    const cleaned = raw.replace(/```(?:json)?\s*/gi, '').replace(/```\s*$/g, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
        const parsed = JSON.parse(cleaned.slice(start, end + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

export async function parseBandScreenshot(opts: {
    imageUrl: string;
    today: string;
    apiConfig: APIConfig;
}): Promise<ParsedBandSummary> {
    if (!opts.imageUrl) throw new Error('请先选择手环或健康 App 的截图');
    if (!opts.apiConfig?.baseUrl?.trim()) throw new Error('请先在设置里配置主 API（识图需要多模态模型）');

    const prompt = `请识别这张运动手环 / 健康 App 截图中的数据（兼容小米运动健康、华为运动健康、Apple 健身/健康、Zepp、Keep、三星健康等）。
默认日期：${opts.today}（若截图中明确显示了具体年月日则换算为 YYYY-MM-DD，否则使用默认日期）。
只提取画面中真实可见的指标，画面中没有的字段填 null。
请严格只输出一个 JSON 对象：
{
  "date": "YYYY-MM-DD",
  "sourceApp": "识别到的来源名称或运动手环",
  "steps": 步数整数或null,
  "activeKcal": 活动消耗千卡整数或null,
  "exerciseMinutes": 锻炼分钟数整数或null,
  "activityName": "若为单次运动截图则填运动名称（如室内骑行/跑步），日常圆环填null",
  "sleepDurationMin": 睡眠总分钟数整数（如 7小时30分 = 450）或null,
  "sleepAt": "入睡 HH:MM 或null",
  "wakeAt": "醒来 HH:MM 或null"
}`;

    const baseUrl = opts.apiConfig.baseUrl.trim().replace(/\/+$/, '');
    const data = await safeFetchJson(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${opts.apiConfig.apiKey || 'sk-none'}`,
        },
        body: JSON.stringify({
            model: opts.apiConfig.model,
            messages: [{
                role: 'user',
                content: [
                    { type: 'text', text: prompt },
                    { type: 'image_url', image_url: { url: opts.imageUrl } },
                ],
            }],
            temperature: 0.2,
            max_tokens: 1200,
            stream: false,
        }),
    }, 2, 90_000, { appName: '生活记录', purpose: '运动健康截图识别' });

    const raw = extractContent(data).trim();
    const parsed = extractLooseJsonObject(raw);
    if (!parsed) throw new Error('没能从截图里读出结构化数据，请换张更清晰的截图重试');

    const positiveInt = (v: unknown, max: number): number | undefined => {
        const n = Math.round(Number(v));
        return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
    };
    const validTime = (v: unknown): string | undefined => {
        const s = typeof v === 'string' ? v.trim() : '';
        return /^\d{1,2}:\d{2}$/.test(s) ? s.padStart(5, '0') : undefined;
    };
    const validDate = typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date.trim())
        ? parsed.date.trim()
        : opts.today;

    return {
        date: validDate,
        sourceApp: typeof parsed.sourceApp === 'string' && parsed.sourceApp.trim()
            ? parsed.sourceApp.trim().slice(0, 30) : '运动手环',
        steps: positiveInt(parsed.steps, 200000),
        activeKcal: positiveInt(parsed.activeKcal, 20000),
        exerciseMinutes: positiveInt(parsed.exerciseMinutes, 1440),
        activityName: typeof parsed.activityName === 'string' && parsed.activityName.trim()
            ? parsed.activityName.trim().slice(0, 40) : undefined,
        sleepDurationMin: positiveInt(parsed.sleepDurationMin, 1440),
        sleepAt: validTime(parsed.sleepAt),
        wakeAt: validTime(parsed.wakeAt),
    };
}
