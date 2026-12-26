// ── 微博分享解析（零后端） ──────────────────────────────────────
// 与 xhs 基础卡同思路：不连 MCP / 不爬网页，直接解析分享文案建 weibo_card。
// 比小红书更富的一点：微博分享文案**自带博文正文**（格式如「正文内容 O网页链接」
// 或「@作者：正文 https://t.cn/xxx」），正文直接就能给角色读。
// 评论区拿不到；配图不进卡片 —— 用户想让他看图就截图发聊天，走多模态读图。

/** 是否微博系链接（weibo.com / weibo.cn / t.cn 短链）。 */
export function isWeiboUrl(url: string): boolean {
    if (!url) return false;
    return /(?:^|\/\/)(?:[\w-]+\.)*(?:weibo\.com|weibo\.cn|t\.cn)\//i.test(url);
}

/** 文案里没有可解析的 http 链接，但带微博分享特有标记（部分复制路径只留标记不留 URL）。 */
export function hasWeiboShareMarker(text: string): boolean {
    return !!text && /O网页链接|L微博的/.test(text);
}

export interface WeiboShare {
    /** 博文正文（URL 与分享标记剥离后） */
    text: string;
    /** 原始链接（可能是 t.cn 短链，原样保留，点卡片可跳） */
    url: string;
    /** 作者（从「@某人：」前缀提取，可能为空） */
    author: string;
    /** ── 以下为 2026-11-22 P0 富解析字段（apizero/网页抓取补全；旧卡与纯文案路径没有，全部可选） ── */
    /** 配图直链列表（图文微博；卡片显示缩略，模型侧只告知张数防瞎编） */
    images?: string[];
    /** 视频直链（微博视频帖；仅提示，不做内嵌播放） */
    videoUrl?: string;
    /** 封面图（视频帖/图文兜底缩略） */
    cover?: string;
    likeCount?: number;
    commentCount?: number;
    shareCount?: number;
    playCount?: number;
    /** 发布时间（解析服务返回的字符串原样保留） */
    publishTime?: string;
    /** 正文来源：share-text=分享文案自带 / apizero=链接解析 / webpage=通用网页抓取 */
    source?: 'share-text' | 'apizero' | 'webpage';
}

/**
 * 解析微博分享文案：剥掉链接和平台标记，留博文正文。
 * 常见文案形态：
 * - 「今天天气真好 O网页链接」
 * - 「@作者名：正文内容 https://weibo.com/xxx」
 * - 「正文 L微博的微博视频」
 * - 纯「O网页链接」（正文在图里/没复制到，text 会是空串）
 */
export function parseWeiboShareText(text: string): WeiboShare {
    const src = String(text || '');
    const urlMatch = src.match(/https?:\/\/[^\s，,。；;、）)】」"]+/i);
    const url = urlMatch ? urlMatch[0] : '';
    const authorMatch = src.match(/^\s*@([^\s:：@]{1,30})[:：]/);
    const author = authorMatch ? authorMatch[1] : '';
    const body = src
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/O网页链接|L微博的|微博视频|网页链接/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return { text: body, url, author };
}
