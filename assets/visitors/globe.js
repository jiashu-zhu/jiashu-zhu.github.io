(() => {
  "use strict";
  const footer = document.querySelector(".visitor-footer");
  if (!footer) return;
  const count = footer.querySelector(".visitor-count");
  count.textContent = "Loading…";
  const breakdown = footer.querySelector(".visitor-breakdown");
  const list = footer.querySelector(".visitor-countries");
  const canvas = footer.querySelector(".visitor-globe");
  const controls = footer.querySelector(".visitor-controls");
  const statsURL = new URL(document.currentScript.dataset.visitsEndpoint);
  const geographyURL = new URL("geography.json", document.currentScript.src);
  const number = new Intl.NumberFormat("en");
  const names = typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }) : null;
  let rows = [];
  let globe;
  let userRotated = false;

  function show(data) {
    if (!Number.isSafeInteger(data?.total) || data.total < 0 || !Array.isArray(data.countries)) {
      throw new TypeError("Page-view totals are unavailable.");
    }
    const totals = new Map();
    for (const item of data.countries) {
      if (!item || !Number.isSafeInteger(item.views) || item.views <= 0) continue;
      const code = String(item.country || "").toUpperCase();
      // Unknown locations may be returned explicitly or only included in total.
      if (!/^[A-Z]{2}$/.test(code) || ["XX", "ZZ", "EU", "UN"].includes(code)) continue;
      const name = names ? names.of(code) : code;
      if (name) totals.set(code, (totals.get(code) || 0) + item.views);
    }
    rows = [...totals].map(([code, views]) => ({code, name: names?.of(code) || code, views}));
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
    list.replaceChildren(...children);
    count.textContent = number.format(data.total);
    count.removeAttribute("data-message");
    breakdown.hidden = allRows.length === 0;
    globe?.update();
  }

  async function edgeCountry() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    try {
      const response = await fetch(new URL("/cdn-cgi/trace", statsURL), {
        credentials: "omit", redirect: "error",
        cache: "no-store", signal: controller.signal
      });
      if (!response.ok) return null;
      const country = (await response.text()).match(/^loc=([A-Z]{2})\r?$/m)?.[1];
      return country && !["XX", "ZZ", "EU", "UN"].includes(country) ? country : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function recordView() {
    try {
      const country = await edgeCountry();
      const visitURL = new URL(statsURL);
      if (country) visitURL.searchParams.set("country", country);
      const response = await fetch(visitURL, {
        method: "POST", credentials: "omit", redirect: "error", cache: "no-store"
      });
      if (!response.ok) throw new Error("Unavailable");
      show(await response.json());
    } catch {
      // A write may already have been committed. Read the latest total if possible.
      try {
        const response = await fetch(statsURL, {credentials: "omit", redirect: "error", cache: "no-store"});
        if (!response.ok) throw new Error("Unavailable");
        show(await response.json());
      } catch {
        count.textContent = "Currently unavailable";
        count.setAttribute("data-message", "");
      }
    }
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
        if (!Object.hasOwn(data.centers, code)) continue;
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
        const first = rows.find(({code}) => Object.hasOwn(data.centers, code));
        if (first) [longitude, latitude] = data.centers[first.code];
      }
      draw();
    };
    canvas.dataset.ready = "";
    controls.hidden = false;
    new ResizeObserver(draw).observe(canvas);
    update();
    return {update};
  }

  fetch(geographyURL).then(response => {
    if (!response.ok) throw new Error("Geography unavailable");
    return response.json();
  }).then(data => { globe = createGlobe(data); }).catch(() => {
    footer.querySelector(".visitor-world").hidden = true;
    footer.querySelector(".visitor-credit").hidden = true;
  });
})();
