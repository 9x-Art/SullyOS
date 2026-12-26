/**
 * #935：这些字段收集的是应用配置，不是网站登录凭据。
 * 关掉浏览器/密码管理器的自动填充，同时给忽略 autocomplete 的 WebView 打上第三方忽略标记。
 */
export const disableCredentialAutofill = {
    autoComplete: 'off',
    'data-1p-ignore': true,
    'data-lpignore': 'true',
    'data-bwignore': true,
} as const;
