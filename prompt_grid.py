import json
import os
import random
from server import PromptServer
from aiohttp import web

BASE_PATH = os.path.dirname(os.path.realpath(__file__))
PRESETS_PATH = os.path.join(BASE_PATH, "presets")
os.makedirs(PRESETS_PATH, exist_ok=True)

# 全局字典，用于记录顺序模式下每个卡片的当前执行索引
_SEQ_STATES = {}

class PromptGridManager:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "grid_data": ("STRING", {"multiline": True, "default": "{}", "forceInput": False}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xffffffffffffffff}),
            },
            # 隐藏输入：获取当前节点的唯一 ID，用于区分不同节点的顺序状态
            "hidden": {"unique_id": "UNIQUE_ID"}
        }

    RETURN_TYPES = ("STRING",)
    FUNCTION = "generate_prompt"
    CATEGORY = "utils"

    # 强制跳过缓存：如果存在“顺序”模式，让 ComfyUI 每次都重新运行此节点
    @classmethod
    def IS_CHANGED(cls, grid_data, seed, unique_id=None):
        try:
            data = json.loads(grid_data)
            for row in data.get("rows", []):
                for card in row.get("cards",[]):
                    if not card.get("multi", False) and card.get("sequential", False):
                        return float("NaN")
        except:
            pass
        return grid_data

    def generate_prompt(self, grid_data, seed, unique_id=None):
        try:
            data = json.loads(grid_data)
        except:
            return ("",)

        # 处理 unique_id（有时引擎会传入列表）
        uid = unique_id[0] if isinstance(unique_id, list) else unique_id
        if uid is None:
            uid = "default"

        rows_output =[]
        rng = random.Random(seed)
        
        for rIdx, row in enumerate(data.get("rows", [])):
            cards_output =[]
            for cIdx, card in enumerate(row.get("cards", [])):
                items = card.get("items",[])
                if not items: 
                    continue
                
                if card.get("multi", False):
                    selected = card.get("selected",[])
                    # 【防线1】：过滤掉不在 items 中的幽灵脏数据
                    valid_selected =[x for x in selected if x in items]
                    if valid_selected: 
                        cards_output.append(", ".join(valid_selected))
                else:
                    # 优先级1：顺序模式
                    if card.get("sequential", False):
                        state_key = f"{uid}_{rIdx}_{cIdx}"
                        current_idx = _SEQ_STATES.get(state_key, 0)
                        
                        # 选取当前项并自动循环取模
                        cards_output.append(items[current_idx % len(items)])
                        
                        # 索引 +1，记录到全局状态中
                        _SEQ_STATES[state_key] = current_idx + 1
                        
                    # 优先级2：随机模式
                    elif card.get("random", False):
                        cards_output.append(rng.choice(items))
                        
                    # 优先级3：普通单选
                    else:
                        selected = card.get("selected",[])
                        # 【防线2】：单选模式同样增加防线
                        valid_selected =[x for x in selected if x in items]
                        if valid_selected: 
                            cards_output.append(valid_selected[0])
        
            if cards_output:
                rows_output.append(", ".join(cards_output))
        
        return ("\n".join(rows_output),)

# API 路由
@PromptServer.instance.routes.get("/prompt_grid/list")
async def list_presets(request):
    files =[f for f in os.listdir(PRESETS_PATH) if f.endswith(".json")]
    return web.json_response(files)

@PromptServer.instance.routes.post("/prompt_grid/save")
async def save_preset(request):
    data = await request.json()
    with open(os.path.join(PRESETS_PATH, data["filename"] + ".json"), "w", encoding="utf-8") as f:
        json.dump(data["state"], f, indent=4, ensure_ascii=False)
    return web.json_response({"status": "success"})

@PromptServer.instance.routes.get("/prompt_grid/load")
async def load_preset(request):
    path = os.path.join(PRESETS_PATH, request.query.get("filename"))
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return web.json_response(json.load(f))
    return web.Response(status=404)

NODE_CLASS_MAPPINGS = {"PromptGridManager": PromptGridManager}
NODE_DISPLAY_NAME_MAPPINGS = {"PromptGridManager": "Prompt Grid Manager 🧩"}