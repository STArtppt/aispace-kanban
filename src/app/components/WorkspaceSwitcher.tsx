import { useState, type RefObject } from 'react';
import { AlertTriangle, Check, ChevronDown, Plus, Settings2 } from 'lucide-react';
import { CreateWorkspaceDialog } from '@/components/CreateWorkspaceDialog';
import { HeaderIconButton } from '@/components/Primitives';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { Project } from '@/lib/api';
import { cn } from '@/lib/utils';

/**
 * 导航栏顶部的「工作空间切换」下拉：当前工作空间名 + 全部已登记工作空间。
 *
 * 每项右侧带设置入口（点设置只开工作空间设置，不切换）；目录丢失的项上橙色警示图标。
 * 末尾「新建」先关菜单再开对话框 —— 两者都是浮层，叠在一起会被菜单的焦点管理抢走。
 */
export function WorkspaceSwitcher({
  projects,
  activeId,
  fallbackName,
  onSelect,
  onSettings,
  onProjectAdded,
  anchorRef,
}: {
  projects: Project[];
  activeId: string;
  /** 登记表还没加载完 / 找不到当前项时的兜底标题 */
  fallbackName?: string;
  onSelect: (id: string) => void;
  onSettings: (project: Project) => void;
  onProjectAdded: (id: string) => void | Promise<void>;
  /** 下拉锚在顶栏下方，不盖住根路径 */
  anchorRef?: RefObject<HTMLElement | null>;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const active = projects.find((project) => project.id === activeId);
  const activeBroken = Boolean(active?.status && !active.status.ok);
  const label =
    active?.name ||
    fallbackName ||
    (projects.length ? '选择工作空间' : '还没有登记工作空间');

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label="切换工作空间"
              className={cn(
                'flex min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 py-[3px] text-left transition-colors hover:bg-accent',
                '-ml-1.5',
              )}
            />
          }
        >
          {activeBroken ? (
            <AlertTriangle className="size-4 shrink-0 text-destructive" />
          ) : null}
          <span className="font-display min-w-0 truncate text-base leading-tight" title={label}>
            {label}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </DropdownMenuTrigger>

        <DropdownMenuContent
          anchor={anchorRef}
          side="bottom"
          align="start"
          sideOffset={6}
          alignOffset={12}
          className="w-72 max-w-[calc(100vw-1.5rem)]"
        >
          {projects.length ? (
            <div className="flex max-h-64 flex-col gap-0.5 overflow-y-auto">
              {projects.map((project) => {
                const broken = Boolean(project.status && !project.status.ok);
                const current = project.id === activeId;
                return (
                  <div key={project.id} className="flex items-center gap-0.5">
                    <DropdownMenuItem
                      className={cn(
                        'min-w-0 flex-1',
                        current && 'bg-selected font-medium data-highlighted:bg-selected',
                      )}
                      title={broken ? `目录找不到了：${project.root}` : project.root}
                      onClick={() => {
                        setMenuOpen(false);
                        onSelect(project.id);
                      }}
                    >
                      {broken ? (
                        <AlertTriangle className="size-3.5 text-destructive!" />
                      ) : null}
                      <span className="min-w-0 flex-1 truncate">{project.name}</span>
                      {broken ? (
                        <span className="shrink-0 text-[11px] font-normal text-destructive">
                          目录丢失
                        </span>
                      ) : null}
                      {current ? <Check className="size-3.5" /> : null}
                    </DropdownMenuItem>
                    <HeaderIconButton
                      label="工作空间设置"
                      side="right"
                      className="size-7 shrink-0 text-muted-foreground"
                      onClick={() => {
                        setMenuOpen(false);
                        onSettings(project);
                      }}
                    >
                      <Settings2 className="size-3.5" />
                    </HeaderIconButton>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">还没有登记工作空间</p>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              setMenuOpen(false);
              setCreateOpen(true);
            }}
          >
            <Plus />
            新建
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <CreateWorkspaceDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onDone={(id) => {
          setCreateOpen(false);
          void onProjectAdded(id);
        }}
      />
    </>
  );
}
