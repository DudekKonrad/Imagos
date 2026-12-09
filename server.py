from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import ip_address
import json
import os
from pathlib import Path, PureWindowsPath
import secrets
import socket
import threading
from urllib.parse import unquote, urlsplit


HOST = "0.0.0.0"
PORT = 8765
ROOT = Path(__file__).resolve().parent
MAX_UPLOAD_SIZE = 2 * 1024 * 1024 * 1024
CHUNK_SIZE = 1024 * 1024
PIN = f"{secrets.randbelow(1_000_000):06d}"
STATE_LOCK = threading.Lock()
TRANSFERS = []
DESTINATION = (Path.home() / "Pictures" / "Imagos").resolve()


def local_addresses():
    addresses = set()
    try:
        for result in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            address = result[4][0]
            if not ip_address(address).is_loopback:
                addresses.add(address)
    except OSError:
        pass

    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("192.0.2.1", 80))
            address = probe.getsockname()[0]
            if not ip_address(address).is_loopback:
                addresses.add(address)
    except OSError:
        pass
    return sorted(addresses)


class ImagosHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def respond(self, status, body, content_type="application/json; charset=utf-8"):
        data = body if isinstance(body, bytes) else body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def respond_json(self, status, **body):
        self.respond(status, json.dumps(body, ensure_ascii=False))

    def read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length > 16_384:
            raise ValueError("Request is too large.")
        return json.loads(self.rfile.read(length) or b"{}")

    def is_local(self):
        try:
            return ip_address(self.client_address[0]).is_loopback
        except ValueError:
            return False

    def is_paired(self):
        supplied = self.headers.get("X-Imagos-Pin", "")
        return secrets.compare_digest(supplied, PIN)

    def do_GET(self):
        route = urlsplit(self.path).path
        pages = {
            "/": ("index.html", "text/html; charset=utf-8"),
            "/phone": ("phone.html", "text/html; charset=utf-8"),
            "/styles.css": ("styles.css", "text/css; charset=utf-8"),
            "/app.js": ("app.js", "text/javascript; charset=utf-8"),
            "/phone.js": ("phone.js", "text/javascript; charset=utf-8"),
        }
        if route == "/api/status":
            with STATE_LOCK:
                transfers = [dict(item) for item in TRANSFERS]
                destination = str(DESTINATION)
            for item in transfers:
                if item["status"] == "receiving":
                    item["percent"] = min(99, round(item["received"] / item["expected"] * 100))
                item.pop("received", None)
                item.pop("expected", None)
            self.respond_json(
                200,
                addresses=[f"http://{address}:{PORT}" for address in local_addresses()],
                pin=PIN if self.is_local() else None,
                destination=destination,
                transfers=transfers,
            )
            return

        page = pages.get(route)
        if page is None:
            self.respond(404, "Not found")
            return
        filename, content_type = page
        try:
            content = (ROOT / filename).read_bytes()
        except OSError as error:
            self.respond(500, f"Could not read {filename}: {error}")
            return
        self.respond(200, content, content_type)

    def do_POST(self):
        global DESTINATION
        route = urlsplit(self.path).path
        if route == "/api/pair":
            if not self.is_paired():
                self.respond_json(403, error="That code is not correct. Check the code on your computer.")
                return
            with STATE_LOCK:
                destination = str(DESTINATION)
            self.respond_json(200, destination=destination)
            return

        if route == "/api/destination":
            if not self.is_local():
                self.respond_json(403, error="Choose the destination on the computer running Imagos.")
                return
            try:
                requested = self.read_json().get("path", "")
                if not isinstance(requested, str) or not requested.strip():
                    raise ValueError("Enter a folder path.")
                destination = Path(requested.strip()).expanduser().resolve()
                destination.mkdir(parents=True, exist_ok=True)
                if not destination.is_dir():
                    raise ValueError("The chosen path is not a folder.")
            except (OSError, ValueError, json.JSONDecodeError) as error:
                self.respond_json(400, error=f"Could not use that folder: {error}")
                return
            with STATE_LOCK:
                DESTINATION = destination
            self.respond_json(200, destination=str(destination))
            return

        if route != "/api/upload":
            self.respond_json(404, error="Not found.")
            return
        if not self.is_paired():
            self.respond_json(403, error="Connection expired. Re-enter the code shown on your computer.")
            return
        try:
            expected = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.respond_json(400, error="Invalid upload size.")
            return
        if expected <= 0:
            self.respond_json(400, error="The selected photo is empty.")
            return
        if expected > MAX_UPLOAD_SIZE:
            self.respond_json(413, error="This file is larger than the 2 GB per-photo limit.")
            return

        original_name = unquote(self.headers.get("X-Imagos-Filename", "photo"))
        name = PureWindowsPath(original_name.replace("/", "\\")).name
        for char in '<>:"/\\|?*':
            name = name.replace(char, "_")
        name = "".join(char for char in name if ord(char) >= 32).strip(" .")
        if not name or name in {".", ".."}:
            self.respond_json(400, error="That photo has an invalid filename.")
            return
        if name.split(".", 1)[0].upper() in {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}:
            name = f"_{name}"

        with STATE_LOCK:
            directory = DESTINATION
        entry = {
            "id": secrets.token_hex(8),
            "name": name,
            "size": f"{expected / (1024 * 1024):.1f} MB",
            "expected": expected,
            "received": 0,
            "status": "receiving",
            "percent": 0,
            "error": "",
        }
        target = None
        try:
            directory.mkdir(parents=True, exist_ok=True)
            stem = Path(name).stem
            suffix = Path(name).suffix
            with STATE_LOCK:
                for number in range(10_000):
                    candidate = name if number == 0 else f"{stem} ({number}){suffix}"
                    try:
                        target = (directory / candidate).open("xb")
                        entry["name"] = candidate
                        break
                    except FileExistsError:
                        continue
                if target is None:
                    raise OSError("Could not find an unused filename.")
                TRANSFERS.append(entry)

            remaining = expected
            with target:
                while remaining:
                    chunk = self.rfile.read(min(CHUNK_SIZE, remaining))
                    if not chunk:
                        raise ConnectionError("The iPhone connection ended before the photo finished uploading.")
                    target.write(chunk)
                    remaining -= len(chunk)
                    with STATE_LOCK:
                        entry["received"] = expected - remaining
                        entry["percent"] = min(99, round(entry["received"] / expected * 100))

            with STATE_LOCK:
                entry["status"] = "done"
                entry["percent"] = 100
            self.respond_json(201, name=entry["name"], destination=str(directory))
        except (ConnectionError, OSError) as error:
            if target:
                target.close()
            if target and target.name:
                try:
                    Path(target.name).unlink(missing_ok=True)
                except OSError:
                    pass
            with STATE_LOCK:
                if entry in TRANSFERS:
                    entry["status"] = "error"
                    entry["error"] = str(error)
            self.respond_json(500, error=f"Could not save {name}: {error}")


if __name__ == "__main__":
    os.chdir(ROOT)
    DESTINATION.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((HOST, PORT), ImagosHandler)
    server.daemon_threads = True
    base = f"http://127.0.0.1:{PORT}"
    print("Imagos is running on this PC.")
    print(f"Open on this PC: {base}")
    print(f"Private pairing code: {PIN}")
    print("On your iPhone, open one of these addresses while on the same Wi-Fi:")
    addresses = local_addresses()
    for address in addresses:
        print(f"  http://{address}:{PORT}/phone")
    if not addresses:
        print("  No Wi-Fi address found. Check your network connection.")
    print("Allow Python through Windows Firewall on private networks if prompted.")
    print("Press Ctrl+C to stop.")
    threading.Timer(0.5, lambda: __import__("webbrowser").open(base)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Imagos.")
        server.server_close()
