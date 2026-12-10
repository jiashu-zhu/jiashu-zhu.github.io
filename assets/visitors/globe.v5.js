(() => {
  "use strict";
  const footer = document.querySelector(".visitor-footer");
  if (!footer) return;
  const list = footer.querySelector(".visitor-countries");
  const canvas = footer.querySelector(".visitor-globe");
  const controls = footer.querySelector(".visitor-controls");
  const geographyURL = new URL("geography.json", document.currentScript.src);
  const counter = document.currentScript.dataset.counter;
  const liveStats = document.currentScript.dataset.liveStats;
  const count = footer.querySelector(".visitor-count");
  const captureTime = footer.querySelector(".visitor-as-of time");
  const breakdown = footer.querySelector(".visitor-breakdown");
  const number = new Intl.NumberFormat("en");
  const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], {type: "region"}) : null;
  let redrawGlobe;
  let rows = Array.from(list.querySelectorAll("li[data-country]"), item => ({
    code: item.dataset.country, views: Number(item.dataset.views)
  }));

  const labels = new Map(Array.from(list.children, item => [item.dataset.country, item.firstElementChild.textContent]));

  function showSummary(summary) {
    if (!summary || !Number.isSafeInteger(summary.total) || summary.total < Number(count.dataset.total)
        || !Array.isArray(summary.countries)) return null;
    const captured = Date.parse(summary.asOf);
    if (!Number.isFinite(captured) || captured < Date.parse(captureTime.dateTime)) return null;

    const codes = new Set();
    const next = [];
    let sum = 0;
    for (const item of summary.countries) {
      if (!item || !/^[A-Z]{2}$/.test(item.country) || codes.has(item.country)
          || !Number.isSafeInteger(item.views) || item.views <= 0) return null;
      codes.add(item.country);
      sum += item.views;
      const code = item.country;
      const label = code === "ZZ" ? "Location unavailable" : labels.get(code) || (names && names.of(code)) || code;
      next.push({code, views: item.views, label});
    }
    if (sum !== summary.total) return null;

    next.sort((a, b) => b.views - a.views || a.label.localeCompare(b.label, "en"));
    const fragment = document.createDocumentFragment();
    for (const {code, views, label} of next) {
      const item = document.createElement("li");
      item.dataset.country = code;
      item.dataset.views = String(views);
      const country = document.createElement("span");
      country.textContent = label;
      const value = document.createElement("span");
      value.textContent = number.format(views);
      item.append(country, value);
      fragment.appendChild(item);
    }

    rows = next;
    list.textContent = "";
    list.appendChild(fragment);
    breakdown.hidden = rows.length === 0;
    count.dataset.total = String(summary.total);
    count.textContent = number.format(summary.total);
    captureTime.dateTime = new Date(captured).toISOString();
    captureTime.textContent = captureTime.dateTime.slice(0, 16).replace("T", " ") + " UTC";
    if (redrawGlobe) redrawGlobe();
    return summary.total;
  }

  async function readSummary() {
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 12000);
    try {
      // A distinct URL keeps Safari and shared caches from reusing an earlier read.
      const url = new URL(liveStats, document.baseURI);
      url.searchParams.set("_ts", String(Date.now()));
      const response = await fetch(url, {credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal});
      if (response.ok) return showSummary(await response.json());
    } catch {
      // The published snapshot or the most recent successful read stays on screen.
    } finally {
      clearTimeout(deadline);
    }
    return null;
  }

  async function refreshAfterVisit() {
    const start = performance.now();
    let first = null;
    // The collector can accept a visit before its aggregate API includes it.
    for (const offset of [0, 12000, 28000, 55000, 85000]) {
      const wait = start + offset - performance.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      if (offset > 0 && document.visibilityState !== "visible") return;
      const total = await readSummary();
      if (total !== null) {
        if (first !== null && total > first) return;
        if (first === null) first = total;
      }
    }
  }

  // Record once per visible navigation. Refreshes only read the public aggregate.
  function recordWhenVisible() {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", recordWhenVisible);
    const visit = new URL(counter);
    visit.searchParams.set("p", "/");
    visit.searchParams.set("rnd", String(Date.now()));
    const pixel = new Image();
    pixel.referrerPolicy = "no-referrer";
    pixel.src = visit.href;
    if (liveStats) refreshAfterVisit();
  }
  if (counter && location.origin === "https://jiashu-zhu.github.io") {
    document.addEventListener("visibilitychange", recordWhenVisible);
    recordWhenVisible();
  }

  function hideGlobe() {
    footer.querySelector(".visitor-world").hidden = true;
    footer.querySelector(".visitor-credit").hidden = true;
  }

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
    let rotated = false;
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
      rotated = true;
      const scale = 135 / canvas.clientWidth;
      longitude = pointer.lon - (event.clientX - pointer.x) * scale;
      latitude = Math.max(-85, Math.min(85, pointer.lat + (event.clientY - pointer.y) * scale));
      draw();
    });
    canvas.addEventListener("lostpointercapture", () => { pointer = null; });
    controls.addEventListener("click", event => {
      const button = event.target.closest("[data-turn]");
      if (!button) return;
      rotated = true;
      longitude += Number(button.dataset.turn);
      draw();
    });
    redrawGlobe = () => {
      if (!rotated) {
        const first = rows.find(({code}) => Object.prototype.hasOwnProperty.call(data.centers, code));
        if (first) [longitude, latitude] = data.centers[first.code];
      }
      draw();
    };
    footer.querySelector(".visitor-world").hidden = false;
    canvas.dataset.ready = "";
    controls.hidden = false;
    if (window.ResizeObserver) new ResizeObserver(draw).observe(canvas);
    else window.addEventListener("resize", draw);
    redrawGlobe();
  }

  fetch(geographyURL).then(response => {
    if (!response.ok) throw new Error("Geography unavailable");
    return response.json();
  }).then(createGlobe).catch(hideGlobe);
})();
