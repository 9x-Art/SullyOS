import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { disableCredentialAutofill } from './credentialAutofill';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('配置输入自动填充防护（#935 裁剪版）', () => {
  it('关键属性齐全：autocomplete 关闭 + 三家密码管理器忽略标记', () => {
    expect(disableCredentialAutofill).toEqual({
      autoComplete: 'off',
      'data-1p-ignore': true,
      'data-lpignore': 'true',
      'data-bwignore': true,
    });
  });

  it('聊天主输入框挂上防护', () => {
    const chat = read('components/chat/ChatInputArea.tsx');
    expect(chat).toContain("import { disableCredentialAutofill } from '../../utils/credentialAutofill'");
    expect(chat).toMatch(/<textarea\s+ref=\{textareaRef\}\s+\{\.\.\.disableCredentialAutofill\}/);
  });

  it('设置里的 API 字段挂上防护，且没有漏掉的密码输入框', () => {
    const settings = read('apps/Settings.tsx');
    expect(settings).toContain("import { disableCredentialAutofill } from '../utils/credentialAutofill'");
    for (const name of ['sully-api-preset-name', 'sully-api-url', 'sully-api-key', 'sully-api-model']) {
      expect(settings, `缺少 ${name}`).toContain(`name="${name}"`);
    }
    expect(settings.match(/\{\.\.\.disableCredentialAutofill\}/g)?.length ?? 0).toBeGreaterThanOrEqual(12);
    expect(settings).not.toMatch(/<input type="password" (?!\{\.\.\.disableCredentialAutofill\})/);
    expect(settings).not.toMatch(/<input type="url" (?!\{\.\.\.disableCredentialAutofill\})/);
  });
});
