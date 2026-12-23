import { CircleHelp, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * 宽屏右侧没有打开文件 / 帮助时的空态。
 *
 * 导航栏保持固定宽度，这里只提示从左侧选一份文件 —— 不再把列表铺满全宽，
 * 那会和左侧导航里的清单重复。只用语义令牌，深浅主题自动成立。
 */
export function PreviewEmpty({ onOpenHelp }: { onOpenHelp: () => void }) {
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <FileText className="size-8 text-muted-foreground/50" aria-hidden />
      <p className="text-sm text-muted-foreground">从左侧选一份文件，在这里预览</p>
      <p className="text-xs text-muted-foreground/80">
        也可以先看看帮助，了解看板怎么用。
      </p>
      <Button variant="outline" size="sm" onClick={onOpenHelp}>
        <CircleHelp className="size-3.5" />
        查看帮助
      </Button>
    </div>
  );
}
