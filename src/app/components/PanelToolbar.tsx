import { useState, type ReactNode } from 'react';
import { ExpandableSearch } from '@/components/ExpandableSearch';

/**
 * 导航栏视图工具行：搜索在最左（点击从左侧拉通整行、覆盖右侧图标），
 * 右侧是其余全局操作。两条带工具行的视图共用这一套高度与对齐。
 */
export function PanelToolbar({
  query,
  onQueryChange,
  searchLabel,
  children,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  searchLabel: string;
  children: ReactNode;
}) {
  const [searchExpanded, setSearchExpanded] = useState(false);
  return (
    <div className="shrink-0 border-b border-border bg-background py-1.5 pr-3 pl-3.5">
      <div className="relative flex h-7 min-w-0 items-center">
        <ExpandableSearch
          variant="rail"
          value={query}
          onChange={onQueryChange}
          placeholder="按名称搜索…"
          aria-label={searchLabel}
          onExpandedChange={setSearchExpanded}
        />
        {/* 搜索拉通时覆盖右侧图标；置 inert 防止底层按钮仍被 Tab / 辅助技术触达 */}
        <div inert={searchExpanded} className="ml-auto flex shrink-0 items-center gap-1 pl-2">
          {children}
        </div>
      </div>
    </div>
  );
}
