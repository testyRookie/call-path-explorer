const vscode = acquireVsCodeApi();
const graph = document.querySelector('#graph');
const columns = document.querySelector('#columns');
const canvas = document.querySelector('canvas');
const context = canvas.getContext('2d');
const cards = new Map();
let edges = [];

function drawEdges() {
    const scale = window.devicePixelRatio || 1;
    const bounds = graph.getBoundingClientRect();
    canvas.width = Math.ceil(bounds.width * scale);
    canvas.height = Math.ceil(bounds.height * scale);
    context.scale(scale, scale);
    const theme = getComputedStyle(graph);
    context.strokeStyle = context.fillStyle = theme.getPropertyValue('--vscode-editor-foreground');
    context.lineWidth = 1.5;

    for (const { from, to, back } of edges) {
        const source = cards.get(from).getBoundingClientRect();
        const target = cards.get(to).getBoundingClientRect();
        const sameColumn = Math.abs(source.left - target.left) < 1;
        const forward = source.left < target.left;
        const exit = forward || sameColumn ? 1 : -1;
        const entry = forward ? 1 : -1;
        const x1 = (exit === 1 ? source.right : source.left) - bounds.left;
        const x2 = (entry === 1 ? target.left : target.right) - bounds.left;
        const y1 = source.top + source.height * 0.42 - bounds.top;
        const y2 = target.top + target.height * 0.58 - bounds.top;
        const bend = sameColumn ? 42 : Math.max(18, Math.abs(x2 - x1) / 2);

        context.beginPath();
        context.setLineDash(back ? [4, 3] : []);
        context.moveTo(x1, y1);
        context.bezierCurveTo(x1 + exit * bend, y1, x2 - entry * bend, y2, x2, y2);
        context.stroke();

        context.beginPath();
        context.moveTo(x2, y2);
        context.lineTo(x2 - entry * 9, y2 - 4);
        context.lineTo(x2 - entry * 9, y2 + 4);
        context.closePath();
        context.fill();
    }
}

function button(text, action, id, query, site) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.onclick = () => vscode.postMessage({ action, id, query, site });
    return element;
}

function render({ query, root, label, nodes, edges: nextEdges }) {
    const focused = document.activeElement;
    const focusedId = focused.closest('[data-id]')?.dataset.id;
    const ranks = new Map();
    const fragment = document.createDocumentFragment();
    cards.clear();
    document.querySelector('#empty').hidden = nodes.length > 0;

    for (const node of nodes) {
        if (!ranks.has(node.rank)) ranks.set(node.rank, []);
        ranks.get(node.rank).push(node);
    }

    for (const rank of Array.from(ranks.keys()).sort((a, b) => a - b)) {
        const column = document.createElement('div');
        column.className = 'column';
        for (const node of ranks.get(rank)) {
            const card = document.createElement('article');
            card.dataset.id = node.id;
            if (node.id === root) card.classList.add('root');
            card.title = node.detail;
            const name = button(node.name, 'open', node.id, query);
            name.className = 'function';
            const heading = document.createElement('div');
            heading.className = 'node-heading';
            heading.append(name);

            if (node.status !== 'empty') {
                const expanded = node.status === 'expanded';
                const loading = node.status === 'loading';
                const toggle = button(loading ? '…' : expanded ? '−' : '+', 'toggle', node.id, query);
                const action = loading ? 'Loading' : expanded ? 'Collapse' : 'Expand';
                toggle.className = 'toggle';
                toggle.setAttribute('aria-label', `${action} ${label.toLowerCase()} of ${node.name}`);
                toggle.setAttribute('aria-expanded', String(expanded));
                toggle.setAttribute('aria-disabled', String(loading));
                heading.append(toggle);
            }
            card.append(heading);

            for (const { path, points } of node.files) {
                const row = document.createElement('div');
                row.className = 'call-sites';
                const file = document.createElement('span');
                file.textContent = `${path.split(/[\\/]/).pop()}:`;
                file.title = path;
                row.append(file);
                for (const { id, line, column } of points) {
                    const repeatedLine = points.some(point => point.line === line && point.id !== id);
                    const link = button(repeatedLine ? `${line}:${column}` : String(line), 'open', node.id, query, id);
                    link.className = 'line';
                    link.dataset.site = id;
                    link.title = `${path}:${line}:${column}`;
                    row.append(link);
                }
                card.append(row);
            }
            column.append(card);
            cards.set(node.id, card);
        }
        fragment.append(column);
    }

    columns.replaceChildren(fragment);
    edges = nextEdges;
    if (focusedId && cards.has(focusedId)) {
        const card = cards.get(focusedId);
        const replacement = Array.from(card.querySelectorAll('button')).find(
            candidate => candidate.className === focused.className && candidate.dataset.site === focused.dataset.site,
        );
        (replacement ?? card.querySelector('.function'))?.focus({ preventScroll: true });
    }
    drawEdges();
}

window.addEventListener('message', event => render(event.data));
new ResizeObserver(drawEdges).observe(graph);
new MutationObserver(drawEdges).observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
vscode.postMessage({ action: 'ready' });
