import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Check,
  ChevronRight,
  CodeXml,
  Copy,
  FileOutput,
  FileText,
  FolderOpen,
  FileCheck,
  Image,
  Lightbulb,
  ListChecks,
  ListFilter,
  MonitorPlay,
  PencilLine,
  Scale,
  Send,
  Star,
  StarOff,
  Table,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CONVERTED_FILTERS,
  ConvertedLayoutNotice,
  ConvertedList,
  convertedFilterOptions,
  hasAnyOutput,
  matchConverted,
  type ConvertedFilter,
} from '@/components/ConvertedList';
import { ConvertedCopyDialog } from '@/components/ConvertedCopyDialog';
import { DocxExportDialog } from '@/components/DocxExportDialog';
import { RenameDialog } from '@/components/RenameDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogPortal,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { EmptyState, HeaderTooltip, Row, RowActions, writeClipboard } from '@/components/Primitives';
import { PanelToolbar } from '@/components/PanelToolbar';
import { ROOT_ACTION_BUTTON, RootActionButton, TreeRootNode } from '@/components/TreeRootNode';
import { DirActions, FileTree, ViewModeToggle, readViewMode, type ViewMode } from '@/components/FileTree';
import { codePreviewLanguage } from '@/components/CodeFileView';
import { useFileManagerName, usePathSeparator } from '@/hooks/useFileManager';
import { type IngestControl } from '@/hooks/useIngestJob';
import { useOpenNodes } from '@/hooks/useOpenNodes';
import { usePins } from '@/hooks/usePins';
import { api, type ConvertedItem, type FileItem, type Scan } from '@/lib/api';
import { absolutePath, datePrefix, formatRelative, markdownLink } from '@/lib/format';
import { cn } from '@/lib/utils';

const GROUPS = [
  {
    key: 'analysis' as const,
    title: '分析产物',
    // 三栏是流水线位置，不是岗位：调研笔记、口径、大纲和需求拆解都算「想清楚」
    hint: '给自己和 AI 看的中间产物，还不对外发。摸底、拆解、待确认问题、口径、大纲都放这里。',
  },
  {
    key: 'decisions' as const,
    title: '决策记录',
    hint: '一事一档，只追加不改历史。选型、口径、范围取舍都记在这里，以后能追问为什么。',
  },
  {
    key: 'docs' as const,
    title: '交付文档',
    hint: '交出去的成稿。报告、方案、PRD、稿件、演示材料都放这里。',
  },
];

type GroupKey = (typeof GROUPS)[number]['key'];

/**
 * 页签 = 「转换产物」+ 产出三组。转换产物排在最前、**不是产出组**：
 * 不建记录、不能归档、不计入完整度与产出总数（数据仍在 scan.input.converted）。
 */
type OutputTab = GroupKey | 'converted';

const OUTPUT_NODE_KEYS: readonly OutputTab[] = ['converted', ...GROUPS.map(({ key }) => key)];

function groupIcon(key: GroupKey) {
  if (key === 'analysis') return Lightbulb;
  if (key === 'decisions') return Scale;
  return Send;
}

const CONVERTED_HINT =
  '脚本从 input/raw/ 转出来的 markdown 与表格，给 AI 读的资料。不算产出：不建记录、不能归档、不计入产出总数。';

const SORTS = {
  name: '按名称',
  mtimeAsc: '按时间正序',
  mtimeDesc: '按时间倒序',
} as const;

type SortKey = keyof typeof SORTS;

const OUTPUT_SORT_KEY = 'aispace-kanban:output-sort';
/** 根节点展开状态的新键；旧键只用来给默认展开项，不再写入 */
const OUTPUT_OPEN_KEY = 'aispace-kanban:output-open';
const OUTPUT_LEGACY_TAB_KEY = 'aispace-kanban:output-tab';
/** 列表 / 树形是整个「产出文档」视图共用的偏好，三组一起切 */
const OUTPUT_VIEW_KEY = 'aispace-kanban:output-view';

function readOutputSort(): SortKey {
  const raw = localStorage.getItem(OUTPUT_SORT_KEY);
  return raw === 'name' || raw === 'mtimeAsc' || raw === 'mtimeDesc' ? raw : 'name';
}

/** 工具行图标选择器：无边框 ghost */
const TOOLBAR_SELECT_TRIGGER =
  'size-7 min-h-7 w-7 justify-center gap-0 rounded-md border-0 bg-transparent px-0 py-0 shadow-none hover:bg-accent focus-visible:ring-1 [&_.lucide-chevron-down]:hidden';
/** 根节点行上的筛选选择器：24×24 ghost */
const ROOT_SELECT_TRIGGER =
  'size-6 min-h-6 w-6 justify-center gap-0 rounded-md border-0 bg-transparent px-0 py-0 shadow-none hover:bg-foreground/10 focus-visible:ring-1 [&_.lucide-chevron-down]:hidden';

/** 名称模糊：空格分词，每段都要在标题/文件名/路径里出现（大小写不敏感） */
function matchOutput(item: FileItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [item.title, item.name, item.path].filter(Boolean).join('\n').toLowerCase();
  return q.split(/\s+/).every((part) => hay.includes(part));
}

function KindIcon({ item }: { item: { reader: string; ext?: string; path?: string } }) {
  if (item.reader === 'html') return <MonitorPlay className="size-4 text-muted-foreground" />;
  if (
    item.reader === 'table' ||
    item.ext === '.xlsx' ||
    item.ext === '.xls' ||
    item.ext === '.csv' ||
    item.ext === '.tsv'
  ) {
    return <Table className="size-4 text-muted-foreground" />;
  }
  if (item.reader === 'image') return <Image className="size-4 text-muted-foreground" />;
  if (codePreviewLanguage(item.ext || item.path || '')) {
    return <CodeXml className="size-4 text-muted-foreground" />;
  }
  return <FileText className="size-4 text-muted-foreground" />;
}

/**
 * 汇报 / 演示用的 HTML 产出：能在预览里直接全屏放给客户看，
 * 和同名的 .md 源文并排躺在 output/docs/。列表里认得出来才不会临上场翻半天。
 */
function isPresentable(item: FileItem): boolean {
  return item.reader === 'html';
}

/**
 * 这份产出里有多少内容还没有资料支撑。
 * 中性灰而不是 orange —— 标注是 AI 老实交代的产出，不是要人去修的缺口；
 * 标红只会让人学会把标注写少，正好跟溯源纪律反着来。
 */
function annotationLabel(item: FileItem): string {
  const marks = item.annotations;
  if (!marks?.total) return '';
  const parts: string[] = [];
  if (marks.inferred) parts.push(`${marks.inferred} 处推断`);
  if (marks.verbal) parts.push(`${marks.verbal} 处待确认`);
  if (marks.blank) parts.push(`${marks.blank} 处空白`);
  return parts.join('、');
}

/**
 * 「归档」为什么不能点；能点时返回空串。
 * 判据全用服务端下发的字段（archived / nested / canArchive），前端不从 path 里自己找「一次归档」。
 */
function archiveBlockedReason(item: FileItem, canArchive: boolean | undefined): string {
  if (item.archived) return '已经在归档区里了';
  if (item.nested) return '本轮只能归档组根目录下的文件；子目录里的要挪，请在终端里自己移';
  // 旧服务进程没有 canArchive：不置灰，点了会撞 404「未知接口」，提示重启服务
  if (canArchive === false) {
    return '这个工作空间没有 scripts/archive_output.py。用模板新建的工作空间自带；自己建的目录需要自己装脚本';
  }
  return '';
}

/**
 * 「重命名」为什么不能点；能点时返回空串。和归档不同，旧服务进程（没有 canRename / docKey）也置灰：
 * 弹窗一打开就要调预览接口，旧进程只会 404。
 */
function renameBlockedReason(item: FileItem, canRename: boolean | 'missing' | undefined): string {
  if (canRename === 'missing') return '工作空间目录找不到了，重新关联之后才能改名';
  if (canRename === undefined || !item.docKey) return '看板服务是旧版本，重启后可用';
  if (canRename === false) return '这个工作空间没有改名脚本 scripts/rename_output.py，更新模板后可用';
  if (item.archiveRole) return '归档区的说明文件，归档脚本靠这个名字找它，不能改名';
  return '';
}

const ARCHIVE_ROLE_LABEL = { handoff: '交接单', index: '堆索引' } as const;

/**
 * 产出在树里的位置：剥掉 root（默认 output/<组>/），剩下的目录结构就是整理方式。
 * 已归档区传 output/<组>/一次归档/，否则每条都多套一层「一次归档」目录。
 */
function outputTreePath(item: FileItem, root: string): string {
  return item.path.startsWith(root) ? item.path.slice(root.length) : item.name;
}

function OutputRow({
  item,
  indent,
  pinned,
  absPath,
  onTogglePin,
  projectId,
  fileManager,
  openPath,
  onOpen,
  archiveBlocked,
  onArchive,
  renameBlocked,
  onRename,
  onConvert,
  selection,
}: {
  item: FileItem;
  /** 树形视图里的层级；列表视图不传 */
  indent?: number;
  pinned: boolean;
  /** 拼好的取绝对路径函数，「复制绝对路径」用 */
  absPath: (relPath: string) => string;
  onTogglePin: (path: string) => void;
  projectId: string;
  fileManager: string;
  openPath: string;
  onOpen: (item: FileItem) => void;
  /** 「归档」不能点的理由；空串 = 可以归档 */
  archiveBlocked: string;
  onArchive: (item: FileItem) => void;
  /** 「重命名」不能点的理由；空串 = 可以 */
  renameBlocked: string;
  onRename: (item: FileItem) => void;
  /** 「转成 Word」。不传（工作空间目录丢失）就不出现这一项；只对 .md 生效 */
  onConvert?: (item: FileItem) => void;
  /** 批量模式下传：点行 = 勾选 / 取消，不打开预览，行尾菜单也收起来 */
  selection?: { checked: boolean; onToggle: (item: FileItem) => void };
}) {
  // 副行只留元信息；完整路径进 title
  const meta = [
    !datePrefix(item.name) && item.mtime ? formatRelative(item.mtime) : '',
    isPresentable(item) ? '可演示' : '',
    item.archiveRole ? ARCHIVE_ROLE_LABEL[item.archiveRole] : item.archived ? '已归档' : '',
    annotationLabel(item),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Row
      indent={indent}
      title={item.path}
      onClick={() => (selection ? selection.onToggle(item) : onOpen(item))}
      active={selection ? selection.checked : openPath === item.path}
      className={cn(!meta && 'py-1.5')}
    >
      {/* 行本身是 <button>，不能再套 <input>：勾选框只是个画出来的方块，状态靠 aria-checked 报 */}
      {selection ? (
        <span
          role="checkbox"
          aria-checked={selection.checked}
          aria-label={`选中 ${item.title || item.name}`}
          className={cn(
            'flex size-4 shrink-0 items-center justify-center rounded border border-input',
            selection.checked && 'border-primary bg-primary text-primary-foreground',
          )}
        >
          {selection.checked ? <Check className="size-3" /> : null}
        </span>
      ) : null}
      <KindIcon item={item} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm">{item.title || item.name}</span>
          {pinned ? (
            <Star className="size-3.5 shrink-0 fill-current text-muted-foreground" />
          ) : null}
        </span>
        {meta ? <span className="truncate text-xs text-muted-foreground">{meta}</span> : null}
      </div>
      {selection ? null : (
        <RowActions
          actions={[
            {
              label: pinned ? '取消收藏' : '收藏置顶',
              icon: pinned ? StarOff : Star,
              onSelect: () => onTogglePin(item.path),
            },
            {
              label: '复制路径',
              icon: Copy,
              onSelect: () => {
                void writeClipboard(markdownLink(item.title || item.name, item.path));
              },
            },
            {
              label: '复制绝对路径',
              icon: Copy,
              onSelect: () => {
                void writeClipboard(absPath(item.path));
              },
            },
            {
              label: `在${fileManager}中显示`,
              icon: FolderOpen,
              onSelect: () => {
                void api.reveal(projectId, item.path);
              },
            },
            // docKey 是服务端下发的不透明键：没有它（旧服务进程）就置灰，不在前端拼路径去调
            ...(onConvert && item.ext === '.md'
              ? [{
                  label: '转成 Word',
                  icon: FileOutput,
                  disabled: !item.docKey,
                  hint: item.docKey ? undefined : '看板服务是旧版本，重启后可用',
                  onSelect: () => onConvert(item),
                }]
              : []),
            {
              label: '重命名',
              icon: PencilLine,
              disabled: Boolean(renameBlocked),
              hint: renameBlocked || undefined,
              onSelect: () => onRename(item),
            },
            {
              label: '归档',
              icon: Archive,
              disabled: Boolean(archiveBlocked),
              hint: archiveBlocked || undefined,
              onSelect: () => onArchive(item),
            },
          ]}
        />
      )}
    </Row>
  );
}

function OutputGroup({
  title,
  dir,
  files,
  total,
  archivedFiles,
  archivedTotal,
  canArchive,
  onArchive,
  canRename,
  onRename,
  onConvert,
  searching,
  viewMode,
  pins,
  absPath,
  onTogglePin,
  projectId,
  fileManager,
  openPath,
  onOpen,
  selected,
  onToggleSelect,
}: {
  title: string;
  dir: GroupKey;
  /** 已按收藏置顶 + 搜索过滤 + 排序 */
  files: FileItem[];
  /** 过滤前的总数，用来区分「这组本来就空」和「没搜到」 */
  total: number;
  /** 已归档的，同样按搜索过滤 + 排序；从主列表分出来单独一块 */
  archivedFiles: FileItem[];
  /** 已归档份数（不含交接单与堆索引），与主列表数一起显示 */
  archivedTotal: number;
  canArchive: boolean | undefined;
  onArchive: (item: FileItem) => void;
  /** `'missing'` = 工作空间目录丢失（扫描是降级态） */
  canRename: boolean | 'missing' | undefined;
  onRename: (item: FileItem) => void;
  onConvert?: (item: FileItem) => void;
  searching: boolean;
  viewMode: ViewMode;
  pins: Set<string>;
  /** 拼好的取绝对路径函数，「复制绝对路径」用 */
  absPath: (relPath: string) => string;
  onTogglePin: (path: string) => void;
  projectId: string;
  fileManager: string;
  openPath: string;
  onOpen: (item: FileItem) => void;
  /** 批量模式下已勾选的路径；不在批量模式时为 null */
  selected: Set<string> | null;
  onToggleSelect: (item: FileItem) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const rowProps = (item: FileItem) => ({
    item,
    pinned: pins.has(item.path),
    absPath,
    onTogglePin,
    projectId,
    fileManager,
    openPath,
    onOpen,
    archiveBlocked: archiveBlockedReason(item, canArchive),
    onArchive,
    renameBlocked: renameBlockedReason(item, canRename),
    onRename,
    onConvert,
    selection: selected ? { checked: selected.has(item.path), onToggle: onToggleSelect } : undefined,
  });
  // 搜索时自动展开：归档项要能被搜到，藏在折叠里等于没搜到
  const archivedOpen = showArchived || (searching && archivedFiles.length > 0);
  const hasArchive = archivedTotal > 0 || archivedFiles.length > 0;
  // 主列表与已归档区同一套渲染：跟着标题栏的平铺 / 目录树切换走
  const renderItems = (items: FileItem[], root: string) =>
    viewMode === 'tree' ? (
      <FileTree
        items={items}
        treePathOf={(item) => outputTreePath(item, root)}
        keyOf={(item) => item.path}
        expandAll={searching}
        renderDirActions={(dirKey) => (
          <DirActions projectId={projectId} fileManager={fileManager} dirPath={`${root}${dirKey}`} absPath={absPath} />
        )}
        renderFile={(item, indent) => <OutputRow {...rowProps(item)} indent={indent} />}
      />
    ) : (
      <div className="flex min-w-0 flex-col gap-0.5">
        {items.map((item) => (
          <OutputRow key={item.path} {...rowProps(item)} />
        ))}
      </div>
    );

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {files.length ? (
        renderItems(files, `output/${dir}/`)
      ) : searching && archivedFiles.length ? null : total ? (
        <EmptyState title={`没有匹配的${title}`} hint="试试更短的关键词，或清空搜索" />
      ) : hasArchive ? (
        searching ? null : <EmptyState title="主列表是空的" hint={`${archivedTotal} 份在下面的已归档里`} />
      ) : (
        <EmptyState title={`output/${dir}/ 还是空的`} />
      )}

      {/* 已归档分区：从主列表分出来，但不藏 —— 标题行一直在，一眼看得出少掉的那些去哪了 */}
      {hasArchive ? (
        <div className="mt-2 flex min-w-0 flex-col gap-2">
          <button
            type="button"
            onClick={() => setShowArchived((open) => !open)}
            aria-expanded={archivedOpen}
            className="mt-1 flex min-w-0 items-center gap-1.5 rounded-md py-[5px] pr-2 pl-[50px] text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', archivedOpen && 'rotate-90')} />
            <Archive className="size-3.5 shrink-0" />
            <span className="shrink-0">
              已归档 {searching ? `· 匹配 ${archivedFiles.length}` : archivedTotal}
            </span>
            <span className="truncate">· output/{dir}/一次归档/，仍可搜索和预览</span>
          </button>
          {archivedOpen && archivedFiles.length ? renderItems(archivedFiles, `output/${dir}/一次归档/`) : null}
        </div>
      ) : null}
    </div>
  );
}

export function OutputPanel({
  scan,
  openPath,
  onOpen,
  onOpenTemplateRefine,
  ingest,
}: {
  scan: Scan;
  openPath: string;
  onOpen: (item: FileItem) => void;
  /** 「转成 Word」弹窗里的「在模版洗炼里查看」：打开工作台的模版洗炼页，可带模板名 */
  onOpenTemplateRefine?: (name?: string) => void;
  /** 与「原始资料」共用的转换任务：转换产物行的「重新转换」用它 */
  ingest: IngestControl;
}) {
  const { output } = scan;
  const projectId = scan.project.id;
  // 单条和批量走同一个确认框：单条就是只有一项的批量
  const [archiving, setArchiving] = useState<{ items: FileItem[]; group: GroupKey } | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  /** 「重命名」弹窗的对象；null = 关着 */
  const [renaming, setRenaming] = useState<FileItem | null>(null);
  const [copying, setCopying] = useState<FileItem | null>(null);
  /** 改名时正开着预览：等新扫描里出现新路径，换成扫描下发的条目（docKey 由服务端按新路径算） */
  const [followPath, setFollowPath] = useState('');
  /** 「转成 Word」弹窗的来源 .md；null = 关着 */
  const [converting, setConverting] = useState<FileItem | null>(null);
  // 目录丢失时不给「转成 Word」：扫描结果是空的降级态，点了也只会撞 400
  const canConvert = scan.available !== false;
  const allOutputItems = useMemo(() => GROUPS.flatMap(({ key }) => output[key]), [output]);
  const fileManager = useFileManagerName();
  // 「复制绝对路径」要工作空间在磁盘上的位置，scan.project.root 里带着；拿不到时 absolutePath 自己退回相对路径
  const sep = usePathSeparator();
  const absPath = useMemo(
    () => (relPath: string) => absolutePath(scan.project.root, relPath, sep),
    [scan.project.root, sep],
  );
  // 预览头部也有同一个收藏按钮，两处共用一份状态
  const { pins, togglePin, movePin } = usePins(projectId);

  useEffect(() => {
    if (!followPath) return;
    const found = allOutputItems.find((item) => item.path === followPath);
    if (found) {
      setFollowPath('');
      if (openPath === followPath) onOpen(found);
    }
  }, [allOutputItems, followPath, openPath, onOpen]);
  const [sortKey, setSortKey] = useState<SortKey>(readOutputSort);
  const [viewMode, setViewMode] = useState<ViewMode>(() => readViewMode(OUTPUT_VIEW_KEY));
  const [query, setQuery] = useState('');
  const fallbackNode = GROUPS.find(({ key }) => output[key].some((f) => !f.archived))?.key || 'analysis';
  const { open: openNodes, toggle: toggleNode, expand: expandNode } = useOpenNodes<OutputTab>({
    storageKey: OUTPUT_OPEN_KEY,
    legacyTabKey: OUTPUT_LEGACY_TAB_KEY,
    validKeys: OUTPUT_NODE_KEYS,
    fallbackKeys: [fallbackNode],
  });
  const [convertedFilter, setConvertedFilter] = useState<ConvertedFilter>('all');
  const converted = scan.input.converted;
  const hasOutputs = hasAnyOutput(scan);
  const convertedFilters = convertedFilterOptions(converted, hasOutputs);
  const activeConvertedFilter = convertedFilters.includes(convertedFilter) ? convertedFilter : 'all';
  // 旧服务进程没有 canIngest：不给「重新转换」
  const canIngest = Boolean(scan.input.canIngest);

  // 批量模式：当前批量所属组 + 已勾选的路径集合。范围限这一组，换工作空间清空
  const [batch, setBatch] = useState<{ group: GroupKey; paths: Set<string> } | null>(null);
  useEffect(() => {
    setBatch(null);
  }, [projectId]);

  useEffect(() => {
    setConvertedFilter('all');
  }, [projectId]);

  useEffect(() => {
    localStorage.setItem(OUTPUT_SORT_KEY, sortKey);
  }, [sortKey]);

  useEffect(() => {
    localStorage.setItem(OUTPUT_VIEW_KEY, viewMode);
  }, [viewMode]);

  // 三组一起算：搜索时每组只留匹配项，计数也按命中数报
  const groups = useMemo(
    () =>
      GROUPS.map((group) => {
        // 旧服务进程不给 archived：全部落在主列表里，等于功能没启用
        const all = output[group.key].filter((item) => !item.archived);
        const archivedAll = output[group.key].filter((item) => item.archived);
        const order = (a: FileItem, b: FileItem) => {
          // 收藏的一律在前，排序方式只在组内生效
          const pin = Number(pins.has(b.path)) - Number(pins.has(a.path));
          if (pin) return pin;
          if (sortKey === 'name') {
            return (a.title || a.name).localeCompare(b.title || b.name, 'zh', { numeric: true });
          }
          const cmp = (a.mtime || '').localeCompare(b.mtime || '');
          return sortKey === 'mtimeAsc' ? cmp : -cmp;
        };
        const files = all.filter((item) => matchOutput(item, query)).sort(order);
        const archivedFiles = archivedAll.filter((item) => matchOutput(item, query)).sort(order);
        return {
          ...group,
          files,
          total: all.length,
          archivedFiles,
          archivedTotal: output.stats.archived?.[group.key] ?? 0,
        };
      }),
    [output, query, sortKey, pins],
  );

  const searching = query.trim().length > 0;
  const groupHits = (group: (typeof groups)[number]) =>
    group.files.length + group.archivedFiles.length;

  const convertedMatchesFilter = (item: ConvertedItem) => {
    if (activeConvertedFilter === 'unreferenced' && item.referencedBy?.length !== 0) return false;
    if (activeConvertedFilter === 'stale' && item.sourceState !== 'stale') return false;
    return true;
  };
  const convertedHitCount = converted.filter(
    (item) => convertedMatchesFilter(item) && matchConverted(item, query),
  ).length;
  const convertedVisible = !searching || convertedHitCount > 0;
  const convertedOpen = convertedVisible && (searching ? convertedHitCount > 0 : openNodes.includes('converted'));
  const visibleGroups = groups.filter((group) => !searching || groupHits(group) > 0);
  const anyVisible = convertedVisible || visibleGroups.length > 0;

  // 勾选的按当前批量组里能看到的顺序取（主列表 + 已归档）；搜索过滤掉的不算，免得动到看不见的
  const currentBatchGroup = batch ? groups.find((group) => group.key === batch.group) : null;
  const selectedItems = batch && currentBatchGroup
    ? [...currentBatchGroup.files, ...currentBatchGroup.archivedFiles].filter((item) => batch.paths.has(item.path))
    : [];
  const archivableItems = selectedItems.filter((item) => !archiveBlockedReason(item, output.canArchive));

  const toggleSelect = (item: FileItem) => {
    setBatch((prev) => {
      if (!prev) return prev;
      const paths = new Set(prev.paths);
      if (paths.has(item.path)) paths.delete(item.path);
      else paths.add(item.path);
      return { ...prev, paths };
    });
  };

  const pinSelected = () => {
    const toPin = selectedItems.filter((item) => !pins.has(item.path));
    for (const item of toPin) togglePin(item.path);
    toast.success(
      toPin.length ? `已收藏 ${toPin.length} 份` : '选中的都已经收藏过了',
      toPin.length < selectedItems.length && toPin.length
        ? { description: `另有 ${selectedItems.length - toPin.length} 份本来就在收藏里` }
        : undefined,
    );
    setBatch(null);
  };

  const renderBatchAction = (key: GroupKey) => {
    if (batch?.group !== key) {
      return (
        <RootActionButton
          label="批量操作"
          onClick={() => setBatch({ group: key, paths: new Set() })}
        >
          <ListChecks className="size-3.5" />
        </RootActionButton>
      );
    }
    return (
      <DropdownMenu>
        <HeaderTooltip label="批量操作">
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label="批量操作"
                className={cn(ROOT_ACTION_BUTTON, 'text-foreground')}
              />
            }
          >
            <ListChecks className="size-3.5" />
          </DropdownMenuTrigger>
        </HeaderTooltip>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={!selectedItems.length} onClick={pinSelected}>
            <Star />
            批量收藏
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!archivableItems.length}
            className={selectedItems.length && !archivableItems.length ? 'items-start' : undefined}
            onClick={() => {
              setArchiveError('');
              setArchiving({ items: archivableItems, group: key });
            }}
          >
            <Archive className={selectedItems.length && !archivableItems.length ? 'mt-0.5' : undefined} />
            {selectedItems.length && !archivableItems.length ? (
              <span className="flex max-w-64 flex-col gap-0.5">
                <span>批量归档</span>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  {archiveBlockedReason(selectedItems[0], output.canArchive)}
                </span>
              </span>
            ) : (
              '批量归档'
            )}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setBatch(null)}>
            <X />
            退出批量
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const renderConvertedFilterAction = () => (
    <Select
      value={activeConvertedFilter}
      onValueChange={(value) => {
        if (convertedFilters.includes(value as ConvertedFilter)) {
          setConvertedFilter(value as ConvertedFilter);
        }
      }}
    >
      <HeaderTooltip label="筛选">
        <SelectTrigger className={ROOT_SELECT_TRIGGER} aria-label="筛选转换产物">
          <ListFilter
            className={cn(
              'size-3.5',
              activeConvertedFilter === 'all' ? 'text-muted-foreground' : 'text-foreground',
            )}
          />
        </SelectTrigger>
      </HeaderTooltip>
      <SelectContent align="end" className="min-w-36 w-max">
        {convertedFilters.map((option) => (
          <SelectItem key={option} value={option}>
            {CONVERTED_FILTERS[option]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const confirmArchive = async () => {
    if (!archiving) return;
    const { items, group } = archiving;
    setArchiveBusy(true);
    setArchiveError('');
    let done = 0;
    const records: string[] = [];
    let lastTo = '';
    try {
      // 逐条串行：脚本会往同一份 README 交接单追加行，并发调会互相踩
      for (const item of items) {
        // 只带组名与文件名，不带路径：服务端对带路径的一律 400
        const result = await api.archiveOutput(projectId, { group, name: item.name });
        done += 1;
        lastTo = result.to;
        records.push(...result.records);
        // 正开着的就是这份：跟到新位置，免得预览停在一个已经不在的路径上
        if (openPath === item.path && result.to) {
          onOpen({ ...item, path: result.to, name: result.to.split('/').pop() || item.name, archived: true });
        }
      }
      setArchiving(null);
      setBatch(null);
      toast.success(
        items.length === 1
          ? `已归档到 ${lastTo || `output/${group}/一次归档/`}`
          : `已归档 ${done} 份到 output/${group}/一次归档/`,
        {
          description: records.length
            ? `记录 ${records.join('、')} 的 target 还指着旧路径，工作台会标「指向丢失」，让 agent 跟进（pm-output-record）`
            : undefined,
        },
      );
      // 列表不用手动刷新：脚本写盘会被工作空间监听捕获，SSE 推一轮新扫描
    } catch (err) {
      // 照原文显示（脚本的中文说明 / 400 / 403 / 旧进程 404 的「重启 serve」），失败的留在主列表里
      const message = err instanceof Error ? err.message : String(err);
      if (done) {
        // 前面成功的已经移走了，确认框里只留没做完的，重试不会撞「文件不存在」
        setArchiving({ items: items.slice(done), group });
        setBatch((prev) => (prev ? { ...prev, paths: new Set(items.slice(done).map((item) => item.path)) } : prev));
        setArchiveError(`已归档 ${done} 份，第 ${done + 1} 份「${items[done].title || items[done].name}」失败，后面的没动：\n${message}`);
      } else {
        setArchiveError(message);
      }
    } finally {
      setArchiveBusy(false);
    }
  };

  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <PanelToolbar query={query} onQueryChange={setQuery} searchLabel="搜索产出文档">
        <ViewModeToggle mode={viewMode} onChange={setViewMode} label="产出清单" />
        <Select
          value={sortKey}
          onValueChange={(value) => {
            if (value === 'name' || value === 'mtimeAsc' || value === 'mtimeDesc') {
              setSortKey(value);
            }
          }}
        >
          <HeaderTooltip label="排序">
            <SelectTrigger className={TOOLBAR_SELECT_TRIGGER} aria-label="排序产出文档">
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
            <EmptyState title="没有匹配的产出文档" hint="试试更短的关键词，或清空搜索" />
          ) : (
            <>
              {convertedVisible ? (
                <section className="flex min-w-0 flex-col">
                  <TreeRootNode
                    label="转换产物"
                    icon={FileCheck}
                    count={searching ? convertedHitCount : converted.length}
                    open={convertedOpen}
                    onToggle={() => { if (!searching) toggleNode('converted'); }}
                    hint={CONVERTED_HINT}
                    actions={
                      convertedFilters.length > 1 && activeConvertedFilter === 'all'
                        ? renderConvertedFilterAction()
                        : undefined
                    }
                    pinnedAction={
                      convertedFilters.length > 1 && activeConvertedFilter !== 'all'
                        ? renderConvertedFilterAction()
                        : undefined
                    }
                  />
                  {convertedOpen ? (
                    <div className="flex min-w-0 flex-col gap-2 pt-0.5">
                      <div className="pl-[50px] pr-2">
                        <ConvertedLayoutNotice scan={scan} />
                      </div>
                      <ConvertedList
                        items={converted}
                        hasOutputs={hasOutputs}
                        viewMode={viewMode}
                        query={query}
                        activeFilter={activeConvertedFilter}
                        sortKey={sortKey}
                        projectId={projectId}
                        absPath={absPath}
                        openPath={openPath}
                        onOpen={onOpen}
                        canIngest={canIngest}
                        ingestRunning={ingest.running}
                        ingestingPath={ingest.job?.path || ''}
                        onIngest={(filePath) => void ingest.start(filePath)}
                        canCopy={canConvert ? output.canCopyConverted : 'missing'}
                        onCopy={setCopying}
                      />
                    </div>
                  ) : null}
                </section>
              ) : null}

              {visibleGroups.map((group) => {
                const hits = groupHits(group);
                const open = searching ? hits > 0 : openNodes.includes(group.key);
                return (
                  <section key={group.key} className="flex min-w-0 flex-col">
                    <TreeRootNode
                      label={group.title}
                      icon={groupIcon(group.key)}
                      count={searching ? hits : group.total}
                      open={open}
                      onToggle={() => { if (!searching) toggleNode(group.key); }}
                      hint={group.hint}
                      actions={batch?.group === group.key ? undefined : renderBatchAction(group.key)}
                      pinnedAction={batch?.group === group.key ? renderBatchAction(group.key) : undefined}
                      metaExtra={batch?.group === group.key ? `已选 ${selectedItems.length}` : undefined}
                    />
                    {open ? (
                      <div className="pt-0.5">
                        <OutputGroup
                          title={group.title}
                          dir={group.key}
                          files={group.files}
                          total={group.total}
                          archivedFiles={group.archivedFiles}
                          archivedTotal={group.archivedTotal}
                          canArchive={output.canArchive}
                          onArchive={(item) => {
                            setArchiveError('');
                            setArchiving({ items: [item], group: group.key });
                          }}
                          canRename={canConvert ? output.canRename : 'missing'}
                          onRename={setRenaming}
                          onConvert={canConvert ? setConverting : undefined}
                          searching={searching}
                          viewMode={viewMode}
                          pins={pins}
                          absPath={absPath}
                          onTogglePin={togglePin}
                          projectId={projectId}
                          fileManager={fileManager}
                          openPath={openPath}
                          onOpen={onOpen}
                          selected={batch?.group === group.key ? batch.paths : null}
                          onToggleSelect={toggleSelect}
                        />
                      </div>
                    ) : null}
                  </section>
                );
              })}
            </>
          )}
        </div>
      </ScrollArea>

      <RenameDialog
        projectId={projectId}
        item={renaming}
        onClose={() => setRenaming(null)}
        onRenamed={(item, result) => {
          // 收藏和正开着的预览跟到新路径；列表本身由 SSE 推来的新扫描刷新
          movePin(item.path, result.to);
          if (openPath === item.path) {
            // 先按新路径打开占位条目，不带旧 docKey（服务端已认不出它）；新扫描到了再换成正式条目
            const name = result.to.split('/').pop() || item.name;
            const oldStem = item.name.replace(/\.[^.]+$/, '');
            const newStem = name.replace(/\.[^.]+$/, '');
            const title = !item.title || item.title === item.name ? name : item.title === oldStem ? newStem : item.title;
            onOpen({ ...item, path: result.to, name, title, docKey: undefined });
            setFollowPath(result.to);
          }
          toast.success(`已改名为 ${result.to.split('/').pop()}`, {
            description: result.links ? `更新了 ${result.linkFiles} 个文件中的 ${result.links} 处链接` : undefined,
          });
        }}
      />

      <ConvertedCopyDialog
        projectId={projectId}
        item={copying}
        onClose={() => setCopying(null)}
        onCopied={(result) => {
          const label = GROUPS.find((g) => g.key === result.group)?.title || result.group;
          // 切到目标组，先按落点打开占位条目（还没有 docKey）；SSE 推来新扫描后再换成正式条目
          // 搜索会按关键词隐藏目标组，先清掉搜索，免得展开/定位落在一个看不见的组上
          setQuery('');
          const name = result.target.split('/').pop() || '';
          expandNode(result.group);
          onOpen({ path: result.target, name, ext: '.md', reader: 'markdown', size: 0, mtime: result.copiedAt, title: copying?.title || name });
          setFollowPath(result.target);
          toast.success(`已复制到${label}`, {
            description: result.target,
          });
        }}
      />

      <DocxExportDialog
        projectId={projectId}
        item={converting}
        outputItems={allOutputItems}
        onClose={() => setConverting(null)}
        onConverted={onOpen}
        onOpenTemplateRefine={onOpenTemplateRefine}
      />

      <Dialog
        open={Boolean(archiving)}
        onOpenChange={(open) => {
          if (!open && !archiveBusy) setArchiving(null);
        }}
      >
        <DialogPortal>
          <DialogBackdrop />
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>
                {archiving && archiving.items.length > 1
                  ? `归档选中的 ${archiving.items.length} 份？`
                  : `归档「${archiving?.items[0]?.title || archiving?.items[0]?.name}」？`}
              </DialogTitle>
              <DialogDescription>
                {archiving && archiving.items.length > 1 ? '它们' : '它'}会移到 output/{archiving?.group}/一次归档/，不再占主列表的位置。
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-2 text-sm">
              <p>
                <strong>文件不会被删除</strong>，归档后仍然可以搜到和预览，AI 需要时照样能读。
                内容一个字节不变，产出物记录的状态也不变。
              </p>
              <p className="text-xs text-muted-foreground">
                同目录的 README.md 交接单会追加一行原路径与新路径；攒多了可以把里面的提示词粘给 agent 做二次归档。
              </p>
              {/* 选中里有归档不了的（已归档 / 子目录里的），明说跳过了几份，别让人以为全处理了 */}
              {archiving && archiving.items.length > 1 && selectedItems.length > archiving.items.length ? (
                <p className="text-xs text-muted-foreground">
                  另有 {selectedItems.length - archiving.items.length} 份已归档或在子目录里，会跳过。
                </p>
              ) : null}
              {archiveError ? <p className="whitespace-pre-wrap text-xs text-destructive">{archiveError}</p> : null}
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost" disabled={archiveBusy} onClick={() => setArchiving(null)}>
                取消
              </Button>
              <Button disabled={archiveBusy} onClick={() => void confirmArchive()}>
                <Archive className="size-3.5" />
                归档
              </Button>
            </DialogFooter>
          </DialogPopup>
        </DialogPortal>
      </Dialog>
    </div>
  );
}
