#!/usr/bin/env python3
"""Opens KCMS on this computer: http://localhost:8000

Windows: double-click start.bat. Mac or Linux: python3 scripts/serve.py
Only this computer can open it. Close the window to stop.
"""
import http.server
import sys
import threading
import webbrowser
from functools import partial
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


class Handler(http.server.SimpleHTTPRequestHandler):
    # Some Windows computers call .js files plain text, and then the site stays empty.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
        ".webp": "image/webp", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *args):
        pass


def main():
    http.server.ThreadingHTTPServer.allow_reuse_address = sys.platform != "win32"
    for port in range(8000, 8011):
        try:
            server = http.server.ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(WEB)))
            break
        except OSError:
            continue                                   # something else uses this number
    else:
        sys.exit("Ports 8000 to 8010 are all in use. Restart the computer and try again.")
    address = f"http://localhost:{port}"
    print(f"\n  KCMS is running:  {address}\n\n  Keep this window open. Close it to stop.\n", flush=True)
    if "--no-browser" not in sys.argv:
        threading.Timer(0.6, webbrowser.open, [address]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
