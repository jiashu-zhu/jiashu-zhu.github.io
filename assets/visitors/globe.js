(() => {
  "use strict";
  const footer = document.querySelector(".visitor-footer");
  if (!footer) return;
  const count = footer.querySelector(".visitor-count");
  count.textContent = "Loading…";
  const asOf = document.createElement("small");
  asOf.className = "visitor-as-of";
  asOf.hidden = true;
  count.insertAdjacentElement("afterend", asOf);
  const breakdown = footer.querySelector(".visitor-breakdown");
  const list = footer.querySelector(".visitor-countries");
  const canvas = footer.querySelector(".visitor-globe");
  const controls = footer.querySelector(".visitor-controls");
  const statsURL = new URL(document.currentScript.dataset.visitsEndpoint);
  const geographyURL = new URL("geography.json", document.currentScript.src);
  const snapshotURL = new URL("snapshot.json", document.currentScript.src);
  const cacheKey = "visitor-summary-v1";
  const number = new Intl.NumberFormat("en");
  const names = typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }) : null;
  let rows = [];
  let globe;
  let userRotated = false;

  let live = false;
  let snapshotTime = 0;

  function validSummary(data) {
    return data && Number.isSafeInteger(data.total) && data.total >= 0 && Array.isArray(data.countries);
  }

  function hideGlobe() {
    footer.querySelector(".visitor-world").hidden = true;
    footer.querySelector(".visitor-credit").hidden = true;
    globe = null;
  }

  function show(data) {
    const totals = new Map();
    for (const item of data.countries) {
      if (!item || !Number.isSafeInteger(item.views) || item.views <= 0) continue;
      const code = String(item.country || "").toUpperCase();
      // Unknown locations may be returned explicitly or only included in total.
      if (!/^[A-Z]{2}$/.test(code) || ["XX", "ZZ", "EU", "UN"].includes(code)) continue;
      const name = names ? names.of(code) : code;
      if (name) totals.set(code, (totals.get(code) || 0) + item.views);
    }
    rows = [...totals].map(([code, views]) => ({code, name: (names && names.of(code)) || code, views}));
    rows.sort((a, b) => b.views - a.views || a.name.localeCompare(b.name, "en"));
    const unknown = data.total - rows.reduce((sum, row) => sum + row.views, 0);
    const allRows = unknown > 0 ? rows.concat({name: "Location unavailable", views: unknown}) : rows;
    const children = allRows.map(({ name, views }) => {
      const li = document.createElement("li");
      const label = document.createElement("span");
      const value = document.createElement("span");
      label.textContent = name;
      value.textContent = number.format(views);
      li.append(label, value);
      return li;
    });
    list.textContent = "";
    for (const child of children) list.appendChild(child);
    count.textContent = number.format(data.total);
    count.removeAttribute("data-message");
    breakdown.hidden = allRows.length === 0;
    if (globe) {
      try { globe.update(); } catch { hideGlobe(); }
    }
  }

  function showSnapshot(data) {
    if (live || !validSummary(data)) return;
    const captured = Date.parse(data.asOf);
    if (!Number.isFinite(captured) || captured <= snapshotTime) return;
    show(data);
    snapshotTime = captured;
    const utc = new Date(captured).toISOString().substring(0, 16).replace("T", " ");
    asOf.textContent = "Last confirmed " + utc + " UTC";
    asOf.hidden = false;
  }

  async function loadSnapshots() {
    try { showSnapshot(JSON.parse(localStorage.getItem(cacheKey))); } catch {}
    try {
      const res = await fetch(snapshotURL);
      if (res.ok) showSnapshot(await res.json());
    } catch {}
  }

  async function readRemote(url, method, deadline, text) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadline);
    try {
      // The API already sets Cache-Control: no-store on responses.
      const res = await fetch(url, {method, credentials: "omit", redirect: "error", signal: controller.signal});
      if (!res.ok) throw new Error("Statistics request failed");
      if (text) return await res.text();
      const data = await res.json();
      if (!validSummary(data)) throw new Error("Invalid statistics response");
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async function recordView() {
    const backup = loadSnapshots();
    const visitURL = new URL(statsURL);
    try {
      const trace = await readRemote(new URL("/cdn-cgi/trace", statsURL), "GET", 1500, true);
      const match = trace.match(/^loc=([A-Z]{2})\r?$/m);
      if (match && !["XX", "ZZ", "EU", "UN"].includes(match[1])) visitURL.searchParams.set("country", match[1]);
    } catch {}

    let data;
    try {
      data = await readRemote(visitURL, "POST", 5000);
    } catch {
      // The write may already have happened. Only retry the read.
      try {
        data = await readRemote(statsURL, "GET", 5000);
      } catch {
        await backup;
        if (!snapshotTime) {
          count.textContent = "Currently unavailable";
          count.setAttribute("data-message", "");
        }
        return;
      }
    }
    live = true;
    show(data);
    asOf.hidden = true;
    try {
      const saved = {total: data.total, countries: data.countries, asOf: new Date().toISOString()};
      localStorage.setItem(cacheKey, JSON.stringify(saved));
    } catch {}
  }

  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", onVisible);
    recordView();
  };
  document.addEventListener("visibilitychange", onVisible);
  onVisible();

  const RAD = Math.PI / 180;
  function vector(lon, lat) {
    const radius = Math.cos(lat * RAD);
    return [radius * Math.sin(lon * RAD), Math.sin(lat * RAD), radius * Math.cos(lon * RAD)];
  }

  function createGlobe(data) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const land = data.land.map(([lon, lat]) => vector(lon, lat));
    const graticules = [];
    // Subdivide the graticule so curved lines are clipped precisely at the horizon.
    for (let lon = -180; lon < 180; lon += 30) {
      const points = [];
      for (let lat = -90; lat <= 90; lat += 3) points.push(vector(lon, lat));
      graticules.push(points);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const points = [];
      for (let lon = -180; lon <= 180; lon += 3) points.push(vector(lon, lat));
      graticules.push(points);
    }

    let longitude = 20, latitude = 20;
    function draw() {
      const size = Math.max(100, canvas.clientWidth);
      const resolution = Math.round(size * Math.min(window.devicePixelRatio || 1, 3));
      if (canvas.width !== resolution || canvas.height !== resolution) {
        canvas.width = canvas.height = resolution;
      }
      ctx.setTransform(resolution / size, 0, 0, resolution / size, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const center = size / 2;
      const radius = center - 3;
      const sinLon = Math.sin(longitude * RAD), cosLon = Math.cos(longitude * RAD);
      const sinLat = Math.sin(latitude * RAD), cosLat = Math.cos(latitude * RAD);
      function project([x, y, z]) {
        const depth = x * sinLon + z * cosLon;
        return [
          center + radius * (x * cosLon - z * sinLon),
          center - radius * (y * cosLat - depth * sinLat),
          depth * cosLat + y * sinLat
        ];
      }

      ctx.beginPath();
      ctx.arc(center, center, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#f3f7f8";
      ctx.fill();
      ctx.strokeStyle = "#b4c5cd";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      for (const line of graticules) {
        let drawing = false;
        for (const point of line) {
          const [x, y, z] = project(point);
          if (z >= 0) {
            if (drawing) ctx.lineTo(x, y); else ctx.moveTo(x, y);
          }
          drawing = z >= 0;
        }
      }
      ctx.strokeStyle = "#d8e2e6";
      ctx.lineWidth = 0.55;
      ctx.stroke();

      ctx.fillStyle = "#6d91a0";
      ctx.beginPath();
      for (const point of land) {
        const [x, y, z] = project(point);
        if (z <= 0) continue;
        const dotRadius = radius * 0.0123 * (0.42 + 0.58 * Math.sqrt(z));
        ctx.moveTo(x + dotRadius, y);
        ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
      }
      ctx.fill();

      for (const {code, views} of rows) {
        if (!Object.prototype.hasOwnProperty.call(data.centers, code)) continue;
        const [x, y, z] = project(vector(...data.centers[code]));
        if (z <= 0) continue;
        const markerRadius = Math.min(5, 2.6 + Math.log10(views + 1));
        ctx.beginPath();
        ctx.arc(x, y, markerRadius, 0, Math.PI * 2);
        ctx.fillStyle = "#b64e34";
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();
    }

    let pointer;
    canvas.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      pointer = {x: event.clientX, y: event.clientY, lon: longitude, lat: latitude};
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", event => {
      if (!pointer || !event.isPrimary) return;
      userRotated = true;
      const scale = 135 / canvas.clientWidth;
      longitude = pointer.lon - (event.clientX - pointer.x) * scale;
      latitude = Math.max(-85, Math.min(85, pointer.lat + (event.clientY - pointer.y) * scale));
      draw();
    });
    canvas.addEventListener("lostpointercapture", () => { pointer = null; });
    controls.addEventListener("click", event => {
      const button = event.target.closest("[data-turn]");
      if (!button) return;
      userRotated = true;
      longitude += Number(button.dataset.turn);
      draw();
    });
    const update = () => {
      if (!userRotated) {
        const first = rows.find(({code}) => Object.prototype.hasOwnProperty.call(data.centers, code));
        if (first) [longitude, latitude] = data.centers[first.code];
      }
      draw();
    };
    canvas.dataset.ready = "";
    controls.hidden = false;
    if (window.ResizeObserver) new ResizeObserver(draw).observe(canvas);
    else window.addEventListener("resize", draw);
    update();
    return {update};
  }

  fetch(geographyURL).then(response => {
    if (!response.ok) throw new Error("Geography unavailable");
    return response.json();
  }).then(data => { globe = createGlobe(data); }).catch(hideGlobe);
})();
