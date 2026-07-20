// ===================================================================
// Safetensors Shard Merger — Frontend Logic
// ===================================================================

(function () {
    "use strict";

    // --- DOM References ---
    const inputPathEl     = document.getElementById("input-path");
    const outputPathEl    = document.getElementById("output-path");
    const outputFilename  = document.getElementById("output-filename");
    const shardContainer  = document.getElementById("shard-container");
    const shardListEl     = document.getElementById("shard-list");
    const shardCountBadge = document.getElementById("shard-count-badge");
    const sizeInfo        = document.getElementById("size-info");
    const sizeInfoText    = document.getElementById("size-info-text");
    const btnBrowseInput  = document.getElementById("btn-browse-input");
    const btnBrowseOutput = document.getElementById("btn-browse-output");
    const btnSelectAll    = document.getElementById("btn-select-all");
    const btnSelectNone   = document.getElementById("btn-select-none");
    const btnMerge        = document.getElementById("btn-merge");
    const progressCard    = document.getElementById("progress-card");
    const progressBar     = document.getElementById("progress-bar");
    const progressPercent = document.getElementById("progress-percent");
    const statShards      = document.getElementById("stat-shards");
    const statRam         = document.getElementById("stat-ram");
    const progressMessage = document.getElementById("progress-message");

    // --- Modal References ---
    const modal           = document.getElementById("folder-modal");
    const btnModalClose   = document.getElementById("btn-modal-close");
    const btnModalUp      = document.getElementById("btn-modal-up");
    const modalPath       = document.getElementById("modal-current-path");
    const modalFolderList = document.getElementById("modal-folder-list");
    const btnModalCancel  = document.getElementById("btn-modal-cancel");
    const btnModalSelect  = document.getElementById("btn-modal-select");

    // --- State ---
    let inputFolder  = "";
    let outputFolder = "";
    let shards       = [];  // [{name, size, selected}]
    let isMerging    = false;
    let scanDebounce = null;

    // --- Helpers ---
    function formatSize(bytes) {
        const units = ["B", "KB", "MB", "GB", "TB"];
        let i = 0;
        let size = bytes;
        while (size >= 1024 && i < units.length - 1) {
            size /= 1024;
            i++;
        }
        return size.toFixed(1) + " " + units[i];
    }

    function updateMergeButton() {
        const selectedCount = shards.filter(s => s.selected).length;
        btnMerge.disabled = isMerging || selectedCount === 0 || !inputFolder;
        if (isMerging) {
            btnMerge.innerHTML = '<span class="spinner"></span> Merging…';
        } else {
            btnMerge.textContent = selectedCount > 0
                ? `Merge ${selectedCount} Shard${selectedCount > 1 ? "s" : ""}`
                : "Merge Shards";
        }
    }

    function updateSizeInfo() {
        const selected = shards.filter(s => s.selected);
        if (selected.length === 0) {
            sizeInfo.style.display = "none";
            return;
        }
        const total = selected.reduce((acc, s) => acc + s.size, 0);
        sizeInfoText.textContent =
            `${selected.length} shard${selected.length > 1 ? "s" : ""} selected — ` +
            `Total: ${formatSize(total)} — ` +
            `Estimated RAM needed: ~${formatSize(total * 1.1)}`;
        sizeInfo.style.display = "flex";
    }

    function generateDefaultFilename(folder) {
        if (!folder) return "merged.safetensors";
        const parts = folder.replace(/\\/g, "/").split("/").filter(Boolean);
        const name = parts[parts.length - 1] || "merged";
        return name + "_merged.safetensors";
    }

    // --- Set a folder and trigger scan ---
    async function setInputFolder(folder) {
        if (!folder) return;
        inputFolder = folder;
        inputPathEl.value = folder;

        // Auto-set output folder if empty
        if (!outputFolder) {
            outputPathEl.placeholder = folder + " (same as input)";
        }

        // Auto-generate filename
        outputFilename.value = generateDefaultFilename(folder);

        // Scan for shards
        const files = await scanShards(folder);
        shards = files.map(f => ({ ...f, selected: true }));
        renderShards();
    }

    // --- API Calls ---
    async function listDirs(path) {
        try {
            const res = await fetch("/api/list_dirs", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ path: path || "" }),
            });
            if (!res.ok) return null;
            return await res.json();
        } catch (err) {
            console.error("List dirs error:", err);
            return null;
        }
    }

    async function validatePath(path) {
        try {
            const res = await fetch("/api/validate_path", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ path }),
            });
            const data = await res.json();
            return data.valid ? data.path : "";
        } catch (err) {
            console.error("Validate error:", err);
            return "";
        }
    }

    async function scanShards(folder) {
        try {
            const res = await fetch("/api/scan", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ folder }),
            });
            if (!res.ok) return [];
            const data = await res.json();
            return data.files || [];
        } catch (err) {
            console.error("Scan error:", err);
            return [];
        }
    }

    // --- Render Shard List ---
    function renderShards() {
        shardListEl.innerHTML = "";

        if (shards.length === 0) {
            shardListEl.innerHTML = '<div class="shard-empty">No .safetensors files found in this folder</div>';
            shardContainer.style.display = "block";
            shardCountBadge.style.display = "none";
            sizeInfo.style.display = "none";
            updateMergeButton();
            return;
        }

        shards.forEach((shard, idx) => {
            const item = document.createElement("label");
            item.className = "shard-item";

            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.checked = shard.selected;
            cb.addEventListener("change", () => {
                shards[idx].selected = cb.checked;
                updateSizeInfo();
                updateMergeButton();
            });

            const nameSpan = document.createElement("span");
            nameSpan.className = "shard-name";
            nameSpan.textContent = shard.name;

            const sizeSpan = document.createElement("span");
            sizeSpan.className = "shard-size";
            sizeSpan.textContent = formatSize(shard.size);

            item.appendChild(cb);
            item.appendChild(nameSpan);
            item.appendChild(sizeSpan);
            shardListEl.appendChild(item);
        });

        shardContainer.style.display = "block";
        shardCountBadge.textContent = shards.length + " shard" + (shards.length > 1 ? "s" : "");
        shardCountBadge.style.display = "inline";

        updateSizeInfo();
        updateMergeButton();
    }

    // --- Modal Logic ---
    let modalTarget = null; // 'input' or 'output'
    let modalCurrentParent = "";
    let modalCurrentPathStr = "";

    async function loadModalPath(path) {
        modalFolderList.innerHTML = '<li style="justify-content:center"><span class="spinner"></span></li>';
        const data = await listDirs(path);
        
        if (!data) {
            modalFolderList.innerHTML = '<li style="color:var(--text-muted)">Error loading directory</li>';
            return;
        }

        modalCurrentPathStr = data.path;
        modalCurrentParent = data.parent;
        modalPath.textContent = data.path || "Available Drives";
        
        // Disable "Up" button if we are at root drives level
        btnModalUp.disabled = !data.path; 

        modalFolderList.innerHTML = "";
        
        if (data.dirs.length === 0 && (!data.files || data.files.length === 0)) {
            modalFolderList.innerHTML = '<li style="color:var(--text-muted); cursor:default;">Folder is empty</li>';
        } else {
            // Render Directories
            data.dirs.forEach(dir => {
                const li = document.createElement("li");
                li.innerHTML = '<svg viewBox="0 0 24 24"><path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/></svg> <span>' + dir + '</span>';
                li.addEventListener("click", () => {
                    const isSlash = data.path.endsWith("\\") || data.path.endsWith("/");
                    const nextPath = data.path ? data.path + (isSlash ? "" : "\\") + dir : dir;
                    loadModalPath(nextPath);
                });
                modalFolderList.appendChild(li);
            });
            
            // Render Files
            if (data.files) {
                data.files.forEach(file => {
                    const li = document.createElement("li");
                    // Document icon, greyed out color
                    li.innerHTML = '<svg viewBox="0 0 24 24" style="fill: rgba(255, 255, 255, 0.4);"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg> <span style="color: rgba(255, 255, 255, 0.4);">' + file + '</span>';
                    li.style.cursor = 'default';
                    // Prevent hover styling via pointer-events, or just rely on CSS not triggering if we don't attach hover. 
                    // To be safe against global li:hover, we can disable pointer events on files in this specific list.
                    li.style.pointerEvents = 'none'; 
                    modalFolderList.appendChild(li);
                });
            }
        }
    }

    function openModal(target, initialPath) {
        modalTarget = target;
        modal.style.display = "flex";
        loadModalPath(initialPath || "");
    }

    function closeModal() {
        modal.style.display = "none";
    }

    btnModalClose.addEventListener("click", closeModal);
    btnModalCancel.addEventListener("click", closeModal);
    btnModalUp.addEventListener("click", () => {
        if (!btnModalUp.disabled) loadModalPath(modalCurrentParent);
    });
    
    btnModalSelect.addEventListener("click", () => {
        if (!modalCurrentPathStr && modalCurrentPathStr !== "") return;
        if (modalTarget === 'input') {
            setInputFolder(modalCurrentPathStr);
        } else {
            outputFolder = modalCurrentPathStr;
            outputPathEl.value = modalCurrentPathStr;
        }
        closeModal();
    });

    // --- Event Handlers ---

    // Browse buttons trigger modal
    btnBrowseInput.addEventListener("click", () => {
        openModal('input', inputFolder);
    });

    btnBrowseOutput.addEventListener("click", () => {
        openModal('output', outputFolder || inputFolder);
    });

    // Manual path entry — debounced validation + auto-scan
    inputPathEl.addEventListener("input", () => {
        clearTimeout(scanDebounce);
        scanDebounce = setTimeout(async () => {
            const typed = inputPathEl.value.trim();
            if (typed.length < 3) return;

            const validPath = await validatePath(typed);
            if (validPath) {
                inputFolder = validPath;
                inputPathEl.value = validPath;

                if (!outputFolder) {
                    outputPathEl.placeholder = validPath + " (same as input)";
                }
                outputFilename.value = generateDefaultFilename(validPath);

                const files = await scanShards(validPath);
                shards = files.map(f => ({ ...f, selected: true }));
                renderShards();
            }
        }, 600);
    });

    // Also accept Enter key on input path
    inputPathEl.addEventListener("keydown", async (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            clearTimeout(scanDebounce);
            const typed = inputPathEl.value.trim();
            if (!typed) return;
            const validPath = await validatePath(typed);
            if (validPath) {
                setInputFolder(validPath);
            }
        }
    });

    outputPathEl.addEventListener("change", async () => {
        const typed = outputPathEl.value.trim();
        if (!typed) {
            outputFolder = "";
            return;
        }
        const validPath = await validatePath(typed);
        if (validPath) {
            outputFolder = validPath;
            outputPathEl.value = validPath;
        }
    });

    // Select all / none
    btnSelectAll.addEventListener("click", () => {
        shards.forEach(s => (s.selected = true));
        renderShards();
    });

    btnSelectNone.addEventListener("click", () => {
        shards.forEach(s => (s.selected = false));
        renderShards();
    });

    // --- Merge ---
    btnMerge.addEventListener("click", async () => {
        if (isMerging) return;

        const selectedShards = shards.filter(s => s.selected).map(s => s.name);
        if (selectedShards.length === 0) return;

        const outFolder = outputFolder || inputFolder;
        const outFilename = outputFilename.value.trim() || "merged.safetensors";

        isMerging = true;
        updateMergeButton();

        // Show progress card
        progressCard.classList.add("visible");
        progressCard.classList.remove("status-complete", "status-error");
        progressBar.classList.add("active");
        progressBar.style.width = "0%";
        progressPercent.textContent = "0%";
        statShards.textContent = `0 / ${selectedShards.length}`;
        statRam.textContent = "—";
        progressMessage.textContent = "Starting merge…";

        // Scroll to progress
        progressCard.scrollIntoView({ behavior: "smooth", block: "center" });

        try {
            const res = await fetch("/api/merge", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    input_folder: inputFolder,
                    output_folder: outFolder,
                    output_filename: outFilename,
                    shards: selectedShards,
                }),
            });

            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.error || "Merge request failed");
            }

            // Start listening for progress via SSE
            listenProgress(selectedShards.length);
        } catch (err) {
            showError(err.message);
        }
    });

    function listenProgress(totalShards) {
        const evtSource = new EventSource("/api/progress");

        evtSource.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                updateProgress(data, totalShards);

                if (data.status === "complete" || data.status === "error") {
                    evtSource.close();
                    isMerging = false;
                    updateMergeButton();
                    progressBar.classList.remove("active");
                }
            } catch (e) {
                console.error("SSE parse error:", e);
            }
        };

        evtSource.onerror = () => {
            evtSource.close();
            if (isMerging) {
                showError("Lost connection to server");
                isMerging = false;
                updateMergeButton();
            }
        };
    }

    function updateProgress(data, totalShards) {
        const pct = data.progress || 0;
        progressBar.style.width = pct + "%";
        progressPercent.textContent = pct + "%";
        statShards.textContent = `${data.loaded_shards || 0} / ${totalShards}`;

        if (data.ram_used_mb && data.ram_used_mb > 0) {
            statRam.textContent = data.ram_used_mb >= 1024
                ? (data.ram_used_mb / 1024).toFixed(1) + " GB"
                : data.ram_used_mb + " MB";
        }

        if (data.message) {
            progressMessage.textContent = data.message;
        }

        if (data.status === "complete") {
            progressCard.classList.add("status-complete");
            progressPercent.textContent = "Done!";
        } else if (data.status === "error") {
            progressCard.classList.add("status-error");
            progressPercent.textContent = "Error";
        }
    }

    function showError(msg) {
        progressCard.classList.add("visible", "status-error");
        progressBar.classList.remove("active");
        progressBar.style.width = "100%";
        progressPercent.textContent = "Error";
        progressMessage.textContent = msg;
        isMerging = false;
        updateMergeButton();
    }

})();
