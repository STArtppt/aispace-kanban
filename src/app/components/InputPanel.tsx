import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpDown, BookOpen, ChevronDown, ChevronRight, Copy, Database, FileOutput, FolderInput, FolderOpen, Image, Inbox, Key, ListFilter, Loader2, PencilLine, Plus, RefreshCw, Star, StarOff, X } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { AssetGalleryStack } from '@/components/AssetGalleryStack';
import { ImageLightbox } from '@/components/ImageLightbox';
import {
  EmptyState,
  HeaderIconButton,
  HeaderTooltip,
  ListPager,
  Row,
  RowActions,
  writeClipboard,
  type RowAction,
  type RowDragProps,
} from '@/components/Primitives';
import { PanelToolbar } from '@/components/PanelToolbar';
import { ROOT_ACTION_BUTTON, RootActionButton, TreeRootNode } from '@/components/TreeRootNode';
import { ApiKeyDialog, DatabaseSourceDialog, type EnvConfigKind } from '@/components/EnvConfigDialog';
import { DirActions, FileTree, ViewModeToggle, readViewMode, type TreeDnd, type ViewMode } from '@/components/FileTree';
import { RAW_ROOT_KEY, RawOrganizeDialog, type OrganizeMode, type OrganizeTarget } from '@/components/RawOrganizeDialog';
import { KindIcon, LIST_PAGE_SIZE, useListPage } from '@/components/ConvertedList';
import { lastIngestAt, ledgerItem } from '@/hooks/useBoardSession';
import { useFileManagerName, usePathSeparator } from '@/hooks/useFileManager';
import { useSourceIngestJob, type IngestControl, type SourceIngestControl } from '@/hooks/useIngestJob';
import { useOpenNodes } from '@/hooks/useOpenNodes';
import { usePins } from '@/hooks/usePins';
import {
  api,
  type AssetGroup,
  type ConvertedItem,
  type DatabaseSource,
  type DatabaseSourceItem,
  type FileItem,
  type IngestJob,
  type RawDir,
  type RawOrganizeResult,
  type Scan,
} from '@/lib/api';
import { absolutePath, formatBytes, formatRelative, markdownLink } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * 原始资料区说明的纯文本，给 tooltip 用；可见行是同一套句子，路径还带 code 标记。
 * withState = 服务端给了 raw 的状态（全量列出）；旧服务进程只列待转。
 */
function rawIntroText(pending: number, canIngest: boolean, withState: boolean): string {
  let text = withState
    ? 'input/raw/ 下的全部原件，行尾标签是处理状态：「待转」的 AI 还读不到。'
    : pending
      ? '这些文件还没有对应的转换产物，AI 读不到它们的内容。'
      : '原始资料放进 input/raw/ 后会出现在这里。';
  text += canIngest
    ? '某一行「更多」里点「转成AI易读」只转那一份，目录行可以「转这一整个目录」（大 PDF 可能要几分钟）。'
    : '在工作空间里跑 python3 scripts/ingest.py <文件或目录>。';
  return text;
}

/** 展示相对 raw/ 的路径，同名文件在不同子目录时能区分 */
function pendingLabel(item: FileItem): string {
  const prefix = 'input/raw/';
  if (item.path.startsWith(prefix)) {
    const rel = item.path.slice(prefix.length);
    return rel || item.name;
  }
  return item.name;
}

/** 旧服务进程（没有 canOrganizeRaw / organizeKey）时的置灰说明 */
const ORGANIZE_OLD_SERVER = '看板服务是旧版本，重启看板服务后可用';

/**
 * 「重命名」「移动到…」为什么不能用；能用时返回空串（能力 `raw-source-organize`）。
 * 不能用时置灰并写原因，不隐藏：新旧进程混跑时，人才分得清是版本问题还是没有这个功能。
 */
function organizeBlockReason(scan: Scan): string {
  if (scan.available === false) return '工作空间目录找不到了，重新关联之后才能整理';
  const { input } = scan;
  if (input.canOrganizeRaw === undefined) return ORGANIZE_OLD_SERVER;
  if (input.canOrganizeRaw) return '';
  if (input.organizeRawBlock === 'legacy-converted') {
    return '转换产物还在 input/converted/，先迁移到 output/converted/ 再整理';
  }
  return '这个工作空间没有 scripts/move_raw.py，更新模板后可用';
}

/** 原始资料区搜索：文件名 / 相对 raw/ 的路径 */
function matchPending(item: FileItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [item.name, item.path, pendingLabel(item)].join('\n').toLowerCase();
  return q.split(/\s+/).every((part) => hay.includes(part));
}

/**
 * 原始资料的状态筛选。默认「全部」。
 * 本地存过的旧值 `ignored` 不在这张表里，`isRawFilter` 认不出，读出来退回「全部」。
 */
const RAW_FILTERS = {
  all: '全部',
  pending: '待转',
  converted: '已转',
  stale: '改动',
} as const;

type RawFilter = keyof typeof RAW_FILTERS;

const RAW_FILTER_KEY = 'aispace-kanban:raw-filter';

function isRawFilter(value: string): value is RawFilter {
  return value in RAW_FILTERS;
}

function readRawFilter(): RawFilter {
  try {
    const raw = localStorage.getItem(RAW_FILTER_KEY) || '';
    return isRawFilter(raw) ? raw : 'all';
  } catch {
    return 'all';
  }
}

/**
 * 旧服务进程仍可能下发 `state: 'ignored'`。类型已收窄，这里读成 string 再比对，按待转处理。
 * 没有 state 时返回 undefined，列表退回只列待转、不显示标签。
 */
function rawStateOf(item: FileItem): 'converted' | 'pending' | undefined {
  const state = item.state as string | undefined;
  if (!state) return undefined;
  return state === 'converted' ? 'converted' : 'pending';
}

function matchRawFilter(item: FileItem, filter: RawFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'stale') return Boolean(item.stale);
  return rawStateOf(item) === filter;
}

/** 行内状态：小号纯文字，无胶囊描边；只有「改动」走 orange */
function RawStateTag({ item }: { item: FileItem }) {
  const state = rawStateOf(item);
  if (!state) return null;
  if (item.stale) {
    return (
      <span
        className="w-[26px] shrink-0 text-right text-xs text-destructive"
        title="原件在转换后改过，产物可能已经不对"
      >
        改动
      </span>
    );
  }
  return (
    <span className="w-[26px] shrink-0 text-right text-xs text-muted-foreground">
      {state === 'converted' ? '已转' : '待转'}
    </span>
  );
}

type RawDirState = 'pending' | 'converted' | 'partial';

const RAW_DIR_STATE_LABEL: Record<RawDirState, string> = {
  pending: '待转',
  converted: '已转',
  partial: '部分',
};

/**
 * 每个目录（相对 input/raw/）下全部原件的汇总状态，不随筛选变。
 * 改动按已转计；旧服务下发的 ignored 经 rawStateOf 按待转计。
 */
function rawDirStates(all: FileItem[]): Map<string, RawDirState> {
  const tally = new Map<string, { pending: number; converted: number }>();
  for (const item of all) {
    const state = rawStateOf(item);
    if (!state) continue;
    const bucket = state === 'converted' || item.stale ? 'converted' : 'pending';
    const parts = pendingLabel(item).split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const key = parts.slice(0, i).join('/');
      const t = tally.get(key) || { pending: 0, converted: 0 };
      t[bucket] += 1;
      tally.set(key, t);
    }
  }
  const states = new Map<string, RawDirState>();
  for (const [key, t] of tally) {
    states.set(key, !t.pending ? 'converted' : !t.converted ? 'pending' : 'partial');
  }
  return states;
}

function RawDirStateTag({ state }: { state?: RawDirState }) {
  if (!state) return null;
  return (
    <span
      className="shrink-0 text-xs text-muted-foreground"
      title={state === 'partial' ? '目录里有的已转、有的还没转' : undefined}
    >
      {RAW_DIR_STATE_LABEL[state]}
    </span>
  );
}

function PendingRow({
  item,
  indent,
  projectId,
  fileManager,
  pinned,
  absPath,
  onTogglePin,
  openPath,
  onOpen,
  product,
  canIngest,
  ingestRunning,
  ingestingPath,
  onIngest,
  organizeBlocked,
  onOrganize,
  dragProps,
}: {
  item: FileItem;
  /** 树形视图里的层级；列表视图不传 */
  indent?: number;
  projectId: string;
  fileManager: string;
  pinned: boolean;
  /** 拼好的取绝对路径函数，「复制绝对路径」用 */
  absPath: (relPath: string) => string;
  onTogglePin: (path: string) => void;
  openPath: string;
  onOpen: (item: FileItem) => void;
  /** 已转的原件对应的那份产物（按产物的 source 反查；目录型 / 图片覆盖的找不到就不给「打开产物」） */
  product?: ConvertedItem;
  canIngest: boolean;
  ingestRunning: boolean;
  ingestingPath: string;
  onIngest: (filePath: string) => void;
  /** 「重命名」「移动到…」不能用的理由；空串 = 可以 */
  organizeBlocked: string;
  onOrganize: (target: OrganizeTarget, mode: OrganizeMode) => void;
  /** 树形视图里能拖时由 FileTree 给 */
  dragProps?: RowDragProps;
}) {
  const thisRowRunning = ingestRunning && ingestingPath === item.path;
  // 根节点已经表明目录，列表与树里都只留文件名；完整路径进 title
  const label = item.name;
  // 旧服务进程没有 state：列表里只有待转的，动作照改动前给。运行时 ignored 按待转。
  const state = rawStateOf(item) ?? 'pending';
  const reveal: RowAction = {
    label: `在${fileManager}中显示`,
    icon: FolderOpen,
    onSelect: () => {
      void api.reveal(projectId, item.path);
    },
  };
  const copies: RowAction[] = [
    {
      label: '复制路径',
      icon: Copy,
      onSelect: () => {
        void writeClipboard(markdownLink(pendingLabel(item), item.path));
      },
    },
    {
      label: '复制绝对路径',
      icon: Copy,
      onSelect: () => {
        void writeClipboard(absPath(item.path));
      },
    },
  ];
  const pin: RowAction = {
    label: pinned ? '取消收藏' : '收藏置顶',
    icon: pinned ? StarOff : Star,
    onSelect: () => onTogglePin(item.path),
  };
  // 整理是加在各状态上的另一类操作，不替换按状态给的那几项
  const blocked = organizeBlocked || (item.organizeKey ? '' : ORGANIZE_OLD_SERVER);
  const target: OrganizeTarget = { path: item.path, key: item.organizeKey || '', isDir: false };
  const organize: RowAction[] = [
    {
      label: '重命名',
      icon: PencilLine,
      disabled: Boolean(blocked),
      hint: blocked || undefined,
      onSelect: () => onOrganize(target, 'rename'),
    },
    {
      label: '移动到…',
      icon: FolderInput,
      disabled: Boolean(blocked),
      hint: blocked || undefined,
      onSelect: () => onOrganize(target, 'move'),
    },
  ];
  const actions: RowAction[] =
    state === 'converted'
      ? [
            pin,
            ...(product
              ? [{ label: '打开产物', icon: FileOutput, onSelect: () => onOpen(product) }]
              : []),
            // 没改过的重跑一遍 ingest.py 也是「未变化」跳过，所以只在原件已改时给
            ...(canIngest && item.stale
              ? [
                  {
                    label: '重新转换',
                    icon: RefreshCw,
                    disabled: ingestRunning,
                    onSelect: () => onIngest(item.path),
                  },
                ]
              : []),
            ...organize,
            ...copies,
            reveal,
          ]
        : [
            pin,
            ...(canIngest
              ? [
                  {
                    label: '转成AI易读',
                    icon: FileOutput,
                    disabled: ingestRunning,
                    onSelect: () => onIngest(item.path),
                  },
                ]
              : []),
            ...organize,
            ...copies,
            reveal,
          ];
  return (
    <Row
      indent={indent}
      title={item.path}
      onClick={() => onOpen(item)}
      active={openPath === item.path}
      dragProps={dragProps}
      className="py-1.5"
    >
      <KindIcon item={item} />
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="min-w-0 truncate text-sm">{label}</span>
        {pinned ? (
          <Star className="size-3.5 shrink-0 fill-current text-muted-foreground" />
        ) : null}
      </span>
      <span className="w-[50px] shrink-0 text-right text-xs tabular-nums text-muted-foreground">
        {formatBytes(item.size)}
      </span>
      <RawStateTag item={item} />
      <RowActions busy={thisRowRunning} actions={actions} />
    </Row>
  );
}

/**
 * 「原始资料」顶部固定的「资料台账」行：不参与搜索、筛选，不随分页移动。
 * 点开是台账预览（精简概览 + INDEX.md 正文）。
 */
function LedgerRow({ scan, openPath, onOpen }: { scan: Scan; openPath: string; onOpen: (item: FileItem) => void }) {
  const item = ledgerItem(scan);
  const last = lastIngestAt(scan);
  const hint = scan.input.indexPath
    ? `INDEX.md${last ? ` · 资料最后入库 ${formatRelative(last)}` : ''}`
    : '项目概览';
  return (
    <Row
      title={`${item.path}（资料台账固定在顶部，不参与搜索和筛选）`}
      onClick={() => onOpen(item)}
      active={openPath === item.path}
    >
      <BookOpen className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm">资料台账</span>
        <span className="truncate text-xs text-muted-foreground">{hint}</span>
      </span>
    </Row>
  );
}

function PendingList({
  items,
  allItems,
  converted,
  viewMode,
  query,
  sortKey,
  projectId,
  absPath,
  openPath,
  onOpen,
  canIngest,
  ingestRunning,
  ingestingPath,
  onIngest,
  rawDirs,
  organizeBlocked,
  canDrag,
  onOrganize,
}: {
  items: FileItem[];
  /** 不受状态筛选的全部原件，目录标签按它汇总 */
  allItems: FileItem[];
  /** 转换产物，给已转的原件反查「打开产物」 */
  converted: ConvertedItem[];
  viewMode: ViewMode;
  query: string;
  sortKey: SortKey;
  projectId: string;
  /** 拼好的取绝对路径函数，「复制绝对路径」用 */
  absPath: (relPath: string) => string;
  openPath: string;
  onOpen: (item: FileItem) => void;
  canIngest: boolean;
  ingestRunning: boolean;
  ingestingPath: string;
  onIngest: (filePath: string) => void;
  /** 服务端下发的目录及其整理键；目录行的整理动作与拖放靠它换键 */
  rawDirs: RawDir[];
  organizeBlocked: string;
  /** 树形、筛选为「全部」、搜索为空、能整理时才开拖放 */
  canDrag: boolean;
  /** destKey 只在拖放时给：目标已经选好，弹窗直接预览 */
  onOrganize: (target: OrganizeTarget, mode: OrganizeMode, destKey?: string) => void;
}) {
  const { pins, togglePin } = usePins(projectId);
  const dirKeyOf = useMemo(() => new Map(rawDirs.map((d) => [d.path, d.organizeKey])), [rawDirs]);
  const dirStates = useMemo(() => rawDirStates(allItems), [allItems]);
  const dnd: TreeDnd<FileItem> | undefined = canDrag
    ? {
        canDragFile: (item) => Boolean(item.organizeKey),
        canDragDir: (dirKey) => dirKeyOf.has(`input/raw/${dirKey}`),
        onDrop: (from, toDirKey) => {
          const target: OrganizeTarget = 'item' in from
            ? { path: from.item.path, key: from.item.organizeKey || '', isDir: false }
            : { path: `input/raw/${from.dirKey}`, key: dirKeyOf.get(`input/raw/${from.dirKey}`) || '', isDir: true };
          const destKey = toDirKey ? dirKeyOf.get(`input/raw/${toDirKey}`) : RAW_ROOT_KEY;
          // 放下只打开预览，不写盘
          if (target.key && destKey) onOrganize(target, 'move', destKey);
        },
        rootLabel: '放到 input/raw 根上',
      }
    : undefined;
  const productBySource = useMemo(() => {
    const map = new Map<string, ConvertedItem>();
    for (const item of converted) if (item.source && !map.has(item.source)) map.set(item.source, item);
    return map;
  }, [converted]);
  const ordered = useMemo(() => {
    const list = items.filter((item) => matchPending(item, query));
    return list.sort((a, b) => {
      const pin = Number(pins.has(b.path)) - Number(pins.has(a.path));
      if (pin) return pin;
      if (sortKey === 'name') {
        return pendingLabel(a).localeCompare(pendingLabel(b), 'zh', { numeric: true });
      }
      const cmp = (a.mtime || '').localeCompare(b.mtime || '');
      return sortKey === 'mtimeAsc' ? cmp : -cmp;
    });
  }, [items, query, sortKey, pins]);
  const searching = query.trim().length > 0;
  const { page, setPage } = useListPage(
    ordered.length,
    LIST_PAGE_SIZE,
    `${query}\0${sortKey}\0${ordered.length}\0${[...pins].join('\0')}`,
  );
  const pageItems = ordered.slice(page * LIST_PAGE_SIZE, (page + 1) * LIST_PAGE_SIZE);
  const fileManager = useFileManagerName();

  const rowProps = {
    projectId,
    fileManager,
    absPath,
    onTogglePin: togglePin,
    openPath,
    onOpen,
    canIngest,
    ingestRunning,
    ingestingPath,
    onIngest,
    organizeBlocked,
    onOrganize: (target: OrganizeTarget, mode: OrganizeMode) => onOrganize(target, mode),
  };

  if (!ordered.length) {
    return searching ? (
      <EmptyState title="没有匹配的原始资料" hint="试试更短的关键词，或清空搜索" />
    ) : null;
  }

  // 树形视图不分页：目录折起来就够收敛了，再切页反而找不到东西
  if (viewMode === 'tree') {
    return (
      <div className="flex flex-col gap-2">
        <FileTree
          items={ordered}
          treePathOf={pendingLabel}
          keyOf={(item) => item.path}
          expandAll={searching}
          dnd={dnd}
          renderDirBadge={(dirKey) => <RawDirStateTag state={dirStates.get(dirKey)} />}
          renderFile={(item, indent, dragProps) => (
            <PendingRow
              item={item}
              indent={indent}
              dragProps={dragProps}
              pinned={pins.has(item.path)}
              product={productBySource.get(item.path)}
              {...rowProps}
            />
          )}
          renderDirActions={(dirKey) => {
            const dirPath = `input/raw/${dirKey}`;
            const extra: RowAction[] = [
              ...(canIngest
                ? [
                    {
                      label: '转这一整个目录',
                      icon: FileOutput,
                      disabled: ingestRunning,
                      onSelect: () => onIngest(dirPath),
                    },
                  ]
                : []),
            ];
            const organizeKey = dirKeyOf.get(dirPath) || '';
            const blocked = organizeBlocked || (organizeKey ? '' : ORGANIZE_OLD_SERVER);
            const target: OrganizeTarget = { path: dirPath, key: organizeKey, isDir: true };
            extra.push(
              {
                label: '重命名',
                icon: PencilLine,
                disabled: Boolean(blocked),
                hint: blocked || undefined,
                onSelect: () => onOrganize(target, 'rename'),
              },
              {
                label: '移动到…',
                icon: FolderInput,
                disabled: Boolean(blocked),
                hint: blocked || undefined,
                onSelect: () => onOrganize(target, 'move'),
              },
            );
            return (
              <DirActions
                projectId={projectId}
                fileManager={fileManager}
                dirPath={dirPath}
                absPath={absPath}
                extra={extra}
                busy={ingestRunning && ingestingPath === dirPath}
              />
            );
          }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        {pageItems.map((item) => (
          <PendingRow
            key={item.path}
            item={item}
            pinned={pins.has(item.path)}
            product={productBySource.get(item.path)}
            {...rowProps}
          />
        ))}
      </div>
      <ListPager page={page} pageSize={LIST_PAGE_SIZE} total={ordered.length} onPageChange={setPage} />
    </div>
  );
}

const SORTS = {
  name: '按名称',
  mtimeAsc: '按时间正序',
  mtimeDesc: '按时间倒序',
} as const;

type SortKey = keyof typeof SORTS;

/** 键名沿用转换产物还在这里时的那个，已存的排序偏好不丢 */
const INPUT_SORT_KEY = 'aispace-kanban:converted-sort';
/** 列表 / 树形是整个「输入资料」视图共用的偏好 */
const INPUT_VIEW_KEY = 'aispace-kanban:input-view';
/** 根节点展开状态的新键；旧键只用来给默认展开项，不再写入 */
const INPUT_OPEN_KEY = 'aispace-kanban:input-open';
const INPUT_LEGACY_TAB_KEY = 'aispace-kanban:input-tab';

type InputNodeKey = 'pending' | 'assets' | 'sources';
// 数据库源排在已有节点之后，有 input/sources/ 目录才出现（见 showSources）
const INPUT_NODE_KEYS: readonly InputNodeKey[] = ['pending', 'assets', 'sources'];

function matchQueryText(text: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = text.toLowerCase();
  return q.split(/\s+/).every((part) => hay.includes(part));
}

function matchAssetItem(item: FileItem, query: string): boolean {
  return matchQueryText([item.title, item.name, item.path].filter(Boolean).join('\n'), query);
}

function matchAssetGroup(group: AssetGroup, query: string): boolean {
  if (!query.trim()) return true;
  if (matchQueryText([group.title, group.name, group.path].filter(Boolean).join('\n'), query)) {
    return true;
  }
  return group.images.some((image) => matchAssetItem(image, query));
}

function matchSource(source: DatabaseSource, query: string): boolean {
  return matchQueryText(
    [source.key, source.name, source.engine, source.database, source.configPath, ...(source.schemas || [])]
      .filter(Boolean)
      .join('\n'),
    query,
  );
}

/**
 * schema 快照多久算旧。写死一个默认值，先看用起来什么感觉 ——
 * 库结构不是天天改，一个月没采过才值得提醒一次。
 */
const SNAPSHOT_STALE_DAYS = 30;

function snapshotIsStale(iso?: string): boolean {
  if (!iso) return false;
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return false;
  return Date.now() - at > SNAPSHOT_STALE_DAYS * 24 * 60 * 60 * 1000;
}

function readInputSort(): SortKey {
  const raw = localStorage.getItem(INPUT_SORT_KEY);
  return raw === 'name' || raw === 'mtimeAsc' || raw === 'mtimeDesc' ? raw : 'name';
}

/** 工具行 ghost 图标钮（28×28，无边框无阴影） */
const TOOLBAR_GHOST_BUTTON = 'size-7 rounded-md text-muted-foreground';
/** 工具行图标选择器：无边框 ghost，藏掉默认文案和下拉箭头 */
const TOOLBAR_SELECT_TRIGGER =
  'size-7 min-h-7 w-7 justify-center gap-0 rounded-md border-0 bg-transparent px-0 py-0 shadow-none hover:bg-accent focus-visible:ring-1 [&_.lucide-chevron-down]:hidden';
/** 根节点行上的筛选选择器：24×24 ghost */
const ROOT_SELECT_TRIGGER =
  'size-6 min-h-6 w-6 justify-center gap-0 rounded-md border-0 bg-transparent px-0 py-0 shadow-none hover:bg-foreground/10 focus-visible:ring-1 [&_.lucide-chevron-down]:hidden';

function IngestControls({
  job,
  running,
  error,
  onDismissError,
}: {
  job: IngestJob | null;
  running: boolean;
  error: string;
  onDismissError: () => void;
}) {
  const showStatus = running || (job?.status === 'done' && !running);
  if (!showStatus && !error) return null;
  return (
    <div className="flex flex-col gap-2">
      {showStatus ? (
        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              {job?.message || '正在转换…'}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">{job?.message || '转换完成'}</span>
          )}
        </div>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>转换失败</AlertTitle>
          <AlertDescription className="max-h-72 overflow-auto whitespace-pre-wrap">
            {error}
          </AlertDescription>
          <AlertAction>
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              aria-label="关闭"
              onClick={onDismissError}
            >
              <X className="size-3.5" />
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
    </div>
  );
}

/**
 * 平铺网格：只在旧服务进程没给 assetGroups 时兜底（改动前的行为）。
 * 有图库分组时走 AssetGalleryStack —— 一份 PDF 几十张图全摞在一起没法找。
 */
function AssetGrid({ items, projectId }: { items: FileItem[]; projectId: string }) {
  const [openPath, setOpenPath] = useState<string | null>(null);
  const openIndex = openPath ? items.findIndex((item) => item.path === openPath) : -1;

  useEffect(() => {
    setOpenPath(null);
  }, [projectId]);

  return (
    <>
      <div className="grid grid-cols-2 gap-2 @sm:grid-cols-3 @2xl:grid-cols-4 @5xl:grid-cols-6">
        {items.map((item) => (
          <button
            key={item.path}
            type="button"
            onClick={() => setOpenPath(item.path)}
            className="group cursor-zoom-in overflow-hidden rounded-lg border border-border bg-muted/40 transition-colors hover:border-foreground/30"
          >
            <img
              src={api.fileUrl(projectId, item.path)}
              alt={item.name}
              loading="lazy"
              className="aspect-[4/3] w-full object-cover"
            />
            <span className="block truncate px-2 py-1.5 text-left text-[11px] text-muted-foreground">
              {item.name}
            </span>
          </button>
        ))}
      </div>
      {openIndex >= 0 ? (
        <ImageLightbox
          key={openPath}
          items={items.map((item) => ({
            src: api.fileUrl(projectId, item.path),
            alt: item.name,
          }))}
          initialIndex={openIndex}
          onClose={() => setOpenPath(null)}
        />
      ) : null}
    </>
  );
}

/** 一个数据源的状态说明。'ok' 之外的都要人处理，所以都走 orange。 */
function sourceStateNote(source: DatabaseSource): string {
  if (source.state === 'ok') return '';
  return source.stateReason
    || (source.state === 'unsupported' ? '暂不支持这个引擎'
      : source.state === 'orphan' ? '只剩产物，没有配置' : '配置读不出来');
}

/** 数据源下面挂的一份产物：schema 快照或查询结果。点了在右侧预览。 */
function SourceItemRow({
  item,
  openPath,
  onOpen,
}: {
  item: DatabaseSourceItem | FileItem;
  openPath: string;
  onOpen: (item: FileItem) => void;
}) {
  const sourceItem = item as DatabaseSourceItem;
  const sheets = sourceItem.sheets || [];
  const tableCount = typeof sourceItem.tableCount === 'number'
    ? sourceItem.tableCount
    : sourceItem.tables?.length;
  // 查询产物点开直接看结果表；schema 快照点开看摘要本身
  const target = sheets.length ? sheets[0] : item;
  const detail = [
    sheets.length ? `结果表 ${sheets[0].name}` : '',
    typeof tableCount === 'number' && tableCount > 0 ? `${tableCount} 张表的明细` : '',
    item.mtime ? formatRelative(item.mtime) : '',
  ].filter(Boolean).join(' · ');
  return (
    <Row indent={1} onClick={() => onOpen(target)} active={openPath === target.path}>
      <KindIcon item={item} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm">{item.title || item.name}</span>
        {detail ? (
          <span className="truncate text-xs text-muted-foreground">{detail}</span>
        ) : null}
      </div>
    </Row>
  );
}

/** 配置读不出 / 只剩产物的源没法采，标题栏刷新按钮也跳过它们 */
function ingestibleSources(sources: DatabaseSource[]): DatabaseSource[] {
  return sources.filter((source) => source.state !== 'unreadable' && source.state !== 'orphan');
}

/** 「刷新 schema」现在挂在「数据库源」根节点行的专属操作上（单源直刷，多源下拉选源） */
function SourceRefreshButton({
  sources,
  running,
  onStart,
}: {
  sources: DatabaseSource[];
  running: boolean;
  onStart: (key: string) => void;
}) {
  const eligible = ingestibleSources(sources);
  if (!eligible.length) return null;

  const icon = running ? (
    <Loader2 className="size-3.5 animate-spin" />
  ) : (
    <RefreshCw className="size-3.5" />
  );

  if (eligible.length === 1) {
    return (
      <RootActionButton
        label="刷新 schema"
        disabled={running}
        onClick={() => onStart(eligible[0].key)}
      >
        {icon}
      </RootActionButton>
    );
  }

  return (
    <DropdownMenu>
      <HeaderTooltip label="刷新 schema">
        <DropdownMenuTrigger
          disabled={running}
          render={
            <button
              type="button"
              className={ROOT_ACTION_BUTTON}
              aria-label="刷新 schema"
              disabled={running}
            />
          }
        >
          {icon}
        </DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent align="end">
        {eligible.map((source) => (
          <DropdownMenuItem
            key={source.key}
            disabled={running}
            onClick={() => onStart(source.key)}
          >
            <Database />
            {source.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * 「数据库源」tab 的正文：一个源一段，下面挂它的 schema 快照与查询产物。
 *
 * 这里**没有写 SQL 的地方**，刷新入口在「数据库源」根节点行右侧 —— 看板是只读看板，不是 SQL 客户端。
 * 按需查询由 AI 在终端里跑 `python3 scripts/db_ingest.py query …` 发起，
 * 产物写盘后由 SSE 推回来，自己出现在这个清单里。
 */
function DatabaseSourceList({
  sources,
  openPath,
  onOpen,
  control,
}: {
  sources: DatabaseSource[];
  openPath: string;
  onOpen: (item: FileItem) => void;
  control: SourceIngestControl;
}) {
  const runningSource = control.running ? control.job?.source || '' : '';
  // 记「收起了哪些」：默认展开，跟改动前一样能直接看到产物
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {control.error ? (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>采集失败</AlertTitle>
          <AlertDescription className="max-h-72 overflow-auto whitespace-pre-wrap">
            {control.error}
          </AlertDescription>
          <AlertAction>
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              aria-label="关闭"
              onClick={control.dismissError}
            >
              <X className="size-3.5" />
            </Button>
          </AlertAction>
        </Alert>
      ) : null}

      {sources.map((source) => {
        const note = sourceStateNote(source);
        const stale = snapshotIsStale(source.snapshotAt);
        const running = runningSource === source.key;
        const open = !collapsed.has(source.key);
        // 上一轮采这个源失败了：跟「配置读不出来」一样是要人处理的事，一并走 orange
        const failed = !running
          && control.job?.source === source.key
          && control.job.status === 'error';
        const meta = [
          source.engine,
          source.database,
          source.schemas?.length ? source.schemas.join(' / ') : '',
        ].filter(Boolean).join(' · ');
        return (
          <section key={source.key} className="flex flex-col gap-0.5">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => toggle(source.key)}
              className="flex min-w-0 items-center gap-2 rounded-md py-[5px] pr-2 pl-[50px] text-left transition-colors hover:bg-accent"
            >
              {open ? (
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <Database className="size-4 shrink-0 text-muted-foreground" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm">{source.name}</span>
                  {note ? (
                    <span className="shrink-0 text-xs text-destructive">{note}</span>
                  ) : null}
                </div>
                <span className="truncate text-xs text-muted-foreground">
                  {/* 原因已经在上一行标出来了，这里别再说一遍 */}
                  {meta || (source.configPath ?? '')}
                  {source.snapshotAt ? (
                    <>
                      {' · 结构采于 '}
                      <span className={cn(stale && 'text-destructive')}>
                        {formatRelative(source.snapshotAt)}
                        {stale ? `（超过 ${SNAPSHOT_STALE_DAYS} 天，可能已经对不上了）` : ''}
                      </span>
                    </>
                  ) : source.state === 'ok' ? ' · 还没采过结构' : ''}
                  {failed ? (
                    <span className="text-destructive">
                      {' · 上次采集失败：'}
                      {control.job?.message || ''}
                    </span>
                  ) : null}
                </span>
              </div>
              {running ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
              ) : null}
              {source.items.length ? (
                <span className="shrink-0 text-xs text-muted-foreground">{source.items.length}</span>
              ) : null}
            </button>
            {running ? (
              <p className="px-3 text-xs text-muted-foreground">
                {control.job?.message || '正在采集…'}
              </p>
            ) : null}
            {open ? (
              source.items.length ? (
                source.items.map((item) => (
                  <SourceItemRow
                    key={item.path}
                    item={item}
                    openPath={openPath}
                    onOpen={onOpen}
                  />
                ))
              ) : (
                <p className="px-3 py-1 text-xs text-muted-foreground">
                  {source.state === 'ok'
                    ? '还没有产物。点右上角刷新图标采一次结构，之后 AI 就能照着它写查询。'
                    : '没有产物。'}
                </p>
              )
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

export function InputPanel({
  scan,
  projectId,
  openPath,
  onOpen,
  ingest,
}: {
  scan: Scan;
  projectId: string;
  openPath: string;
  onOpen: (item: FileItem) => void;
  /** 转换任务状态在 App 里，待转换列表和预览页共用同一轮任务 */
  ingest: IngestControl;
}) {
  const { input } = scan;
  // 旧服务进程没有 canIngest：不给行内转换，只保留终端命令提示
  const canIngest = Boolean(input.canIngest);
  // 旧服务进程没有 assetGroups：退回平铺网格
  const galleries = input.assetGroups || [];
  /**
   * 「数据库源」节点的唯一判据：服务端给了这个字段（空数组也算）。
   * 字段缺省 = 没有 input/sources/ 目录，或旧服务进程 —— 不渲染这个节点。
   */
  const showSources = Array.isArray(input.sources);
  const sources = input.sources || [];
  const sourceIngest = useSourceIngestJob(projectId, showSources && input.canIngestSources);
  const [envKind, setEnvKind] = useState<EnvConfigKind | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => readViewMode(INPUT_VIEW_KEY));
  const { open: openNodes, replace: replaceOpenNodes } = useOpenNodes<InputNodeKey>({
    storageKey: INPUT_OPEN_KEY,
    legacyTabKey: INPUT_LEGACY_TAB_KEY,
    validKeys: INPUT_NODE_KEYS,
    fallbackKeys: ['pending'],
  });
  const [fallbackClosed, setFallbackClosed] = useState(false);
  const [query, setQuery] = useState('');
  const [rawFilter, setRawFilter] = useState<RawFilter>(readRawFilter);
  const [sortKey, setSortKey] = useState<SortKey>(readInputSort);
  const [organizing, setOrganizing] = useState<{ target: OrganizeTarget; mode: OrganizeMode; destKey?: string } | null>(null);
  // 整理后正开着的条目先按新路径开一个占位，新扫描到了再换成正式条目
  const [followPath, setFollowPath] = useState('');
  const { pins, movePin } = usePins(projectId);
  const organizeBlocked = organizeBlockReason(scan);
  // 「复制绝对路径」要工作空间在磁盘上的位置，scan.project.root 里带着；拿不到时 absolutePath 自己退回相对路径
  const sep = usePathSeparator();
  const absPath = useCallback(
    (relPath: string) => absolutePath(scan.project.root, relPath, sep),
    [scan.project.root, sep],
  );

  useEffect(() => {
    setFallbackClosed(false);
  }, [projectId, showSources]);

  useEffect(() => {
    setQuery('');
    setOrganizing(null);
    setFollowPath('');
  }, [projectId]);

  useEffect(() => {
    if (!followPath) return;
    const found = input.raw.find((item) => item.path === followPath)
      || input.converted.find((item) => item.path === followPath);
    if (found) {
      setFollowPath('');
      if (openPath === followPath) onOpen(found);
    }
  }, [input.raw, input.converted, followPath, openPath, onOpen]);

  const afterOrganize = (result: RawOrganizeResult) => {
    // 先整条对上的，再按目录前缀换（长的在前），与脚本的 map_path 同一顺序
    const maps = [...result.pathMap].sort((a, b) => Number(a.dir) - Number(b.dir) || b.from.length - a.from.length);
    const mapPath = (p: string) => {
      for (const m of maps) {
        if (p === m.from) return m.to;
        if (m.dir && p.startsWith(`${m.from}/`)) return m.to + p.slice(m.from.length);
      }
      return '';
    };
    // 收藏和正开着的预览跟到新路径；列表本身由 SSE 推来的新扫描刷新
    for (const p of pins) {
      const next = mapPath(p);
      if (next) movePin(p, next);
    }
    const nextOpen = openPath ? mapPath(openPath) : '';
    if (nextOpen) {
      const current = input.raw.find((item) => item.path === openPath)
        || input.converted.find((item) => item.path === openPath);
      if (current) {
        // 转换产物的摘要和预览文件也跟着搬了；原始资料条目没有这两个字段
        const { manifestPath, htmlPath } = current as { manifestPath?: string; htmlPath?: string };
        // 旧键服务端已认不出，占位条目不带键
        onOpen({
          ...current,
          path: nextOpen,
          name: nextOpen.split('/').pop() || current.name,
          ...(manifestPath ? { manifestPath: mapPath(manifestPath) || manifestPath } : {}),
          ...(htmlPath ? { htmlPath: mapPath(htmlPath) || htmlPath } : {}),
          organizeKey: undefined,
          docKey: undefined,
        });
        setFollowPath(nextOpen);
      }
    }
    toast.success(`已${result.mode === 'rename' ? '改名' : '移动'}到 ${result.to}`, {
      description: result.links ? `更新了 ${result.linkFiles} 个文件中的 ${result.links} 处路径` : undefined,
    });
  };

  useEffect(() => {
    localStorage.setItem(INPUT_VIEW_KEY, viewMode);
  }, [viewMode]);

  useEffect(() => {
    localStorage.setItem(INPUT_SORT_KEY, sortKey);
  }, [sortKey]);

  useEffect(() => {
    try {
      localStorage.setItem(RAW_FILTER_KEY, rawFilter);
    } catch {
      // 存不下就只在本次生效
    }
  }, [rawFilter]);

  /**
   * 服务端给了状态才全量列出（转换过的不再消失）；
   * 旧服务进程没有 state：退回只列待转、不出筛选（改动前的行为）。
   */
  // 原始资料为 0 时看不出条目上有没有 state：同一批新字段里的 layout 在，就当是新服务
  const withState = input.raw.some((item) => item.state) || Boolean(input.layout);
  const rawCounts: Record<RawFilter, number> = {
    all: input.raw.length,
    pending: input.raw.filter((item) => rawStateOf(item) === 'pending').length,
    converted: input.raw.filter((item) => rawStateOf(item) === 'converted').length,
    stale: input.raw.filter((item) => item.stale).length,
  };
  const activeRawFilter: RawFilter = withState ? rawFilter : 'all';
  const rawItems = withState
    ? input.raw.filter((item) => matchRawFilter(item, activeRawFilter))
    : input.pending;
  const rawBaseCount = withState ? input.raw.length : input.pending.length;

  const searching = query.trim().length > 0;
  const matchedRawCount = rawItems.filter((item) => matchPending(item, query)).length;

  const visibleFlatAssets = searching
    ? input.assets.filter((item) => matchAssetItem(item, query))
    : input.assets;
  const visibleGalleries = searching
    ? galleries
        .filter((group) => matchAssetGroup(group, query))
        .map((group) => {
          if (matchQueryText([group.title, group.name, group.path].filter(Boolean).join('\n'), query)) {
            return group;
          }
          return { ...group, images: group.images.filter((image) => matchAssetItem(image, query)) };
        })
    : galleries;
  const assetCount = searching
    ? (galleries.length
        ? visibleGalleries.reduce((sum, group) => sum + group.images.length, 0)
        : visibleFlatAssets.length)
    : input.assets.length;
  const flatAssetItems = galleries.length ? input.assets : visibleFlatAssets;

  const visibleSources = searching
    ? sources.filter((source) => matchSource(source, query))
    : sources;
  const sourceCount = visibleSources.length;

  const pendingVisible = !searching || matchedRawCount > 0;
  const assetsVisible = !searching || assetCount > 0;
  const sourcesVisible = showSources && (!searching || sourceCount > 0);
  const anyVisible = pendingVisible || assetsVisible || sourcesVisible;
  // 这个工作空间没有数据库源时，偏好里记着的 sources 先不生效（像旧 tab 一样退回默认展开原始资料）。
  // 兜底展开不是强制的：点它本身可收起；点别的节点时只增删该节点，不可见键原样保留。
  const visibleOpenNodes = showSources ? openNodes : openNodes.filter((key) => key !== 'sources');
  const fallbackActive =
    !fallbackClosed && !showSources && openNodes.length > 0 && visibleOpenNodes.length === 0;
  const effectiveOpenNodes = fallbackActive ? (['pending'] as InputNodeKey[]) : visibleOpenNodes;
  const isNodeOpen = (key: InputNodeKey, visible: boolean, count: number) =>
    visible && (searching ? count > 0 : effectiveOpenNodes.includes(key));
  const toggleNode = (key: InputNodeKey) => {
    if (searching) return;
    // 兜底展示的「原始资料」不在已存集合里：点它本身只收起兜底，不动持久化的不可见键
    if (key === 'pending' && fallbackActive && !openNodes.includes('pending')) {
      setFallbackClosed(true);
      return;
    }
    if (openNodes.includes(key)) {
      const next = openNodes.filter((item) => item !== key);
      replaceOpenNodes(next);
      // 去掉 pending 后只剩当前工作空间不可见的键（如 sources）时，别让兜底把它又展开回来
      if (key === 'pending' && !showSources) {
        const nextVisible = next.filter((item) => item !== 'sources');
        if (next.length > 0 && nextVisible.length === 0) setFallbackClosed(true);
      }
    } else {
      // 当前工作空间不可见的键原样保留，只把用户点的键加进去
      replaceOpenNodes([...openNodes, key]);
      if (key === 'pending') setFallbackClosed(false);
    }
  };

  const pendingOpen = isNodeOpen('pending', pendingVisible, matchedRawCount);
  const assetsOpen = isNodeOpen('assets', assetsVisible, assetCount);
  const sourcesOpen = isNodeOpen('sources', sourcesVisible, sourceCount);

  const renderRawFilterAction = () => (
    <Select
      value={activeRawFilter}
      onValueChange={(value) => {
        if (typeof value === 'string' && isRawFilter(value)) setRawFilter(value);
      }}
    >
      <HeaderTooltip label="按状态筛选">
        <SelectTrigger className={ROOT_SELECT_TRIGGER} aria-label="按状态筛选原始资料">
          <ListFilter
            className={cn(
              'size-3.5',
              activeRawFilter === 'all' ? 'text-muted-foreground' : 'text-foreground',
            )}
          />
        </SelectTrigger>
      </HeaderTooltip>
      <SelectContent align="end" className="min-w-36 w-max">
        {(Object.keys(RAW_FILTERS) as RawFilter[]).map((option) => (
          <SelectItem key={option} value={option}>
            {RAW_FILTERS[option]}
            <span className="ml-2 text-xs text-muted-foreground">{rawCounts[option]}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const pendingHint = rawIntroText(input.pending.length, canIngest, withState);
  const assetsHint =
    '每份文档抽出的图算一摞，直接放进 input/raw/ 的图归到「未分类」。点开在右侧看缩略图。';
  const sourcesHint =
    '数据库不同步到本地，只按需取：schema 快照是 KB 级摘要，查询结果才落成 csv。'
    + '这些产物不进「转换产物」清单 —— 数据库和文件是两条来源。'
    + (input.canIngestSources
      ? '点「数据库源」行右侧的刷新图标重采一次结构；按需查询在终端里跑 python3 scripts/db_ingest.py query。'
      : '这个工作空间没有 scripts/db_ingest.py，从模板里拷一份过来才能在看板上采集。');

  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <PanelToolbar query={query} onQueryChange={setQuery} searchLabel="搜索输入资料">
        <ViewModeToggle mode={viewMode} onChange={setViewMode} label="资料清单" />
        <HeaderIconButton
          label="添加 API Key"
          className={TOOLBAR_GHOST_BUTTON}
          onClick={() => setEnvKind('api_key')}
        >
          <Key className="size-4" />
        </HeaderIconButton>
        <Select
          value={sortKey}
          onValueChange={(value) => {
            if (value === 'name' || value === 'mtimeAsc' || value === 'mtimeDesc') {
              setSortKey(value);
            }
          }}
        >
          <HeaderTooltip label="排序">
            <SelectTrigger className={TOOLBAR_SELECT_TRIGGER} aria-label="排序输入资料">
              <ArrowUpDown
                className={cn(
                  'size-4',
                  sortKey === 'name' ? 'text-muted-foreground' : 'text-foreground',
                )}
              />
            </SelectTrigger>
          </HeaderTooltip>
          <SelectContent align="end" className="min-w-36 w-max">
            <SelectItem value="name">{SORTS.name}</SelectItem>
            <SelectItem value="mtimeAsc">{SORTS.mtimeAsc}</SelectItem>
            <SelectItem value="mtimeDesc">{SORTS.mtimeDesc}</SelectItem>
          </SelectContent>
        </Select>
      </PanelToolbar>

      <ScrollArea className="min-h-0 w-full flex-1" viewportClassName="px-3 pt-2 pb-3">
        <div className="@container flex min-w-0 flex-col gap-1">
          {searching && !anyVisible ? (
            <EmptyState title="没有匹配的输入资料" hint="试试更短的关键词，或清空搜索" />
          ) : (
            <>
              {pendingVisible ? (
                <section className="flex min-w-0 flex-col">
                  <TreeRootNode
                    label="原始资料"
                    icon={Inbox}
                    count={searching ? matchedRawCount : rawBaseCount}
                    open={pendingOpen}
                    onToggle={() => toggleNode('pending')}
                    hint={pendingHint}
                    actions={withState && activeRawFilter === 'all' ? renderRawFilterAction() : undefined}
                    pinnedAction={withState && activeRawFilter !== 'all' ? renderRawFilterAction() : undefined}
                  />
                  {pendingOpen ? (
                    <div className="flex min-w-0 flex-col gap-1.5 pt-0.5">
                      {canIngest ? (
                        <div className="pl-[50px]">
                          <IngestControls
                            job={ingest.job}
                            running={ingest.running}
                            error={ingest.error}
                            onDismissError={ingest.dismissError}
                          />
                        </div>
                      ) : null}
                      <LedgerRow scan={scan} openPath={openPath} onOpen={onOpen} />
                      {rawItems.length ? (
                        <PendingList
                          items={rawItems}
                          allItems={withState ? input.raw : []}
                          converted={input.converted}
                          viewMode={viewMode}
                          query={query}
                          sortKey={sortKey}
                          projectId={projectId}
                          absPath={absPath}
                          openPath={openPath}
                          onOpen={onOpen}
                          canIngest={canIngest}
                          ingestRunning={ingest.running}
                          ingestingPath={ingest.job?.path || ''}
                          onIngest={(filePath) => void ingest.start(filePath)}
                          rawDirs={input.rawDirs || []}
                          organizeBlocked={organizeBlocked}
                          canDrag={viewMode === 'tree' && activeRawFilter === 'all' && !query.trim() && !organizeBlocked}
                          onOrganize={(target, mode, destKey) => setOrganizing({ target, mode, destKey })}
                        />
                      ) : searching ? null : activeRawFilter !== 'all' ? (
                        <EmptyState
                          title={`没有「${RAW_FILTERS[activeRawFilter]}」的原始资料`}
                          hint="点「原始资料」行右侧的筛选图标切回「全部」"
                        />
                      ) : (
                        <EmptyState title={withState ? '还没有原始资料' : '暂无待转换文件'} />
                      )}
                    </div>
                  ) : null}
                </section>
              ) : null}

              {assetsVisible ? (
                <section className="flex min-w-0 flex-col">
                  <TreeRootNode
                    label="图片资料"
                    icon={Image}
                    count={searching ? assetCount : input.assets.length}
                    open={assetsOpen}
                    onToggle={() => toggleNode('assets')}
                    hint={assetsHint}
                  />
                  {assetsOpen ? (
                    flatAssetItems.length || visibleGalleries.length ? (
                      <div className="flex flex-col gap-2 pt-1 pl-[50px]">
                        {galleries.length ? (
                          <AssetGalleryStack
                            groups={visibleGalleries}
                            projectId={projectId}
                            openPath={openPath}
                            onOpen={onOpen}
                          />
                        ) : (
                          <AssetGrid items={flatAssetItems} projectId={projectId} />
                        )}
                      </div>
                    ) : searching ? null : (
                      <EmptyState
                        title="还没有图片资料"
                        hint="转换文档时抽出的图，或直接放进 input/raw/ 的图片，会出现在这里"
                      />
                    )
                  ) : null}
                </section>
              ) : null}

              {sourcesVisible ? (
                <section className="flex min-w-0 flex-col">
                  <TreeRootNode
                    label="数据库源"
                    icon={Database}
                    count={sourceCount}
                    open={sourcesOpen}
                    onToggle={() => toggleNode('sources')}
                    hint={sourcesHint}
                    actions={
                      <>
                        <RootActionButton label="添加数据库源" onClick={() => setEnvKind('database')}>
                          <Plus className="size-3.5" />
                        </RootActionButton>
                        {input.canIngestSources ? (
                          <SourceRefreshButton
                            sources={sources}
                            running={sourceIngest.running}
                            onStart={(key) => void sourceIngest.start(key)}
                          />
                        ) : null}
                      </>
                    }
                  />
                  {sourcesOpen ? (
                    sourceCount ? (
                      <div className="flex flex-col gap-2 pt-1">
                        <DatabaseSourceList
                          sources={visibleSources}
                          openPath={openPath}
                          onOpen={onOpen}
                          control={sourceIngest}
                        />
                      </div>
                    ) : searching ? null : (
                      <EmptyState
                        title="还没有数据源"
                        hint="点「数据库源」行右侧的加号，填连接信息后复制 prompt 给当前 Agent。"
                      />
                    )
                  ) : null}
                </section>
              ) : null}
            </>
          )}
        </div>
      </ScrollArea>

      <RawOrganizeDialog
        projectId={projectId}
        target={organizing?.target || null}
        mode={organizing?.mode || 'rename'}
        initialDest={organizing?.destKey}
        dirs={input.rawDirs || []}
        onClose={() => setOrganizing(null)}
        onDone={afterOrganize}
      />
      <ApiKeyDialog
        open={envKind === 'api_key'}
        onOpenChange={(next) => {
          if (!next) setEnvKind(null);
        }}
      />
      <DatabaseSourceDialog
        open={envKind === 'database'}
        onOpenChange={(next) => {
          if (!next) setEnvKind(null);
        }}
      />
    </div>
  );
}
