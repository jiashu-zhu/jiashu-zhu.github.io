"""Publish the historical and GoatCounter pageviews together as HTML and JSON."""
import json
import os
import re
import stat
from collections import Counter
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from tempfile import mkstemp

from goatcounter import api_reader, collect_homepage_counts

ROOT = Path(__file__).resolve().parents[1]
BEGIN = "        <!-- Begin published visitor totals -->\n"
END = "        <!-- End published visitor totals -->"


def country_counts(summary):
    counts = Counter()
    total = summary["total"]
    countries = summary["countries"]
    if type(total) is not int or total < 0 or not isinstance(countries, list):
        raise ValueError("Invalid visitor summary")
    for row in countries:
        code, views = row["country"], row["views"]
        if (not isinstance(code, str) or not re.fullmatch(r"[A-Z]{2}", code)
                or code in counts or type(views) is not int or views <= 0):
            raise ValueError("Invalid visitor country entry")
        counts[code] = views
    if sum(counts.values()) != total:
        raise ValueError("Visitor country counts must add up to the total")
    return counts


def utc_time(value):
    stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("Visitor timestamp must include a timezone")
    return stamp.astimezone(timezone.utc)


def render_html(html, snapshot, labels):
    if html.count(BEGIN) != 1 or html.count(END) != 1:
        raise ValueError("Missing or ambiguous visitor section in index.html")
    start = html.index(BEGIN) + len(BEGIN)
    stop = html.index(END, start)
    now = utc_time(snapshot["asOf"])
    total, countries = snapshot["total"], snapshot["countries"]
    lines = [
        f'<p class="visitor-count" role="status" data-total="{total}">{total:,}</p>',
        f'<small class="visitor-as-of">Last confirmed <time datetime="{now.isoformat(timespec="seconds")}">'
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
    return html[:start] + ''.join('        ' + line + '\n' for line in lines) + html[stop:]


def replace_file(path, content):
    descriptor, name = mkstemp(dir=path.parent)
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(content)
        temporary.chmod(stat.S_IMODE(path.stat().st_mode))
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def refresh(root, get, now):
    directory = root / "assets/visitors"
    legacy = json.loads((directory / "legacy.json").read_text())
    merged = country_counts(legacy)
    start = utc_time(legacy["asOf"]).date()
    merged.update(collect_homepage_counts(get, start, now))

    path = directory / "snapshot.json"
    previous = json.loads(path.read_text())
    previous_counts = country_counts(previous)
    if merged == previous_counts:
        return False
    if sum(merged.values()) < previous["total"]:
        raise ValueError("GoatCounter returned fewer views than the published total")

    sorted_counts = sorted(merged.items(), key=lambda item: (-item[1], item[0]))
    snapshot = {
        "asOf": now.astimezone(timezone.utc).isoformat(timespec="seconds"),
        "total": sum(merged.values()),
        "countries": [{"country": code, "views": views} for code, views in sorted_counts],
    }
    page = root / "index.html"
    labels = json.loads((root / "scripts/region-names.json").read_text())
    rendered = render_html(page.read_text(), snapshot, labels)
    # Replacing the JSON last makes a partial local update repeatable on the next run.
    replace_file(page, rendered)
    replace_file(path, json.dumps(snapshot, indent=2) + "\n")
    return True


if __name__ == "__main__":
    get = api_reader(os.getenv("GOATCOUNTER_SITE", "jiashu-zhu"), os.getenv("GOATCOUNTER_TOKEN"))
    changed = refresh(ROOT, get, datetime.now(timezone.utc))
    print("Updated visitor totals." if changed else "Visitor totals unchanged.")
