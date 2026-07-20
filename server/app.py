import os
import re
import json
import time
import subprocess
import threading
import queue
from flask import Flask, request, jsonify, Response

try:
    import psutil
    HAS_PSUTIL = True
except ImportError:
    HAS_PSUTIL = False

app = Flask(__name__, static_folder='.', static_url_path='/static')

# ---------------------------------------------------------------------------
# Global state for merge progress (single-user local app)
# ---------------------------------------------------------------------------
merge_state = {
    "running": False,
    "progress": 0,        # 0-100
    "current_shard": "",
    "total_shards": 0,
    "loaded_shards": 0,
    "message": "",
    "status": "idle",     # idle | merging | complete | error
    "error": "",
    "ram_used_mb": 0,
}
event_queue: queue.Queue = queue.Queue()


def push_event(data: dict):
    """Push a progress event to the SSE queue."""
    event_queue.put(data)


def natural_sort_key(s: str):
    """Sort strings with embedded numbers naturally."""
    return [
        int(text) if text.isdigit() else text.lower()
        for text in re.split(r"(\d+)", s)
    ]


# ---------------------------------------------------------------------------
# Routes — Pages
# ---------------------------------------------------------------------------
@app.route("/")
def index():
    return app.send_static_file("index.html")


# ---------------------------------------------------------------------------
# Routes — API
# ---------------------------------------------------------------------------
@app.route("/api/list_dirs", methods=["POST"])
def list_dirs():
    """List subdirectories for a given path to populate the web file browser.
    If path is empty, returns the available root drives.
    """
    path = request.json.get("path", "").strip()
    
    # If no path is provided, return the root drives (Windows)
    if not path:
        drives = []
        import string
        for c in string.ascii_uppercase:
            drive = f"{c}:\\"
            if os.path.exists(drive):
                drives.append(drive)
        return jsonify({"path": "", "parent": "", "dirs": drives})
    
    if not os.path.isdir(path):
        return jsonify({"error": "Path does not exist"}), 400
        
    path = os.path.abspath(path)
    parent = os.path.dirname(path)
    
    # If we are at the root of a drive (e.g., C:\), parent should be empty to go back to drive list
    if parent == path:
        parent = ""
        
    dirs = []
    files = []
    try:
        for entry in os.scandir(path):
            # Hide Windows system folders like $RECYCLE.BIN
            if entry.name.startswith('$'):
                continue
            if entry.is_dir():
                dirs.append(entry.name)
            elif entry.is_file():
                files.append(entry.name)
    except PermissionError:
        pass # Skip folders we don't have permission to read
    except Exception as e:
        print(f"Error reading dir {path}: {e}")
        
    # Sort naturally
    dirs.sort(key=natural_sort_key)
    files.sort(key=natural_sort_key)
    
    return jsonify({
        "path": path,
        "parent": parent,
        "dirs": dirs,
        "files": files
    })


@app.route("/api/validate_path", methods=["POST"])
def validate_path():
    """Validate a manually-typed folder path."""
    path = request.json.get("path", "").strip()
    if path and os.path.isdir(path):
        return jsonify({"valid": True, "path": os.path.normpath(path)})
    return jsonify({"valid": False, "path": ""})


@app.route("/api/scan", methods=["POST"])
def scan_shards():
    """Scan a directory for .safetensors shard files."""
    folder = request.json.get("folder", "")
    if not folder or not os.path.isdir(folder):
        return jsonify({"error": "Invalid folder path"}), 400

    files = []
    total_size = 0
    for f in os.listdir(folder):
        if f.lower().endswith(".safetensors"):
            full = os.path.join(folder, f)
            size = os.path.getsize(full)
            files.append({"name": f, "size": size})
            total_size += size

    files.sort(key=lambda x: natural_sort_key(x["name"]))

    return jsonify({
        "files": files,
        "total_size": total_size,
        "folder": folder,
    })


@app.route("/api/merge", methods=["POST"])
def start_merge():
    """Start the merge process in a background thread."""
    global merge_state

    if merge_state["running"]:
        return jsonify({"error": "A merge is already in progress"}), 409

    data = request.json
    input_folder = data.get("input_folder", "")
    output_folder = data.get("output_folder", "")
    output_filename = data.get("output_filename", "merged.safetensors")
    selected_shards = data.get("shards", [])

    # Validation
    if not input_folder or not os.path.isdir(input_folder):
        return jsonify({"error": "Invalid input folder"}), 400
    if not output_folder or not os.path.isdir(output_folder):
        return jsonify({"error": "Invalid output folder"}), 400
    if not selected_shards:
        return jsonify({"error": "No shards selected"}), 400
        
    # Guarantee correct sequential order (00001 -> 00002 -> etc.)
    selected_shards.sort(key=natural_sort_key)
        
    # Strict Sequence Checker
    expected_total = None
    for shard in selected_shards:
        match = re.search(r'(\d+)-of-(\d+)', shard)
        if match:
            expected_total = int(match.group(2))
            break
            
    if expected_total is not None and len(selected_shards) != expected_total:
        return jsonify({
            "error": f"Incomplete sequence! You selected {len(selected_shards)} shards, but the filenames indicate this model requires {expected_total} shards."
        }), 400

    if not output_filename.endswith(".safetensors"):
        output_filename += ".safetensors"

    output_path = os.path.join(output_folder, output_filename)

    # Reset state
    merge_state = {
        "running": True,
        "progress": 0,
        "current_shard": "",
        "total_shards": len(selected_shards),
        "loaded_shards": 0,
        "message": "Starting merge...",
        "status": "merging",
        "error": "",
        "ram_used_mb": 0,
    }

    # Drain any stale events
    while not event_queue.empty():
        try:
            event_queue.get_nowait()
        except queue.Empty:
            break

    thread = threading.Thread(
        target=_merge_worker,
        args=(input_folder, output_path, selected_shards),
        daemon=True,
    )
    thread.start()

    return jsonify({"message": "Merge started", "output_path": output_path})


def _merge_worker(input_folder: str, output_path: str, shards: list[str]):
    """Background worker that performs the actual merge."""
    global merge_state

    try:
        from safetensors import safe_open
        from safetensors.torch import save_file

        merged_tensors = {}
        total = len(shards)
        
        # Pre-calculate file sizes for consistent RAM estimation
        shard_sizes = [os.path.getsize(os.path.join(input_folder, s)) for s in shards]
        loaded_bytes_base = 0

        for i, shard_name in enumerate(shards):
            shard_path = os.path.join(input_folder, shard_name)
            shard_size = shard_sizes[i]
            
            merge_state["current_shard"] = shard_name
            merge_state["loaded_shards"] = i
            merge_state["message"] = f"Loading shard {i + 1}/{total}: {shard_name}"
            merge_state["progress"] = int((i / total) * 80)  # 0-80% for loading
            merge_state["ram_used_mb"] = loaded_bytes_base / (1024 * 1024)
            push_event({**merge_state})

            import time
            last_update_time = time.time()
            with safe_open(shard_path, framework="pt", device="cpu") as f:
                keys = f.keys()
                num_keys = len(keys)
                for key_idx, key in enumerate(keys):
                    merged_tensors[key] = f.get_tensor(key)
                    
                    # Update UI with RAM usage at most every 0.5 seconds
                    current_time = time.time()
                    if current_time - last_update_time > 0.5:
                        current_loaded_bytes = loaded_bytes_base + (shard_size * (key_idx / max(1, num_keys)))
                        merge_state["ram_used_mb"] = current_loaded_bytes / (1024 * 1024)
                        push_event({**merge_state})
                        last_update_time = current_time
                        
            loaded_bytes_base += shard_size

        # Saving phase (80-100%)
        merge_state["loaded_shards"] = total
        merge_state["message"] = f"All shards loaded! Saving merged file..."
        merge_state["progress"] = 85
        merge_state["ram_used_mb"] = loaded_bytes_base / (1024 * 1024)
        push_event({**merge_state})

        save_file(merged_tensors, output_path)

        output_size = os.path.getsize(output_path)
        merge_state["progress"] = 100
        merge_state["message"] = f"Merge complete! Output: {os.path.basename(output_path)} ({_format_size(output_size)})"
        merge_state["status"] = "complete"
        merge_state["running"] = False
        merge_state["ram_used_mb"] = loaded_bytes_base / (1024 * 1024)
        push_event({**merge_state})

    except Exception as e:
        merge_state["status"] = "error"
        merge_state["error"] = str(e)
        merge_state["message"] = f"Error: {e}"
        merge_state["running"] = False
        merge_state["ram_used_mb"] = _get_ram_mb()
        push_event({**merge_state})


@app.route("/api/progress")
def progress_stream():
    """SSE endpoint for real-time merge progress."""
    def event_stream():
        # Send current state immediately
        yield f"data: {json.dumps(merge_state)}\n\n"

        while True:
            try:
                data = event_queue.get(timeout=1)
                yield f"data: {json.dumps(data)}\n\n"
                if data.get("status") in ("complete", "error"):
                    break
            except queue.Empty:
                # Send heartbeat to keep connection alive
                yield f"data: {json.dumps(merge_state)}\n\n"

    return Response(
        event_stream(),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _get_ram_mb() -> int:
    """Get current process RAM usage in MB."""
    if not HAS_PSUTIL:
        return 0
    try:
        process = psutil.Process(os.getpid())
        return int(process.memory_info().rss / (1024 * 1024))
    except Exception:
        return 0


def _format_size(size_bytes: int) -> str:
    """Format bytes into a human-readable string."""
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if size_bytes < 1024:
            return f"{size_bytes:.1f} {unit}"
        size_bytes /= 1024
    return f"{size_bytes:.1f} PB"


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import webbrowser
    import threading as _t

    port = 5000
    url = f"http://localhost:{port}"

    print("=" * 60)
    print("  Safetensors Shard Merger")
    print(f"  Opening {url} in your browser...")
    print("  Press Ctrl+C to stop the server.")
    print("=" * 60)

    # Open browser after a short delay to let Flask start
    _t.Timer(1.5, webbrowser.open, args=[url]).start()

    app.run(debug=False, port=port, threaded=True)

