const vscode = require('vscode');
const childrenPerPage = 8;

function pathPatterns(text) {
    const flags = process.platform === 'win32' ? 'i' : '';
    return text.split(',').map(value => value.trim()).filter(Boolean).map(value => {
        const path = value.replaceAll('\\', '/');
        const anchored = path.startsWith('./') || path.startsWith('/');
        const pattern = path.replace(/^(?:\.\/|\/)|\/+$/g, '');
        const source = pattern.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|\[\]]/g, token => {
            if (token === '**/') return '(?:.*/)?';
            if (token === '**') return '.*';
            if (token === '*') return '[^/]*';
            if (token === '?') return '[^/]';
            return '\\' + token;
        });
        return new RegExp((anchored ? '^' : '(?:^|/)') + source + '(?:/|$)', flags);
    });
}

const directions = {
    incoming: { command: 'vscode.provideIncomingCalls', target: 'from', label: 'Callers' },
    outgoing: { command: 'vscode.provideOutgoingCalls', target: 'to', label: 'Callees' },
};

function location(item) {
    return `${vscode.workspace.asRelativePath(item.uri)}:${item.selectionRange.start.line + 1}`;
}

function createGraph(item, direction, editorColumn, query, render, highlightFunction) {
    const nodes = new Map();
    const locations = new Map();
    let nextId = 0;

    function addLocation(uri, range) {
        const id = JSON.stringify([uri.toString(), range.start.line, range.start.character]);
        if (!locations.has(id)) locations.set(id, { uri, range });
        return id;
    }

    function functionKey(candidate) {
        const { start, end } = candidate.selectionRange;
        return JSON.stringify([candidate.uri.toString(), start.line, start.character, end.line, end.character, candidate.name]);
    }

    function addNode(candidate, parent, sites = new Set()) {
        const key = functionKey(candidate);
        const ancestors = new Set(parent?.ancestors);
        const recursive = ancestors.has(key);
        ancestors.add(key);
        const node = {
            id: String(nextId++), item: candidate, ancestors, recursive, sites,
            status: recursive ? 'empty' : 'idle', children: [], page: 0,
        };
        nodes.set(node.id, node);
        return node;
    }

    const root = addNode(item);

    function snapshot(filters = { include: [], exclude: [] }) {
        const visible = [{ node: root, rank: 0 }];
        const edges = [];
        let hidden = 0;
        for (const entry of visible) {
            const { node, rank } = entry;
            if (node.status !== 'expanded') continue;
            const matching = node.children.filter(child => {
                if (direction.target === 'from') {
                    const path = vscode.workspace.asRelativePath(child.item.uri, false).replaceAll('\\', '/');
                    if ((filters.include.length && !filters.include.some(pattern => pattern.test(path)))
                        || filters.exclude.some(pattern => pattern.test(path))) {
                        hidden++;
                        return false;
                    }
                }
                return true;
            });
            const pages = Math.ceil(matching.length / childrenPerPage);
            node.page = Math.min(node.page, Math.max(0, pages - 1));
            const start = node.page * childrenPerPage;
            if (pages > 1) entry.pagination = { page: node.page, pages, start, total: matching.length, end: Math.min(start + childrenPerPage, matching.length) };
            for (const child of matching.slice(start, start + childrenPerPage)) {
                edges.push({ from: node.id, to: child.id, recursive: child.recursive });
                visible.push({ node: child, rank: rank + 1 });
            }
        }
        return {
            query, root: root.id, label: direction.label, edges, hidden,
            nodes: visible.map(({ node, rank, pagination }) => ({
                id: node.id, rank, status: node.status, recursive: node.recursive,
                pagination,
                name: node.item.name, detail: location(node.item), files: filesFor(node, node.sites),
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
        if (node.children.length) {
            node.status = node.status === 'expanded' ? 'collapsed' : 'expanded';
            render();
            return;
        }
        node.status = 'loading';
        render();
        try {
            const calls = await vscode.commands.executeCommand(direction.command, node.item);
            const children = new Map();
            for (const call of calls ?? []) {
                const candidate = call[direction.target];
                const callerUri = direction.target === 'from' ? candidate.uri : node.item.uri;
                const key = functionKey(candidate);
                if (!children.has(key)) children.set(key, { candidate, sites: new Set() });
                for (const range of call.fromRanges ?? []) {
                    children.get(key).sites.add(addLocation(callerUri, range));
                }
            }
            node.children = Array.from(children.values(), ({ candidate, sites }) => addNode(candidate, node, sites));
            node.status = node.children.length ? 'expanded' : 'empty';
        } catch (error) {
            node.status = 'error';
            vscode.window.showErrorMessage(`Call Path Explorer could not load calls: ${error.message ?? error}`);
        }
        render();
    }

    return {
        query, snapshot, toggle,
        title: `${direction.label} · ${item.name}`,
        detail: location(item),
        changePage(id, step) {
            const node = nodes.get(id);
            if (!node || node.status !== 'expanded' || (step !== -1 && step !== 1)) return;
            node.page = Math.max(0, node.page + step);
            render();
        },
        expandRoot: () => toggle(root.id),
        async open(id, site) {
            const item = nodes.get(id)?.item;
            const target = site ? locations.get(site) : item && { uri: item.uri, range: item.selectionRange };
            if (!target) return;
            try {
                await vscode.window.showTextDocument(target.uri, {
                    viewColumn: editorColumn, selection: target.range, preview: true,
                });
                if (!site) highlightFunction(item);
            } catch (error) {
                vscode.window.showErrorMessage(`Call Path Explorer could not open the function: ${error.message ?? error}`);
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
    <nav id="tabs" hidden aria-label="Call graphs"></nav>
    <section id="caller-filters" hidden aria-label="Caller file filters">
        <label>Files to include <input id="include" placeholder="src, include"></label>
        <label>Files to exclude <input id="exclude" placeholder="tests, **/*_test.cpp"></label>
        <span id="filter-status" role="status"></span>
    </section>
    <main id="viewport" tabindex="-1" aria-label="Call graph">
        <p id="empty">Run Show Callers or Show Callees on a function.</p>
        <div id="graph">
            <canvas aria-hidden="true"></canvas>
            <div id="columns"></div>
        </div>
    </main>
</body>
</html>`;

}

function activate(context) {
    let nextQuery = 0;
    const graphs = new Map();
    let activeQuery;
    let view;
    let ready = false;
    let filterText = { include: '', exclude: '' };
    let filters = { include: [], exclude: [] };
    let highlightedFunction;
    const functionHighlight = vscode.window.createTextEditorDecorationType({
        backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
        borderColor: new vscode.ThemeColor('editor.findMatchBorder'),
        borderStyle: 'solid',
        borderWidth: '1px',
    });

    function updateHighlights() {
        for (const editor of vscode.window.visibleTextEditors) {
            const matches = highlightedFunction?.uri.toString() === editor.document.uri.toString();
            editor.setDecorations(functionHighlight, matches ? [highlightedFunction.selectionRange] : []);
        }
    }

    function highlightFunction(item) {
        highlightedFunction = item;
        updateHighlights();
    }

    function render() {
        if (ready) void view.webview.postMessage({
            ...(graphs.get(activeQuery)?.snapshot(filters) ?? { nodes: [], edges: [] }),
            tabs: Array.from(graphs.values(), ({ query, title, detail }) => ({ query, title, detail })),
            filterText,
        });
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
                if (message?.action === 'filters') {
                    if (typeof message.include !== 'string' || typeof message.exclude !== 'string') return;
                    filterText = { include: message.include, exclude: message.exclude };
                    filters = { include: pathPatterns(message.include), exclude: pathPatterns(message.exclude) };
                    render();
                    return;
                }
                if (!graphs.has(message?.query)) return;
                if (message.action === 'selectTab') {
                    activeQuery = message.query;
                    render();
                    return;
                }
                if (message.action === 'closeTab') {
                    const queries = [...graphs.keys()];
                    const index = queries.indexOf(message.query);
                    graphs.delete(message.query);
                    if (activeQuery === message.query) {
                        activeQuery = queries[index + 1] ?? queries[index - 1];
                    }
                    render();
                    return;
                }
                if (message.query !== activeQuery) return;
                const graph = graphs.get(activeQuery);
                if (message.action === 'toggle') await graph.toggle(message.id);
                if (message.action === 'page') graph.changePage(message.id, message.site);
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
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showInformationMessage('Open a C/C++ source file and place the cursor on a function.');
            return;
        }
        try {
            const items = await vscode.commands.executeCommand(
                'vscode.prepareCallHierarchy', editor.document.uri, editor.selection.active,
            );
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
                if (!selected) return;
                item = selected.item;
            }
            const query = ++nextQuery;
            const current = createGraph(item, directions[direction], editor.viewColumn, query, () => {
                if (activeQuery === query) render();
            }, highlightFunction);
            graphs.set(query, current);
            activeQuery = query;
            highlightFunction(item);
            render();
            await vscode.commands.executeCommand('callerExplorer.graph.focus');
            if (graphs.has(query)) await current.expandRoot();
        } catch (error) {
            vscode.window.showErrorMessage(`Call Path Explorer could not open the call hierarchy: ${error.message ?? error}`);
        }
    }

    context.subscriptions.push(
        functionHighlight,
        vscode.window.onDidChangeVisibleTextEditors(updateHighlights),
        vscode.window.registerWebviewViewProvider('callerExplorer.graph', provider),
        vscode.commands.registerCommand('callerExplorer.incoming', () => showCalls('incoming')),
        vscode.commands.registerCommand('callerExplorer.outgoing', () => showCalls('outgoing')),
    );
}

module.exports = { activate };
