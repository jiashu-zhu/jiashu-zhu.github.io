"""Publish a confirmed aggregate in the HTML and the compatibility JSON file."""
import json
import re
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from urllib.request import Request, urlopen

root = Path(__file__).resolve().parents[1]
page = root / "index.html"
html = page.read_text()
endpoint = re.search(r'data-visits-endpoint="([^"]+)"', html).group(1)
with urlopen(Request(endpoint, headers={"Accept": "application/json"}), timeout=12) as response:
    summary = json.load(response)

total, countries = summary["total"], summary["countries"]
if not (type(total) is int and total >= 0 and isinstance(countries, list)
        and all(re.fullmatch(r"[A-Z]{2}", row["country"]) and
                type(row["views"]) is int and row["views"] > 0 for row in countries)
        and sum(row["views"] for row in countries) == total):
    raise ValueError("Invalid visitor summary")

now = datetime.now(timezone.utc)
snapshot = {"asOf": now.isoformat(timespec="seconds"), "total": total, "countries": countries}
labels = json.loads((root / "scripts/region-names.json").read_text())
lines = [
    f'<p class="visitor-count" role="status" data-total="{total}">{total:,}</p>',
    f'<small class="visitor-as-of">Last confirmed <time datetime="{snapshot["asOf"]}">'
    f'{now:%Y-%m-%d %H:%M} UTC</time></small>',
    '<details class="visitor-breakdown"' + ('>' if countries else ' hidden>'),
    '  <summary>Views by country or region</summary>',
    '  <ul class="visitor-countries" aria-label="Page views by location">',
]
for row in countries:
    code, views = row["country"], row["views"]
    label = escape(labels.get(code, code))
    lines.append(f'    <li data-country="{code}" data-views="{views}"><span>{label}</span>'
                 f'<span>{views:,}</span></li>')
lines.extend(['  </ul>', '</details>'])

begin = '        <!-- Begin published visitor totals -->\n'
end = '        <!-- End published visitor totals -->'
if html.count(begin) != 1 or html.count(end) != 1:
    raise ValueError("Missing or ambiguous visitor section in index.html")
start = html.index(begin) + len(begin)
stop = html.index(end, start)
page.write_text(html[:start] + ''.join('        ' + line + '\n' for line in lines) + html[stop:])
(root / "assets/visitors/snapshot.json").write_text(json.dumps(snapshot, indent=2) + "\n")
