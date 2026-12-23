## 1. 实现(coder)

- [x] 1.1 新建 `WorkspaceSwitcher.tsx`:基于 `components/ui/dropdown-menu`,列工作空间(选中标记、目录丢失橙色图标、设置入口)+「新建」(复用 `CreateWorkspaceDialog`,注意下拉关闭后对话框仍能打开)
- [x] 1.2 `App.tsx` 重排布局:删掉独立 `nav` 侧栏与窄屏抽屉;导航栏 = 顶栏(切换器 + 根路径 + 收起)/ 视图 tab / 面板滚动区 / 底栏;宽度固定 28rem,预览 flex-1;保留收起(SidebarRail,仅宽屏)、预览向左展开、进出场动画
- [x] 1.3 无预览时右侧空态组件(`PreviewEmpty.tsx`):一句提示 + 帮助入口,只用语义令牌
- [x] 1.4 窄屏:导航栏全屏,预览全屏浮层;去掉抽屉与窄屏常驻工具条(相关 state 如 `navOpen` 一并清掉)
- [x] 1.5 面板网格改容器断点(`InputPanel` 721 行附近、`ShowcaseCard` 104 行等;`grep -n "sm:grid-cols\|md:grid-cols\|lg:grid-cols\|xl:grid-cols" src/app/components`)
- [x] 1.6 面板标题行在窄栏不溢出:标题文字可去,工具按钮全部保留;产出文档的分组 tab 溢出时横向滚动而不是换行挤压
- [x] 1.7 `HelpPanel` 中描述侧栏 / 看板布局的文案同步
- [x] 1.8 `pnpm typecheck` + `pnpm build` 绿

## 2. 审查(qa)

- [x] 2.1 代码审查:无 `src/server/**` / `api.ts` 改动;无硬编码色值;localStorage 键与 View 键未改;没有残留死代码 / 未用 state
- [x] 2.2 跑 `pnpm typecheck`、`pnpm build`、`pnpm test:capabilities`

## 3. 界面验证(observer,浏览器开 5180)

- [x] 3.1 宽屏 1440 与 1000:三个视图、切换工作空间、设置、新建、收起/展开、预览开合与向左展开、深色模式
- [x] 3.2 窄屏 600:导航全屏、切换器、打开文件浮层与关闭
- [x] 3.3 控制台无报错

## 4. 发布(builder,leader 确认后)

- [x] 4.1 `pnpm build:npm`、`pnpm pack:npm && pnpm smoke:npm`
- [x] 4.2 leader 提交、推 github、打 `v0.0.9` tag

## 5. 第二轮(用户补充,见 design.md)

- [x] 5.1 一级视图 tab 改分段控件(design A)
- [x] 5.2 工具行:搜索左置、展开拉通覆盖右侧图标(design B)
- [x] 5.3 二级 tab → 根节点树:输入资料 / 产出文档 / 视觉呈现三处(design C),含展开持久化与旧键迁移、搜索时展开、专属操作挪到节点行
- [x] 5.4 qa 第一轮打回三项(design D)
- [x] 5.5 observer 第一轮取消、第二轮起问题已并入返工
- [x] 5.6 `templates/help.md` 中「tab」说法同步成根节点(第 4、6 章等)
- [x] 5.7 `pnpm typecheck` + `pnpm build` 绿
