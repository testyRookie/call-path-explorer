const vscode = require('vscode');

const directions = {
    incoming: { command: 'vscode.provideIncomingCalls', target: 'from', label: 'Callers', step: -1 },
    outgoing: { command: 'vscode.provideOutgoingCalls', target: 'to', label: 'Callees', step: 1 },
};

function location(item) {
    return `${vscode.workspace.asRelativePath(item.uri)}:${item.selectionRange.start.line + 1}`;
}

function layout(nodes, edges) {
    const outgoing = new Map(nodes.map(node => [node.id, []]));
    for (const edge of edges) outgoing.get(edge.from).push(edge);
    const visiting = new Set();
    const visited = new Set();
    const order = [];

    function visit(id) {
        visiting.add(id);
        for (const edge of outgoing.get(id)) {
            if (visiting.has(edge.to)) edge.back = true;
            else if (!visited.has(edge.to)) visit(edge.to);
        }
        visiting.delete(id);
        visited.add(id);
        order.push(id);
    }

    for (const node of nodes) {
        if (!visited.has(node.id)) visit(node.id);
    }
    const ranks = new Map(nodes.map(node => [node.id, 0]));
    for (const id of order.reverse()) {
        for (const edge of outgoing.get(id)) {
            if (!edge.back) ranks.set(edge.to, Math.max(ranks.get(edge.to), ranks.get(id) + 1));
        }
    }
    return ranks;
}

function createGraph(item, direction, editorColumn, query, render) {
    const nodes = new Map();
    const locations = new Map();

    function addLocation(uri, range) {
        const id = JSON.stringify([uri.toString(), range.start.line, range.start.character]);
        if (!locations.has(id)) locations.set(id, { uri, range });
        return id;
    }

    function addNode(candidate) {
        const { start, end } = candidate.selectionRange;
        const id = JSON.stringify([candidate.uri.toString(), start.line, start.character, end.line, end.character, candidate.name]);
        if (!nodes.has(id)) nodes.set(id, { id, item: candidate, status: 'idle', neighbors: new Map() });
        return nodes.get(id);
    }

    const root = addNode(item);

    function snapshot() {
        const visible = [root];
        const sites = new Map([[root.id, new Set()]]);
        const edges = [];
        for (const node of visible) {
            if (node.status !== 'expanded') continue;
            for (const [neighbor, callSites] of node.neighbors) {
                const [caller, callee] = direction.step < 0 ? [neighbor, node] : [node, neighbor];
                edges.push({ from: caller.id, to: callee.id });
                if (!sites.has(neighbor.id)) {
                    sites.set(neighbor.id, new Set());
                    visible.push(neighbor);
                }
                for (const id of callSites) sites.get(neighbor.id).add(id);
            }
        }
        const ranks = layout(visible, edges);
        return {
            query, root: root.id, label: direction.label, edges,
            nodes: visible.map(node => ({
                id: node.id, rank: ranks.get(node.id), status: node.status,
                name: node.item.name, detail: location(node.item), files: filesFor(node, sites.get(node.id)),
            })),
        };
    }

    function filesFor(node, sites) {
        const files = new Map();
        const ids = sites.size ? sites : [addLocation(node.item.uri, node.item.selectionRange)];
        for (const id of ids) {
            const { uri, range } = locations.get(id);
            const key = uri.toString();
            if (!files.has(key)) files.set(key, { path: vscode.workspace.asRelativePath(uri), points: [] });
            files.get(key).points.push({ id, line: range.start.line + 1, column: range.start.character + 1 });
        }
        for (const { points } of files.values()) {
            points.sort((a, b) => a.line - b.line || a.column - b.column);
        }
        return Array.from(files.values());
    }

    async function toggle(id) {
        const node = nodes.get(id);
        if (!node || node.status === 'loading' || node.status === 'empty') return;
        if (node.neighbors.size) {
            node.status = node.status === 'expanded' ? 'collapsed' : 'expanded';
            render();
            return;
        }
        node.status = 'loading';
        render();
        try {
            const calls = await vscode.commands.executeCommand(direction.command, node.item);
            const neighbors = new Map();
            for (const call of calls ?? []) {
                const neighbor = addNode(call[direction.target]);
                const callerUri = direction.step < 0 ? call.from.uri : node.item.uri;
                if (!neighbors.has(neighbor)) neighbors.set(neighbor, new Set());
                for (const range of call.fromRanges ?? []) {
                    neighbors.get(neighbor).add(addLocation(callerUri, range));
                }
            }
            node.neighbors = neighbors;
            node.status = neighbors.size ? 'expanded' : 'empty';
        } catch (error) {
            node.status = 'error';
            vscode.window.showErrorMessage(`Caller Explorer could not load calls: ${error.message ?? error}`);
        }
        render();
    }

    return {
        query, snapshot, toggle,
        expandRoot: () => toggle(root.id),
        async open(id, site) {
            const item = nodes.get(id)?.item;
            const target = site ? locations.get(site) : item && { uri: item.uri, range: item.selectionRange };
            if (!target) return;
            try {
                await vscode.window.showTextDocument(target.uri, {
                    viewColumn: editorColumn, selection: target.range, preview: true,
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
                if (message.action === 'open') await graph.open(message.id, message.site);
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
