## Why

宽屏下现在是「侧栏(w-56:工作空间列表 + 视图导航) | 看板(产出列表等) | 预览」三栏。
侧栏与看板都是「选东西」的导航面,分成两栏既占横向空间(预览打开时左侧合计 42rem),
视线也要在两栏间来回跳。参考 Axhub-make 的侧边栏:顶部切换项目、一排视图 tab、下面直接是树,
把两栏合并为一栏,预览拿到更多宽度。

## What Changes

- 宽屏左侧只剩**一栏导航栏**(固定 28rem,即现在预览打开时看板的宽度),自上而下:
  1. 顶栏(h-16,与阅读器顶栏底边齐平):工作空间切换下拉(显示当前工作空间名,下拉里列出全部工作空间、
     每项带「设置」入口、目录丢失标橙;末尾「新建」)+ 工作空间根路径(mono 小字,截断)+ 收起按钮。
  2. 视图 tab 行:输入资料 / 产出文档 / 视觉呈现(取代原侧栏「视图」区)。
  3. 现有面板内容(InputPanel / OutputPanel / VisualPanel)原样放入,纵向滚动。
  4. 底栏:主题、刷新、帮助、更新于、版本(原侧栏底部那组,收起按钮移到顶栏)。
- 右侧始终是预览区(flex-1)。**没打开文件时显示空态**(提示从左侧选一份文件,帮助入口),不再让看板铺满全宽。
- 预览「向左展开」、侧栏收起为贴边工具条(SidebarRail)两种既有行为保留。
- 窄屏 <900:导航栏全屏(就是原来的看板位置),工作空间切换与视图 tab 都在它自己的顶部,
  不再需要抽屉侧栏与常驻贴边工具条;预览仍是全屏浮层。
- 面板里按视口断点写的网格(`sm:/md:/lg:grid-cols-*`)改成按容器宽度(Tailwind v4 `@container`),
  否则在 28rem 栏里会按大屏排出挤压的多列。
- 面板自带的大标题行(如「产出列表」「输入列表」)保留与否由实现判断:视图 tab 已表明当前视图时可以去掉标题文字,
  但标题行上的工具按钮(视图切换、排序、筛选、搜索、刷新 schema 等)必须保留。

## 不变

- 不动 `src/server/**`、`bin/cli.mjs`、`src/app/lib/api.ts`;不新增任何写入能力。
- `View` 路由键(`input` / `output` / `prototypes`)、localStorage 键(`aispace-kanban:sidebar-rail` 等)不变,
  用户的「上次视图 / 收起状态」不丢。
- 配色只用既有令牌;orange 只给「目录丢失」等需要注意的状态。

## Impact

- `src/app/App.tsx`(布局主体、SidebarBody 拆分)
- 可能新建 `src/app/components/WorkspaceSwitcher.tsx`、`src/app/components/PreviewEmpty.tsx`
- `InputPanel.tsx` / `ShowcaseCard.tsx` 等含视口断点网格的组件
- `SidebarRail.tsx`(仅宽屏收起态使用)
- `HelpPanel` 帮助文案中描述侧栏 / 看板布局的段落同步
