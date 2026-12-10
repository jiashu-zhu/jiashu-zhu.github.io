"""Read GoatCounter statistics for the homepage path (/)."""
import json
import re
import time
from collections import Counter
from datetime import datetime, time as day_time, timezone
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zoneinfo import ZoneInfo

UTC = timezone.utc


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # A stats token belongs only to the requested account.


def api_reader(site, token):
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", site):
        raise ValueError("GOATCOUNTER_SITE must be an account code, without a URL")
    if not token:
        raise ValueError("Set GOATCOUNTER_TOKEN to a token with read-statistics access")
    base = f"https://{site}.goatcounter.com/api/v0/"
    opener = build_opener(NoRedirect())

    def get(endpoint, params):
        req = Request(base + endpoint + "?" + urlencode(params),
                      headers={"Authorization": f"Bearer {token}", "Accept": "application/json",
                               "Content-Type": "application/json"})
        for attempt in range(3):
            try:
                with opener.open(req, timeout=20) as response:
                    return json.load(response)
            except HTTPError as error:
                if error.code != 429 or attempt == 2:
                    raise
                time.sleep(5 * (attempt + 1))
    return get


def count(value):
    if type(value) is not int or value < 0:
        raise ValueError("Invalid count returned by GoatCounter")
    return value


def day_range(start, end, zone):
    return {
        "start": datetime.combine(start, day_time.min, zone).isoformat(),
        "end": datetime.combine(end, day_time(23, 59, 59), zone).isoformat(),
        "include_paths": "/",
        "path_by_name": "true",
    }


def collect_homepage_counts(get, start, now):
    end = now.astimezone(UTC).date()
    if start > end:
        raise ValueError("Historical cutoff date is after today")
    zone_name = get("me", {})["user"]["settings"]["timezone"] or "UTC"
    # GoatCounter serializes zgo.at/tz as COUNTRY.IANA (for example CN.Asia/Shanghai).
    zone = ZoneInfo(zone_name.split(".", 1)[-1])
    total_params = day_range(start, end, UTC)
    # Locations are stored in whole UTC days, but the server derives the date
    # labels from the token owner's time zone. Preserve the same UTC day labels.
    location_params = day_range(start, end, zone)

    def get_total():
        result = get("stats/total", total_params)
        if count(result["total_events"]):
            raise ValueError("The homepage path also matches events; refusing to mix metrics")
        return count(result["total"])

    total = get_total()
    regions = Counter()
    seen = set()
    offset = 0
    while True:
        result = get("stats/locations", dict(location_params, limit=100, offset=offset))
        page = result["stats"]
        if page is None:  # Empty Go slices may be serialized as null.
            page = []
        if not isinstance(page, list) or type(result["more"]) is not bool:
            raise ValueError("Invalid location response")
        for row in page:
            raw = row["id"] or ""
            if raw in seen:
                raise ValueError("Location repeated during pagination; retry later")
            seen.add(raw)
            code = raw.strip().upper()
            if not re.fullmatch(r"[A-Z]{2}", code) or code in {"XX", "EU", "UN"}:
                code = "ZZ"
            regions[code] += count(row["count"])
        if not result["more"]:
            break
        if not page:
            raise ValueError("GoatCounter indicated more results after an empty page")
        offset += len(page)

    # Stability check for the current day, where totals can change between GETs.
    if total != get_total():
        raise ValueError("Pageviews changed while paging; retry later")
    missing = total - sum(regions.values())
    if missing < 0:
        raise ValueError("Location counts exceed the total; refusing to publish")
    regions["ZZ"] += missing
    return {code: views for code, views in regions.items() if views}
