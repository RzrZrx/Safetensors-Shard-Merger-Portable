# Safetensors Shard Merger

A portable Windows app to merge split `.safetensors` shard files into a single file.
Ships with its own embedded Python — no system Python required.

---

## HOW TO RUN:

**First time only:**

```
setup.bat
```

This downloads Python and all dependencies (~300 MB). You only need to do this once.

**Then:**

```
run.bat
```

The app opens in your browser at `http://localhost:5000`.

---

## HOW TO USE:

1. Click **Browse** on the Input Folder to select a folder with shard files
2. Shards are auto-detected and listed — select which ones to merge
3. Optionally pick a different output folder and filename
4. Click **Merge** — watch real-time progress

---

## TO UPDATE DEPENDENCIES:

```
update\update_dependencies.bat
```

---

## Administrator Privileges

All `.bat` scripts (`setup.bat`, `run.bat`, `update_dependencies.bat`) are configured to explicitly set their working directory to their own location. This ensures they will not mistakenly install files to or run from `C:\Windows\System32` if you right-click and select **Run as administrator**.

---

## Project Structure

```
safetensors-merger/
├── run.bat                          # Double-click to run
├── setup.bat                        # First-time setup
├── requirements.txt                 # Python dependencies
├── server/
│   ├── app.py                       # Flask backend
│   ├── index.html                   # Web UI
│   ├── style.css                    # Dark theme
│   └── app.js                       # Frontend logic
├── update/
│   └── update_dependencies.bat      # Update packages
├── python_embeded/                  # (created by setup.bat)
│   ├── python.exe
│   ├── Lib/site-packages/           # All pip packages here
│   └── ...
```

---

## Requirements

- **Windows 10/11** (64-bit)
- **Internet connection** (first-time setup only)
- **Enough RAM** to hold all shards in memory during merge

---

## Using Your Own Python (optional)

```bash
pip install -r requirements.txt
python server/app.py
```

---

## How It Works

The app loads each `.safetensors` shard file into memory, collects all tensors,
and saves the combined result as a single file.

> **Note:** All tensors are held in RAM during the merge. For large models (20 GB+),
> make sure you have enough available memory.

---

## License

This project is licensed under the [MIT License](LICENSE).

Copyright (c) 2026 Roger Jemterud ([@RzrZrx](https://github.com/RzrZrx))
