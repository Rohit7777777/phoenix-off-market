const tileSize = 256;
const tileUrl = "https://tile.openstreetmap.org";
const phoenix = { lat: 33.515, lon: -112.078, zoom: 11 };

function project(lat, lon, zoom) {
  const size = tileSize * 2 ** zoom;
  const sin = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180);
  return { x: (lon + 180) / 360 * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}

export function createMap(element, tiles, pins, onSelect) {
  let zoom = phoenix.zoom;
  let center = project(phoenix.lat, phoenix.lon, zoom);
  let rows = [];
  let selected;
  let drag;
  const visibleTiles = new Map();
  const markers = new Map();

  function render() {
    const width = element.clientWidth;
    const height = element.clientHeight;
    const left = center.x - width / 2;
    const top = center.y - height / 2;
    const needed = new Set();
    const extent = 2 ** zoom;
    for (let x = Math.max(0, Math.floor(left / tileSize)); x < Math.min(extent, Math.ceil((left + width) / tileSize)); x++) {
      for (let y = Math.max(0, Math.floor(top / tileSize)); y < Math.min(extent, Math.ceil((top + height) / tileSize)); y++) {
        const key = zoom + "/" + x + "/" + y;
        needed.add(key);
        if (!visibleTiles.has(key)) {
          const img = document.createElement("img");
          img.alt = "";
          img.className = "tile";
          img.addEventListener("error", () => { img.hidden = true; }, { once: true });
          img.src = tileUrl + "/" + key + ".png";
          visibleTiles.set(key, img);
          tiles.append(img);
        }
        const img = visibleTiles.get(key);
        img.style.left = x * tileSize - left + "px";
        img.style.top = y * tileSize - top + "px";
      }
    }
    for (const [key, img] of visibleTiles) {
      if (!needed.has(key)) {
        img.remove();
        visibleTiles.delete(key);
      }
    }
    for (const row of rows) {
      const marker = markers.get(row.apn);
      const point = project(row.lat, row.lon, zoom);
      const x = point.x - left;
      const y = point.y - top;
      marker.hidden = x < 0 || y < 0 || x > width || y > height;
      marker.style.left = x + "px";
      marker.style.top = y + "px";
      marker.setAttribute("aria-pressed", String(row.apn === selected));
    }
  }

  function pan(x, y) {
    const max = tileSize * 2 ** zoom;
    center = { x: Math.max(0, Math.min(max, x)), y: Math.max(0, Math.min(max, y)) };
    render();
  }

  function changeZoom(delta) {
    const nextZoom = Math.max(8, Math.min(19, zoom + delta));
    const scale = 2 ** (nextZoom - zoom);
    zoom = nextZoom;
    pan(center.x * scale, center.y * scale);
  }

  element.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest("a,button")) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, center };
    element.setPointerCapture(event.pointerId);
  });
  element.addEventListener("pointermove", event => {
    if (drag?.id === event.pointerId) {
      pan(drag.center.x + drag.x - event.clientX, drag.center.y + drag.y - event.clientY);
    }
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    element.addEventListener(name, event => { if (drag?.id === event.pointerId) drag = null; });
  }
  element.addEventListener("keydown", event => {
    if (event.target !== element) return;
    const shifts = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] };
    if (Object.hasOwn(shifts, event.key)) {
      const [dx, dy] = shifts[event.key];
      pan(center.x + dx, center.y + dy);
    } else if (["+", "=", "-"].includes(event.key)) {
      changeZoom(event.key === "-" ? -1 : 1);
    } else {
      return;
    }
    event.preventDefault();
  });
  new ResizeObserver(render).observe(element);

  return {
    zoom: changeZoom,
    reset(view = phoenix) {
      zoom = view.zoom;
      center = project(view.lat, view.lon, zoom);
      render();
    },
    show(properties, selectedApn, focus = false) {
      rows = properties;
      selected = selectedApn;
      const ids = new Set(rows.map(row => row.apn));
      for (const [id, marker] of markers) {
        if (!ids.has(id)) {
          marker.remove();
          markers.delete(id);
        }
      }
      for (const row of rows) {
        if (markers.has(row.apn)) continue;
        const marker = document.createElement("button");
        marker.type = "button";
        marker.className = "pin";
        marker.textContent = row.markerLabel ?? row.score;
        marker.setAttribute("aria-label", row.address + ", " + (row.role ?? ("research score " + row.score)));
        marker.addEventListener("click", () => onSelect(row.apn));
        markers.set(row.apn, marker);
        pins.append(marker);
      }
      const chosen = focus && rows.find(row => row.apn === selected);
      if (chosen) center = project(chosen.lat, chosen.lon, zoom);
      render();
    },
  };
}
