// 宽容 JSON 解析工具
// 模型输出的 JSON 经常有语法问题（尾随逗号、元素间缺逗号、key 未加引号、未闭合、
// 多段文本夹杂、代码块包裹等）。这里做多层兜底，尽力还原成可解析的 JSON。

/**
 * 宽容解析：先剥代码块 → 直接解析 → 提取最外层对象/数组 → 修复常见错误。
 * 返回解析结果；无法解析时返回 undefined。
 * @param wantArray 期望顶层是数组（如商品列表）还是对象（默认）
 */
export function parseLenientJSON(input: string, wantArray = false): any {
  const trimmed = (input || '').replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  if (!trimmed) return undefined;

  // 1. 直接解析
  try {
    return JSON.parse(trimmed);
  } catch { /* fallthrough */ }

  // 2. 提取最外层结构再解析（对象或数组）
  const structural = wantArray
    ? trimmed.match(/\[[\s\S]*\]/)
    : (trimmed.match(/\{[\s\S]*\}/) || trimmed.match(/\[[\s\S]*\]/));
  if (structural) {
    try {
      return JSON.parse(structural[0]);
    } catch { /* fallthrough */ }
  }

  // 3. 尝试"修复"常见错误后解析
  try {
    return JSON.parse(repairJSON(trimmed));
  } catch { /* fallthrough */ }

  return undefined;
}

// 修复常见 JSON 语法问题：补 key 引号、去尾随逗号、元素间补逗号。
function repairJSON(s: string): string {
  let out = s;
  // 去掉尾随逗号（对象/数组里 ,} 或 ,]）
  out = out.replace(/,\s*([}\]])/g, '$1');
  // 未加引号的 key 补引号：{name: "x"} → {"name": "x"}；也兼容 `name: "x"`
  out = out.replace(/([{\[,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)/g, '$1"$2"$3');
  // 对象/数组元素之间缺逗号：} {、} [、] {、] [、} "、" { 等（安全地补逗号）
  out = out.replace(/(})\s*(\{)/g, '$1,$2');
  out = out.replace(/(})\s*(\[)/g, '$1,$2');
  out = out.replace(/(\])\s*(\{)/g, '$1,$2');
  out = out.replace(/(\])\s*(\[)/g, '$1,$2');
  return out;
}
