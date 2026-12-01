const vscode = require('vscode');

const directions = {
    incoming: { command: 'vscode.provideIncomingCalls', target: 'from', label: 'Callers', step: -1 },
    outgoing: { command: 'vscode.provideOutgoingCalls', target: 'to', label: 'Callees', step: 1 },
};

function location(item) {
    return `${vscode.workspace.asRelativePath(item.uri)}:${item.selectionRange.start.line + 1}`;
}

function createGraph(item, direction, editorColumn, query, render) {
    const nodes = new Map();

    function addNode(candidate) {
        const { start, end } = candidate.selectionRange;
        const id = JSON.stringify([candidate.uri.toString(), start.line, start.character, end.line, end.character, candidate.name]);
        if (!nodes.has(id)) nodes.set(id, { id, item: candidate, status: 'idle', neighbors: [] });
        return nodes.get(id);
    }

    const root = addNode(item);

    function snapshot() {
        const visible = [{ node: root, rank: 0 }];
        const seen = new Set([root.id]);
        const edges = [];
        for (const { node, rank } of visible) {
            if (node.status !== 'expanded') continue;
            for (const neighbor of node.neighbors) {
                edges.push(direction.step < 0 ? [neighbor.id, node.id] : [node.id, neighbor.id]);
                if (seen.has(neighbor.id)) continue;
                seen.add(neighbor.id);
                visible.push({ node: neighbor, rank: rank + direction.step });
            }
        }
        return {
            query, root: root.id, label: direction.label, edges,
            nodes: visible.map(({ node, rank }) => ({
                id: node.id, rank, status: node.status,
                name: node.item.name, detail: location(node.item),
            })),
        };
    }

    async function toggle(id) {
        const node = nodes.get(id);
        if (!node || node.status === 'loading' || node.status === 'empty') return;
        if (node.neighbors.length) {
            node.status = node.status === 'expanded' ? 'collapsed' : 'expanded';
            render();
            return;
        }
        node.status = 'loading';
        render();
        try {
            const calls = await vscode.commands.executeCommand(direction.command, node.item);
            node.neighbors = Array.from(new Set((calls ?? []).map(call => addNode(call[direction.target]))));
            node.status = node.neighbors.length ? 'expanded' : 'empty';
        } catch (error) {
            node.status = 'error';
            vscode.window.showErrorMessage(`Caller Explorer could not load calls: ${error.message ?? error}`);
        }
        render();
    }

    return {
        query, snapshot, toggle,
        expandRoot: () => toggle(root.id),
        async open(id) {
            const node = nodes.get(id);
            if (!node) return;
            try {
                await vscode.window.showTextDocument(node.item.uri, {
                    viewColumn: editorColumn, selection: node.item.selectionRange, preview: true,
                });
            } catch (error) {
                vscode.window.showErrorMessage(`Caller Explorer could not open the function: ${error.message ?? error}`);
            }
        },
    };
}

function configureWebview(context, webview) {
    webview.options = {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
    };
    const asset = name => webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', name));
    webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="${asset('graph.css')}">
    <script src="${asset('graph.js')}" defer></script>
    <title>Call graph</title>
</head>
<body>
    <p id="empty">Run Show Callers or Show Callees on a function.</p>
    <main id="graph" aria-label="Call graph">
        <canvas aria-hidden="true"></canvas>
        <div id="columns"></div>
    </main>
</body>
</html>`;

}

function activate(context) {
    let latestQuery = 0;
    let view;
    let graph;
    let ready = false;

    function render() {
        if (ready) void view.webview.postMessage(graph?.snapshot() ?? { nodes: [], edges: [] });
    }

    const provider = {
        resolveWebviewView(resolvedView) {
            view = resolvedView;
            ready = false;
            const messages = view.webview.onDidReceiveMessage(async message => {
                if (message?.action === 'ready') {
                    ready = true;
                    render();
                    return;
                }
                if (!graph || message?.query !== graph.query) return;
                if (message.action === 'toggle') await graph.toggle(message.id);
                if (message.action === 'open') await graph.open(message.id);
            });
            resolvedView.onDidDispose(() => {
                messages.dispose();
                if (view === resolvedView) {
                    ready = false;
                    view = undefined;
                }
            });
            configureWebview(context, resolvedView.webview);
        },
    };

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
            const current = createGraph(item, directions[direction], editor.viewColumn, query, () => {
                if (graph === current) render();
            });
            graph = current;
            await vscode.commands.executeCommand('callerExplorer.graph.focus');
            if (graph === current) {
                render();
                await current.expandRoot();
            }
        } catch (error) {
            if (query === latestQuery) {
                vscode.window.showErrorMessage(`Caller Explorer could not open the call hierarchy: ${error.message ?? error}`);
            }
        }
    }

    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider('callerExplorer.graph', provider),
        vscode.commands.registerCommand('callerExplorer.incoming', () => showCalls('incoming')),
        vscode.commands.registerCommand('callerExplorer.outgoing', () => showCalls('outgoing')),
    );
}

module.exports = { activate };
