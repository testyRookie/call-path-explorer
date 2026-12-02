# Call Path Explorer

Call Path Explorer 在 VS Code 的底部 **Call Path Explorer** 面板中显示 C/C++ 函数的有向调用图。**Show Callers** 显示谁调用了当前函数，**Show Callees** 显示当前函数调用了谁。两种查询都以选中函数为最左侧根节点，箭头从左向右表示查询路径。Caller 模式向右显示调用者，Callee 模式向右显示被调用者。点击 `+` 展开调用关系，点击 `−` 收起，再次展开会复用已查询的结果。节点首行显示函数名，下方按文件分组列出调用点，每个调用点独占一行。点击行号跳转到对应调用处，同一行有多个调用时会显示列号。根节点及缺少调用点的节点显示函数位置。用 VS Code 的 **Toggle Panel** 命令（Windows 默认 `Ctrl+J`）可隐藏或恢复面板。不同路径中的同一函数各自显示。同一分支遇到递归时以虚线指向末端节点。点击函数名可以跳转并高亮源码中的函数名。运行查询时也会高亮选中的函数名。右键点击节点后选择 **Highlight Node** 可高亮，支持同时高亮多个节点。选择 **Remove Highlight** 可取消对应节点的高亮。

## 运行

1. 使用 VS Code 1.85 或更新版本打开本仓库。安装 [vscode-clangd](https://marketplace.visualstudio.com/items?itemName=llvm-vs-code-extensions.vscode-clangd)，并确保扩展能找到 clangd 可执行文件。
2. 按 `F5`，选择 **Run Call Path Explorer**。在新开的 Extension Development Host 中打开 `call_chain.cpp`。
3. 将光标放在 `middle` 的函数定义上，右键选择 **Show Callers** 或 **Show Callees**。也可以从命令面板运行 `Call Path Explorer: Show Callers` 和 `Call Path Explorer: Show Callees`。

插件使用 VS Code 的 Call Hierarchy API。Microsoft C/C++ 等扩展可以在为当前文件提供相应调用层级时接入，实际结果取决于语言服务。首版没有集成 cscope。对使用自定义包含路径或编译参数的项目，请按 clangd 的项目配置提供 `compile_commands.json`。

## 验收示例

每次成功执行 **Show Callers** 或 **Show Callees**，底部面板都会新建并选中一个标签页，包括重复查询同一个函数。点击标签标题可切换，点击 `×` 可关闭。切回时会恢复该调用图的展开状态、节点高亮和滚动位置。关闭当前标签后会选中右侧相邻标签，右侧没有标签时会选中左侧相邻标签。

| 操作 | 预期结果 |
| --- | --- |
| 在 `middle` 上运行 **Show Callers** | 显示 `middle → top`，在 `top` 上点击 `+` 后显示 `middle → top → main` |
| 在 `middle` 上运行 **Show Callees** | 显示 `middle → leaf` |
| 点击 `middle` 上的 `−`，再点 `+` | 隐藏调用边和分支，再恢复已展开的关系 |
| 在 `topper` 上运行 **Show Callees**，并展开 `middle` | 同时显示 `topper → leaf` 和 `topper → middle → leaf`，两个 `leaf` 节点各自列出所在路径的调用点 |
| 点击函数名 `leaf` | 跳到 `leaf` 的函数位置 |
| 在空白行运行任一命令 | 无调用层级时显示提示 |
| 先后运行两种查询，在第一个标签展开分支，再来回切换 | 两张图都保留，各自显示原来的展开状态 |
| 点击当前标签的 `×` | 当前标签关闭并切换到相邻标签，关闭最后一个后显示空白提示 |

开发进度见 [PROJECT.md](PROJECT.md)。
