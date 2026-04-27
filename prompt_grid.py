import json
import os
import re
import random
from server import PromptServer
from aiohttp import web

BASE_PATH = os.path.dirname(os.path.realpath(__file__))
PRESETS_PATH = os.path.join(BASE_PATH, "presets")
os.makedirs(PRESETS_PATH, exist_ok=True)

FILENAME_RE = re.compile(r'^[a-zA-Z0-9_\-\u4e00-\u9fff\.\s]+$')
_SEQ_STATES = {} 

class PromptGridManager:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "grid_data": ("STRING", {"default": "{}"}),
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
            uid = unique_id[0] if isinstance(unique_id, list) else unique_id
            if uid is None: uid = "default"
            seq_parts = []
            for r_idx, row in enumerate(data.get("rows", [])):
                if not row.get("enabled", True): continue
                for c_idx, card in enumerate(row.get("cards", [])):
                    if card.get("enabled", True) and card.get("sequential", False) and not card.get("selected", []):
                        key = f"{uid}_{r_idx}_{c_idx}"
                        seq_parts.append(f"{key}:{_SEQ_STATES.get(key, 0)}")
            if seq_parts:
                return grid_data + "|seq|" + "|".join(seq_parts)
            return grid_data
        except:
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
        picked_indices = {}

        for r_idx, row in enumerate(data.get("rows", [])):
            if not row.get("enabled", True):
                continue

            cards_output = []
            for c_idx, card in enumerate(row.get("cards", [])):
                if not card.get("enabled", True):
                    continue

                raw_items = card.get("items", [])
                items = [it["p"] if isinstance(it, dict) else it for it in raw_items]
                if not items:
                    continue

                selected = card.get("selected", [])
                valid_selected = [x for x in selected if x in items]

                if valid_selected:
                    cards_output.append(", ".join(valid_selected))
                elif card.get("sequential", False):
                    state_key = f"{uid}_{r_idx}_{c_idx}"
                    current_idx = _SEQ_STATES.get(state_key, 0)
                    pick_idx = current_idx % len(items)
                    cards_output.append(items[pick_idx])
                    _SEQ_STATES[state_key] = current_idx + 1
                    picked_indices[f"{r_idx}_{c_idx}"] = pick_idx
                elif card.get("random", False):
                    pick_idx = rng.randrange(len(items))
                    cards_output.append(items[pick_idx])
                    picked_indices[f"{r_idx}_{c_idx}"] = pick_idx

            if cards_output:
                rows_output.append(", ".join(cards_output) + ",")

        return {
            "ui": {"picked": [picked_indices]},
            "result": ("\n".join(rows_output),)
        }

@PromptServer.instance.routes.get("/prompt_grid/list")
async def list_presets(request):
    files = [f for f in os.listdir(PRESETS_PATH) if f.endswith(".json")]
    return web.json_response(files)

@PromptServer.instance.routes.post("/prompt_grid/save")
async def save_preset(request):
    data = await request.json()
    filename = data.get("filename", "").strip()
    if not FILENAME_RE.match(filename):
        return web.json_response({"error": "文件名含非法字符"}, status=400)
    path = os.path.join(PRESETS_PATH, filename + ".json")
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data["state"], f, indent=4, ensure_ascii=False)
        return web.json_response({"status": "success"})
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)

@PromptServer.instance.routes.get("/prompt_grid/load")
async def load_preset(request):
    filename = request.query.get("filename", "")
    path = os.path.join(PRESETS_PATH, filename)
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return web.json_response(json.load(f))
    return web.Response(status=404)

NODE_CLASS_MAPPINGS = {"PromptGridManager": PromptGridManager}
NODE_DISPLAY_NAME_MAPPINGS = {"PromptGridManager": "Prompt Grid Manager 🧩"}
