import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

/** P2 机械改动的静态兜底：漏掉入口 = 那个场景退化成「全场景放行」。 */
const ENTRY_SCENES: Record<string, string[]> = {
  // Chat.tsx 的私聊 scene 由 hooks/useChatAI 与 previewTurnRevision 统一注入，App 本身不直接写令牌。
  'apps/Chat.tsx': ['previewTurnRevision'],
  'hooks/useChatAI.ts': ["'chat.private'"],
  'utils/chatTurnGeneration.ts': ["'chat.private'"],
  'utils/collectionVisitRun.ts': ["'chat.private'"],
  'features/collaboration/context.ts': ["'chat.collaboration'"],
  'utils/activeMsgClient.ts': ["'proactive.scheduled'"],
  'utils/offlinePush.ts': ["'proactive.self'"],
  'context/OSContext.tsx': ["'proactive.dateLeave'", "'proactive.scheduled'"],
  'apps/GroupChat.tsx': ["'group.groupChat'"],
  'utils/relationshipChat.ts': ["'group.charPrivate'"],
  'apps/CallApp.tsx': ["'offline.call'"],
  'utils/datePrompts.ts': ["'offline.date'"],
  'apps/RoomApp.tsx': ["'offline.room'"],
  'apps/MemoryPalaceApp.tsx': ["'memory.palace'"],
  'utils/memoryPalace/memoryRepair.ts': ["'memory.palace'"],
  'utils/memoryPalace/roomPlates.ts': ["'memory.palace'"],
  'apps/Character.tsx': ["'memory.summary'", "'memory.impression'"],
  'apps/JournalApp.tsx': ["'apps.journal'", "'memory.summary'"],
  'utils/soloDiary.ts': ["'apps.journal'"],
  'apps/CheckPhone.tsx': ["'apps.checkPhone'"],
  'apps/DreamTheater.tsx': ["'apps.dream'"],
  'apps/GameApp.tsx': ["'apps.trpg'"],
  'apps/PersonaSim.tsx': ["'apps.personaSim'"],
  'apps/ScheduleApp.tsx': ["'apps.timeContract'"],
  'utils/scheduleGenerator.ts': ["'apps.schedule'"],
  'utils/theaterGenerator.ts': ["'apps.scheduleTheater'"],
  'apps/SocialApp.tsx': ["'apps.spark'"],
  'apps/StudyApp.tsx': ["'apps.study'"],
  'utils/handbookGenerator.ts': ["'apps.handbook'"],
  'utils/handbookOrchestrator.ts': ["'apps.handbook'"],
  'utils/like520/prompts.ts': ["'apps.like520'"],
  'utils/xhsFreeRoam.ts': ["'apps.freeRoam'"],
  'utils/vrWorld/runSession.ts': ["'apps.vrFreeRoam'"],
  'components/ValentineEvent.tsx': ["'apps.valentine'"],
  'components/WhiteDayEvent.tsx': ["'apps.whiteDay'"],
  'components/date/story/StoryTheaterSession.tsx': ["'apps.storyTheater'"],
  'apps/WorldbookApp.tsx': ['summarizeWorldbookScenes', 'WorldbookSceneEditor'],
};

describe('世界书场景：各生成入口声明 scene', () => {
  it.each(Object.entries(ENTRY_SCENES))('%s 带有预期场景令牌', (file, tokens) => {
    const source = read(file);
    for (const token of tokens) expect(source, `${file} 缺少 ${token}`).toContain(token);
  });

  it('主聊天 stable 段与 depth 段都吃同一个 worldbookScene', () => {
    const prompts = read('utils/chatPrompts.ts');
    const payload = read('utils/chatRequestPayload.ts');
    expect(prompts).toContain('worldbookScene: scene');
    expect(prompts).toContain('scene?: WorldbookSceneId');
    expect(payload).toContain('filterWorldbooksForScene(char.mountedWorldbooks || [], input.worldbookScene)');
    expect(payload).toMatch(/offlineActive,\s*input\.worldbookScene,/);
  });

  it('群聊共享场景把 scene 传给过滤层', () => {
    expect(read('utils/context.ts')).toContain('filterWorldbooksForScene(sharedBooks, scene)');
    expect(read('apps/GroupChat.tsx')).toContain("liveMsgs, 'group.groupChat'");
    expect(read('apps/GameApp.tsx')).toContain("[], 'apps.trpg'");
  });
});
