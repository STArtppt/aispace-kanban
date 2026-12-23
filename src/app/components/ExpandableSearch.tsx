import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { HeaderTooltip } from '@/components/Primitives';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * 标题栏上的可展开搜索框。收起是一颗搜索图标，点开后变宽。
 * 有输入时右侧换成清空按钮；mousedown 拦住失焦，点完还能接着改关键词。
 *
 * variant="rail" 只给导航栏工具行用：收起是 28×28 无边框放大镜，
 * 展开时绝对定位拉通整行（覆盖右侧图标，不挤压布局，行高不变）。默认 inline 行为不变。
 */
export function ExpandableSearch({
  value,
  onChange,
  expandedClassName,
  placeholder = '按名称搜索…',
  variant = 'inline',
  'aria-label': ariaLabel,
  onExpandedChange,
}: {
  value: string;
  onChange: (value: string) => void;
  expandedClassName?: string;
  placeholder?: string;
  variant?: 'inline' | 'rail';
  'aria-label': string;
  /** 展开/收起变化通知（rail 用来 inert 被覆盖的右侧操作） */
  onExpandedChange?: (expanded: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const onExpandedChangeRef = useRef(onExpandedChange);
  onExpandedChangeRef.current = onExpandedChange;
  const hasValue = value.length > 0;
  const expanded = open || value.trim().length > 0;

  useEffect(() => {
    onExpandedChangeRef.current?.(expanded);
  }, [expanded]);

  // rail 展开时如果关键词被外部清掉（比如复制成功后清搜索），且焦点已经不在输入框，就按失焦收起
  useEffect(() => {
    if (variant !== 'rail' || !expanded || value.trim()) return;
    if (inputRef.current && document.activeElement !== inputRef.current) setOpen(false);
  }, [variant, expanded, value]);

  if (variant === 'rail') {
    if (!expanded) {
      return (
        <HeaderTooltip label="搜索">
          <button
            type="button"
            aria-label={ariaLabel}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            onClick={() => setOpen(true)}
          >
            <Search className="size-4" />
          </button>
        </HeaderTooltip>
      );
    }
    return (
      <div className="absolute inset-0 z-10 flex h-7 items-center rounded-md bg-background shadow-[0_0_0_2px_var(--background)]">
        <Input
          ref={inputRef}
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            if (!value.trim()) setOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              if (value) onChange('');
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className="h-7 rounded-md border border-input bg-background pr-7 pl-7 text-xs shadow-none focus-visible:border-ring focus-visible:ring-0"
        />
        <span className="pointer-events-none absolute inset-y-0 left-0 flex w-7 items-center justify-center text-muted-foreground">
          <Search className="size-4" />
        </span>
        <button
          type="button"
          aria-label="清空搜索"
          className="absolute inset-y-0 right-0 flex w-7 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (value) onChange('');
            // 清空后保持展开并留在输入框里；失焦且为空时才收起
            inputRef.current?.focus();
          }}
        >
          <X className="size-3.5" />
        </button>
      </div>
    );
  }

  return (
    <HeaderTooltip label="搜索" disabled={expanded}>
      <div
        className={cn(
          'relative h-8 transition-[width] duration-200 ease-out',
          expanded ? (expandedClassName ?? 'w-40') : 'w-8',
        )}
      >
        <Input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          placeholder={expanded ? placeholder : ''}
          className={cn('h-8 text-xs', expanded ? 'pr-8 pl-2.5' : 'px-0 caret-transparent')}
          aria-label={ariaLabel}
        />
        {hasValue ? (
          <HeaderTooltip label="清空">
            <button
              type="button"
              className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-muted-foreground hover:text-foreground"
              aria-label="清空搜索"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onChange('')}
            >
              <X className="size-3.5" />
            </button>
          </HeaderTooltip>
        ) : (
          <span className="pointer-events-none absolute inset-y-0 right-0 flex w-8 items-center justify-center text-muted-foreground">
            <Search className="size-3.5" />
          </span>
        )}
      </div>
    </HeaderTooltip>
  );
}
