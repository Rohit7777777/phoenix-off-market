"""Serve the map on localhost while keeping research data outside the web root."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class AppHandler(SimpleHTTPRequestHandler):
    files = {
        "/", "/index.html", "/src/styles.css", "/src/app.mjs", "/src/browser.js",
        "/src/map.mjs", "/src/model.mjs", "/src/demo.mjs", "/src/pilot.mjs",
    }
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript"}

    def send_head(self):
        if urlsplit(self.path).path not in self.files:
            self.send_error(404)
            return None
        return super().send_head()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    with ThreadingHTTPServer(("127.0.0.1", args.port), partial(AppHandler, directory=root)) as server:
        print(f"Local map: http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
