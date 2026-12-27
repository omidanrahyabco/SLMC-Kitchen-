#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
SLMC Coating Kitchen Workbench v5 — Windows Desktop Application
Selloloz Pushesh Sepahan (ICPS) · 2,450 mm Coated Board Line

Architecture:
- Primary window: pywebview (native Microsoft Edge WebView2 on Windows)
- Fallback: Local HTTP server + Edge/Chrome --app= window or default browser
- Persistence: Local JSON database stored in %APPDATA%/ICPS_SLMC_Workbench/database_v5.json
"""

from __future__ import annotations

import csv
import io
import json
import mimetypes
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional

APP_NAME = "SLMC Coating Kitchen Workbench"
APP_DIR_NAME = "ICPS_SLMC_Workbench"
WEB_WIDTH_M = 2.45
TRIM_WIDTH_M = 2.40


def get_resource_root() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return Path(__file__).resolve().parent


def get_data_dir() -> Path:
    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA") or os.environ.get("LOCALAPPDATA")
        base = Path(appdata) if appdata else Path.home()
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME") or (Path.home() / ".config"))
    target = base / APP_DIR_NAME
    target.mkdir(parents=True, exist_ok=True)
    return target


RESOURCE_ROOT = get_resource_root()
UI_DIR = RESOURCE_ROOT / "ui"
DEFAULT_PAPERS_PATH = RESOURCE_ROOT / "data" / "default_papers.json"
DEFAULT_LAYERS_PATH = RESOURCE_ROOT / "data" / "default_layers.json"
DB_PATH = get_data_dir() / "database_v5.json"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_load_json(path: Path, fallback: Any) -> Any:
    try:
        if path.exists():
            with path.open("r", encoding="utf-8-sig") as f:
                return json.load(f)
    except Exception:
        pass
    return fallback


def _normalize_layer(raw: Dict[str, Any], index: int = 0) -> Dict[str, Any]:
    station = str(raw.get("station") or "CO5").upper()
    is_starch_only = bool(raw.get("isStarchOnly", False))
    gcc = 0.0 if is_starch_only else float(raw.get("gccPph", 65))
    clay = 0.0 if is_starch_only else float(raw.get("clayPph", max(0.0, 100.0 - gcc)))
    gsm = float(raw.get("gsm", 12))
    return {
        "id": str(raw.get("id") or f"layer-{int(time.time() * 1000)}-{index}"),
        "type": "layer",
        "isPreset": bool(raw.get("isPreset", False)),
        "code": str(raw.get("code") or f"{station}-{gsm:g}G").upper(),
        "name": str(raw.get("name") or f"{station} — {gsm:g} gsm"),
        "station": station,
        "gccPph": gcc,
        "clayPph": clay,
        "pigmentSlurrySolids": float(raw.get("pigmentSlurrySolids", 72)),
        "targetSolids": float(raw.get("targetSolids", 66)),
        "latexPph": float(raw.get("latexPph", 11)),
        "latexSolids": float(raw.get("latexSolids", 50)),
        "latexTg": str(raw.get("latexTg") or "mid (+3 to +8 °C)"),
        "cmcPph": float(raw.get("cmcPph", 0.55)),
        "cmcSolids": float(raw.get("cmcSolids", 12)),
        "starchPph": float(raw.get("starchPph", 0)),
        "starchCookedSolids": float(raw.get("starchCookedSolids", 20)),
        "hasePph": float(raw.get("hasePph", 0)),
        "haseSolids": float(raw.get("haseSolids", 30)),
        "dispersantPph": float(raw.get("dispersantPph", 0)),
        "dispersantSolids": float(raw.get("dispersantSolids", 40)),
        "customStationLabel": str(raw.get("customStationLabel") or ""),
        "speed": float(raw.get("speed", 180)),
        "gsm": gsm,
        "shearMode": str(raw.get("shearMode") or "controlled"),
        "t50102Flushed": bool(raw.get("t50102Flushed", False)),
        "isStarchOnly": is_starch_only,
        "notes": str(raw.get("notes") or ""),
        "updatedAt": raw.get("updatedAt") or _now_iso(),
    }


def load_defaults() -> Dict[str, Any]:
    papers = _safe_load_json(DEFAULT_PAPERS_PATH, [])
    raw_layers = _safe_load_json(DEFAULT_LAYERS_PATH, [])
    layers = [_normalize_layer(r, i) for i, r in enumerate(raw_layers) if isinstance(r, dict)]
    return {
        "schemaVersion": 5,
        "updatedAt": _now_iso(),
        "papers": papers if isinstance(papers, list) else [],
        "layers": layers,
        "settings": {
            "theme": "dark",
            "platformOverride": "auto",
            "defaultBatchKg": 500,
        },
    }


class SLMCStore:
    """Thread-safe local JSON persistence manager for papers and single-layer presets."""

    def __init__(self, db_path: Path = DB_PATH):
        self.db_path = db_path
        self.lock = threading.Lock()
        self._ensure_initialized()

    def _ensure_initialized(self) -> None:
        with self.lock:
            if not self.db_path.exists():
                self.db_path.parent.mkdir(parents=True, exist_ok=True)
                self._write_unlocked(load_defaults())

    def _write_unlocked(self, data: Dict[str, Any]) -> None:
        data["updatedAt"] = _now_iso()
        tmp_path = self.db_path.with_suffix(".json.tmp")
        with tmp_path.open("w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        tmp_path.replace(self.db_path)

    def read(self) -> Dict[str, Any]:
        with self.lock:
            data = _safe_load_json(self.db_path, None)
            if not isinstance(data, dict) or "papers" not in data or "layers" not in data:
                data = load_defaults()
                self._write_unlocked(data)
            return data

    def write(self, data: Dict[str, Any]) -> Dict[str, Any]:
        with self.lock:
            payload = {
                "schemaVersion": 5,
                "updatedAt": _now_iso(),
                "papers": data.get("papers", []) if isinstance(data.get("papers"), list) else [],
                "layers": data.get("layers", []) if isinstance(data.get("layers"), list) else [],
                "settings": data.get("settings", {}) if isinstance(data.get("settings"), dict) else {},
            }
            self._write_unlocked(payload)
            return payload

    def upsert_layer(self, layer: Dict[str, Any]) -> Dict[str, Any]:
        db = self.read()
        rec = _normalize_layer(layer)
        layers = db["layers"]
        replaced = False
        for i, item in enumerate(layers):
            if str(item.get("id")) == str(rec["id"]):
                layers[i] = rec
                replaced = True
                break
        if not replaced:
            layers.insert(0, rec)
        db["layers"] = layers
        return self.write(db)

    def delete_layer(self, layer_id: str) -> Dict[str, Any]:
        db = self.read()
        db["layers"] = [x for x in db["layers"] if str(x.get("id")) != str(layer_id)]
        return self.write(db)

    def upsert_paper(self, paper: Dict[str, Any]) -> Dict[str, Any]:
        db = self.read()
        pid = str(paper.get("id") or f"paper-{int(time.time() * 1000)}")
        paper["id"] = pid
        paper["type"] = "paper"
        papers = db["papers"]
        replaced = False
        for i, item in enumerate(papers):
            if str(item.get("id")) == pid:
                papers[i] = paper
                replaced = True
                break
        if not replaced:
            papers.insert(0, paper)
        db["papers"] = papers
        return self.write(db)

    def delete_paper(self, paper_id: str) -> Dict[str, Any]:
        db = self.read()
        db["papers"] = [x for x in db["papers"] if str(x.get("id")) != str(paper_id)]
        return self.write(db)

    def reset_defaults(self) -> Dict[str, Any]:
        return self.write(load_defaults())

    def import_payload(self, parsed: Any) -> Dict[str, Any]:
        db = self.read()
        added_papers = 0
        added_layers = 0

        if isinstance(parsed, list):
            for i, item in enumerate(parsed):
                if isinstance(item, dict):
                    rec = _normalize_layer(item, i)
                    rec["id"] = f"imp-l-{int(time.time() * 1000)}-{i}"
                    rec["isPreset"] = False
                    db["layers"].insert(0, rec)
                    added_layers += 1
        elif isinstance(parsed, dict):
            if isinstance(parsed.get("layers"), list):
                for i, item in enumerate(parsed["layers"]):
                    if isinstance(item, dict):
                        rec = _normalize_layer(item, i)
                        rec["id"] = f"imp-l-{int(time.time() * 1000)}-{i}"
                        rec["isPreset"] = False
                        db["layers"].insert(0, rec)
                        added_layers += 1
            if isinstance(parsed.get("papers"), list):
                for i, item in enumerate(parsed["papers"]):
                    if isinstance(item, dict) and item.get("layers"):
                        item["id"] = f"imp-p-{int(time.time() * 1000)}-{i}"
                        item["type"] = "paper"
                        item["isPreset"] = False
                        db["papers"].insert(0, item)
                        added_papers += 1
            if added_layers == 0 and added_papers == 0:
                if "layers" in parsed and isinstance(parsed["layers"], dict):
                    parsed["id"] = f"imp-p-{int(time.time() * 1000)}"
                    parsed["type"] = "paper"
                    parsed["isPreset"] = False
                    db["papers"].insert(0, parsed)
                    added_papers = 1
                elif "station" in parsed or "gccPph" in parsed:
                    rec = _normalize_layer(parsed, 0)
                    rec["id"] = f"imp-l-{int(time.time() * 1000)}"
                    rec["isPreset"] = False
                    db["layers"].insert(0, rec)
                    added_layers = 1
        else:
            raise ValueError("Invalid JSON format.")

        saved = self.write(db)
        return {
            "database": saved,
            "addedPapers": added_papers,
            "addedLayers": added_layers,
        }


def build_layers_csv(layers: List[Dict[str, Any]]) -> str:
    headers = [
        "code", "name", "station", "gccPph", "clayPph", "pigmentSlurrySolids",
        "latexPph", "latexSolids", "latexTg", "cmcPph", "cmcSolids",
        "starchPph", "starchCookedSolids", "targetSolids", "gsm", "speed",
        "shearMode", "isStarchOnly", "t50102Flushed", "notes",
    ]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    for r in layers:
        writer.writerow([r.get(h, "") for h in headers])
    return buf.getvalue()


class DesktopBridgeAPI:
    def __init__(self, store: SLMCStore):
        self._store = store
        self._window = None

    def attach_window(self, window: Any) -> None:
        self._window = window

    def get_app_info(self) -> Dict[str, Any]:
        return {
            "appName": APP_NAME,
            "dbPath": str(self._store.db_path),
            "platform": "desktop",
            "mode": "pywebview",
        }

    def load_database(self) -> Dict[str, Any]:
        return self._store.read()

    def save_database(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        return self._store.write(payload)

    def save_layer(self, layer: Dict[str, Any]) -> Dict[str, Any]:
        return self._store.upsert_layer(layer)

    def delete_layer(self, layer_id: str) -> Dict[str, Any]:
        return self._store.delete_layer(layer_id)

    def save_paper(self, paper: Dict[str, Any]) -> Dict[str, Any]:
        return self._store.upsert_paper(paper)

    def delete_paper(self, paper_id: str) -> Dict[str, Any]:
        return self._store.delete_paper(paper_id)

    def reset_defaults(self) -> Dict[str, Any]:
        return self._store.reset_defaults()

    def _save_dialog(self, default_name: str, file_types: tuple) -> Optional[str]:
        if self._window is not None:
            try:
                import webview  # type: ignore

                result = self._window.create_file_dialog(
                    webview.SAVE_DIALOG,
                    save_filename=default_name,
                    file_types=file_types,
                )
                if result:
                    return str(result[0] if isinstance(result, (list, tuple)) else result)
                return None
            except Exception:
                pass
        try:
            import tkinter as tk
            from tkinter import filedialog

            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            ext = Path(default_name).suffix
            path = filedialog.asksaveasfilename(
                initialfile=default_name,
                defaultextension=ext,
                filetypes=[("Files", f"*{ext}"), ("All files", "*.*")],
            )
            root.destroy()
            return path or None
        except Exception:
            return None

    def _open_dialog(self, file_types: tuple) -> Optional[str]:
        if self._window is not None:
            try:
                import webview  # type: ignore

                result = self._window.create_file_dialog(
                    webview.OPEN_DIALOG,
                    allow_multiple=False,
                    file_types=file_types,
                )
                if result:
                    return str(result[0] if isinstance(result, (list, tuple)) else result)
                return None
            except Exception:
                pass
        try:
            import tkinter as tk
            from tkinter import filedialog

            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            path = filedialog.askopenfilename(filetypes=[("JSON files", "*.json"), ("All files", "*.*")])
            root.destroy()
            return path or None
        except Exception:
            return None

    def export_json_dialog(self, payload: Any, default_name: str = "slmc_export.json") -> Dict[str, Any]:
        target = self._save_dialog(default_name, ("JSON Files (*.json)", "All files (*.*)"))
        if not target:
            return {"ok": False, "cancelled": True}
        with open(target, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
        return {"ok": True, "path": target}

    def export_csv_dialog(self, layers: List[Dict[str, Any]], default_name: str = "slmc_layers.csv") -> Dict[str, Any]:
        target = self._save_dialog(default_name, ("CSV Files (*.csv)", "All files (*.*)"))
        if not target:
            return {"ok": False, "cancelled": True}
        with open(target, "w", encoding="utf-8-sig", newline="") as f:
            f.write(build_layers_csv(layers))
        return {"ok": True, "path": target}

    def import_json_dialog(self) -> Dict[str, Any]:
        target = self._open_dialog(("JSON Files (*.json)", "All files (*.*)"))
        if not target:
            return {"ok": False, "cancelled": True}
        with open(target, "r", encoding="utf-8-sig") as f:
            parsed = json.load(f)
        res = self._store.import_payload(parsed)
        return {"ok": True, "path": target, **res}


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def make_http_handler(store: SLMCStore):
    class SLMCHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(UI_DIR), **kwargs)

        def log_message(self, format: str, *args) -> None:  # noqa: A002
            return

        def _send_json(self, obj: Any, status: int = 200) -> None:
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _read_body_json(self) -> Any:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            return json.loads(raw.decode("utf-8-sig"))

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/info":
                return self._send_json({"appName": APP_NAME, "dbPath": str(store.db_path), "platform": "desktop", "mode": "http"})
            if parsed.path == "/api/db":
                return self._send_json(store.read())
            if parsed.path == "/api/export/csv":
                db = store.read()
                raw = ("\ufeff" + build_layers_csv(db.get("layers", []))).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/csv; charset=utf-8")
                self.send_header("Content-Disposition", 'attachment; filename="slmc_layers.csv"')
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return
            if parsed.path == "/":
                self.path = "/index.html"
            return super().do_GET()

        def do_POST(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            try:
                body = self._read_body_json()
                if parsed.path == "/api/db":
                    return self._send_json(store.write(body))
                if parsed.path == "/api/layer":
                    return self._send_json(store.upsert_layer(body))
                if parsed.path == "/api/layer/delete":
                    return self._send_json(store.delete_layer(str(body.get("id", ""))))
                if parsed.path == "/api/paper":
                    return self._send_json(store.upsert_paper(body))
                if parsed.path == "/api/paper/delete":
                    return self._send_json(store.delete_paper(str(body.get("id", ""))))
                if parsed.path == "/api/reset":
                    return self._send_json(store.reset_defaults())
                if parsed.path == "/api/import":
                    return self._send_json(store.import_payload(body))
                return self._send_json({"error": "Not found"}, 404)
            except Exception as exc:
                return self._send_json({"error": str(exc)}, 400)

    return SLMCHandler


def start_local_server(store: SLMCStore) -> tuple[ThreadingHTTPServer, int]:
    port = find_free_port()
    server = ThreadingHTTPServer(("127.0.0.1", port), make_http_handler(store))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, port


def _find_edge_or_chrome() -> Optional[str]:
    candidates = [
        "msedge",
        "chrome",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for c in candidates:
        found = shutil.which(c)
        if found:
            return found
        if os.path.exists(c):
            return c
    return None


def main() -> None:
    mimetypes.add_type("font/woff2", ".woff2")
    store = SLMCStore(DB_PATH)
    if "--server" not in sys.argv:
        try:
            import webview  # type: ignore

            api = DesktopBridgeAPI(store)
            index_file = (UI_DIR / "index.html").resolve()
            window = webview.create_window(
                title=APP_NAME,
                url=index_file.as_uri(),
                js_api=api,
                width=1360,
                height=860,
                min_size=(1000, 660),
                text_select=True,
                confirm_close=False,
            )
            api.attach_window(window)
            webview.start(debug=False)
            return
        except Exception as exc:
            print(f"[SLMC] WebView2 unavailable ({exc}). Using local app-mode server...")

    server, port = start_local_server(store)
    url = f"http://127.0.0.1:{port}/index.html"
    print(f"[SLMC] Running at {url}")
    browser = _find_edge_or_chrome()
    if browser and "--headless" not in sys.argv:
        try:
            proc = subprocess.Popen([browser, f"--app={url}", "--window-size=1360,860"])
            proc.wait()
            server.shutdown()
            return
        except Exception:
            pass
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        while True:
            time.sleep(1.0)
    except KeyboardInterrupt:
        server.shutdown()


if __name__ == "__main__":
    main()
