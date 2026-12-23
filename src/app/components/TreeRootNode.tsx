import type { ReactNode } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { HeaderTooltip } from '@/components/Primitives';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** 根节点行右侧的专属操作按钮：24×24 纯 ghost，无边框无底色，hover 只加深一点 */
export const ROOT_ACTION_BUTTON =
  'flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-50';

export function RootActionButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <HeaderTooltip label={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active || undefined}
        disabled={disabled}
        onClick={onClick}
        className={cn(ROOT_ACTION_BUTTON, active && 'text-foreground')}
      >
        {children}
      </button>
    </HeaderTooltip>
  );
}

/**
 * 列表树的根节点行（输入资料 / 产出文档 / 视觉呈现三个面板共用）。
 *
 * 32px 高、名称 font-medium；点行切换展开/折叠。右侧默认显示计数：
 * 有专属操作时宽屏 hover/focus 用操作替换计数；窄屏或 (hover:none) 常显，计数仍留；
 * 下拉菜单打开期间操作保持可见（触发器不因鼠标移入浮层而消失）；
 * 生效中的筛选/批量常显（pinnedAction）排在计数右边。原说明文字收进整行 tooltip。
 */
export function TreeRootNode({
  label,
  icon: Icon,
  count,
  open,
  onToggle,
  hint,
  actions,
  pinnedAction,
  metaExtra,
}: {
  label: string;
  icon: LucideIcon;
  count?: number;
  open: boolean;
  onToggle: () => void;
  /** 原 TruncatedHint 的说明，作为整行 tooltip */
  hint?: string;
  /** hover 时替换计数显示的专属操作 */
  actions?: ReactNode;
  /** 生效中的筛选 / 批量：非 hover 也显示在计数右侧 */
  pinnedAction?: ReactNode;
  /** 计数旁的附加信息（如批量模式「已选 N」），随机计数一起在 hover 时隐藏 */
  metaExtra?: ReactNode;
}) {
  return (
    <div className="group flex h-8 min-w-0 items-center rounded-md px-2 transition-colors hover:bg-accent focus-within:bg-accent">
      <TooltipProvider delay={400}>
        <Tooltip disabled={!hint}>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-expanded={open}
                onClick={onToggle}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left outline-none"
              />
            }
          >
            <ChevronRight
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
                open && 'rotate-90',
              )}
            />
            <Icon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate text-sm font-medium text-foreground">{label}</span>
          </TooltipTrigger>
          {hint ? (
            <TooltipContent side="bottom" align="start" className="max-w-sm">
              {hint}
            </TooltipContent>
          ) : null}
        </Tooltip>
      </TooltipProvider>

      <div
        className={cn(
          'ml-1 flex shrink-0 items-center gap-0.5',
          actions &&
            'group-hover:hidden group-has-[:focus-visible]:hidden has-[[data-popup-open][aria-haspopup]]:hidden',
        )}
      >
        {typeof count === 'number' ? (
          <span className="text-xs tabular-nums text-muted-foreground">{count}</span>
        ) : null}
        {metaExtra ? <span className="text-xs text-muted-foreground">{metaExtra}</span> : null}
        {pinnedAction}
      </div>

      {actions ? (
        <div className="ml-1 hidden shrink-0 items-center gap-0.5 group-hover:flex group-has-[:focus-visible]:flex has-[[data-popup-open][aria-haspopup]]:flex max-[899px]:flex [@media(hover:none)]:flex">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
