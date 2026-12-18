from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
import csv, json, webbrowser, threading, argparse

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
PORT = 8765

def read_table(name):
    path = DATA / f"{name}.csv"
    if not path.exists():
        return []
    with path.open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))

from collections import defaultdict

def build_symptom_companions():
    """Compute top-5 co-occurring companion symptoms for every symptom from disease-symptom pairs."""
    pairs = read_table("fact_disease_symptoms")
    by_disease = defaultdict(set)
    for r in pairs:
        d = (r.get("disease") or "").strip().lower()
        s = (r.get("symptom") or "").strip().lower()
        if d and s:
            by_disease[d].add(s)
    counts = defaultdict(lambda: defaultdict(int))
    for syms in by_disease.values():
        slist = sorted(syms)
        for i, a in enumerate(slist):
            for b in slist[i + 1:]:
                counts[a][b] += 1
                counts[b][a] += 1
    out = {}
    for s, nbrs in counts.items():
        top = sorted(nbrs.items(), key=lambda kv: (-kv[1], kv[0]))[:5]
        out[s] = [{"symptom": k, "shared_diseases": v} for k, v in top]
    return out

def read_json(name):
    path = DATA / f"{name}.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))

# Load the public snapshot once when the local app starts.
PAYLOAD = {
    "cities": read_table("dim_cities"),
    "doctors": read_table("fact_doctors"),
    "gaps": read_table("fact_city_gaps"),
    "census": read_table("city_census_context_2023"),
    "districts": read_table("pbs_census_districts_2023"),
    "rules": read_table("fact_association_rules"),
    "clusters": read_table("dim_clusters"),
    "diseases": read_table("dim_diseases"),
    "cooccurrence": read_table("fact_symptom_cooccurrence"),
    "symptoms": read_table("dim_symptoms"),
    "public_facilities": read_table("city_public_facilities"),
    "symptom_companions": build_symptom_companions(),
    "tsne_meta": read_json("tsne_3d_meta"),
    "dm_summary": read_json("dm_mining_summary"),
}

class DashboardHandler(BaseHTTPRequestHandler):
    def send_bytes(self, content, content_type, status=200):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        route = urlparse(self.path).path
        if route == "/api/data":
            body = json.dumps(PAYLOAD, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            return self.send_bytes(body, "application/json; charset=utf-8")
        if route == "/favicon.ico":
            return self.send_bytes(b"", "image/x-icon", 204)
        files = {"/": ("index.html", "text/html; charset=utf-8"),
                 "/index.html": ("index.html", "text/html; charset=utf-8"),
                 "/presentation.html": ("presentation.html", "text/html; charset=utf-8"),
                 "/styles.css": ("styles.css", "text/css; charset=utf-8"),
                 "/app.js": ("app.js", "text/javascript; charset=utf-8"),
                 "/data.json": ("data.json", "application/json; charset=utf-8")}
        if route not in files:
            return self.send_bytes(b"Not found", "text/plain; charset=utf-8", 404)
        filename, kind = files[route]
        return self.send_bytes((ROOT / filename).read_bytes(), kind)

    def log_message(self, fmt, *args):
        print("[SymptoMap] " + fmt % args)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run the local SymptoMap PK dashboard")
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--no-browser", action="store_true", help="Do not open a browser tab automatically")
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), DashboardHandler)
    url = f"http://127.0.0.1:{args.port}"
    print(f"SymptoMap PK is running at {url} (press Ctrl+C to stop)")
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping SymptoMap PK")
        server.server_close()
