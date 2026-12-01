const vscode = require('vscode');

const directions = {
    incoming: { command: 'vscode.provideIncomingCalls', target: 'from', label: 'Callers', step: -1 },
    outgoing: { command: 'vscode.provideOutgoingCalls', target: 'to', label: 'Callees', step: 1 },
};

function location(item) {
    return `${vscode.workspace.asRelativePath(item.uri)}:${item.selectionRange.start.line + 1}`;
}

function openGraph(context, item, direction, editorColumn) {
    const panel = vscode.window.createWebviewPanel(
        'callerExplorer.graph', `${direction.label}: ${item.name}`, vscode.ViewColumn.Beside,
        { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')] },
    );
    const nodes = new Map();
    const edges = new Map();
    let disposed = false;

    function addNode(candidate, rank) {
        const { start, end } = candidate.selectionRange;
        const id = JSON.stringify([candidate.uri.toString(), start.line, start.character, end.line, end.character, candidate.name]);
        if (!nodes.has(id)) nodes.set(id, { id, item: candidate, rank, status: 'idle' });
        return nodes.get(id);
    }

    const root = addNode(item, 0);
    function render() {
        if (disposed) return;
        void panel.webview.postMessage({
            root: root.id,
            label: direction.label,
            nodes: Array.from(nodes.values(), node => ({
                id: node.id, rank: node.rank, status: node.status,
                name: node.item.name, detail: location(node.item),
            })),
            edges: Array.from(edges.values()),
        });
    }

    async function expand(node) {
        if (node.status !== 'idle' && node.status !== 'error') return;
        node.status = 'loading';
        render();
        try {
            const calls = await vscode.commands.executeCommand(direction.command, node.item);
            if (disposed) return;
            for (const call of calls ?? []) {
                const neighbor = addNode(call[direction.target], node.rank + direction.step);
                const edge = direction.step < 0 ? [neighbor.id, node.id] : [node.id, neighbor.id];
                edges.set(JSON.stringify(edge), edge);
            }
            node.status = calls?.length ? 'loaded' : 'empty';
        } catch (error) {
            node.status = 'error';
            if (!disposed) vscode.window.showErrorMessage(`Caller Explorer could not load calls: ${error.message ?? error}`);
        }
        render();
    }

    const messages = panel.webview.onDidReceiveMessage(async message => {
        if (message?.action === 'ready') {
            render();
            await expand(root);
            return;
        }
        const node = nodes.get(message?.id);
        if (!node) return;
        if (message.action === 'expand') await expand(node);
        if (message.action === 'open') {
            try {
                await vscode.window.showTextDocument(node.item.uri, {
                    viewColumn: editorColumn,
                    selection: node.item.selectionRange,
                    preview: true,
                });
            } catch (error) {
                vscode.window.showErrorMessage(`Caller Explorer could not open the function: ${error.message ?? error}`);
            }
        }
    });
    panel.onDidDispose(() => {
        disposed = true;
        messages.dispose();
    });

    const asset = name => panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', name));
    panel.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${panel.webview.cspSource}; script-src ${panel.webview.cspSource};">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="${asset('graph.css')}">
    <script src="${asset('graph.js')}" defer></script>
    <title>Call graph</title>
</head>
<body>
    <header><h1>Call graph</h1><span>Arrows point from caller to callee.</span></header>
    <main id="graph" aria-label="Call graph">
        <canvas aria-hidden="true"></canvas>
        <div id="columns"></div>
    </main>
</body>
</html>`;
    return panel;
}

function activate(context) {
    let latestQuery = 0;
    let panel;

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
                    detail: location(candidate),
                    item: candidate,
                })), { placeHolder: 'Select a function' });
                if (!selected || query !== latestQuery) return;
                item = selected.item;
            }
            panel?.dispose();
            panel = openGraph(context, item, directions[direction], editor.viewColumn);
            const current = panel;
            current.onDidDispose(() => {
                if (panel === current) panel = undefined;
            });
        } catch (error) {
            if (query === latestQuery) {
                vscode.window.showErrorMessage(`Caller Explorer could not open the call hierarchy: ${error.message ?? error}`);
            }
        }
    }

    context.subscriptions.push(
        { dispose: () => panel?.dispose() },
        vscode.commands.registerCommand('callerExplorer.incoming', () => showCalls('incoming')),
        vscode.commands.registerCommand('callerExplorer.outgoing', () => showCalls('outgoing')),
    );
}

module.exports = { activate };
