import { app } from "../../scripts/app.js";

const escapeHTML = (str) => {
    const div = document.createElement("div");
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
};

const normalizeState = (rawVal) => {
    let d = { rows:[] };
    try { d = typeof rawVal === 'string' ? JSON.parse(rawVal) : rawVal; } catch (e) {}
    return {
        rows: (d.rows ||[]).map(r => ({
            name: r.name || "ROW",
            enabled: r.enabled !== false,
            cards: (r.cards ||[]).map(c => {
                const items = (c.items ||[]).map(it =>
                    typeof it === 'object' ? { p: it.p, r: it.r || "" } : { p: it, r: "" }
                );
                const validPrompts = items.map(it => it.p);
                return {
                    name: c.name || "Card",
                    enabled: c.enabled !== false,
                    random: !!c.random,
                    sequential: !!c.sequential,
                    selected: (c.selected ||[]).filter(s => validPrompts.includes(s)),
                    items
                };
            })
        }))
    };
};

const compactState = (state) => ({
    rows: state.rows.map(r => {
        const row = { name: r.name, cards:[] };
        if (!r.enabled) row.enabled = false;
        row.cards = r.cards.map(c => {
            const card = { name: c.name };
            if (!c.enabled) card.enabled = false;
            if (c.random) card.random = true;
            if (c.sequential) card.sequential = true;
            if (c.selected.length > 0) card.selected = c.selected;
            if (c.items.length > 0) card.items = c.items.map(it => it.r ? { p: it.p, r: it.r } : it.p);
            return card;
        });
        return row;
    })
});

/* ================== 样式表 ================== */
if (!document.getElementById("pg-styles")) {
    const style = document.createElement("style");
    style.id = "pg-styles";
    style.innerHTML = `
        .pg-btn { font-size:10px; padding:2px 5px; background:#345; border:none; color:#ddd; border-radius:2px; cursor:pointer; flex-shrink:0; transition:0.2s; }
        .pg-btn:hover { filter: brightness(1.2); }
        .pg-btn-red { background: #522; color: #f66; }
        .pg-btn-green { background: #262; color: #fff; }
        .pg-inp { background:transparent; border:none; border-bottom:1px dashed #444; color:#09f; font-weight:bold; font-size:11px; flex:1 1 0px; min-width:20px; width:0; }
        .pg-inp-row { color:#777; width:120px; flex:none; }
        .pg-row { display:flex; flex-direction:column; gap:5px; border-bottom:1px solid #222; padding-bottom:8px; margin-bottom:4px; transition:background 0.2s; }
        .pg-row.disabled { filter:grayscale(1); opacity:0.4; }
        .pg-row.drag-over { background: rgba(255,255,255,0.05); }
        .pg-row-head { display:flex; justify-content:space-between; align-items:center; }
        .pg-cards { display:flex; flex-wrap:wrap; gap:8px; min-height:20px; width:100%; align-items: stretch; }
        .pg-card { border-radius:4px; padding:6px; display:flex; flex-direction:column; gap:4px; transition:transform 0.1s, box-shadow 0.2s; cursor:pointer; box-sizing:border-box; }
        .pg-card.random { border:1px solid #2d5a2d; background:#162b16; }
        .pg-card.sequential { border:1px solid #4a2d5a; background:#1e162b; }
        .pg-card.normal { border:1px solid #333; background:#1a1a1a; }
        .pg-card.dragging { opacity:0.4; transform:scale(0.98); box-shadow:0 0 15px rgba(0,0,0,0.5); }
        .pg-card.drag-over { border-left:4px solid #09f !important; }
        .pg-card.disabled { filter:grayscale(1); opacity:0.4; }
        .pg-card-head { display:flex; align-items:center; gap:4px; width:100%; border-bottom:1px solid rgba(255,255,255,0.1); padding-bottom:4px; box-sizing:border-box; }
        .pg-item { position:relative; display:flex; align-items:flex-start; gap:4px; font-size:11px; padding:4px 6px; border-radius:3px; cursor:pointer; word-break:break-all; transition: 0.1s; box-sizing: border-box; width: 100%; min-width: 0; }
        .pg-item.selected { background:#2b5a9a; border: 1px solid #5a9fff; color:#fff; }
        .pg-item.unselected { background:rgba(0,0,0,0.2); border: 1px solid transparent; color:#bbb; }
        .pg-item.auto-picked-rand { border: 1px solid #0f0 !important; background: rgba(0,255,0,0.1); color: #fff; box-shadow: inset 0 0 6px rgba(0,255,0,0.3); }
        .pg-item.auto-picked-seq { border: 1px solid #f0f !important; background: rgba(255,0,255,0.1); color: #fff; box-shadow: inset 0 0 6px rgba(255,0,255,0.3); }
        .pg-item-text { flex-grow:1; line-height:1.3; display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; }
        .pg-ops { display:none; position:absolute; right:2px; top:50%; transform:translateY(-50%); background:#222; box-shadow:-4px 0 4px #222; gap:2px; padding-left:2px; z-index:2; align-items:center; }
        .pg-item:hover .pg-ops { display:flex; }
        .pg-item.drag-over { border-top:2px solid #fff !important; }
        .pg-item.dragging { opacity:0.4; }
    `;
    document.head.appendChild(style);
}

app.registerExtension({
    name: "Comfy.PromptGridManager",
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== "PromptGridManager") return;

        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            onExecuted?.apply(this, arguments);
            if (message?.picked) {
                this.lastPickedIndices = Array.isArray(message.picked) ? message.picked[0] : message.picked;
                if (this._gridArea && this._buildHTML) {
                    this._gridArea.innerHTML = this._buildHTML(this.promptGridState);
                }
            }
        };

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            onNodeCreated?.apply(this, arguments);
            const node = this;

            const dataWidget = node.widgets.find(w => w.name === "grid_data");
            if (dataWidget) {
                dataWidget.type = "hidden";
                dataWidget.draw = () => {};
                dataWidget.computeSize = () => [0, -4];
                if (dataWidget.value && dataWidget.value !== "{}" && dataWidget.value !== "") {
                    node.promptGridState = normalizeState(dataWidget.value);
                } else {
                    node.promptGridState = normalizeState({});
                }
            } else {
                node.promptGridState = normalizeState({});
            }
            node.currentPreset = "";
            node.lastPickedIndices = {};

            const container = document.createElement("div");
            container.style.cssText = `background:#121212; padding:10px; color:#eee; width:100%; box-sizing:border-box; height:auto; user-select:none;`;
            container.innerHTML = `
                <div class="pg-toolbar" style="display:flex; gap:5px; align-items:center; border-bottom:1px solid #333; padding-bottom:8px; margin-bottom:8px;">
                    <select class="pg-sel" style="flex-grow:1; background:#222; color:#fff; border:1px solid #444; font-size:11px; height:22px;"></select>
                    <button data-action="load-preset" class="pg-btn">加载</button>
                    <button data-action="save-preset" class="pg-btn">保存</button>
                    <span style="color:#444;">|</span>
                    <button data-action="export" class="pg-btn">导出</button>
                    <button data-action="import-click" class="pg-btn">导入</button>
                    <button data-action="add-row" class="pg-btn pg-btn-green">+行</button>
                    <input type="file" class="pg-file-in" style="display:none" accept=".json">
                </div>
                <div class="pg-grid-area" style="display:flex; flex-direction:column; gap:8px;"></div>
            `;
            const toolbar = container.querySelector(".pg-toolbar");
            const gridArea = container.querySelector(".pg-grid-area");
            const sel = container.querySelector(".pg-sel");
            const fileInput = container.querySelector(".pg-file-in");

            const refreshPresets = async () => {
                try {
                    const files = await (await fetch("/prompt_grid/list")).json();
                    sel.innerHTML = '<option value="">--预设--</option>' + files.map(f =>
                        `<option value="${escapeHTML(f)}" ${f === node.currentPreset ? 'selected' : ''}>${escapeHTML(f.replace('.json',''))}</option>`
                    ).join('');
                } catch (e) {}
            };
            refreshPresets();
            sel.onchange = (e) => { node.currentPreset = e.target.value; };

            const save = () => {
                if (dataWidget) dataWidget.value = JSON.stringify(compactState(node.promptGridState));
            };
            
            const updateSize = () => {
                requestAnimationFrame(() => {
                    const optimalSize = node.computeSize([node.size[0], node.size[1]]);
                    if (node.size[1] !== optimalSize[1]) {
                        node.setSize([node.size[0], optimalSize[1]]);
                        app.canvas.setDirty(true, true);
                    }
                });
            };

            const buildHTML = (state) => {
                let html = '';
                state.rows.forEach((row, rIdx) => {
                    const rowClass = row.enabled ? 'pg-row' : 'pg-row disabled';
                    html += `<div class="${rowClass}" data-row-index="${rIdx}">
                        <div class="pg-row-head">
                            <div style="display:flex; gap:5px; align-items:center;">
                                <button class="pg-toggle" data-action="toggle-row" data-row-index="${rIdx}" style="background:none; border:1px solid rgba(255,255,255,0.2); color:${row.enabled ? '#0f0' : '#888'}; font-size:10px; padding:0 3px; cursor:pointer;">${row.enabled ? '●' : '○'}</button>
                                <input class="pg-inp pg-inp-row" data-action="set-row-name" data-row-index="${rIdx}" value="${escapeHTML(row.name)}">
                            </div>
                            <div style="display:flex; gap:5px;">
                                <button class="pg-btn" data-action="add-card" data-row-index="${rIdx}">+ 卡片</button>
                                <button class="pg-btn pg-btn-red" data-action="delete-row" data-row-index="${rIdx}">移除</button>
                            </div>
                        </div>
                        <div class="pg-cards">`;
                    
                    row.cards.forEach((card, cIdx) => {
                        const itemCount = card.items.length;
                        
                        // 【核心改进】：根据元素数量计算最佳的列数和行数
                        const colCount = Math.min(8, Math.ceil(itemCount / 16) || 1);
                        const rowCount = Math.ceil(itemCount / colCount) || 1; // 动态行数，用于从上到下排布
                        
                        const flexGrow = colCount; 
                        const flexBasisValue = (100 / 8) * colCount;
                        const minWidth = colCount * 150; 

                        const modeClass = card.random ? 'random' : (card.sequential ? 'sequential' : 'normal');
                        const cardClass = card.enabled ? `pg-card ${modeClass}` : `pg-card ${modeClass} disabled`;
                        
                        html += `
                        <div class="${cardClass}" 
                             data-row-index="${rIdx}" 
                             data-card-index="${cIdx}" 
                             draggable="false"
                             style="flex: ${flexGrow} 1 calc(${flexBasisValue}% - 10px); min-width:${minWidth}px;">
                            <div class="pg-card-head">
                                <button class="pg-toggle" data-action="toggle-card" data-row-index="${rIdx}" data-card-index="${cIdx}" style="background:none; border:1px solid rgba(255,255,255,0.2); color:${card.enabled ? '#0f0' : '#888'}; font-size:10px; padding:0 3px; cursor:pointer; flex-shrink:0;">${card.enabled ? '●' : '○'}</button>
                                <button class="pg-btn pg-btn-green" data-action="add-item" data-row-index="${rIdx}" data-card-index="${cIdx}" style="padding:0 4px; flex-shrink:0;">+</button>
                                <input class="pg-inp" data-action="set-card-name" data-row-index="${rIdx}" data-card-index="${cIdx}" value="${escapeHTML(card.name)}" style="color:${(card.random || card.sequential) ? '#fff' : '#09f'};">
                                <div style="display:flex; gap:4px; flex-shrink:0; align-items:center;">
                                    <button class="pg-btn" data-action="toggle-random" data-row-index="${rIdx}" data-card-index="${cIdx}" style="background:${card.random ? '#285' : '#333'}; color:${card.random ? '#fff' : '#aaa'};">随</button>
                                    <button class="pg-btn" data-action="toggle-sequential" data-row-index="${rIdx}" data-card-index="${cIdx}" style="background:${card.sequential ? '#638' : '#333'}; color:${card.sequential ? '#fff' : '#aaa'};">顺</button>
                                </div>
                                <button class="pg-btn pg-btn-red" data-action="delete-card" data-row-index="${rIdx}" data-card-index="${cIdx}" style="padding:0 4px; flex-shrink:0;">×</button>
                            </div>
                            
                            <!-- 【核心改进】：使用 grid-auto-flow: column 和 grid-template-rows 实现完美从上到下排布，永不闪烁！ -->
                            <div class="pg-items" style="display:grid; grid-template-columns:repeat(${colCount}, minmax(0, 1fr)); grid-template-rows:repeat(${rowCount}, min-content); grid-auto-flow:column; gap:4px; width:100%; min-height:10px;">`;
                        
                        card.items.forEach((item, iIdx) => {
                            const isSelected = card.selected.includes(item.p);
                            let itemClass = `pg-item ${isSelected ? 'selected' : 'unselected'}`;
                            
                            const pickedIdx = node.lastPickedIndices[`${rIdx}_${cIdx}`];
                            if (pickedIdx === iIdx && !isSelected) {
                                itemClass += card.random ? ' auto-picked-rand' : ' auto-picked-seq';
                            }

                            const safeText = escapeHTML(item.r ? item.r : item.p);
                            html += `
                            <div class="${itemClass}" data-row-index="${rIdx}" data-card-index="${cIdx}" data-item-index="${iIdx}" draggable="false">
                                <div class="pg-item-text" title="Prompt: ${escapeHTML(item.p).replace(/"/g, '&quot;')}">${item.r ? `<i>${safeText}</i>` : safeText}</div>
                                <div class="pg-ops">
                                    <button class="pg-btn" data-action="edit-item" data-row-index="${rIdx}" data-card-index="${cIdx}" data-item-index="${iIdx}">✎</button>
                                    <button class="pg-btn pg-btn-red" data-action="delete-item" data-row-index="${rIdx}" data-card-index="${cIdx}" data-item-index="${iIdx}">×</button>
                                </div>
                            </div>`;
                        });
                        html += `</div></div>`;
                    });
                    html += `</div></div>`;
                });
                return html;
            };

            const fullRender = () => {
                gridArea.innerHTML = buildHTML(node.promptGridState);
                updateSize();
            };

            node._buildHTML = buildHTML;
            node._updateSize = updateSize;
            node._save = save;
            node._gridArea = gridArea;

            // ========== 事件委托：点击与输入 ==========
            gridArea.addEventListener('click', (e) => {
                const itemEl = e.target.closest('.pg-item');
                if (itemEl && !e.target.closest('button, input, label')) {
                    const r = parseInt(itemEl.dataset.rowIndex);
                    const c = parseInt(itemEl.dataset.cardIndex);
                    const i = parseInt(itemEl.dataset.itemIndex);
                    const row = node.promptGridState.rows[r];
                    const card = row.cards[c];
                    if (!row.enabled || !card.enabled) return;
                    card.random = false;
                    card.sequential = false;
                    const item = card.items[i];
                    if (!item) return;

                    const p = item.p;
                    if (card.selected.includes(p)) card.selected = card.selected.filter(x => x !== p);
                    else card.selected.push(p);
                    delete node.lastPickedIndices[`${r}_${c}`];
                    save(); fullRender(); return;
                }

                const target = e.target.closest('[data-action]');
                if (!target) return;
                const action = target.dataset.action;
                const r = parseInt(target.dataset.rowIndex);
                const c = parseInt(target.dataset.cardIndex);
                const i = parseInt(target.dataset.itemIndex);
                const state = node.promptGridState;

                switch (action) {
                    case 'toggle-row':
                        state.rows[r].enabled = !state.rows[r].enabled;
                        save(); fullRender(); break;
                    case 'toggle-card':
                        state.rows[r].cards[c].enabled = !state.rows[r].cards[c].enabled;
                        save(); fullRender(); break;
                    case 'add-card':
                        state.rows[r].cards.push({ name: "New", items: [], selected:[], random: false, sequential: false, enabled: true });
                        save(); fullRender(); break;
                    case 'delete-row':
                        if (confirm("删除行?")) { state.rows.splice(r, 1); save(); fullRender(); } break;
                    case 'delete-card':
                        if (confirm("删除卡片?")) { state.rows[r].cards.splice(c, 1); save(); fullRender(); } break;
                    case 'add-item': {
                        const v = prompt("输入内容 (提示词 -- 备注):");
                        if (v) {
                            const parts = v.split('--');
                            state.rows[r].cards[c].items.push({ p: parts[0].trim(), r: parts[1] ? parts[1].trim() : "" });
                            save(); fullRender();
                        }
                        break;
                    }
                    case 'edit-item': {
                        const card = state.rows[r].cards[c];
                        const item = card.items[i];
                        const oldVal = item.r ? `${item.p} -- ${item.r}` : item.p;
                        const newVal = prompt("修改 (提示词 -- 备注):", oldVal);
                        if (newVal !== null) {
                            const parts = newVal.split('--');
                            const newP = parts[0].trim();
                            const newR = parts[1] ? parts[1].trim() : "";
                            const sIdx = card.selected.indexOf(item.p);
                            if (sIdx > -1) card.selected[sIdx] = newP;
                            card.items[i] = { p: newP, r: newR };
                            save(); fullRender();
                        }
                        break;
                    }
                    case 'delete-item': {
                        const card = state.rows[r].cards[c];
                        const item = card.items[i];
                        if (confirm("删除元素?")) {
                            card.items.splice(i, 1);
                            const sIdx = card.selected.indexOf(item.p);
                            if (sIdx > -1) card.selected.splice(sIdx, 1);
                            save(); fullRender();
                        }
                        break;
                    }
                    case 'toggle-random': {
                        const card = state.rows[r].cards[c];
                        card.random = !card.random;
                        if (card.random) { card.sequential = false; card.selected =[]; }
                        save(); fullRender();
                        break;
                    }
                    case 'toggle-sequential': {
                        const card = state.rows[r].cards[c];
                        card.sequential = !card.sequential;
                        if (card.sequential) { card.random = false; card.selected =[]; }
                        save(); fullRender();
                        break;
                    }
                }
            });

            gridArea.addEventListener('change', (e) => {
                if (!e.target.classList.contains('pg-inp')) return;
                const action = e.target.dataset.action;
                const r = parseInt(e.target.dataset.rowIndex);
                const c = parseInt(e.target.dataset.cardIndex);
                if (action === 'set-row-name') {
                    node.promptGridState.rows[r].name = e.target.value;
                    save();
                } else if (action === 'set-card-name') {
                    node.promptGridState.rows[r].cards[c].name = e.target.value;
                    save();
                }
            });

            // ========== 拖拽系统 ==========
            let dragSource = null;
            let dragOverTarget = null;
            let longPressTimer = null;

            const clearLongPress = () => {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            };

            gridArea.addEventListener('mousedown', (e) => {
                clearLongPress();
                if (e.button !== 0) return;
                const target = e.target.closest('.pg-card, .pg-item');
                if (!target || e.target.closest('button, input, label')) return;
                const r = parseInt(target.dataset.rowIndex);
                const c = parseInt(target.dataset.cardIndex);
                const i = target.dataset.itemIndex ? parseInt(target.dataset.itemIndex) : undefined;
                const isCard = target.classList.contains('pg-card');
                const isItem = target.classList.contains('pg-item');
                if (!isCard && !isItem) return;

                longPressTimer = setTimeout(() => {
                    longPressTimer = null;
                    target.draggable = true;
                    if (isCard) {
                        target.classList.add('dragging');
                        dragSource = { type: 'card', r, c };
                    } else if (isItem) {
                        target.classList.add('dragging');
                        dragSource = { type: 'item', r, c, i };
                    }
                }, 300);
            });

            gridArea.addEventListener('mouseup', clearLongPress);
            gridArea.addEventListener('mouseleave', clearLongPress);

            gridArea.addEventListener('dragstart', (e) => {
                if (!dragSource) { e.preventDefault(); return; }
                const target = e.target.closest('.pg-card, .pg-item');
                if (target) target.classList.add('dragging');
                e.dataTransfer.setData('text/plain', JSON.stringify(dragSource));
                e.dataTransfer.effectAllowed = 'move';
            });

            gridArea.addEventListener('dragend', (e) => {
                const target = e.target.closest('.pg-card, .pg-item');
                if (target) {
                    target.draggable = false;
                    target.classList.remove('dragging');
                }
                clearLongPress();
                dragSource = null;
                gridArea.querySelectorAll('.drag-over').forEach(el => {
                    el.classList.remove('drag-over');
                    if (el.classList.contains('pg-card')) el.style.borderLeft = '';
                    if (el.classList.contains('pg-item')) el.style.borderTop = '';
                });
                dragOverTarget = null;
            });

            gridArea.addEventListener('dragover', (e) => {
                e.preventDefault();
                if (!dragSource) return;
                const target = e.target.closest('.pg-card, .pg-item, .pg-row, .pg-cards, .pg-items');
                if (!target) return;
                if (target === dragOverTarget) return;

                if (dragOverTarget) {
                    dragOverTarget.classList.remove('drag-over');
                    if (dragOverTarget.classList.contains('pg-card')) dragOverTarget.style.borderLeft = '';
                    if (dragOverTarget.classList.contains('pg-item')) dragOverTarget.style.borderTop = '';
                }
                dragOverTarget = target;

                if (target.classList.contains('pg-card') && dragSource.type === 'card') {
                    target.classList.add('drag-over');
                    target.style.borderLeft = '4px solid #09f';
                } else if (target.classList.contains('pg-item') && dragSource.type === 'item') {
                    target.classList.add('drag-over');
                    target.style.borderTop = '2px solid #fff';
                } else if (target.classList.contains('pg-row') || target.classList.contains('pg-cards') || target.classList.contains('pg-items')) {
                    target.classList.add('drag-over');
                }
            });

            gridArea.addEventListener('dragleave', (e) => {
                const target = e.target.closest('.pg-card, .pg-item, .pg-row, .pg-cards, .pg-items');
                if (target === dragOverTarget) {
                    target.classList.remove('drag-over');
                    if (target.classList.contains('pg-card')) target.style.borderLeft = '';
                    if (target.classList.contains('pg-item')) target.style.borderTop = '';
                    dragOverTarget = null;
                }
            });

            gridArea.addEventListener('drop', (e) => {
                e.preventDefault();
                if (!dragSource) return;
                const target = e.target.closest('.pg-card, .pg-item, .pg-row, .pg-cards, .pg-items');
                if (!target) return;
                const state = node.promptGridState;
                const src = dragSource;

                let tr, tc, ti;
                if (target.classList.contains('pg-row') || target.classList.contains('pg-cards')) {
                    tr = parseInt(target.closest('.pg-row').dataset.rowIndex);
                } else if (target.classList.contains('pg-items')) {
                    const cardEl = target.closest('.pg-card');
                    tr = parseInt(cardEl.dataset.rowIndex);
                    tc = parseInt(cardEl.dataset.cardIndex);
                } else {
                    tr = parseInt(target.dataset.rowIndex);
                    tc = target.dataset.cardIndex ? parseInt(target.dataset.cardIndex) : undefined;
                    ti = target.dataset.itemIndex ? parseInt(target.dataset.itemIndex) : undefined;
                }

                if (src.type === 'card') {
                    if (src.r === tr && src.c === tc) return;
                    const card = state.rows[src.r].cards.splice(src.c, 1)[0];
                    if (target.classList.contains('pg-card')) {
                        state.rows[tr].cards.splice(tc, 0, card);
                    } else {
                        state.rows[tr].cards.push(card);
                    }
                    save(); fullRender();
                } else if (src.type === 'item') {
                    if (src.r === tr && src.c === tc && src.i === ti) return;
                    const item = state.rows[src.r].cards[src.c].items.splice(src.i, 1)[0];
                    if (target.classList.contains('pg-item')) {
                        state.rows[tr].cards[tc].items.splice(ti, 0, item);
                    } else if (target.classList.contains('pg-card') || target.classList.contains('pg-items')) {
                        state.rows[tr].cards[tc].items.push(item);
                    } else {
                        if (state.rows[tr].cards.length > 0) {
                            state.rows[tr].cards[0].items.push(item);
                        } else {
                            state.rows[src.r].cards[src.c].items.splice(src.i, 0, item);
                        }
                    }
                    save(); fullRender();
                }
                dragSource = null;
            });

            // ========== 工具栏事件 ==========
            toolbar.addEventListener('click', async (e) => {
                const btn = e.target.closest('button');
                if (!btn) return;
                const action = btn.dataset.action;
                switch (action) {
                    case 'load-preset':
                        if (node.currentPreset) {
                            try {
                                const resp = await fetch(`/prompt_grid/load?filename=${node.currentPreset}`);
                                node.promptGridState = normalizeState(await resp.json());
                                node.lastPickedIndices = {};
                                save(); fullRender();
                            } catch (err) { console.error(err); }
                        }
                        break;
                    case 'save-preset': {
                        let n = node.currentPreset ? node.currentPreset.replace(/\.json$/, '') : prompt("预设名:");
                        if (!n) break;
                        await fetch("/prompt_grid/save", {
                            method: "POST",
                            body: JSON.stringify({ filename: n, state: compactState(node.promptGridState) })
                        });
                        node.currentPreset = n + ".json";
                        await refreshPresets();
                        break;
                    }
                    case 'export': {
                        const blob = new Blob([JSON.stringify(compactState(node.promptGridState), null, 2)], { type: "application/json" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = (node.currentPreset || "grid").replace('.json', '') + ".json";
                        a.click();
                        URL.revokeObjectURL(url);
                        break;
                    }
                    case 'import-click':
                        fileInput.click();
                        break;
                    case 'add-row':
                        node.promptGridState.rows.push({ name: `ROW ${node.promptGridState.rows.length + 1}`, enabled: true, cards:[] });
                        save(); fullRender();
                        break;
                }
            });

            fileInput.onchange = async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = async (ev) => {
                    try {
                        node.promptGridState = normalizeState(ev.target.result);
                        node.currentPreset = "";
                        node.lastPickedIndices = {};
                        await refreshPresets();
                        save();
                        fullRender();
                    } catch (err) { console.error("导入失败", err); }
                };
                reader.readAsText(file);
            };

            // 初次渲染
            this.addDOMWidget("prompt_grid_ui", "PROMPT_GRID", container);
            fullRender();
        };

        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function(info) {
            onConfigure?.apply(this, arguments);
            const dataWidget = this.widgets.find(w => w.name === "grid_data");
            if (dataWidget && dataWidget.value && dataWidget.value !== "{}" && dataWidget.value !== "") {
                try {
                    this.promptGridState = normalizeState(dataWidget.value);
                    this.currentPreset = "";
                    if (this._gridArea) {
                        this._gridArea.innerHTML = this._buildHTML(this.promptGridState);
                        this._updateSize();
                    }
                } catch (e) { console.error("Prompt Grid recovery failed", e); }
            }
        };

        nodeType.prototype.onResize = function(size) {
            if (size[0] < 500) size[0] = 500;
            const optimalSize = this.computeSize([size[0], size[1]]);
            if (size[1] < optimalSize[1]) size[1] = optimalSize[1];
        };
    }
});
