# Caller Explorer

Caller Explorer 在 VS Code 的资源管理器中显示 C/C++ 函数的调用树。**Show Callers** 显示谁调用了当前函数，**Show Callees** 显示当前函数调用了谁。展开节点可以继续查询下一层，点击节点可以跳转到语言服务返回的函数位置。

## 运行

1. 使用 VS Code 1.85 或更新版本打开本仓库。安装 [vscode-clangd](https://marketplace.visualstudio.com/items?itemName=llvm-vs-code-extensions.vscode-clangd)，并确保扩展能找到 clangd 可执行文件。
2. 按 `F5`，选择 **Run Caller Explorer**。在新开的 Extension Development Host 中打开 `call_chain.cpp`。
3. 将光标放在 `middle` 的函数定义上，右键选择 **Show Callers** 或 **Show Callees**。也可以从命令面板运行 `Caller Explorer: Show Callers` 和 `Caller Explorer: Show Callees`。

插件使用 VS Code 的 Call Hierarchy API。Microsoft C/C++ 等扩展可以在为当前文件提供相应调用层级时接入，实际结果取决于语言服务。首版没有集成 cscope。对使用自定义包含路径或编译参数的项目，请按 clangd 的项目配置提供 `compile_commands.json`。

## 验收示例

| 操作 | 预期结果 |
| --- | --- |
| 在 `middle` 上运行 **Show Callers** | 显示 `middle → top`，展开 `top` 后显示 `main` |
| 在 `middle` 上运行 **Show Callees** | 显示 `middle → leaf` |
| 点击 `leaf` | 跳到 `leaf` 的函数位置 |
| 在空白行运行任一命令 | 无调用层级时显示提示 |

开发进度见 [PROJECT.md](PROJECT.md)。
