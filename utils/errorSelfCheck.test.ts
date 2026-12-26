/**
 * #984（a7721f9fb）回归：服务商下载外链文件被拒绝（403）的提示。
 * 只锁外链分支，不依赖上游新版才有的 formatUnknownError/errorDetails 等函数。
 */
import { expect, it } from 'vitest';
import { requestErrorAdvice, type ErrorRoutes } from './errorSelfCheck';

const c = (name: string, baseUrl: string, model = 'm') => ({ name, config: { baseUrl, model } });

it('区分服务商下载文件收到 403 与直接认证或一般网关错误，不在建议中显示外链', () => {
    const cfg = c('main', 'https://example.test/v1').config;
    const routes = {
        apiConfig: cfg,
        characters: [],
        apiPresets: [],
        memoryPalaceConfig: { embedding: cfg, rerank: cfg, lightLLM: { ...cfg, baseUrl: '' } },
    } as unknown as ErrorRoutes;
    const check = (status: number, body: string, purpose = '聊天回复') =>
        requestErrorAdvice(routes, cfg.baseUrl + '/chat/completions', '', status, body, 'm', { purpose });
    const body = JSON.stringify({ error: { message: "get file data from 'https://private.test/secret' failed: failed to download file, status code: 403 (request id: private-id)" } });
    const result = check(500, body);
    expect(result?.title).toContain('聊天回复：主 API');
    expect(result?.title).toContain('下载外链文件被拒绝（403）');
    expect(result?.action).toContain('角色分配');
    // 关键安全断言：不复述外链 URL 与 request id
    expect(JSON.stringify(result)).not.toContain('private');
    // 其他场景不误判
    expect(check(502, body, '识图')?.action).not.toContain('表情');
    expect(check(401, body)?.action).toContain('Key');
    expect(check(500, 'upstream status code: 403')?.title).toContain('请求失败');
    expect(check(500, body.replace('403', '404'))?.title).toContain('请求失败');
});
