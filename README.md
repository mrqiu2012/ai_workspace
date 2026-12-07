# 项目工作台

在浏览器中管理本机的应用和游戏。可以启动或停止项目、检查磁盘占用、核对 Git 变更、打包和发布。当前为测试版。

## 下载安装

[打开 GitHub 下载页](https://github.com/mrqiu2012/ai_workspace/releases/tag/v0.1.0-beta.1)，在 **Assets** 中选择与电脑匹配的文件。安装包已内置 Node.js 和页面资源，解压后即可启动。

| 电脑 | 下载文件 | 启动方式 |
| --- | --- | --- |
| Mac（Apple 芯片） | `ProjectWorkbench-darwin-arm64.zip` | 解压，将「项目工作台」拖入「应用程序」，双击打开 |
| Mac（Intel 芯片） | `ProjectWorkbench-darwin-x64.zip` | 同上 |
| Windows（x64） | `ProjectWorkbench-win32-x64.zip` | 完整解压，双击文件夹中的 `Open Workbench.cmd` |
| Linux（x64） | `ProjectWorkbench-linux-x64.tar.gz` | 解压后在文件夹中运行 `./open-workbench` |

启动后会打开浏览器。服务仅监听本机回环地址，默认端口为 4787。macOS 安装包尚未公证，系统可能会提示确认打开。

- **模拟运行**：点击「扫描项目」即可体验。使用内置演示数据，无需登录 Codex。
- **真实运行**：请先在本机安装并登录 Codex CLI。工作台使用当前用户登记的项目；Git 操作还需要 Git。运行、打包和发布会用到各项目自己的工具与配置。个人配置由使用者在本机提供。

## 从源码运行

安装 Node.js 22.12 或更高版本。下载并解压 GitHub 的源码 ZIP，在包含 `package.json` 的目录运行：

```sh
npm ci
npm start
```

首次启动会构建页面并自动打开浏览器。更新源码后运行 `npm run build` 再启动。扫描结果及运行状态默认保存到当前用户主目录的 `.project-workbench`。

遇到问题可在 [GitHub Issues](https://github.com/mrqiu2012/ai_workspace/issues) 反馈。
