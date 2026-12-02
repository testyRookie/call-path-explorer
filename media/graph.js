const vscode = acquireVsCodeApi();
const tabs = document.querySelector('#tabs');
const viewport = document.querySelector('#viewport');
const graph = document.querySelector('#graph');
const columns = document.querySelector('#columns');
const canvas = document.querySelector('canvas');
const context = canvas.getContext('2d');
const cards = new Map();
const branches = new Map();
const tabState = vscode.getState() ?? {};
let activeQuery;
const menu = document.createElement('div');
menu.className = 'node-menu';
menu.hidden = true;
document.body.append(menu);

document.addEventListener('pointerdown', event => {
    if (!menu.contains(event.target)) menu.hidden = true;
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !menu.hidden) {
        menu.hidden = true;
        menu.returnFocus?.focus();
    }
});

function layout(edges) {
    branches.clear();
    const sourceColumns = new Set();
    for (const edge of edges) {
        if (!branches.has(edge.from)) branches.set(edge.from, []);
        branches.get(edge.from).push(edge);
        sourceColumns.add(cards.get(edge.from).parentElement);
    }
    for (const column of columns.children) {
        column.style.marginInlineEnd = sourceColumns.has(column) ? '40px' : '';
    }

    const positions = new Map();
    function place(id, top) {
        const height = cards.get(id).offsetHeight;
        const branch = branches.get(id) ?? [];
        let bottom = top;
        for (const { to } of branch) bottom = place(to, bottom) + 12;
        const span = branch.length ? Math.max(height, bottom - top - 12) : height;
        positions.set(id, top + (span - height) / 2);
        return top + span;
    }

    if (!cards.size) return;
    const height = place(cards.keys().next().value, 0);
    for (const column of columns.children) {
        let bottom = 0;
        for (const card of column.children) {
            const top = positions.get(card.dataset.id);
            card.style.marginBlockStart = `${top - bottom}px`;
            bottom = top + card.offsetHeight;
        }
        column.style.minHeight = `${height}px`;
    }
}

function drawEdges() {
    const scale = window.devicePixelRatio || 1;
    const bounds = graph.getBoundingClientRect();
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.transform = `translate(${viewport.scrollLeft}px, ${viewport.scrollTop}px)`;
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    context.scale(scale, scale);
    const theme = getComputedStyle(graph);
    context.strokeStyle = context.fillStyle = theme.getPropertyValue('--vscode-editor-foreground');
    context.lineWidth = 1.5;

    const offsetX = bounds.left + viewport.scrollLeft;
    const offsetY = bounds.top + viewport.scrollTop;
    for (const [from, branch] of branches) {
        const source = cards.get(from).getBoundingClientRect();
        const x1 = source.right - offsetX;
        const y1 = source.top + source.height / 2 - offsetY;
        const targets = branch.map(({ to, recursive }) => {
            const target = cards.get(to).getBoundingClientRect();
            return { x: target.left - offsetX, y: target.top + target.height / 2 - offsetY, recursive };
        });
        const trunk = (x1 + Math.min(...targets.map(target => target.x))) / 2;
        const top = Math.min(y1, ...targets.map(target => target.y));
        const bottom = Math.max(y1, ...targets.map(target => target.y));
        if (x1 > width || top > height || bottom < 0) continue;

        context.beginPath();
        context.setLineDash(targets.every(target => target.recursive) ? [4, 3] : []);
        context.moveTo(x1, y1);
        context.lineTo(trunk, y1);
        context.moveTo(trunk, top);
        context.lineTo(trunk, bottom);
        context.stroke();

        for (const { x, y, recursive } of targets) {
            if (x < 0 || y < -4 || y > height + 4) continue;
            context.beginPath();
            context.setLineDash(recursive ? [4, 3] : []);
            context.moveTo(trunk, y);
            context.lineTo(x, y);
            context.stroke();

            context.beginPath();
            context.moveTo(x, y);
            context.lineTo(x - 9, y - 4);
            context.lineTo(x - 9, y + 4);
            context.closePath();
            context.fill();
        }
    }
}

function button(text, action, id, query, site) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.onclick = () => vscode.postMessage({ action, id, query, site });
    return element;
}

function renderTabs(entries, query) {
    const focused = document.activeElement;
    const focusedQuery = focused.closest('[data-query]')?.dataset.query;
    const fragment = document.createDocumentFragment();
    for (const entry of entries) {
        const tab = document.createElement('div');
        tab.className = 'graph-tab';
        tab.dataset.query = entry.query;
        const select = button(entry.title, 'selectTab', undefined, entry.query);
        select.title = `${entry.title} — ${entry.detail}`;
        select.className = 'tab-select';
        if (entry.query === query) select.setAttribute('aria-current', 'true');
        const close = button('×', 'closeTab', undefined, entry.query);
        close.className = 'tab-close';
        close.title = `Close ${entry.title}`;
        close.setAttribute('aria-label', close.title);
        tab.append(select, close);
        fragment.append(tab);
    }
    tabs.hidden = !entries.length;
    tabs.replaceChildren(fragment);
    if (focusedQuery !== undefined) {
        const tab = [...tabs.children].find(entry => entry.dataset.query === focusedQuery);
        const replacement = tab?.querySelector(`.${focused.className}`)
            ?? tabs.querySelector('[aria-current]');
        (replacement ?? viewport).focus({ preventScroll: true });
    }
    if (activeQuery !== query) {
        tabs.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
}

function render({ query, root, label, nodes, edges: nextEdges }) {
    menu.hidden = true;
    const selected = new Set(tabState[query]?.ids);
    const focused = document.activeElement;
    const focusedId = activeQuery === query ? focused.closest('[data-id]')?.dataset.id : undefined;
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
            card.classList.toggle('highlighted', selected.has(node.id));
            card.addEventListener('contextmenu', event => {
                event.preventDefault();
                const selectedNow = selected.has(node.id);
                const action = document.createElement('button');
                action.type = 'button';
                action.textContent = selectedNow ? 'Remove Highlight' : 'Highlight Node';
                menu.returnFocus = card.querySelector('.function');
                action.onclick = () => {
                    if (selectedNow) selected.delete(node.id);
                    else selected.add(node.id);
                    card.classList.toggle('highlighted', selected.has(node.id));
                    tabState[query] = { ...tabState[query], ids: [...selected] };
                    vscode.setState(tabState);
                    menu.hidden = true;
                    menu.returnFocus.focus();
                };
                menu.replaceChildren(action);
                menu.hidden = false;
                const bounds = card.getBoundingClientRect();
                const x = event.clientX || bounds.left;
                const y = event.clientY || bounds.bottom;
                menu.style.left = `${Math.max(0, Math.min(x, innerWidth - menu.offsetWidth))}px`;
                menu.style.top = `${Math.max(0, Math.min(y, innerHeight - menu.offsetHeight))}px`;
                action.focus();
            });
            card.title = node.recursive ? ` (recursive call)` : node.detail;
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

            if (node.pagination) {
                const { page, pages, start, end, total } = node.pagination;
                const pager = document.createElement('div');
                pager.className = 'branch-pages';
                const previous = button('‹', 'page', node.id, query, -1);
                previous.className = 'page-previous';
                previous.setAttribute('aria-label', `Previous page for ${node.name}`);
                previous.disabled = page === 0;
                const next = button('›', 'page', node.id, query, 1);
                next.className = 'page-next';
                next.setAttribute('aria-label', `Next page for ${node.name}`);
                next.disabled = page === pages - 1;
                const count = document.createElement('span');
                count.textContent = `${start + 1}–${end} / ${total}`;
                pager.append(previous, count, next);
                card.append(pager);
            }

            for (const { path, points } of node.files) {
                const row = document.createElement('div');
                row.className = 'call-sites';
                const file = document.createElement('span');
                file.textContent = `${path.split(/[\\/]/).pop()}:`;
                file.title = path;
                row.append(file);
                for (const { id, line, column } of points) {
                    const repeatedLine = points.some(point => point.line === line && point.id !== id);
                    const label = repeatedLine ? `Line ${line}, column ${column}` : `Line ${line}`;
                    const link = button(label, 'open', node.id, query, id);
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
    if (focusedId && cards.has(focusedId)) {
        const card = cards.get(focusedId);
        const replacement = Array.from(card.querySelectorAll('button')).find(
            candidate => !candidate.disabled && candidate.className === focused.className && candidate.dataset.site === focused.dataset.site,
        );
        (replacement ?? card.querySelector('.function'))?.focus({ preventScroll: true });
    }
    layout(nextEdges);
    drawEdges();
}

const filterPanel = document.querySelector('#caller-filters');
const includeInput = document.querySelector('#include');
const excludeInput = document.querySelector('#exclude');
const filterStatus = document.querySelector('#filter-status');
let filtersInitialized = false;
let filterTimer;

filterPanel.addEventListener('input', () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => {
        vscode.postMessage({ action: 'filters', include: includeInput.value, exclude: excludeInput.value });
    }, 200);
});

window.addEventListener('message', ({ data }) => {
    const switched = activeQuery !== data.query;
    if (switched && activeQuery !== undefined) {
        tabState[activeQuery] = {
            ...tabState[activeQuery], left: viewport.scrollLeft, top: viewport.scrollTop,
        };
    }
    const openQueries = new Set(data.tabs.map(tab => String(tab.query)));
    for (const query of Object.keys(tabState)) {
        if (!openQueries.has(query)) delete tabState[query];
    }
    renderTabs(data.tabs, data.query);
    if (!filtersInitialized && data.filterText) {
        includeInput.value = data.filterText.include;
        excludeInput.value = data.filterText.exclude;
        filtersInitialized = true;
    }
    filterPanel.hidden = data.label !== 'Callers';
    filterStatus.textContent = data.hidden ? `${data.hidden} caller branches hidden` : '';
    render(data);
    if (switched) {
        activeQuery = data.query;
        const { left = 0, top = 0 } = tabState[activeQuery] ?? {};
        viewport.scrollTo(left, top);
        vscode.setState(tabState);
    }
});
new ResizeObserver(drawEdges).observe(graph);
new ResizeObserver(drawEdges).observe(viewport);
viewport.addEventListener('scroll', drawEdges);
new MutationObserver(drawEdges).observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
vscode.postMessage({ action: 'ready' });
