import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

// 上游 b33bbd015：连点两下发送只存一条消息。
// 本地函数名叫 handleSendText、写库无 try/catch，按本地结构断言。
describe('私聊连点发送去重（本地适配 b33bbd015）', () => {
  const chat = read('apps/Chat.tsx');
  const send = chat.slice(
    chat.indexOf('const handleSendText = async'),
    chat.indexOf('// 用户点开「收到的转账」卡'),
  );

  it('加锁 ref 定义在组件顶部', () => {
    expect(chat).toContain('const sendInputLockRef = useRef(false);');
  });

  it('fromInput 判定 + 同步占位检查在第一个 await 之前', () => {
    const fromInput = send.indexOf('const fromInput = !customContent;');
    const check = send.indexOf('if (fromInput && sendInputLockRef.current) return;');
    const firstAwait = send.indexOf('await ');
    expect(fromInput).toBeGreaterThanOrEqual(0);
    expect(check).toBeGreaterThan(fromInput);
    expect(firstAwait).toBeGreaterThan(check);
  });

  it('清空输入框处同步置锁', () => {
    expect(send).toContain("if (fromInput) { sendInputLockRef.current = true; setInput(''); localStorage.removeItem(draftKey); }");
  });

  it('写库在 try 里、放开锁在紧邻的 finally 里（成功或失败都释放）', () => {
    const save = send.indexOf('savedUserMsgId = await DB.saveMessage(msgPayload);');
    const fin = send.indexOf('} finally {');
    expect(save).toBeGreaterThanOrEqual(0);
    expect(fin).toBeGreaterThan(save);
    const finallyBlock = send.slice(fin, send.indexOf('}', send.indexOf('sendInputLockRef.current = false', fin)) + 1);
    expect(finallyBlock).toContain('if (fromInput) sendInputLockRef.current = false;');
  });
});
