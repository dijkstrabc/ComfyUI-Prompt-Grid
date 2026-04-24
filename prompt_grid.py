import json
import os
import random
from server import PromptServer
from aiohttp import web

BASE_PATH = os.path.dirname(os.path.realpath(__file__))
PRESETS_PATH = os.path.join(BASE_PATH, "presets")
os.makedirs(PRESETS_PATH, exist_ok=True)

_SEQ_STATES = {}

class PromptGridManager:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "grid_data": ("STRING", {"multiline": True, "default": "{}", "forceInput": False}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xffffffffffffffff}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"}
        }

    RETURN_TYPES = ("STRING",)
    FUNCTION = "generate_prompt"
    CATEGORY = "utils"

    @classmethod
    def IS_CHANGED(cls, grid_data, seed, unique_id=None):
        try:
            data = json.loads(grid_data)
            for row in data.get("rows", []):
                for card in row.get("cards",[]):
                    if card.get("enabled", True) and not card.get("multi", False) and card.get("sequential", False):
                        return float("NaN")
        except:
            pass
        return grid_data

    def generate_prompt(self, grid_data, seed, unique_id=None):
        try:
            data = json.loads(grid_data)
        except:
            return ("",)

        uid = unique_id[0] if isinstance(unique_id, list) else unique_id
        if uid is None: uid = "default"

        rows_output = []
        rng = random.Random(seed)
        
        for rIdx, row in enumerate(data.get("rows", [])):
            cards_output = []
            for cIdx, card in enumerate(row.get("cards", [])):
                if not card.get("enabled", True):
                    continue

                items = card.get("items", [])
                if not items: continue
                
                if card.get("multi", False):
                    selected = card.get("selected", [])
                    valid_selected = [x for x in selected if x in items]
                    if valid_selected: 
                        cards_output.append(", ".join(valid_selected))
                else:
                    if card.get("sequential", False):
                        state_key = f"{uid}_{rIdx}_{cIdx}"
                        current_idx = _SEQ_STATES.get(state_key, 0)
                        cards_output.append(items[current_idx % len(items)])
                        _SEQ_STATES[state_key] = current_idx + 1
                    elif card.get("random", False):
                        cards_output.append(rng.choice(items))
                    else:
                        selected = card.get("selected", [])
                        valid_selected = [x for x in selected if x in items]
                        if valid_selected: 
                            cards_output.append(valid_selected[0])
        
            if cards_output:
                row_line = ", ".join(cards_output)
                rows_output.append(row_line + ",")
        
        return ("\n".join(rows_output),)

@PromptServer.instance.routes.get("/prompt_grid/list")
async def list_presets(request):
    files = [f for f in os.listdir(PRESETS_PATH) if f.endswith(".json")]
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
