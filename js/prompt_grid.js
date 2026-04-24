import { app } from "../../scripts/app.js";

// 转义函数：防止输入 <lora:...> 时破坏 HTML 结构
const escapeHTML = (str) => {
    return str.replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;');
};

app.registerExtension({
    name: "Comfy.PromptGridManager",
    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData.name !== "PromptGridManager") return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            onNodeCreated?.apply(this, arguments);
            const node = this;

            // 初始状态
            let state = { rows:[{ id: Date.now(), name: "ROW 1", cards:[{ name: "Card 1", items: [], selected:[], multi: false, random: false, sequential: false }] }] };

            const dataWidget = node.widgets.find(w => w.name === "grid_data");
            if (dataWidget) {
                dataWidget.type = "hidden";
                try { if (dataWidget.value && dataWidget.value !== "{}") state = JSON.parse(dataWidget.value); } catch (e) {}
            }

            const container = document.createElement("div");
            container.style.cssText = `
                background: #121212; padding: 12px; color: #eee;
                width: 100%; box-sizing: border-box; height: auto;
            `;

            const render = async () => {
                const frag = document.createDocumentFragment();
                const mainWrapper = document.createElement("div");
                mainWrapper.style.cssText = "display: flex; flex-direction: column; gap: 10px;";

                // --- 1. 顶部工具栏 ---
                const toolbar = document.createElement("div");
                toolbar.style.cssText = "display:flex; gap:5px; align-items:center; border-bottom:1px solid #333; padding-bottom:8px;";
                toolbar.innerHTML = `
                    <select id="p-sel" style="flex-grow:1; background:#222; color:#fff; border:1px solid #444; font-size:11px; height:22px;"></select>
                    <button id="p-load" title="加载预设" style="padding:1px 6px;">L</button>
                    <button id="p-save" title="保存预设" style="padding:1px 6px;">S</button>
                    <span style="color:#444;">|</span>
                    <button id="p-export" style="font-size:10px;">导出</button>
                    <button id="p-import" style="font-size:10px;">导入</button>
                    <button id="add-row" style="background:#262; color:#fff; font-size:11px; margin-left:5px;">+行</button>
                    <input type="file" id="file-in" style="display:none" accept=".json">
                `;
                
                const sel = toolbar.querySelector("#p-sel");
                const refresh = async () => {
                    const files = await (await fetch("/prompt_grid/list")).json();
                    sel.innerHTML = '<option value="">--预设--</option>' + files.map(f => `<option value="${escapeHTML(f)}">${escapeHTML(f.replace('.json',''))}</option>`).join('');
                };
                refresh();

                toolbar.querySelector("#p-load").onclick = async () => {
                    if (!sel.value) return;
                    state = await (await fetch(`/prompt_grid/load?filename=${sel.value}`)).json();
                    saveAndRefresh();
                };
                toolbar.querySelector("#p-save").onclick = async () => {
                    const n = prompt("预设名:");
                    if (n) { await fetch("/prompt_grid/save", { method:"POST", body:JSON.stringify({filename:n, state:state}) }); refresh(); }
                };
                toolbar.querySelector("#p-export").onclick = () => {
                    const blob = new Blob([JSON.stringify(state, null, 2)], {type: "application/json"});
                    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "grid.json"; a.click();
                };
                toolbar.querySelector("#p-import").onclick = () => toolbar.querySelector("#file-in").click();
                toolbar.querySelector("#file-in").onchange = (e) => {
                    const reader = new FileReader();
                    reader.onload = (ev) => { try { state = JSON.parse(ev.target.result); saveAndRefresh(); } catch(err) { alert("非法JSON"); } };
                    reader.readAsText(e.target.files[0]);
                };
                toolbar.querySelector("#add-row").onclick = () => { 
                    state.rows.push({id:Date.now(), name: `ROW ${state.rows.length + 1}`, cards:[]}); 
                    saveAndRefresh(); 
                };
                mainWrapper.appendChild(toolbar);

                // --- 2. 渲染行和卡片 ---
                state.rows.forEach((row, rIdx) => {
                    const rowWrap = document.createElement("div");
                    rowWrap.style.cssText = "display:flex; flex-direction:column; gap:5px; border-bottom: 1px solid #222; padding-bottom:8px; margin-bottom:4px;";

                    const rowOps = document.createElement("div");
                    rowOps.style.cssText = "display:flex; justify-content:space-between; align-items:center;";
                    
                    const rowNameInp = document.createElement("input");
                    rowNameInp.value = row.name || `ROW ${rIdx + 1}`; 
                    rowNameInp.style.cssText = "background:transparent; border:none; border-bottom:1px dashed #444; color:#777; font-weight:bold; font-size:10px; width:120px;";
                    rowNameInp.onchange = (e) => { row.name = e.target.value; save(); };

                    const btnGroup = document.createElement("div");
                    btnGroup.style.cssText = "display:flex; gap:5px;";
                    btnGroup.innerHTML = `
                        <button class="add-c" style="font-size:10px; background:#345;">+卡片</button>
                        <button class="del-r" style="font-size:10px; background:#422;">移除</button>
                    `;
                    btnGroup.querySelector(".add-c").onclick = () => { row.cards.push({name:"New", items:[], selected:[], multi:false, random:false, sequential:false}); saveAndRefresh(); };
                    btnGroup.querySelector(".del-r").onclick = () => { if(confirm("删除行?")) { state.rows.splice(rIdx,1); saveAndRefresh(); } };
                    
                    rowOps.appendChild(rowNameInp);
                    rowOps.appendChild(btnGroup);
                    rowWrap.appendChild(rowOps);

                    const cardsArea = document.createElement("div");
                    cardsArea.style.cssText = "display:flex; flex-wrap:wrap; gap:8px;";

                    row.cards.forEach((card, cIdx) => {
                        // 【数据自愈】：清理掉 selected 中不存在于 items 里的幽灵脏数据
                        if (card.selected) {
                            card.selected = card.selected.filter(val => card.items.includes(val));
                        }

                        const cardEl = document.createElement("div");
                        cardEl.style.cssText = "background:#1a1a1a; border:1px solid #333; border-radius:4px; padding:6px; flex: 1 1 180px; min-width:150px; display:flex; flex-direction:column; gap:4px; box-sizing:border-box;";

                        const head = document.createElement("div");
                        head.style.cssText = "display:flex; align-items:center; gap:3px; width:100%; border-bottom:1px solid #333; padding-bottom:4px;";
                        
                        const btnAddIt = document.createElement("button");
                        btnAddIt.innerText = "+";
                        btnAddIt.title = "添加元素";
                        btnAddIt.style.cssText = "font-size:12px; font-weight:bold; width:16px; height:16px; line-height:1; padding:0; background:#285; color:#fff; border:none; border-radius:2px; cursor:pointer; flex-shrink:0;";
                        btnAddIt.onclick = () => { const v = prompt("输入 Prompt 元素:"); if(v) { card.items.push(v); saveAndRefresh(); } };

                        const nameInp = document.createElement("input");
                        nameInp.value = card.name;
                        nameInp.style.cssText = "background:transparent; border:none; color:#09f; font-weight:bold; width:30px; flex-grow:1; font-size:11px;";
                        nameInp.onchange = (e) => { card.name = e.target.value; save(); };

                        const btnWrap = document.createElement("div");
                        btnWrap.style.cssText = "display:flex; gap:2px; flex-shrink:0;";

                        const btnMode = document.createElement("button");
                        btnMode.innerText = card.multi ? "多" : "单";
                        btnMode.style.cssText = "font-size:9px; padding:1px 3px;";
                        btnMode.onclick = () => { card.multi = !card.multi; card.selected=[]; saveAndRefresh(); };
                        btnWrap.appendChild(btnMode);

                        if (card.multi) {
                            const bAll = document.createElement("button"); bAll.innerText = "全"; bAll.style.cssText="font-size:9px; padding:1px 2px;";
                            bAll.onclick = () => { card.selected =[...card.items]; saveAndRefresh(); };
                            const bNone = document.createElement("button"); bNone.innerText = "无"; bNone.style.cssText="font-size:9px; padding:1px 2px;";
                            bNone.onclick = () => { card.selected =[]; saveAndRefresh(); };
                            btnWrap.append(bAll, bNone);
                        } else {
                            const randLabel = document.createElement("label");
                            randLabel.style.cssText = "font-size:9px; display:flex; align-items:center; gap:1px; color:#aaa; cursor:pointer;";
                            randLabel.innerHTML = `<input type="checkbox" ${card.random ? 'checked' : ''} style="width:10px;height:10px;">随`;
                            
                            const seqLabel = document.createElement("label");
                            seqLabel.style.cssText = "font-size:9px; display:flex; align-items:center; gap:1px; color:#aaa; cursor:pointer;";
                            seqLabel.innerHTML = `<input type="checkbox" ${card.sequential ? 'checked' : ''} style="width:10px;height:10px;">顺`;

                            const cbRand = randLabel.querySelector("input");
                            const cbSeq = seqLabel.querySelector("input");

                            cbRand.onchange = (e) => {
                                card.random = e.target.checked;
                                if (card.random) { card.sequential = false; cbSeq.checked = false; }
                                save();
                            };
                            cbSeq.onchange = (e) => {
                                card.sequential = e.target.checked;
                                if (card.sequential) { card.random = false; cbRand.checked = false; }
                                save();
                            };

                            btnWrap.append(randLabel, seqLabel);
                        }

                        const btnDelC = document.createElement("button");
                        btnDelC.innerText = "×"; btnDelC.style.cssText = "font-size:12px; color:#f44; background:none; border:none; padding:0 2px; cursor:pointer;";
                        btnDelC.onclick = () => { if(confirm("删除卡片?")) { row.cards.splice(cIdx,1); saveAndRefresh(); } };
                        
                        head.append(btnAddIt, nameInp, btnWrap, btnDelC);
                        cardEl.appendChild(head);

                        const list = document.createElement("div");
                        list.style.cssText = "display:flex; flex-direction:column; gap:2px;";
                        card.items.forEach((it, iIdx) => {
                            const itemRow = document.createElement("div");
                            itemRow.style.cssText = "position:relative; display:flex; align-items:flex-start; gap:4px; font-size:11px; padding:3px; background:#222; border-radius:2px;";
                            const checked = card.selected.includes(it);
                            const safeIt = escapeHTML(it);

                            itemRow.innerHTML = `
                                <input type="${card.multi ? 'checkbox' : 'radio'}" name="r${rIdx}c${cIdx}" ${checked ? 'checked' : ''} style="margin-top:2px; flex-shrink:0;">
                                <div style="flex-grow:1; line-height:1.3; cursor:default; display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; word-break:break-word;" title="${safeIt}">${safeIt}</div>
                                
                                <div class="item-ops" style="display:none; position:absolute; right:2px; top:50%; transform:translateY(-50%); background:#222; box-shadow:-4px 0 4px #222; gap:2px; padding-left:2px; z-index:2; align-items:center;">
                                    <button class="mv-up" title="上移" style="padding:0 3px; background:#444; border:none; color:#ddd; cursor:pointer; font-size:10px; border-radius:2px;">↑</button>
                                    <button class="mv-dn" title="下移" style="padding:0 3px; background:#444; border:none; color:#ddd; cursor:pointer; font-size:10px; border-radius:2px;">↓</button>
                                    <button class="del-i" title="删除" style="padding:0 4px; background:#622; border:none; color:#f55; cursor:pointer; font-size:10px; border-radius:2px;">×</button>
                                </div>
                            `;
                            
                            itemRow.onmouseenter = () => { itemRow.querySelector('.item-ops').style.display = 'flex'; };
                            itemRow.onmouseleave = () => { itemRow.querySelector('.item-ops').style.display = 'none'; };

                            itemRow.querySelector("input").onchange = (e) => {
                                if (card.multi) {
                                    if (e.target.checked) card.selected.push(it);
                                    else card.selected = card.selected.filter(x => x !== it);
                                } else { card.selected = [it]; }
                                save();
                            };
                            itemRow.querySelector(".mv-up").onclick = () => {
                                if (iIdx > 0) { [card.items[iIdx-1], card.items[iIdx]] = [card.items[iIdx], card.items[iIdx-1]]; saveAndRefresh(); }
                            };
                            itemRow.querySelector(".mv-dn").onclick = () => {
                                if (iIdx < card.items.length - 1) {[card.items[iIdx+1], card.items[iIdx]] =[card.items[iIdx], card.items[iIdx+1]]; saveAndRefresh(); }
                            };
                            itemRow.querySelector(".del-i").onclick = () => {
                                if(confirm("删除元素?")) { 
                                    card.items.splice(iIdx,1); 
                                    // 精确移除：只移除第一个匹配的项，防止误删同名的兄弟元素
                                    const sIdx = card.selected.indexOf(it);
                                    if (sIdx > -1) card.selected.splice(sIdx, 1);
                                    saveAndRefresh(); 
                                }
                            };
                            
                            list.appendChild(itemRow);
                        });
                        cardEl.appendChild(list);
                        cardsArea.appendChild(cardEl);
                    });
                    
                    rowWrap.appendChild(cardsArea);
                    mainWrapper.appendChild(rowWrap);
                });

                frag.appendChild(mainWrapper);
                container.replaceChildren(frag);

                // 计算真实高度
                requestAnimationFrame(() => {
                    if (container.scrollHeight > 50) {
                        const optimalSize = node.computeSize([node.size[0], node.size[1]]);
                        node.setSize([node.size[0], optimalSize[1]]);
                        app.canvas.setDirty(true, true);
                    }
                });
            };

            const save = () => { dataWidget.value = JSON.stringify(state); };
            const saveAndRefresh = () => { save(); render(); };

            // 向底层引擎提供 HTML 容器的高度
            const domWidget = this.addDOMWidget("prompt_grid_ui", "PROMPT_GRID", container);
            domWidget.computeSize = function() {
                return[0, container.scrollHeight ? container.scrollHeight + 10 : 100];
            };

            render();
        };

        // 拦截缩放事件：确保节点不会被缩放到遮挡内容
        const originalOnResize = nodeType.prototype.onResize;
        nodeType.prototype.onResize = function(size) {
            if (originalOnResize) originalOnResize.apply(this, arguments);
            if (size[0] < 500) size[0] = 500;
            
            const optimalSize = this.computeSize([size[0], size[1]]);
            if (size[1] < optimalSize[1]) {
                size[1] = optimalSize[1];
            }
        };
    }
});