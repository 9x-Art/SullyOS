/**
 * 豆包 ASR 中继 Worker 地址（2026-12-06）——独立于主代理 Worker。
 *
 * 为什么独立：主代理 `sullymeow.ccwu.cc` 是作者公共实例、没有 /doubao/asr 路由；
 * 豆包中继部署在你自己的 CF 账号（默认 sully-doubao-asr.sleepy-goodluck.workers.dev）。
 * 若把它塞进主代理地址会把联网搜索/备份等其它代理能力一起弄丢，所以单独存一份。
 */
import { getProxyWorkerUrl } from './proxyWorker';

/** 本轮部署到你 CF 账号的默认中继地址（workers.dev 免费域名）。 */
export const DEFAULT_DOUBAO_RELAY = 'https://sully-doubao-asr.sleepy-goodluck.workers.dev';

const LS_KEY = 'sully_doubao_relay_url_v1';

const normalize = (url: string): string => url.trim().replace(/\/+$/, '');

/** 当前生效的豆包中继地址。未设置→默认；设置为主代理地址时回落到默认（避免误填成没路由的公共实例）。 */
export const getDoubaoRelayUrl = (): string => {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return DEFAULT_DOUBAO_RELAY;
    const url = normalize(raw);
    if (!/^https?:\/\//i.test(url)) return DEFAULT_DOUBAO_RELAY;
    if (url === normalize(getProxyWorkerUrl())) return DEFAULT_DOUBAO_RELAY;
    return url;
  } catch {
    return DEFAULT_DOUBAO_RELAY;
  }
};

export const setDoubaoRelayUrl = (url: string): void => {
  try {
    const trimmed = normalize(url);
    if (!trimmed || trimmed === DEFAULT_DOUBAO_RELAY) localStorage.removeItem(LS_KEY);
    else localStorage.setItem(LS_KEY, trimmed);
  } catch { /* localStorage 不可用时静默 */ }
};

export const isCustomDoubaoRelay = (): boolean => getDoubaoRelayUrl() !== DEFAULT_DOUBAO_RELAY;
