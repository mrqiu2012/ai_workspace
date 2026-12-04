# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

Build app UI in `src/`. Keep `.openai/hosting.json`, `worker/index.js`, `scripts/prepare-sites-build.mjs`, and `tests/sites-worker.test.mjs` intact so the same local prototype can be handed to Sites. Before a Sites handoff, run `npm run build` and `npm run test:sites`; the build must leave `dist/client/index.html`, `dist/server/index.js`, and `dist/.openai/hosting.json`.

项目首页采用用户选定的第二张卡片方案：浅灰底、白卡三列、顶部横向分类、黑色选中线。配色以用户最后提供的卡片参考图为准：中性浅灰背景、白卡、黑色按钮、浅灰标签，项目图标沿用各自颜色。首页采用紧凑字号：桌面卡片项目名最大 22px，分类导航 15px，状态文字 14px；手机项目名 17px。完整目录、日志和验证详情放在项目内页。

Git 相关功能统一放在一级导航「Git 工作区」。桌面左栏查看分支及 worktree，右栏「整理与合并代码」只需点一次「开始」，进度、合并结果和未核对清单均在右栏展示。手机按同一顺序纵向排列。由模拟 Agent 自动发现来源、安排步骤并对账，页面优先展示仍未核对的代码。将代码处置和预计可清理的分支、工作树列在同一份方案中，用户一次确认。完成核对后按先前确认的对象复查，条件变化则跳过。

版本交付按 Agent 扫描到的操作设置入口。纯网站展示支持的打包和部署；有客户端更新渠道时分别显示「发布客户端更新」和支持的「部署服务端」。产物按类型进入相应流程；源码部署默认使用当前工作区。每个操作页面只显示自己的输入、主按钮和结果。

「目录与磁盘」采用左右两栏，左侧是目录树与占用，右侧是独立的清理流程卡片；手机上按此顺序上下排列。浏览目录时只更新目录占用和所选范围。点击「检测清理建议」后展示建议清理与保留的路径、理由及预计释放量，再由用户确认一次；完成后原页刷新占用，显示实际释放量及跳过的路径和原因。

运行信息页的本地和服务器卡片等宽等高，按相同顺序展示服务状态、可打开的访问地址和运行版本。技术详情通过 Agent 调用记录查看。

应用项目默认打开「概览」，集中显示项目目录、磁盘、Git、服务和最近交付，概览的运行信息卡直接提供本地服务及正式环境的访问链接；具体操作留在对应标签页。

应用各标签页统一卡片间距和标题对齐。默认只展示当前状态、必要操作及待处理结果；分支文件、历史交付和详细回执按需展开。

应用操作页面及项目扫描只提供操作和必要输入，由模拟 Agent 复查状态并显示结果。故障、资源占用和验证结论均不作为用户选项。

安装版首页只展示有真实工程或正式产品材料佐证的项目。Codex 登记路径只作为发现线索；测试、Demo、示例、临时目录、会话目录、构建产物和历史副本均排除。项目卡片直接显示从实际文件提取的一句话说明，概览显示说明来源。

本机项目卡片和概览标题优先显示项目自有图标；缺失或加载失败时用项目名首字母或中文短文字，同一项目保持一致。

安装版首页提供「全部、应用、游戏、自媒体」四个分类，按真实工程和制作材料自动归类。自媒体以单期选题为单位，横竖版、稿件、封面和成片属于同一期，选题室及共用素材不单列为期。

自媒体卡片及选题概览优先展示本期实际横版封面，保留完整画面；未找到可用横版封面时沿用文字标识。同一目录内有多期时按选题匹配封面。

所有项目卡片与概览中的项目说明使用简体中文。优先采用项目自带的中文简介，英文说明在本机翻译。项目名称、品牌、技术名词及来源文件路径保留原名。

首页项目卡片在同一屏宽下跨行、跨分类等高，图标与横版封面共用固定展示区域，标题、说明和底部入口对齐。

每次从首页进入真实项目都重新扫描该项目；切换标签页复用这次扫描，手动刷新只扫描当前项目。应用详情保留概览、目录与磁盘、Git 工作区、运行信息、版本交付。概览和运行信息始终提供本地运行入口；点击后由本机 Agent 识别启动方式并核验实际地址。

应用项目概览的工作区卡提供本地 Git 提交入口，提交前可核对目标分支、文件范围及说明，完成后显示实测提交号。

概览与运行信息的「服务器服务」卡片始终提供「检测」按钮，手动检测由本机 Agent 查找当前项目的正式访问地址并标注文件依据。

「检测清理建议」点击后调用本机 Codex 做只读分析，显示建议、依据与实际调用记录；确认后按已核对的文件清单执行。

Git 工作区在当前项目尚未建库时提供「新建 Git 仓库」。原地初始化后刷新状态，首次提交由用户在概览中发起。

「清理空间」的检测范围与下方「检测清理建议」按钮之间保留 12px 间距。
