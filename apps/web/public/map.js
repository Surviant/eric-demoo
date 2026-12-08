// California as a denim patch, with a magnifying glass that looks for stores.
// Pins are placed by city. Stores that share a city are spread out so each one can be clicked.

const COAST = [
  [-124.21, 42], [-120, 42], [-120, 39], [-114.63, 35], [-114.57, 34.83], [-114.38, 34.46], [-114.14, 34.3], [-114.43, 34.08], [-114.53, 33.93],
  [-114.5, 33.7], [-114.53, 33.55], [-114.72, 33.4], [-114.68, 33.03], [-114.47, 32.94], [-114.53, 32.76], [-114.72, 32.72], [-117.12, 32.53],
  [-117.13, 32.58], [-117.18, 32.68], [-117.24, 32.665], [-117.255, 32.75], [-117.26, 32.8], [-117.28, 32.85], [-117.25, 32.87], [-117.27, 32.96],
  [-117.3, 33.04], [-117.35, 33.16], [-117.39, 33.2], [-117.56, 33.37], [-117.71, 33.46], [-117.79, 33.54], [-117.93, 33.6], [-118, 33.65],
  [-118.11, 33.74], [-118.19, 33.76], [-118.28, 33.71], [-118.41, 33.74], [-118.43, 33.78], [-118.39, 33.84], [-118.415, 33.885], [-118.47, 33.98],
  [-118.5, 34.01], [-118.68, 34.035], [-118.81, 34], [-118.94, 34.04], [-119.1, 34.09], [-119.23, 34.15], [-119.3, 34.275], [-119.48, 34.375],
  [-119.69, 34.41], [-119.88, 34.41], [-120.22, 34.47], [-120.47, 34.45], [-120.65, 34.58], [-120.61, 34.75], [-120.64, 34.9], [-120.64, 35.14],
  [-120.75, 35.16], [-120.89, 35.25], [-120.87, 35.37], [-121, 35.46], [-121.1, 35.56], [-121.28, 35.67], [-121.46, 35.88], [-121.7, 36.17],
  [-121.9, 36.31], [-121.95, 36.58], [-121.89, 36.6], [-121.79, 36.8], [-121.9, 36.97], [-122.03, 36.95], [-122.33, 37.11], [-122.4, 37.36],
  [-122.5, 37.5], [-122.51, 37.78], [-122.39, 37.79], [-122.36, 37.6], [-122.1, 37.45], [-122.15, 37.65], [-122.32, 37.85], [-122.4, 37.96],
  [-122.53, 37.82], [-122.7, 37.9], [-123.02, 38], [-122.96, 38.15], [-123.07, 38.31], [-123.35, 38.55], [-123.74, 38.95], [-123.82, 39.35],
  [-123.8, 39.7], [-124.02, 40], [-124.36, 40.26], [-124.41, 40.44], [-124.2, 40.75], [-124.11, 41.03], [-124.07, 41.4], [-124.2, 41.75]
];
const CITIES = {
  'Los Angeles': { at: [-118.25, 34.05], label: [26, -6, 'start'], spread: [[0, 0], [11, -4], [6, 9], [17, 6]] },
  'Studio City': { at: [-118.39, 34.14], label: [0, -8, 'middle'] },
  'Agoura Hills': { at: [-118.76, 34.15], label: [0, -8, 'middle'] },
  'Manhattan Beach': { at: [-118.405, 33.885], label: [-8, 1.5, 'end'] },
  'Long Beach': { at: [-118.18, 33.78], label: [-5, 9, 'end'] },
  'Newport Beach': { at: [-117.91, 33.625], label: [-8, 2.5, 'end'] },
  'Laguna Beach': { at: [-117.77, 33.555], label: [-8, 7, 'end'] },
  'La Jolla': { at: [-117.265, 32.84], label: [-8, 1.5, 'end'] },
  'San Diego': { at: [-117.15, 32.72], label: [-11, 4, 'end'], spread: [[0, 0], [11, 3], [5, -10], [16, -8]] }
};
const project = ([lon, lat]) => [(lon + 124.6) * 83, (42.1 - lat) * 100];
const STATE = { x: -20, y: -25, w: 910, h: 1110 };   // room below for the card that overlaps the map
const SOUTH = { x: 452, y: 776, w: 200, h: 198 };
const land = 'M' + COAST.map((point) => project(point).map((n) => n.toFixed(1)).join(' ')).join('L') + 'Z';
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function placeStores(stores) {
  const used = {};
  return new Map(stores.map((store) => {
    const name = store.city.split(',')[0];
    const city = CITIES[name] ?? CITIES['Los Angeles'];
    const index = used[name] = (used[name] ?? -1) + 1;
    const [dx, dy] = city.spread?.[index % city.spread.length] ?? [index * 9, 0];
    const [x, y] = project(city.at);
    return [store.id, { x: x + dx, y: y + dy }];
  }));
}

/** Draws the map into `host`. `onPick(id)` runs when someone clicks a pin. */
export function createMap(host, stores, { onPick, interactive = true } = {}) {
  const places = placeStores(stores);
  const cityNames = [...new Set(stores.map((store) => store.city.split(',')[0]))].filter((name) => CITIES[name]);
  host.classList.add('map');
  host.innerHTML = `
    <svg class="map-land" aria-hidden="true">
      <defs>
        <clipPath id="map-clip"><path d="${land}"/></clipPath>
        <g id="map-art">
          <path d="${land}" class="map-shadow"/>
          <path d="${land}" class="map-denim"/>
          <g clip-path="url(#map-clip)"><path d="${land}" class="map-stitch"/></g>
          <path d="${land}" class="map-edge"/>
        </g>
        <g id="map-dots">${[...places.values()].map(({ x, y }) => `<circle cx="${x}" cy="${y}" r="2.6"/><circle cx="${x}" cy="${y}" r="1.1" class="map-dot-core"/>`).join('')}</g>
      </defs>
      <use href="#map-art"/>
      <g class="map-names">${cityNames.map((name) => {
        const [x, y] = project(CITIES[name].at), [dx, dy, anchor] = CITIES[name].label;
        return `<text x="${x + dx}" y="${y + dy}" text-anchor="${anchor}">${name}</text>`;
      }).join('')}</g>
    </svg>
    <p class="map-sea m-note" aria-hidden="true">Pacific Ocean</p>
    <div class="map-clouds" aria-hidden="true">${[[8, 62, 1], [60, 12, 1.25], [72, 58, 0.9], [16, 24, 0.8]].map(([x, y, s]) =>
      `<svg viewBox="0 0 120 54" style="left:${x}%;top:${y}%;--s:${s}"><path d="M22 48C6 48 4 30 18 27 17 12 38 6 46 17 54 2 82 6 82 24 98 18 112 32 104 42 102 47 96 48 92 48Z"/></svg>`).join('')}</div>
    <div class="map-pins">${stores.map((store) => interactive
      ? `<button type="button" class="pin" data-id="${store.id}" data-status="${store.status}"><span class="pin-tip"></span></button>`
      : `<span class="pin" data-id="${store.id}" data-status="${store.status}"></span>`).join('')}</div>
    <div class="lens" hidden aria-hidden="true">
      <span class="lens-handle"></span>
      <span class="lens-glass"><svg><use href="#map-art"/><use href="#map-dots"/></svg></span>
    </div>`;

  const svg = host.querySelector('.map-land');
  const names = host.querySelector('.map-names');
  const shadow = host.querySelector('.map-shadow');
  const twill = document.querySelector('[data-twill]');
  const clouds = host.querySelector('.map-clouds');
  const lens = host.querySelector('.lens');
  const lensSvg = lens.querySelector('svg');
  const pins = new Map([...host.querySelectorAll('.pin')].map((pin) => [pin.dataset.id, pin]));
  for (const store of stores) {
    const pin = pins.get(store.id);
    const tip = pin.querySelector('.pin-tip');
    if (tip) tip.textContent = store.name;
  }
  if (interactive) host.addEventListener('click', (event) => {
    const pin = event.target.closest('.pin');
    if (pin) onPick?.(pin.dataset.id);
  });

  let size = { w: 1, h: 1 };
  let view = null;         // what the camera shows: centre and width in map units
  let glass = null;        // where the lens is, in map units
  let frame = 0;
  let job = 0;             // a newer animation cancels the older one

  const fit = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2, w: Math.max(box.w, box.h * size.w / size.h) });
  const around = (id, width) => {
    const at = places.get(id);
    return { x: at.x, y: at.y, w: Math.max(width, width * size.w / size.h) };
  };

  function draw() {
    if (!view) return;
    const unit = view.w / size.w;
    const left = view.x - view.w / 2, top = view.y - (size.h * unit) / 2;
    svg.setAttribute('viewBox', `${left} ${top} ${view.w} ${size.h * unit}`);
    names.setAttribute('font-size', 12.5 * unit);
    // Keep the weave and the shadow looking like cloth at every zoom.
    twill?.setAttribute('patternTransform', `rotate(-58) scale(${Math.sqrt(unit)})`);
    shadow.setAttribute('transform', `translate(${4 * unit} ${5 * unit})`);
    const near = Math.min(1, Math.max(0, (620 - view.w) / 260));
    names.style.opacity = near;
    clouds.style.opacity = 1 - near;
    clouds.style.setProperty('--part', near);
    host.style.setProperty('--near', near);
    for (const [id, pin] of pins) {
      const at = places.get(id);
      pin.style.transform = `translate(${(at.x - left) / unit}px, ${(at.y - top) / unit}px) translate(-50%, -50%)`;
    }
    lens.hidden = !glass;
    if (glass) {
      const d = lens.offsetWidth || 130;
      lens.style.transform = `translate(${(glass.x - left) / unit}px, ${(glass.y - top) / unit}px) translate(-50%, -50%)`;
      const span = d * unit / 1.9;
      lensSvg.setAttribute('viewBox', `${glass.x - span / 2} ${glass.y - span / 2} ${span} ${span}`);
    }
  }

  /** Runs `step(progress)` every frame for `ms`. Resolves false if something newer took over. */
  function animate(ms, step, mine) {
    return new Promise((resolve) => {
      const start = performance.now();
      const tick = (now) => {
        if (mine !== job || !host.isConnected) return resolve(false);
        const t = Math.min(1, Math.max(0, (now - start) / ms));
        step(t);
        draw();
        if (t < 1) frame = requestAnimationFrame(tick); else resolve(true);
      };
      frame = requestAnimationFrame(tick);
    });
  }
  const between = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, ...(a.w ? { w: a.w * (b.w / a.w) ** t } : {}) });
  const bow = (a, b, t, bend) => {
    const point = between({ x: a.x, y: a.y }, b, t), lift = Math.sin(Math.PI * t) * bend;
    return { x: point.x + (b.y - a.y) * lift, y: point.y - (b.x - a.x) * lift };
  };

  const observer = new ResizeObserver(([entry]) => {
    if (!host.isConnected) return observer.disconnect();
    size = { w: entry.contentRect.width || 1, h: entry.contentRect.height || 1 };
    if (view) view = view.refit();
    draw();
  });
  // `refit` remembers what is being shown, so resizing the window keeps it in frame.
  const shot = (make) => ({ ...make(), refit: () => shot(make) });
  const measure = () => { const box = host.getBoundingClientRect(); size = { w: box.width || 1, h: box.height || 1 }; };
  measure();
  view = shot(() => fit(SOUTH));
  draw();
  observer.observe(host);

  async function fly(make, ms, mine) {
    const from = view, to = shot(make);
    if (still()) { view = to; draw(); return true; }
    const done = await animate(ms, (t) => { view = { ...between(from, to, ease(t)), refit: to.refit }; }, mine);
    if (done) view = to;
    return done;
  }
  const mark = (id) => { for (const [key, pin] of pins) pin.classList.toggle('is-found', key === id); };

  return {
    highlight(id) { for (const [key, pin] of pins) pin.classList.toggle('is-hot', key === id); },
    reset() {
      const mine = ++job;
      glass = null; mark(null);
      return fly(() => fit(SOUTH), 700, mine);
    },
    /** Looks across the whole state, zooms south, checks a few stores and settles on `targetId`. */
    async search(targetId, onLook = () => {}) {
      const mine = ++job;
      const target = places.get(targetId);
      mark(null);
      if (still()) { glass = { ...target }; view = shot(() => around(targetId, 120)); mark(targetId); draw(); return true; }
      onLook(null);
      glass ??= { x: view.x, y: view.y };
      const go = async (to, ms, bend) => {
        const from = { ...glass };
        return animate(ms, (t) => { glass = bow(from, to, ease(t), bend); }, mine);
      };
      const start = { ...glass }, north = { x: 250, y: 250 }, wide = shot(() => fit(STATE)), from = view;
      if (!await animate(900, (t) => { view = { ...between(from, wide, ease(t)), refit: wide.refit }; glass = bow(start, north, ease(t), 0.12); }, mine)) return false;
      for (const [x, y, ms, bend] of [[420, 400, 560, 0.35], [300, 560, 480, -0.4], [600, 700, 560, 0.3]]) if (!await go({ x, y }, ms, bend)) return false;
      const others = stores.filter((store) => store.id !== targetId).sort(() => Math.random() - 0.5).slice(0, 3);
      const first = places.get(others[0]?.id ?? targetId), south = shot(() => fit(SOUTH)), high = view, low = { ...glass };
      if (!await animate(900, (t) => { view = { ...between(high, south, ease(t)), refit: south.refit }; glass = bow(low, first, ease(t), 0.15); }, mine)) return false;
      for (const store of others) {
        onLook(store.id);
        if (!await go({ ...places.get(store.id) }, 420, 0.25)) return false;
        if (!await animate(170, () => {}, mine)) return false;
      }
      const near = view, close = shot(() => around(targetId, 120)), last = { ...glass };
      if (!await animate(850, (t) => { view = { ...between(near, close, ease(t)), refit: close.refit }; glass = bow(last, target, ease(t), 0.2); }, mine)) return false;
      view = close;
      mark(targetId);
      draw();
      return true;
    },
    /** Keeps the lens moving over one store for as long as its website is being read. */
    async inspect(id) {
      const mine = ++job;
      const at = places.get(id);
      mark(id);
      glass ??= { x: at.x + 30, y: at.y - 30 };
      if (still()) { view = shot(() => around(id, 80)); glass = { ...at }; draw(); return; }
      const from = { ...glass }, start = view, close = shot(() => around(id, 80));
      if (!await animate(900, (t) => { view = { ...between(start, close, ease(t)), refit: close.refit }; glass = bow(from, at, ease(t), 0.2); }, mine)) return;
      view = close;
      let turn = 0;
      while (await animate(5200, (t) => {
        const angle = (turn + t) * Math.PI * 2, grow = turn ? 1 : Math.min(1, t * 5);
        glass = { x: at.x + Math.sin(angle) * 4.5 * grow, y: at.y + Math.sin(angle * 2) * 2.4 * grow };
      }, mine)) turn += 1;
    },
    stop() { job += 1; cancelAnimationFrame(frame); observer.disconnect(); }
  };
}
