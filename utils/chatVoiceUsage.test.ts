import { describe, it, expect, vi } from 'vitest';

// analytics.ts 依赖 vite 构建常量 + localStorage/window；单测里整体 mock 掉，只验计数逻辑
vi.mock('./analytics', () => ({
  isAnalyticsEnabled: () => true,
  trackEvent: vi.fn(),
}));

import { countVoiceInput, resetVoiceInputCounts } from './chatVoiceUsage';

describe('chatVoiceUsage', () => {
  it('counts actions without throwing', () => {
    resetVoiceInputCounts();
    const stubWindow = { addEventListener: vi.fn() };
    const stubDocument = { addEventListener: vi.fn() };
    (globalThis as any).window = stubWindow;
    (globalThis as any).document = stubDocument;
    expect(() => {
      countVoiceInput('录音', '打开');
      countVoiceInput('录音', '尝试');
      countVoiceInput('文字', '打开');
      countVoiceInput('文字', '发出');
    }).not.toThrow();
    expect(stubWindow.addEventListener).toHaveBeenCalledWith('pagehide', expect.any(Function));
  });
});
