export type CollectionWing = 'emotion' | 'meeting' | 'pages';
export type PreviewSection = 'meeting' | 'pages';
export type AccentTone = 'rose' | 'blue' | 'sage' | 'cranberry' | 'teal' | 'neutral';
export type PortraitTone = 'portrait-rose' | 'portrait-blue' | 'portrait-sage';
export type CoverTone = 'cover-rose' | 'cover-blue' | 'cover-sage' | 'cover-cranberry' | 'cover-teal';

export interface CollectionRoleSummary {
  id: string;
  indexLabel: string;
  name: string;
  enName: string;
  subtitle: string;
  description: string;
  portraitTone: PortraitTone;
  /** 角色真实头像（URL / emoji），有则优先展示，空则回落渐变 medallion */
  avatar?: string;
  stats: {
    emotion: number;
    meeting: number;
    pages: number;
  };
}

export interface EmotionJar {
  id: string;
  label: string;
  tone: string;
  count: number;
  accent: AccentTone;
}

export interface KeepsakeItem {
  id: string;
  title: string;
  excerpt: string;
  meta: string;
  kind: 'meeting' | 'page' | 'emotion';
  /** 原始收藏卡片类型（如 html），用于渲染 HTML 收藏而非显示源码 */
  rawKind?: string;
  accent: AccentTone;
  coverTone: CoverTone;
  moodId?: string;
}

interface CharacterLite {
  id: string;
  name: string;
  avatar?: string;
}

export interface CollectionStatsBucket {
  emotion: number;
  meeting: number;
  pages: number;
}
interface CollectionStatsMap {
  [charId: string]: Partial<CollectionStatsBucket> | number;
}

export function buildRoleSummariesFromCharacters(
  characters: CharacterLite[],
  collectionStats: CollectionStatsMap = {},
): CollectionRoleSummary[] {
  const tones: PortraitTone[] = ['portrait-blue', 'portrait-rose', 'portrait-sage'];

  return characters.slice(0, 8).map((char, index) => {
    const rawStats = collectionStats[char.id];
    const stats: CollectionStatsBucket = typeof rawStats === 'number'
      ? { emotion: rawStats, meeting: 0, pages: 0 }
      : {
          emotion: rawStats?.emotion || 0,
          meeting: rawStats?.meeting || 0,
          pages: rawStats?.pages || 0,
        };

    return {
      id: char.id,
      indexLabel: String(index + 1).padStart(2, '0'),
      name: char.name,
      enName: char.name,
      subtitle: 'Private Collection Wing',
      description: '被珍藏的对白与回看，都收在这里。',
      portraitTone: tones[index % tones.length],
      avatar: char.avatar,
      stats,
    };
  });
}

export const MOCK_JARS: EmotionJar[] = [
  { id: 'gentle', label: '温柔', tone: '被轻轻接住的时候，都适合收进这只玻璃瓶里。', count: 28, accent: 'rose' },
  { id: 'miss', label: '想念', tone: '适合反复回看，也会悄悄让人心软。', count: 16, accent: 'blue' },
  { id: 'safe', label: '安心', tone: '那些慢慢松下来、终于肯呼吸的时刻。', count: 19, accent: 'sage' },
  { id: 'heart', label: '心动', tone: '一句话就能让人忍不住想珍藏。', count: 14, accent: 'cranberry' },
  { id: 'grievance', label: '委屈', tone: '被看见、被哄住，也值得认真收起来。', count: 9, accent: 'teal' },
];

export const MOCK_EMOTION_ITEMS: KeepsakeItem[] = [
  {
    id: 'emotion-1',
    title: '你先不用说话，我在这儿。',
    excerpt: '那一刻像有人替我把乱掉的心绪轻轻按住，没有催，也没有追问。',
    meta: '聊天片段 · 08.12',
    kind: 'emotion',
    accent: 'rose',
    coverTone: 'cover-rose',
    moodId: 'gentle',
  },
  {
    id: 'emotion-2',
    title: '我刚刚也在想你。',
    excerpt: '不是热闹的那种回应，只是很轻，却让人忍不住又看了一遍。',
    meta: '聊天片段 · 08.10',
    kind: 'emotion',
    accent: 'blue',
    coverTone: 'cover-blue',
    moodId: 'miss',
  },
  {
    id: 'emotion-3',
    title: '没关系，今天到这里也可以。',
    excerpt: '被允许慢一点的时候，反而更想靠近。',
    meta: '谈心片段 · 08.09',
    kind: 'emotion',
    accent: 'sage',
    coverTone: 'cover-sage',
    moodId: 'safe',
  },
  {
    id: 'emotion-4',
    title: '这句我会记很久。',
    excerpt: '像一枚被轻轻放进口袋里的微光，后来想起时还会发烫。',
    meta: '番外对白 · 08.07',
    kind: 'emotion',
    accent: 'cranberry',
    coverTone: 'cover-cranberry',
    moodId: 'heart',
  },
  {
    id: 'emotion-5',
    title: '我知道你今天其实很委屈。',
    excerpt: '没有被跳过去，也没有被缩小，那种被看见的感觉很轻，但很重。',
    meta: '聊天片段 · 08.05',
    kind: 'emotion',
    accent: 'teal',
    coverTone: 'cover-teal',
    moodId: 'grievance',
  },
];

export const MOCK_PREVIEW_ITEMS: Record<PreviewSection, KeepsakeItem[]> = {
  meeting: [
    {
      id: 'meeting-1',
      title: '回程车上的那句晚安',
      excerpt: '明明只是很短的一句，却像把整天的见面都温柔归档了。',
      meta: '见面札记 · 07.28',
      kind: 'meeting',
      accent: 'sage',
      coverTone: 'cover-sage',
    },
    {
      id: 'meeting-2',
      title: '被你递过来的那张纸',
      excerpt: '后来再看，连折痕都像当时没说完的话。',
      meta: '见面札记 · 07.11',
      kind: 'meeting',
      accent: 'teal',
      coverTone: 'cover-teal',
    },
  ],
  pages: [
    {
      id: 'page-1',
      title: '夜里悄悄生成的小页',
      excerpt: '像他只给你看的私人页面，里面藏着一点笨拙的认真。',
      meta: '私页集 · 08.13',
      kind: 'page',
      accent: 'cranberry',
      coverTone: 'cover-cranberry',
    },
    {
      id: 'page-2',
      title: '很轻的一张问候页',
      excerpt: '布局不复杂，但会让人觉得，他是真的想把它好好做给你看。',
      meta: '私页集 · 08.01',
      kind: 'page',
      accent: 'blue',
      coverTone: 'cover-blue',
    },
  ],
};