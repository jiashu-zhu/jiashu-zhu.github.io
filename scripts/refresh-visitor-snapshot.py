"""Refresh the public aggregate fallback before publishing homepage updates."""
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

root = Path(__file__).resolve().parents[1]
html = (root / "index.html").read_text()
endpoint = re.search(r'data-visits-endpoint="([^"]+)"', html).group(1)
request = Request(endpoint, headers={"Accept": "application/json"})
with urlopen(request, timeout=12) as response:
    summary = json.load(response)

total, countries = summary["total"], summary["countries"]
if not (type(total) is int and total >= 0 and isinstance(countries, list)
        and all(re.fullmatch(r"[A-Z]{2}", row["country"]) and
                type(row["views"]) is int and row["views"] > 0 for row in countries)
        and sum(row["views"] for row in countries) == total):
    raise ValueError("Invalid visitor summary")

snapshot = {"asOf": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "total": total, "countries": countries}
(root / "assets/visitors/snapshot.json").write_text(json.dumps(snapshot, indent=2) + "\n")
