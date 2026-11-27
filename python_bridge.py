#!/usr/bin/env python3
"""
NEXUS PC — On-Demand Python Worker Bridge
Invoked by the Node.js Express server via stdin/stdout JSON for Python-native
ML dataset inspection, training CSV parsing, yt-dlp media downloads, external DB
connectors, and custom Python plugins.
"""

import csv
import hashlib
import importlib.util
import json
import os
import subprocess
import sys
import urllib.parse
from pathlib import Path

def resolve_data_dir():
    env_dir = os.environ.get("DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    if os.name == "nt":
        base = Path(os.environ.get("APPDATA") or (Path.home() / "AppData" / "Roaming"))
        return base / "nexus-pc-command-center"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "nexus-pc-command-center"
    xdg = Path(os.environ.get("XDG_CONFIG_HOME") or (Path.home() / ".config"))
    return xdg / "nexus-pc-command-center"


DATA_DIR = resolve_data_dir()
PLUGIN_DIR = DATA_DIR / "plugins"


def cmd_yolo_inspect(payload):
    folder = Path(payload.get("folder", "")).resolve()
    if not folder.is_dir():
        raise FileNotFoundError(f"Dataset folder not found: {folder}")
    img_exts = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
    images = {}
    labels = {}
    hashes = {}
    duplicates = []

    for root, _, files in os.walk(folder):
        for fn in files:
            fp = Path(root) / fn
            ext = fp.suffix.lower()
            if ext in img_exts:
                images[fp.stem] = fp
                try:
                    if fp.stat().st_size < 15 * 1024 * 1024:
                        h = hashlib.sha256(fp.read_bytes()).hexdigest()
                        if h in hashes:
                            duplicates.append([str(hashes[h]), str(fp)])
                        else:
                            hashes[h] = fp
                except Exception:
                    pass
            elif ext == ".txt" and fn.lower() != "classes.txt":
                labels[fp.stem] = fp

    missing_labels = [str(p) for stem, p in images.items() if stem not in labels]
    orphan_labels = [str(p) for stem, p in labels.items() if stem not in images]
    empty_labels = []
    class_counts = {}
    total_boxes = 0

    for _, lp in labels.items():
        txt = lp.read_text(encoding="utf-8", errors="replace").strip()
        if not txt:
            empty_labels.append(str(lp))
            continue
        for line in txt.splitlines():
            parts = line.strip().split()
            if len(parts) >= 5:
                cls = parts[0]
                class_counts[cls] = class_counts.get(cls, 0) + 1
                total_boxes += 1

    return {
        "folder": str(folder),
        "total_images": len(images),
        "total_label_files": len(labels),
        "total_boxes": total_boxes,
        "missing_labels_count": len(missing_labels),
        "missing_labels_sample": missing_labels[:25],
        "orphan_labels_count": len(orphan_labels),
        "empty_labels_count": len(empty_labels),
        "duplicate_images_count": len(duplicates),
        "duplicates_sample": duplicates[:15],
        "class_distribution": class_counts,
    }


def cmd_train_csv(payload):
    p = Path(payload.get("path", "")).resolve()
    if not p.is_file():
        raise FileNotFoundError(f"Training CSV not found: {p}")
    with open(p, "r", encoding="utf-8", errors="replace") as f:
        rows = [[c.strip() for c in r] for r in csv.reader(f) if r]
    if not rows:
        return {"headers": [], "rows": []}
    return {"headers": rows[0], "rows": rows[1:][-100:]}


def cmd_ytdlp(payload):
    url = str(payload.get("url", "")).strip()
    mode = payload.get("mode", "mp4")
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("URL must begin with http:// or https://")
    dl_dir = (Path(payload.get("downloads_dir", "")) if payload.get("downloads_dir") else (Path.home() / "Downloads")).resolve()
    dl_dir.mkdir(parents=True, exist_ok=True)
    import shutil
    if shutil.which("yt-dlp"):
        bin_cmd = ["yt-dlp"]
    elif importlib.util.find_spec("yt_dlp"):
        bin_cmd = [sys.executable, "-m", "yt_dlp"]
    else:
        raise RuntimeError("yt-dlp is not installed on the host. Install via: pip install yt-dlp")

    before = {p.name: p.stat().st_mtime for p in dl_dir.iterdir() if p.is_file()}
    out_tmpl = str(dl_dir / "%(title).80s.%(ext)s")
    if mode == "mp3":
        args = [*bin_cmd, "-x", "--audio-format", "mp3", "--audio-quality", "0", "--print", "after_move:filepath", "-o", out_tmpl, url]
    else:
        args = [*bin_cmd, "-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best", "--merge-output-format", "mp4", "--print", "after_move:filepath", "-o", out_tmpl, url]
    proc = subprocess.run(args, capture_output=True, text=True, errors="replace", timeout=240)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout or "yt-dlp failed").strip()[-600:])
    final_file = None
    for line in reversed((proc.stdout or "").splitlines()):
        cand = line.strip()
        if cand and Path(cand).is_file():
            final_file = Path(cand).resolve()
            break
    if not final_file:
        newer = [p for p in dl_dir.iterdir() if p.is_file() and (p.name not in before or p.stat().st_mtime > before.get(p.name, 0))]
        if newer:
            final_file = max(newer, key=lambda p: p.stat().st_mtime).resolve()
    res = {"ok": True, "downloads_dir": str(dl_dir), "output": (proc.stdout + "\n" + proc.stderr)[-1200:]}
    if final_file and final_file.is_file():
        res.update({
            "filepath": str(final_file),
            "filename": final_file.name,
            "ext": final_file.suffix.lower(),
            "size": final_file.stat().st_size,
        })
    return res


def cmd_plugins_list(_payload):
    PLUGIN_DIR.mkdir(parents=True, exist_ok=True)
    plugins = []
    for fp in sorted(PLUGIN_DIR.glob("*.py")):
        try:
            spec = importlib.util.spec_from_file_location(f"nexus_plugin_{fp.stem}", fp)
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            plugins.append({
                "name": fp.stem,
                "description": (getattr(mod, "__doc__", "") or "Python plugin").strip(),
                "path": str(fp),
                "has_run": callable(getattr(mod, "run", None)),
            })
        except Exception as e:
            plugins.append({"name": fp.stem, "error": str(e), "path": str(fp), "has_run": False})
    return {"plugins": plugins, "plugin_dir": str(PLUGIN_DIR)}


def cmd_plugin_run(payload):
    name = str(payload.get("name", "")).strip()
    if not name or "/" in name or "\\" in name or ".." in name:
        raise ValueError("Invalid plugin name")
    fp = (PLUGIN_DIR / f"{name}.py").resolve()
    if not fp.is_file():
        raise FileNotFoundError(f"Plugin not found: {name}")
    spec = importlib.util.spec_from_file_location(f"nexus_plugin_{fp.stem}", fp)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    fn = getattr(mod, "run", None)
    if not callable(fn):
        raise RuntimeError("Plugin does not define a callable run(payload) function")
    return {"result": fn(payload.get("args", {}))}


def cmd_external_db(payload):
    action = payload.get("action", "tables")
    uri = str(payload.get("uri", "")).strip()
    sql_text = str(payload.get("sql", "")).strip()
    u = urllib.parse.urlparse(uri)
    sch = u.scheme.lower()
    host = u.hostname or "127.0.0.1"
    port = u.port
    user = urllib.parse.unquote(u.username or "")
    password = urllib.parse.unquote(u.password or "")
    dbname = u.path.lstrip("/")

    if sch == "redis":
        import redis
        r = redis.from_url(uri, decode_responses=True)
        try:
            if action == "tables":
                return {"tables": sorted(list(r.scan_iter(count=200)))[:150]}
            import shlex
            parts = shlex.split(sql_text.rstrip(";"))
            if len(parts) >= 4 and parts[0].upper() == "SELECT" and parts[2].upper() == "FROM":
                key = parts[3].strip('"`\'')
                ktype = r.type(key)
                val = r.get(key) if ktype == "string" else json.dumps(r.hgetall(key) if ktype == "hash" else (r.lrange(key, 0, 100) if ktype == "list" else f"<{ktype}>"))
                return {"columns": ["key", "type", "value"], "rows": [[key, ktype, val]]}
            res = r.execute_command(*parts)
            return {"columns": ["result"], "rows": [[json.dumps(res) if isinstance(res, (list, dict)) else str(res)]]}
        finally:
            r.close()

    if sch in ("mongodb", "mongodb+srv"):
        import pymongo, re
        client = pymongo.MongoClient(uri, serverSelectionTimeoutMS=4000)
        db = client[dbname or "test"]
        try:
            if action == "tables":
                return {"tables": sorted(db.list_collection_names())}
            m = re.match(r"SELECT\s+\*\s+FROM\s+([a-zA-Z0-9_.\-]+)", sql_text, re.IGNORECASE)
            if m:
                docs = list(db[m.group(1)].find({}, limit=100))
            else:
                q_obj = json.loads(sql_text)
                docs = list(db[q_obj["collection"]].find(q_obj.get("filter", {}), limit=100))
            rows = [[str(d.get("_id", "")), json.dumps({k: str(v) if not isinstance(v, (str, int, float, bool, type(None), list, dict)) else v for k, v in d.items()})] for d in docs]
            return {"columns": ["_id", "document"], "rows": rows}
        finally:
            client.close()

    if sch in ("postgres", "postgresql"):
        try:
            import psycopg
            conn = psycopg.connect(uri)
        except ImportError:
            import psycopg2
            conn = psycopg2.connect(uri)
    elif sch in ("mysql", "mariadb"):
        try:
            import pymysql
            conn = pymysql.connect(host=host, port=port or 3306, user=user or "root", password=password, database=dbname, charset="utf8mb4")
        except ImportError:
            import mysql.connector
            conn = mysql.connector.connect(host=host, port=port or 3306, user=user or "root", password=password, database=dbname)
    elif sch == "oracle":
        import oracledb
        conn = oracledb.connect(user=user, password=password, dsn=f"{host}:{port or 1521}/{dbname}")
    elif sch in ("mssql", "sqlserver"):
        import pyodbc
        conn = pyodbc.connect(f"DRIVER={{ODBC Driver 17 for SQL Server}};SERVER={host},{port or 1433};DATABASE={dbname};UID={user};PWD={password}")
    else:
        raise ValueError(f"Unsupported database URI scheme: {sch}")

    try:
        cur = conn.cursor()
        if action == "tables":
            if sch in ("mysql", "mariadb"):
                cur.execute("SHOW TABLES")
            elif sch in ("postgres", "postgresql"):
                cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")
            elif sch == "oracle":
                cur.execute("SELECT table_name FROM user_tables ORDER BY table_name")
            else:
                cur.execute("SELECT table_name FROM information_schema.tables WHERE table_type='BASE TABLE' ORDER BY table_name")
            return {"tables": [r[0] for r in cur.fetchall()]}
        cur.execute(sql_text.rstrip(";"))
        if cur.description:
            cols = [d[0] for d in cur.description]
            rows = [[None if v is None else (str(v) if isinstance(v, (bytes, bytearray)) else v) for v in r] for r in cur.fetchmany(500)]
        else:
            conn.commit()
            cols = ["rows_affected"]
            rows = [[cur.rowcount]]
        return {"columns": cols, "rows": rows}
    finally:
        conn.close()


HANDLERS = {
    "yolo_inspect": cmd_yolo_inspect,
    "train_csv": cmd_train_csv,
    "ytdlp": cmd_ytdlp,
    "plugins_list": cmd_plugins_list,
    "plugin_run": cmd_plugin_run,
    "external_db": cmd_external_db,
}


def main():
    try:
        raw = sys.stdin.read()
        req = json.loads(raw) if raw.strip() else {}
        op = req.get("op", "")
        if op not in HANDLERS:
            raise ValueError(f"Unknown bridge operation: {op}")
        res = HANDLERS[op](req.get("payload", {}))
        print(json.dumps({"ok": True, "data": res}))
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
