const addressList = document.querySelector("#phone-addresses");
const pairingCode = document.querySelector("#pairing-code");
const destinationForm = document.querySelector("#destination-form");
const destinationInput = document.querySelector("#destination-input");
const destinationStatus = document.querySelector("#destination-status");
const receivedTotal = document.querySelector("#received-total");
const transferStatus = document.querySelector("#transfer-status");
const receivedList = document.querySelector("#received-list");
const toast = document.querySelector("#toast");

let pairingPin;
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 5000);
}

function addAddress(address) {
  const row = document.createElement("div");
  row.className = "address-row";
  const link = document.createElement("a");
  link.href = `${address}/phone`;
  link.textContent = `${address}/phone`;
  link.target = "_blank";
  link.rel = "noopener";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "copy-button";
  copy.textContent = "Copy";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(link.href);
      copy.textContent = "Copied";
      setTimeout(() => { copy.textContent = "Copy"; }, 1600);
    } catch {
      showToast("Copy not available here. Type the address into Safari on your iPhone.");
    }
  });
  row.append(link, copy);
  addressList.append(row);
}

function renderTransfers(transfers) {
  receivedList.replaceChildren();
  const finished = transfers.filter((item) => item.status !== "receiving").length;
  const current = transfers.find((item) => item.status === "receiving");
  receivedTotal.textContent = `${finished} ${finished === 1 ? "photo" : "photos"}`;
  transferStatus.hidden = transfers.length > 0;
  transferStatus.textContent = current
    ? `Receiving ${current.name} · ${current.percent}%`
    : "Photos you send from your iPhone will appear here.";

  for (const item of [...transfers].reverse()) {
    const row = document.createElement("div");
    row.className = "received-item";
    const info = document.createElement("div");
    info.className = "received-info";
    const name = document.createElement("strong");
    name.textContent = item.name;
    const detail = document.createElement("span");
    detail.textContent = item.status === "done" ? `Saved · ${item.size}` : item.status === "receiving" ? `Receiving · ${item.percent}%` : `Could not save · ${item.error}`;
    info.append(name, detail);
    const icon = document.createElement("span");
    icon.className = `received-icon ${item.status}`;
    icon.textContent = item.status === "done" ? "✓" : item.status === "receiving" ? "…" : "!";
    row.append(info, icon);
    receivedList.append(row);
  }
}

async function refreshStatus() {
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    if (!response.ok) throw new Error(`Server returned ${response.status}`);
    const status = await response.json();

    if (status.addresses.length && addressList.childElementCount === 0) {
      addressList.replaceChildren();
      status.addresses.forEach(addAddress);
    } else if (!status.addresses.length && addressList.childElementCount === 0) {
      addressList.textContent = "No Wi-Fi address found. Check that Wi-Fi is connected and restart Imagos.";
    }
    if (status.pin && !pairingPin) {
      pairingPin = status.pin;
      pairingCode.textContent = pairingPin;
    }
    if (status.destination && destinationInput.value !== status.destination) {
      destinationInput.value = status.destination;
      destinationStatus.textContent = "Photos will be saved here.";
      destinationStatus.classList.remove("error");
    }
    renderTransfers(status.transfers);
  } catch (error) {
    transferStatus.hidden = false;
    transferStatus.textContent = `Imagos is not responding: ${error.message}. Restart start.bat to reconnect.`;
  }
}

destinationForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = destinationForm.querySelector("button");
  button.disabled = true;
  destinationStatus.textContent = "Checking folder…";
  destinationStatus.classList.remove("error");
  try {
    const response = await fetch("/api/destination", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: destinationInput.value }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Server returned ${response.status}`);
    destinationInput.value = result.destination;
    destinationStatus.textContent = "Folder ready. Incoming iPhone photos will be saved here.";
  } catch (error) {
    destinationStatus.textContent = error.message;
    destinationStatus.classList.add("error");
  } finally {
    button.disabled = false;
  }
});

refreshStatus();
setInterval(refreshStatus, 900);
