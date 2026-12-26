import React, { useRef, useMemo, useState } from 'react';
import { useOS } from '../context/OSContext';
import './collectionHall.css';
import {
  MOCK_EMOTION_ITEMS,
  MOCK_JARS,
  buildRoleSummariesFromCharacters,
  type AccentTone,
  type CollectionRoleSummary,
  type CollectionStatsBucket,
  type CollectionWing,
  type EmotionJar,
  type KeepsakeItem,
  type PreviewSection,
} from './collectionHallMock';
import { deleteCollectionCard, getCollectionCards, getAllCollectionCards, updateCollectionCard, resolveCardWing, type CollectionCard } from '../utils/collectionStore';
import { getTagAccent } from './JarDropOverlay';
import CollectionVisitSettings from '../utils/CollectionVisitSettings';

type CollectionFilterId = 'all' | 'untagged' | `tag:${string}`;

const EMOTION_COLLECTION_FILTERS: Array<{ id: CollectionFilterId; label: string; tone: string }> = [
  { id: 'all', label: '全部', tone: '聊天里收藏下来的句子，会按情绪标签慢慢分进不同糖罐。' },
  { id: 'untagged', label: '未分类', tone: '还没贴情绪标签的句子，先暂存在这只糖罐里。' },
];

function getCardKindLabel(kind: CollectionCard['kind']) {
  if (kind === 'dialogue') return '连续对话收藏';
  if (kind === 'html') return 'HTML 收藏';
  return '句子收藏';
}

function buildPreviewItems(section: PreviewSection, cards: CollectionCard[]): KeepsakeItem[] {
  const accent = section === 'meeting' ? 'sage' : 'teal';
  const coverTone = section === 'meeting' ? 'cover-sage' : 'cover-teal';
  const previewDisplayKind = section === 'meeting' ? 'meeting' : 'page';

  return cards
    // 跟统计和情绪糖罐共用同一份归属判据，section 名和 wing 名是对齐的
    .filter((card) => resolveCardWing(card) === section)
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((card) => ({
      id: card.id,
      title: card.title,
      // 见面札记（对话）需完整展示轮次；HTML 收藏需完整渲染；其他内容截断
      excerpt:
        section === 'meeting' || card.kind === 'html'
          ? card.content
          : card.content.length > 140
            ? `${card.content.slice(0, 140)}…`
            : card.content,
      meta: `${getCardKindLabel(card.kind)} · ${new Date(card.createdAt).toLocaleDateString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
      })}`,
      kind: previewDisplayKind,
      rawKind: card.kind,
      accent,
      coverTone,
    }));
}

function getFilterCount(filterId: CollectionFilterId, cards: CollectionCard[]) {
  if (filterId === 'all') return cards.length;
  if (filterId === 'untagged') return cards.filter((card) => !card.tags?.length).length;
  if (filterId.startsWith('tag:')) {
    const tag = filterId.slice(4);
    return cards.filter((card) => card.tags?.includes(tag)).length;
  }
  return 0;
}

function matchesFilter(card: CollectionCard, filterId: CollectionFilterId) {
  if (filterId === 'all') return true;
  if (filterId === 'untagged') return !card.tags?.length;
  if (filterId.startsWith('tag:')) return card.tags?.includes(filterId.slice(4)) || false;
  return false;
}

function normalizeTagInput(value: string): string[] {
  return Array.from(new Set(value.split(/[，,\s]+/).map((tag) => tag.trim()).filter(Boolean)));
}

type CollectionRoute =
  | { name: 'home' }
  | { name: 'role'; roleId: string }
  | { name: 'emotion'; roleId: string }
  | { name: 'visit' }
  | { name: 'preview'; roleId: string; section: PreviewSection };

function ArrowLeftIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M11.75 4.25 6 10l5.75 5.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="9" cy="9" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M12.5 12.5 15.75 15.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function DotIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="1.8" fill="currentColor" />
      <circle cx="4.75" cy="10" r="1.8" fill="currentColor" />
      <circle cx="15.25" cy="10" r="1.8" fill="currentColor" />
    </svg>
  );
}

function JarIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M24 8h16c1.1 0 2 .9 2 2v4c0 1.1-.9 2-2 2h-1v7.4c0 1.2.5 2.3 1.4 3.1l7.2 6.6A14 14 0 0 1 52 43.4V46c0 6.6-5.4 12-12 12H24c-6.6 0-12-5.4-12-12v-2.6a14 14 0 0 1 4.4-10.3l7.2-6.6c.9-.8 1.4-1.9 1.4-3.1V16h-1c-1.1 0-2-.9-2-2v-4c0-1.1.9-2 2-2Z"
        fill="currentColor"
        opacity="0.24"
      />
      <path
        d="M24 16h16M23 28h18"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}


function NoteIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path d="M20 10h20l12 12v28a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4Z" fill="currentColor" opacity="0.16" />
      <path d="M40 10v12h12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M24 30h16M24 38h16M24 46h11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PageIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect x="18" y="10" width="28" height="40" rx="5" fill="currentColor" opacity="0.16" />
      <rect x="22" y="14" width="20" height="32" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M27 24h10M27 30h10M27 36h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

const SECTION_META: Record<PreviewSection, { title: string; kicker: string }> = {
  meeting: { title: '见面札记', kicker: 'Meeting Notes' },
  pages: { title: '私页集', kicker: 'Private Pages' },
};

const ACCENT_CLASS_MAP = {
  rose: 'accent-rose',
  blue: 'accent-blue',
  sage: 'accent-sage',
  cranberry: 'accent-cranberry',
  teal: 'accent-teal',
  neutral: 'accent-neutral',
} as const;

const CollectionHallApp: React.FC = () => {
  const { closeApp, activeCharacterId, characters, updateCharacter, apiConfig, addToast } = useOS();
  const collectionStats = useMemo(() => {
    const allCards = getAllCollectionCards();
    return allCards.reduce<Record<string, CollectionStatsBucket>>((acc, card) => {
      const bucket = acc[card.charId] || { emotion: 0, meeting: 0, pages: 0 };
      const field = resolveCardWing(card);
      bucket[field] += 1;
      acc[card.charId] = bucket;
      return acc;
    }, {});
  }, []);

  const roles = useMemo(
    () => buildRoleSummariesFromCharacters(characters || [], collectionStats),
    [characters, collectionStats],
  );

  const firstRoleId = roles[0]?.id || '';
  const [route, setRoute] = useState<CollectionRoute>({ name: 'home' });
  const [activeRoleId, setActiveRoleId] = useState<string>(activeCharacterId || firstRoleId);
  // 预览页（见面札记 / 私页集）删除后刷新列表
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);

  const safeActiveRoleId = roles.some((role) => role.id === activeRoleId)
    ? activeRoleId
    : (activeCharacterId && roles.some((role) => role.id === activeCharacterId) ? activeCharacterId : firstRoleId);

  const activeRole = roles.find((role) => role.id === safeActiveRoleId) || roles[0] || null;

  const openRole = (roleId: string) => {
    setActiveRoleId(roleId);
    setRoute({ name: 'role', roleId });
  };

  if (!activeRole) {
    return (
      <div className="h-full w-full bg-[#fdfbf7] flex items-center justify-center text-sm text-slate-500">
        暂时还没有可展示的角色
      </div>
    );
  }

  return (
    <div className="collection-hall-app">
      {route.name === 'home' && (
        <CollectionHallHome
          roles={roles}
          activeRoleId={safeActiveRoleId}
          onChangeRole={setActiveRoleId}
          onEnterRole={openRole}
          onClose={closeApp}
          onOpenVisitSettings={() => setRoute({ name: 'visit' })}
        />
      )}

      {route.name === 'visit' && (
        <CollectionVisitSettings
          characters={characters || []}
          updateCharacter={updateCharacter}
          chatApi={apiConfig}
          addToast={addToast}
          onBack={() => setRoute({ name: 'home' })}
        />
      )}

      {route.name === 'role' && (
        <CollectionHallRole
          role={activeRole}
          onBack={() => setRoute({ name: 'home' })}
          onOpenWing={(wing) => {
            if (wing === 'emotion') {
              setRoute({ name: 'emotion', roleId: activeRole.id });
              return;
            }
            setRoute({
              name: 'preview',
              roleId: activeRole.id,
              section: wing,
            });
          }}
        />
      )}

      {route.name === 'emotion' && (
        <EmotionArchivePage
          role={activeRole}
          jars={MOCK_JARS}
          items={MOCK_EMOTION_ITEMS}
          onBack={() => setRoute({ name: 'role', roleId: activeRole.id })}
        />
      )}

      {route.name === 'preview' && (
        <GalleryPreviewPage
          role={activeRole}
          section={route.section}
          items={buildPreviewItems(route.section, getCollectionCards(activeRole.id))}
          onBack={() => setRoute({ name: 'role', roleId: activeRole.id })}
          onDelete={(id) => {
            deleteCollectionCard(id);
            setPreviewRefreshKey((v) => v + 1);
          }}
        />
      )}
    </div>
  );
};

export default CollectionHallApp;

interface CollectionHallHomeProps {
  roles: CollectionRoleSummary[];
  activeRoleId: string;
  onChangeRole: (roleId: string) => void;
  onEnterRole: (roleId: string) => void;
  onClose: () => void;
  onOpenVisitSettings: () => void;
}

function CollectionHallHome(props: CollectionHallHomeProps) {
  const { roles, activeRoleId, onChangeRole, onEnterRole, onClose, onOpenVisitSettings } = props;
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressCardClickUntilRef = useRef(0);
  const activeIndex = Math.max(roles.findIndex((role) => role.id === activeRoleId), 0);

  const changeBySwipe = (direction: 1 | -1) => {
    if (roles.length <= 1) return;
    const nextIndex = Math.min(Math.max(activeIndex + direction, 0), roles.length - 1);
    const nextRole = roles[nextIndex];
    if (nextRole && nextRole.id !== activeRoleId) {
      onChangeRole(nextRole.id);
    }
  };

  const handleCarouselTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleCarouselTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    suppressCardClickUntilRef.current = Date.now() + 320;
    changeBySwipe(dx < 0 ? 1 : -1);
  };

  return (
    <section className="hall-screen hall-home">
      <header className="hall-header hall-header--home">
        <button className="icon-button" type="button" aria-label="关闭" onClick={onClose}>
          <ArrowLeftIcon />
        </button>

        <div className="hall-header-copy">
          <p className="hall-kicker">Collection Hall</p>
          <h1>私藏馆</h1>
          <p className="hall-subtitle hall-subtitle--script">La Raccolta del Cuore</p>
          <p className="hall-subtitle hall-subtitle--cn">你的专属回忆，已为你珍藏</p>
        </div>

        <div className="hall-header-actions">
          <button className="icon-button" type="button" aria-label="搜索">
            <SearchIcon />
          </button>
          <button
            className="icon-button"
            type="button"
            aria-label="让 ta 来逛私藏馆"
            onClick={onOpenVisitSettings}
          >
            <DotIcon />
          </button>
        </div>
      </header>

      <div className="carousel-shell">
        <div
          className="carousel-track"
          role="list"
          aria-label="角色展柜"
          onTouchStart={handleCarouselTouchStart}
          onTouchEnd={handleCarouselTouchEnd}
          onTouchCancel={() => {
            touchStartRef.current = null;
          }}
        >
          {roles.map((role, index) => {
            const distance = index - activeIndex;
            return (
              <RoleCarouselCard
                key={role.id}
                role={role}
                distance={distance}
                active={role.id === activeRoleId}
                onFocus={() => onChangeRole(role.id)}
                onEnter={() => onEnterRole(role.id)}
                suppressClickUntilRef={suppressCardClickUntilRef}
              />
            );
          })}
        </div>

        <div className="carousel-dots" aria-hidden="true">
          {roles.map((role) => (
            <span key={role.id} className={role.id === activeRoleId ? 'is-active' : ''} />
          ))}
        </div>
        <p className="hall-footnote hall-footnote--script">Chaque souvenir est un trésor</p>
      </div>
    </section>
  );
}

interface RoleCarouselCardProps {
  role: CollectionRoleSummary;
  distance: number;
  active: boolean;
  onFocus: () => void;
  onEnter: () => void;
  suppressClickUntilRef: React.MutableRefObject<number>;
}

function RoleCarouselCard(props: RoleCarouselCardProps) {
  const { role, distance, active, onFocus, onEnter, suppressClickUntilRef } = props;
  const offset = distance * 46;
  const scale = active ? 1 : 0.88;
  const opacity = active ? 1 : 0.46;
  const zIndex = 10 - Math.abs(distance);

  return (
    <button
      type="button"
      className={`role-card-shell ${active ? 'is-active' : ''}`}
      style={{
        transform: `translateX(${offset}%) scale(${scale})`,
        opacity,
        zIndex,
      }}
      onClick={() => {
        if (Date.now() < suppressClickUntilRef.current) return;
        if (active) onEnter();
        else onFocus();
      }}
      aria-label={active ? `进入${role.name}的收藏馆` : `切换到${role.name}`}
    >
      <div className="role-card-glass">
        <article className="role-card-paper">
          <p className="role-card-index">{role.indexLabel}</p>
          <h2>{role.name}</h2>
          <p className="role-card-en-name">{role.enName}</p>

          <div className="role-card-portrait">
            <div className="avatar-ring">
              {role.avatar ? (
                <div className="portrait-image-wrap">
                  <img className="portrait-image" src={role.avatar} alt={role.name} />
                </div>
              ) : (
                <div className={`portrait-medallion ${role.portraitTone}`} />
              )}
            </div>
          </div>

          <p className="role-card-copy">{role.description}</p>

          <dl className="role-card-stats">
            <div>
              <dt>情绪糖罐</dt>
              <dd>{role.stats.emotion}</dd>
            </div>
            <div>
              <dt>见面札记</dt>
              <dd>{role.stats.meeting}</dd>
            </div>
            <div>
              <dt>私页阁</dt>
              <dd>{role.stats.pages}</dd>
            </div>
          </dl>
        </article>
      </div>
    </button>
  );
}

interface CollectionHallRoleProps {
  role: CollectionRoleSummary;
  onBack: () => void;
  onOpenWing: (wing: CollectionWing) => void;
}

function CollectionHallRole(props: CollectionHallRoleProps) {
  const { role, onBack, onOpenWing } = props;

  return (
    <section className="hall-screen hall-role">
      <HallBackHeader
        kicker={role.subtitle}
        title={role.name}
        onBack={onBack}
      />

      <section className="role-header">
        <div className="role-avatar-wrap">
          {role.avatar ? (
            <img className="role-avatar-img" src={role.avatar} alt={role.name} />
          ) : (
            <div className={`hero-medallion ${role.portraitTone}`} />
          )}
        </div>
        <h2 className="role-name">{role.name}的收藏馆</h2>
        <p className="role-desc">尺素寸心，岁月拾遗。</p>
      </section>

      <div className="wing-grid">
        <WingEntryCard
          title="情绪糖罐"
          count={role.stats.emotion}
          unit="颗"
          description="把被珍惜的情绪片段，收进不同的玻璃器皿里。"
          accent="rose"
          icon={<JarIcon />}
          onClick={() => onOpenWing('emotion')}
        />
        <WingEntryCard
          title="见面札记"
          count={role.stats.meeting}
          unit="篇"
          description="把见面时留下的对白、记录和小片段慢慢存起来。"
          accent="sage"
          icon={<NoteIcon />}
          onClick={() => onOpenWing('meeting')}
        />
        <WingEntryCard
          title="私页集"
          count={role.stats.pages}
          unit="封"
          description="收着他在小手机里亲手生成的小页面。"
          accent="teal"
          icon={<PageIcon />}
          onClick={() => onOpenWing('pages')}
        />
      </div>
    </section>
  );
}

interface HallBackHeaderProps {
  kicker: string;
  title: string;
  onBack: () => void;
}

function HallBackHeader(props: HallBackHeaderProps) {
  const { kicker, title, onBack } = props;

  return (
    <header className="hall-header hall-header--backable">
      <button className="icon-button" type="button" aria-label="返回" onClick={onBack}>
        <ArrowLeftIcon />
      </button>

      <div className="hall-header-copy">
        <p className="hall-kicker">{kicker}</p>
        <h1>{title}</h1>
      </div>

      <div className="hall-header-actions">
        <button className="icon-button" type="button" aria-label="搜索">
          <SearchIcon />
        </button>
      </div>
    </header>
  );
}

interface WingEntryCardProps {
  title: string;
  count: number;
  unit: string;
  description: string;
  accent: keyof typeof ACCENT_CLASS_MAP;
  icon: React.ReactNode;
  onClick: () => void;
}

function WingEntryCard(props: WingEntryCardProps) {
  const { title, count, unit, description, accent, icon, onClick } = props;

  return (
    <button type="button" className={`wing-card ${ACCENT_CLASS_MAP[accent]}`} onClick={onClick}>
      <span className="wing-card-icon">{icon}</span>
      <span className="wing-card-copy">
        <strong className="wing-card-title">
          {title}
          <span className="wing-card-count">{count} {unit}</span>
        </strong>
        <small>{description}</small>
      </span>
    </button>
  );
}

interface EmotionArchivePageProps {
  role: CollectionRoleSummary;
  jars: EmotionJar[];
  items: KeepsakeItem[];
  onBack: () => void;
}

function EmotionArchivePage(props: EmotionArchivePageProps) {
  const { role, jars, onBack } = props;
  const [activeFilterId, setActiveFilterId] = useState<CollectionFilterId>('all');
  const [ownerTab, setOwnerTab] = useState<'user' | 'char'>('user');
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [listRefreshKey, setListRefreshKey] = useState(0);

  const allRoleCards = useMemo(() => {
    const cards = getCollectionCards(role.id);
    return cards.map((card) => ({ ...card, tags: normalizeTagInput((card.tags || []).join(' ')) }));
  }, [role.id, listRefreshKey]);

  const ownerCounts = useMemo(() => ({
    user: allRoleCards.filter((card) => (card.ownerType || 'user') === 'user').length,
    char: allRoleCards.filter((card) => card.ownerType === 'char').length,
  }), [allRoleCards]);

  const realCards = useMemo(
    () => allRoleCards.filter((card) => (card.ownerType || 'user') === ownerTab),
    [allRoleCards, ownerTab],
  );
  const filters = useMemo(() => {
    const emotionCards = realCards.filter((card) => resolveCardWing(card) === 'emotion');
    const extraTags = Array.from(new Set(emotionCards.flatMap((card) => card.tags || [])));
    return [
      ...EMOTION_COLLECTION_FILTERS.map((filter) => ({ ...filter, count: getFilterCount(filter.id, emotionCards), accent: 'neutral' })),
      ...extraTags.map((tag) => ({ id: `tag:${tag}` as const, label: tag, tone: `情绪标签：${tag}`, count: getFilterCount(`tag:${tag}`, emotionCards), accent: getTagAccent([tag]) })),
    ].filter((filter) => filter.count > 0 || filter.id === 'all' || filter.id === 'untagged');
  }, [realCards]);

  const activeFilter = filters.find((filter) => filter.id === activeFilterId) || filters[0] || EMOTION_COLLECTION_FILTERS[0];
  const visibleCards = realCards.filter((card) => resolveCardWing(card) === 'emotion' && matchesFilter(card, activeFilter.id));

  const openEditor = (card: CollectionCard) => {
    setEditingCardId(card.id);
    setNoteDraft(card.note || '');
    setTagDraft((card.tags || []).join(' '));
  };

  const closeEditor = () => {
    setEditingCardId(null);
    setNoteDraft('');
    setTagDraft('');
  };

  const saveEditor = () => {
    if (!editingCardId) return;
    updateCollectionCard(editingCardId, {
      note: noteDraft.trim(),
      tags: normalizeTagInput(tagDraft),
    });
    closeEditor();
    setListRefreshKey((v) => v + 1);
  };

  const removeCard = (cardId: string) => {
    deleteCollectionCard(cardId);
    if (editingCardId === cardId) closeEditor();
    setListRefreshKey((v) => v + 1);
  };

  return (
    <section className="hall-screen hall-emotion">
      <HallBackHeader kicker="Emotion Archive" title={`${role.name} · 情绪糖罐`} onBack={onBack} />

      <div className="owner-tab-row" role="tablist" aria-label="收藏归属">
        <button
          type="button"
          role="tab"
          aria-selected={ownerTab === 'user'}
          className={`owner-tab ${ownerTab === 'user' ? 'is-active' : ''}`}
          onClick={() => setOwnerTab('user')}
        >
          <span>我收藏的</span>
          <small>{ownerCounts.user}</small>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={ownerTab === 'char'}
          className={`owner-tab ${ownerTab === 'char' ? 'is-active' : ''}`}
          onClick={() => setOwnerTab('char')}
        >
          <span>{role.name}收藏的</span>
          <small>{ownerCounts.char}</small>
        </button>
      </div>

      <section className="emotion-showcase">
        <div className="emotion-showcase-copy">
          <p className="hall-section-kicker">Custom Moods</p>
          <h2>{activeFilter.label}</h2>
          <p className="emotion-showcase-script">Il caleidoscopio del cuore</p>
        </div>

        <div className="emotion-jar-row" role="tablist" aria-label="收藏筛选">
          {filters.map((filter) => (
            <EmotionBottleCard
              key={filter.id}
              jar={{ id: filter.id, label: filter.label, tone: filter.tone, count: filter.count, accent: (filter as any).accent || 'neutral' } as EmotionJar}
              active={filter.id === activeFilter.id}
              onClick={() => setActiveFilterId(filter.id)}
            />
          ))}
        </div>
      </section>

      <div className="emotion-tag-row">
        {filters.map((filter) => (
          <button
            key={filter.id}
            type="button"
            className={`emotion-tag ${filter.id === activeFilter.id ? 'is-active' : ''}`}
            onClick={() => setActiveFilterId(filter.id)}
          >
            <span>{filter.label}</span>
            <small>{filter.count}</small>
          </button>
        ))}
      </div>

      <div className="keepsake-list">
        {visibleCards.length === 0 ? (
          <article className={`keepsake-card ${ACCENT_CLASS_MAP[((activeFilter as any).accent || 'neutral') as keyof typeof ACCENT_CLASS_MAP]}`}>
            <div className="keepsake-copy">
              <p className="keepsake-meta">
                {ownerTab === 'char'
                  ? (activeFilter.id === 'all' ? `${role.name}还没有收藏过` : '这个筛选下没有 TA 的收藏')
                  : (activeFilter.id === 'all' ? '还没有真实收藏' : '这个筛选下暂时没有收藏')}
              </p>
              <h3>
                {ownerTab === 'char'
                  ? (activeFilter.id === 'all' ? 'TA 的收藏架还空着' : '先换个筛选看看')
                  : (activeFilter.id === 'all' ? '这里暂时是空的' : '先换个筛选看看')}
              </h3>
              <p>
                {ownerTab === 'char'
                  ? (activeFilter.id === 'all'
                    ? `等${role.name}自己把想留下的句子收进来，就会出现在这一栏。`
                    : '你可以切回“全部”，看看 TA 收了哪些。')
                  : (activeFilter.id === 'all'
                    ? '从聊天里收藏一句话或一段连续对话后，它会直接出现在这里。'
                    : '你可以切回“全部”，或先给已有收藏加上标签和批注。')}
              </p>
            </div>
          </article>
        ) : (
          visibleCards.map((card) => {
            const isEditing = editingCardId === card.id;
            return (
              <article key={card.id} className={`keepsake-card ${ACCENT_CLASS_MAP[((activeFilter as any).accent || 'neutral') as keyof typeof ACCENT_CLASS_MAP]}`}>
                <div className="keepsake-meta">
                  <span className="keepsake-kind">{getCardKindLabel(card.kind)}</span>
                  <span className="keepsake-date">
                    {new Date(card.createdAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}
                  </span>
                </div>
                <p className="keepsake-text">{card.content.length > 200 ? `${card.content.slice(0, 200)}…` : card.content}</p>
                {card.tags?.length ? (
                  <div className="keepsake-tags">
                    {card.tags.map((tag) => <span key={tag}>{tag}</span>)}
                  </div>
                ) : null}
                {card.note ? <p className="keepsake-note">{card.note}</p> : null}
                <div className="keepsake-actions">
                  <button type="button" className="keepsake-action" onClick={() => openEditor(card)}>批注 / 标签</button>
                  <button type="button" className="keepsake-action danger" onClick={() => removeCard(card.id)}>删除</button>
                </div>
                {isEditing && (
                  <div className="keepsake-editor">
                    <label>
                      <span>批注</span>
                      <textarea value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} rows={3} />
                    </label>
                    <label>
                      <span>标签</span>
                      <input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="用空格或逗号分隔" />
                    </label>
                    <div className="keepsake-actions">
                      <button type="button" className="keepsake-action" onClick={saveEditor}>保存</button>
                      <button type="button" className="keepsake-action" onClick={closeEditor}>取消</button>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

interface EmotionBottleCardProps {
  jar: EmotionJar;
  active: boolean;
  onClick: () => void;
}

function EmotionBottleCard(props: EmotionBottleCardProps) {
  const { jar, active, onClick } = props;

  // 罐内微缩糖果：按 count 铺（超阈值示意铺层），统一带糖纸的 accent 色小糖
  const cap = 14;
  const n = Math.min(Math.max(jar.count, 0), cap);
  const candies = Array.from({ length: n }, (_, i) => i);

  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={`emotion-bottle ${ACCENT_CLASS_MAP[jar.accent]} ${active ? 'is-active' : ''}`}
      onClick={onClick}
    >
      <span className="emotion-jar">
        <span className="emotion-jar-lid" />
        <span className="emotion-jar-neck" />
        <span className="emotion-jar-body">
          <span className="emotion-jar-candies">
            {candies.map((i) => (
              <span
                key={i}
                className={`emotion-jar-candy candy-accent-${jar.accent}`}
                style={{ transform: `rotate(${(i * 22) % 30 - 15}deg)` }}
              >
                <span className="tail left" />
                <span className="core" />
                <span className="tail right" />
              </span>
            ))}
          </span>
        </span>
      </span>
      <span className="emotion-jar-label">
        <strong>{jar.label}</strong>
        <small>{jar.count} 份</small>
      </span>
    </button>
  );
}

interface GalleryPreviewPageProps {
 role: CollectionRoleSummary;
 section: PreviewSection;
 items: KeepsakeItem[];
 onBack: () => void;
 onDelete: (id: string) => void;
}

function GalleryPreviewPage(props: GalleryPreviewPageProps) {
 const { role, section, items, onBack, onDelete } = props;
 const meta = SECTION_META[section];

  return (
    <section className="hall-screen hall-preview">
      <HallBackHeader kicker={meta.kicker} title={`${role.name} · ${meta.title}`} onBack={onBack} />

      <section className="preview-intro">
        <p className="hall-section-kicker">Collection Preview</p>
        <h2>{meta.title}</h2>
        <p className={`preview-intro-script ${section === 'meeting' ? 'is-cn' : 'is-script'}`}>
          {section === 'meeting' ? '言念君子，温其如玉。' : 'La collezione segreta'}
        </p>
      </section>

      <div className="keepsake-list keepsake-list--dense">
        {items.map((item) => (
          <KeepsakeCard key={item.id} item={item} onDelete={() => onDelete(item.id)} />
        ))}
      </div>
    </section>
  );
}

interface KeepsakeCardProps {
  item: KeepsakeItem;
  onDelete: () => void;
}

/** 把「说话人：内容」的多行文本解析成分轮次的 [who, text] 列表 */
function parseDialogueLines(excerpt: string): Array<{ who: string; text: string }> {
  return excerpt
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const idxCn = l.indexOf('：');
      const idxEn = l.indexOf(':');
      const colon = idxEn !== -1 && (idxCn === -1 || idxEn < idxCn) ? idxEn : idxCn;
      if (colon > 0 && colon < l.length - 1) {
        return { who: l.slice(0, colon).trim(), text: l.slice(colon + 1).trim() };
      }
      return { who: '', text: l };
    });
}

function KeepsakeCard(props: KeepsakeCardProps) {
  const { item, onDelete } = props;
  const [open, setOpen] = useState(false);
  const lines = parseDialogueLines(item.excerpt);

  // 按说话人分配标签色，同一说话人同色、不同说话人不同色，方便分清轮次
  const whoTones: Record<string, string> = {};
  const tonePalette = ['sage', 'rose', 'blue'];
  const toneFor = (who: string) => {
    if (!who) return 'sage';
    if (!whoTones[who]) whoTones[who] = tonePalette[Object.keys(whoTones).length % tonePalette.length];
    return whoTones[who];
  };

  return (
    <article className={`keepsake-card keepsake-card--expandable ${ACCENT_CLASS_MAP[item.accent]} ${open ? 'is-open' : ''}`}>
      <button type="button" className="keepsake-card-head" onClick={() => setOpen((v) => !v)}>
        <span className="keepsake-meta">{item.meta}</span>
        <span className="keepsake-title">
          {item.title}
          <span className="keepsake-toggle">{open ? '⌃' : '⌄'}</span>
        </span>
      </button>
      <button type="button" className="keepsake-delete" onClick={onDelete} aria-label="删除此条收藏">✕</button>
      {open && (
        <div className="keepsake-lines">
          {item.rawKind === 'html' ? (
            <div className="keepsake-html" dangerouslySetInnerHTML={{ __html: item.excerpt }} />
          ) : lines.length > 1 ? (
            lines.map((line, i) => (
              <div key={i} className="keepsake-line">
                {line.who && <span className={`keepsake-line-who tone-${toneFor(line.who)}`}>{line.who}</span>}
                <span className="keepsake-line-text">{line.text}</span>
              </div>
            ))
          ) : (
            <p className="keepsake-line-full">{item.excerpt}</p>
          )}
        </div>
      )}
    </article>
  );
}

function getPreviewIntro(section: PreviewSection): string {
  if (section === 'meeting') {
    return '见面时留下的对白、字条与那一刻的轻微心跳，都可以在这里回看。';
  }
  return '这里收着他在小手机里生成的小页面，像私密作品一样被安静保存。';
}
