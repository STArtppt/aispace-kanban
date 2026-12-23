import { useEffect, useState } from 'react';
import { useOpenNodes } from '@/hooks/useOpenNodes';
import { Globe, MonitorPlay } from 'lucide-react';
import { TreeRootNode } from '@/components/TreeRootNode';
import { PrototypePanel } from '@/components/PrototypePanel';
import { ReferencePanel } from '@/components/ReferencePanel';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useCaptureJob } from '@/hooks/useCaptureJob';
import { useProtoSyncJob, useWebIngestJob } from '@/hooks/useIngestJob';
import { api, type FileItem, type Scan } from '@/lib/api';

type VisualNode = 'reference' | 'prototype';

/** 根节点展开状态的新键；旧键只用来给默认展开项，不再写入 */
const OPEN_KEY = 'aispace-kanban:visual-open';
const LEGACY_TAB_KEY = 'aispace-kanban:visual-tab';
const NODE_KEYS: readonly VisualNode[] = ['reference', 'prototype'];

/**
 * 「视觉呈现」视图的壳：参考 / 原型两个根节点。
 * 以后加视频、幻灯片就是在 visualization/ 下再开一个子目录、这里再加一个节点。
 */
export function VisualPanel({
  scan,
  openPath,
  onOpen,
}: {
  scan: Scan;
  /** 原型资料在阅读器里打开时高亮对应行 */
  openPath?: string;
  onOpen?: (file: FileItem) => void;
}) {
  const { open: openNodes, toggle: toggleNode } = useOpenNodes<VisualNode>({
    storageKey: OPEN_KEY,
    legacyTabKey: LEGACY_TAB_KEY,
    validKeys: NODE_KEYS,
    fallbackKeys: ['reference'],
  });
  // 采集任务的状态提到这一层：服务端一个工作空间只允许一轮，
  // 两个节点各存一份的话第二处会撞 409 却显示成「没反应」
  const capture = useCaptureJob(scan.project.id);
  const protoSync = useProtoSyncJob(scan.project.id);
  const canInbox = scan.references?.canInbox === true;
  const webIngest = useWebIngestJob(scan.project.id, canInbox);
  // GET /pick-directory 在非环回时 available=false，写入口（采集、收件箱刷新）一起藏掉
  const [canMutate, setCanMutate] = useState(false);
  useEffect(() => {
    let alive = true;
    void api
      .pickDirectoryAvailable()
      .then((data) => {
        if (alive) setCanMutate(Boolean(data.available));
      })
      .catch(() => {
        if (alive) setCanMutate(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const referenceCount = scan.references?.items.length;
  // 按原型计数：被同步原型并入的 zip / 重复卡片不重复算
  const prototypeCount = scan.prototypes.items.filter((item) => !item.groupedInto).length;
  const referenceOpen = openNodes.includes('reference');
  const prototypeOpen = openNodes.includes('prototype');

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ScrollArea className="min-h-0 w-full flex-1" viewportClassName="px-3 pt-2 pb-3">
        <div className="@container flex min-w-0 flex-col gap-1">
          <section className="flex min-w-0 flex-col">
            <TreeRootNode
              label="参考"
              icon={Globe}
              count={referenceCount}
              open={referenceOpen}
              onToggle={() => toggleNode('reference')}
            />
            {referenceOpen ? (
              <div className="min-w-0 pt-1 pl-[50px]">
                <ReferencePanel
                  references={scan.references}
                  capture={capture}
                  webIngest={webIngest}
                  canMutate={canMutate}
                />
              </div>
            ) : null}
          </section>

          <section className="flex min-w-0 flex-col">
            <TreeRootNode
              label="原型"
              icon={MonitorPlay}
              count={prototypeCount}
              open={prototypeOpen}
              onToggle={() => toggleNode('prototype')}
            />
            {prototypeOpen ? (
              <div className="min-w-0 pt-1 pl-[50px]">
                <PrototypePanel
                  prototypes={scan.prototypes}
                  capture={capture}
                  protoSync={protoSync}
                  openPath={openPath}
                  onOpen={onOpen}
                />
              </div>
            ) : null}
          </section>
        </div>
      </ScrollArea>
    </section>
  );
}
