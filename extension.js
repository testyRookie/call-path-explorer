const vscode = require('vscode');

const directions = {
    incoming: { command: 'vscode.provideIncomingCalls', target: 'from', label: 'Callers' },
    outgoing: { command: 'vscode.provideOutgoingCalls', target: 'to', label: 'Callees' },
};

class CallTree {
    constructor() {
        this.changed = new vscode.EventEmitter();
        this.onDidChangeTreeData = this.changed.event;
    }

    setRoot(root) {
        this.root = root;
        this.changed.fire();
    }

    async getChildren(node) {
        if (!node) return this.root ? [this.root] : [];
        try {
            const { command, target } = directions[node.direction];
            const calls = await vscode.commands.executeCommand(command, node.item);
            return (calls ?? []).map(call => ({ item: call[target], direction: node.direction, parent: node }));
        } catch (error) {
            vscode.window.showErrorMessage(`Caller Explorer could not load calls: ${error.message ?? error}`);
            return [];
        }
    }

    getParent(node) {
        return node.parent;
    }

    getTreeItem(node) {
        const { item } = node;
        const row = new vscode.TreeItem(item.name, vscode.TreeItemCollapsibleState.Collapsed);
        const location = `${vscode.workspace.asRelativePath(item.uri)}:${item.selectionRange.start.line + 1}`;
        row.description = item.detail || location;
        row.tooltip = `${item.name}\n${location}`;
        row.command = {
            command: 'callerExplorer.openDefinition',
            title: 'Open Function Definition',
            arguments: [item],
        };
        return row;
    }
}

function activate(context) {
    const tree = new CallTree();
    const view = vscode.window.createTreeView('callerExplorer.calls', { treeDataProvider: tree });
    let latestQuery = 0;

    async function showCalls(direction) {
        const query = ++latestQuery;
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showInformationMessage('Open a C/C++ source file and place the cursor on a function.');
            return;
        }
        try {
            const items = await vscode.commands.executeCommand(
                'vscode.prepareCallHierarchy', editor.document.uri, editor.selection.active,
            );
            if (query !== latestQuery) return;
            if (!items?.length) {
                vscode.window.showInformationMessage('No call hierarchy found. Check the cursor position and whether clangd or another provider is ready.');
                return;
            }
            let item = items[0];
            if (items.length > 1) {
                const selected = await vscode.window.showQuickPick(items.map(candidate => ({
                    label: candidate.name,
                    description: candidate.detail,
                    detail: `${vscode.workspace.asRelativePath(candidate.uri)}:${candidate.selectionRange.start.line + 1}`,
                    item: candidate,
                })), { placeHolder: 'Select a function' });
                if (!selected || query !== latestQuery) return;
                item = selected.item;
            }
            const root = { item, direction };
            view.description = directions[direction].label;
            tree.setRoot(root);
            await view.reveal(root, { select: true, expand: true, focus: true });
        } catch (error) {
            if (query === latestQuery) {
                vscode.window.showErrorMessage(`Caller Explorer could not open the call hierarchy: ${error.message ?? error}`);
            }
        }
    }

    context.subscriptions.push(
        tree.changed,
        view,
        vscode.commands.registerCommand('callerExplorer.incoming', () => showCalls('incoming')),
        vscode.commands.registerCommand('callerExplorer.outgoing', () => showCalls('outgoing')),
        vscode.commands.registerCommand('callerExplorer.openDefinition', async item => {
            await vscode.window.showTextDocument(item.uri, { selection: item.selectionRange, preview: true });
        }),
    );
}

module.exports = { activate };
