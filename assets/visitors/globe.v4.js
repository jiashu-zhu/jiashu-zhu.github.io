(() => {
  "use strict";
  const footer = document.querySelector(".visitor-footer");
  if (!footer) return;
  const list = footer.querySelector(".visitor-countries");
  const canvas = footer.querySelector(".visitor-globe");
  const controls = footer.querySelector(".visitor-controls");
  const geographyURL = new URL("geography.json", document.currentScript.src);
  const counter = document.currentScript.dataset.counter;
  const rows = Array.from(list.querySelectorAll("li[data-country]"), item => ({
    code: item.dataset.country, views: Number(item.dataset.views)
  }));

  // Record a visible visit on the published homepage. The dated totals are served in the HTML.
  function recordWhenVisible() {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", recordWhenVisible);
    const visit = new URL(counter);
    visit.searchParams.set("p", "/");
    visit.searchParams.set("rnd", String(Date.now()));
    const pixel = new Image();
    pixel.referrerPolicy = "no-referrer";
    pixel.src = visit.href;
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
      const scale = 135 / canvas.clientWidth;
      longitude = pointer.lon - (event.clientX - pointer.x) * scale;
      latitude = Math.max(-85, Math.min(85, pointer.lat + (event.clientY - pointer.y) * scale));
      draw();
    });
    canvas.addEventListener("lostpointercapture", () => { pointer = null; });
    controls.addEventListener("click", event => {
      const button = event.target.closest("[data-turn]");
      if (!button) return;
      longitude += Number(button.dataset.turn);
      draw();
    });
    const first = rows.find(({code}) => Object.prototype.hasOwnProperty.call(data.centers, code));
    if (first) [longitude, latitude] = data.centers[first.code];
    footer.querySelector(".visitor-world").hidden = false;
    canvas.dataset.ready = "";
    controls.hidden = false;
    if (window.ResizeObserver) new ResizeObserver(draw).observe(canvas);
    else window.addEventListener("resize", draw);
    draw();
  }

  fetch(geographyURL).then(response => {
    if (!response.ok) throw new Error("Geography unavailable");
    return response.json();
  }).then(createGlobe).catch(hideGlobe);
})();
