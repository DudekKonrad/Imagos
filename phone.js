const pinInput = document.querySelector("#pin-input");
const connectButton = document.querySelector("#connect-button");
const connectionStatus = document.querySelector("#connection-status");
const pickerSection = document.querySelector("#picker-section");
const photoInput = document.querySelector("#photo-input");
const photoSection = document.querySelector("#photo-section");
const photoGrid = document.querySelector("#photo-grid");
const photoCount = document.querySelector("#photo-count");
const selectionCount = document.querySelector("#selection-count");
const totalSize = document.querySelector("#total-size");
const selectAllButton = document.querySelector("#select-all");
const sendButton = document.querySelector("#send-button");
const progressTrack = document.querySelector(".progress-track");
const progressFill = document.querySelector("#progress-fill");
const progressMessage = document.querySelector("#progress-message");
const toast = document.querySelector("#toast");

let photos = [];
let isSending = false;
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 5000);
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function updateSelection() {
  const selected = photos.filter((photo) => photo.selected);
  selectionCount.textContent = `${selected.length} selected`;
  totalSize.textContent = formatBytes(selected.reduce((total, photo) => total + photo.file.size, 0));
  sendButton.disabled = selected.length === 0 || isSending;
  selectAllButton.textContent = selected.length === photos.length ? "Deselect all" : "Select all";
}

function renderPhotos() {
  photoGrid.replaceChildren();
  photoCount.textContent = String(photos.length);
  photoSection.hidden = photos.length === 0;

  photos.forEach((photo, index) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = `photo-tile${photo.selected ? " selected" : ""}`;
    tile.setAttribute("aria-pressed", String(photo.selected));
    tile.setAttribute("aria-label", `${photo.file.name}, ${photo.selected ? "selected" : "not selected"}`);
    tile.disabled = isSending;
    if (photo.url) {
      const image = document.createElement("img");
      image.src = photo.url;
      image.alt = "";
      tile.append(image);
    } else {
      const placeholder = document.createElement("span");
      placeholder.className = "file-placeholder";
      placeholder.textContent = "Preview unavailable";
      tile.append(placeholder);
    }
    const check = document.createElement("span");
    check.className = "photo-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    tile.append(check);
    const name = document.createElement("span");
    name.className = "photo-name";
    name.textContent = photo.file.name;
    tile.append(name);
    tile.addEventListener("click", () => {
      photos[index].selected = !photos[index].selected;
      renderPhotos();
    });
    photoGrid.append(tile);
  });
  updateSelection();
}

async function connect() {
  const pin = pinInput.value.trim();
  if (!/^\d{6}$/.test(pin)) {
    connectionStatus.textContent = "Enter the 6-digit code shown on your computer.";
    connectionStatus.classList.add("error");
    return;
  }
  connectButton.disabled = true;
  connectionStatus.textContent = "Checking code…";
  connectionStatus.classList.remove("error");
  try {
    const response = await fetch("/api/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Imagos-Pin": pin },
      body: "{}",
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not connect.");
    sessionStorage.setItem("imagos-pin", pin);
    connectionStatus.textContent = `Connected. Photos will be saved to ${result.destination}.`;
    pickerSection.hidden = false;
  } catch (error) {
    connectionStatus.textContent = error.message;
    connectionStatus.classList.add("error");
  } finally {
    connectButton.disabled = false;
  }
}

function uploadFile(photo, pin, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/upload");
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.setRequestHeader("X-Imagos-Pin", pin);
    request.setRequestHeader("X-Imagos-Filename", encodeURIComponent(photo.file.name));
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded / event.total);
      }
    };
    request.onerror = () => reject(new Error("Connection interrupted. Check the Wi-Fi and try again."));
    request.onload = () => {
      let result;
      try {
        result = JSON.parse(request.responseText);
      } catch {
        reject(new Error(`Unexpected server response (${request.status}).`));
        return;
      }
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(result.error || `Upload failed (${request.status}).`));
        return;
      }
      resolve(result);
    };
    request.send(photo.file);
  });
}

async function sendPhotos() {
  if (isSending) return;
  const selected = photos.filter((photo) => photo.selected);
  if (!selected.length) return;
  const pin = sessionStorage.getItem("imagos-pin");
  if (!pin) {
    pickerSection.hidden = true;
    connectionStatus.textContent = "Reconnect with the pairing code shown on your computer.";
    return;
  }

  isSending = true;
  sendButton.disabled = true;
  sendButton.textContent = "Sending photos…";
  renderPhotos();
  let completed = 0;
  const failed = [];
  const totalBytes = selected.reduce((total, photo) => total + photo.file.size, 0);
  let completedBytes = 0;
  progressFill.style.width = "0%";
  progressTrack.setAttribute("aria-valuenow", "0");

  for (const photo of selected) {
    progressMessage.textContent = `Preparing ${photo.file.name}`;
    try {
      await uploadFile(photo, pin, (fraction) => {
        const percent = totalBytes
          ? ((completedBytes + photo.file.size * fraction) / totalBytes) * 100
          : ((completed + fraction) / selected.length) * 100;
        const rounded = Math.round(percent);
        progressFill.style.width = `${rounded}%`;
        progressTrack.setAttribute("aria-valuenow", String(rounded));
        progressMessage.textContent = `Sending ${photo.file.name} · ${rounded}%`;
      });
      completed += 1;
      completedBytes += photo.file.size;
      photo.selected = false;
    } catch (error) {
      failed.push(`${photo.file.name}: ${error.message}`);
      completedBytes += photo.file.size;
    }
    progressFill.style.width = `${Math.round(((completed + failed.length) / selected.length) * 100)}%`;
    progressTrack.setAttribute("aria-valuenow", String(Math.round(((completed + failed.length) / selected.length) * 100)));
  }

  isSending = false;
  sendButton.textContent = "Send selected photos";
  if (failed.length) {
    progressMessage.textContent = `${completed} sent · ${failed.length} failed`;
    showToast(failed.join(" "));
  } else {
    progressMessage.textContent = `${completed} ${completed === 1 ? "photo" : "photos"} sent to your PC`;
  }
  renderPhotos();
}

connectButton.addEventListener("click", connect);
pinInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") connect();
});
selectAllButton.addEventListener("click", () => {
  const shouldSelectAll = photos.some((photo) => !photo.selected);
  photos.forEach((photo) => { photo.selected = shouldSelectAll; });
  renderPhotos();
});
sendButton.addEventListener("click", sendPhotos);
photoInput.addEventListener("change", () => {
  const known = new Set(photos.map((photo) => `${photo.file.name}:${photo.file.size}:${photo.file.lastModified}`));
  let duplicates = 0;
  for (const file of photoInput.files) {
    if (!file.type.startsWith("image/") && !/\.(heic|heif|avif)$/i.test(file.name)) continue;
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if (known.has(key)) {
      duplicates += 1;
      continue;
    }
    known.add(key);
    photos.push({
      file,
      selected: true,
      url: /\.(heic|heif)$/i.test(file.name) ? null : URL.createObjectURL(file),
    });
  }
  photoInput.value = "";
  renderPhotos();
  if (duplicates) showToast(`${duplicates} photo${duplicates === 1 ? " is" : "s are"} already in your selection.`);
  if (photos.length) photoSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
});
