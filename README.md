# Call Path Explorer

在 VS Code 中查看 C/C++ 函数的调用路径。遇到陌生函数时，用 **Show Callers** 追查谁调用了它，或用 **Show Callees** 查看它接下来调用了什么。两种查询都会在底部面板生成一张从左向右展开的调用图。

## 功能

- **双向查询**。以选中的函数为起点，按需逐层展开调用者或被调用者。收起后再次展开会复用已查询的结果，递归调用以虚线标出。同一个节点的直接调用超过 8 个时，使用节点上的 ‹ 和 › 翻页。
- **多标签页**。每次查询都会打开一个新标签，方便来回查看不同的调用路径。点击标签标题切换，点击 `×` 关闭。切回时会恢复分支展开状态、节点高亮和滚动位置。
- **源码跳转**。点击函数名跳到定义，点击节点中的行号跳到具体调用点。同一行有多个调用点时会显示列号。右键节点可高亮感兴趣的函数。
- **调用者过滤**。在 Caller 标签中按文件路径包含或排除分支，便于在大型项目里聚焦生产代码或测试代码。

## 安装与使用

1. 在 VS Code 1.85 或更新版本的扩展面板中搜索 **Call Path Explorer** 并安装。也可运行 **Extensions: Install from VSIX...** 安装下载的 VSIX。
2. 安装并配置支持 Call Hierarchy 的 C/C++ 语言服务，例如 clangd。使用自定义包含路径或编译参数的项目可为 clangd 提供 `compile_commands.json`。 [clangd 安装说明](https://clangd.llvm.org/installation.html)
3. 打开 C/C++ 源文件，将光标放在函数名上，然后右键选择 **Show Callers** 或 **Show Callees**。也可在命令面板中搜索 **Call Path Explorer** 找到这两个命令。
4. 在底部 **Call Path Explorer** 面板中点击节点上的 `+` 展开、`−` 收起。用 VS Code 的 **Toggle Panel** 命令可隐藏或恢复面板。

调用图来自当前语言服务。如果提示找不到调用层级，请确认光标位于函数名上、语言服务已就绪，并检查项目的编译配置。

## 按文件过滤调用者

**Files to include** 和 **Files to exclude** 用英文逗号分隔多个目录、文件名或 glob 模式，并匹配工作区相对路径。例如，包含框可填 `src, include, ./drivers/net`，排除框可填 `tests, **/*_test.cpp`。包含框匹配任意一项即可显示，排除框匹配任意一项即隐藏。支持 `*`、`**` 和 `?`，用 `./` 限定从工作区根目录匹配。

## 试用示例

打开仓库中的示例文件，在 `middle` 上运行 **Show Callers** 会看到 `middle → top`，展开 `top` 可继续追到 `main`。在同一函数上运行 **Show Callees** 会新建标签并显示 `middle → leaf`。 [示例源码](examples/call_chain.cpp)

## 开发与许可

克隆仓库后，用 VS Code 打开项目并按 `F5`，选择 **Run Call Path Explorer** 启动扩展开发宿主。运行 `npm run check` 可检查 JavaScript 语法。 [项目进度](PROJECT.md)

本项目采用 MIT 许可证。 [LICENSE](LICENSE)
