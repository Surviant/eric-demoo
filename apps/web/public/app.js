import { createMap } from './map.js';

/* ---------- small helpers ---------- */

const API = '/api/v1';
const PLACEHOLDER = '{Store name}';
const MAX_MESSAGE = 4000;
const main = document.getElementById('view');
const toastBox = document.querySelector('.toast');
let teamKey = null;
try {
  const url = new URL(location.href);
  const supplied = url.searchParams.get('teamKey');
  if (supplied) {
    sessionStorage.setItem('park-team-key', supplied);
    url.searchParams.delete('teamKey');
    history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }
  teamKey = sessionStorage.getItem('park-team-key');
} catch { /* private team actions simply remain unavailable */ }

class Html { constructor(text) { this.text = text; } toString() { return this.text; } }
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const put = (value) => Array.isArray(value) ? value.map(put).join('') : value instanceof Html ? value.text : value === false || value == null ? '' : escape(value);
/** Everything put into a template is escaped unless it came from another html`` template. */
const html = (parts, ...values) => new Html(parts.reduce((out, part, i) => out + put(values[i - 1]) + part));

class ApiProblem extends Error { constructor(code) { super(code); this.code = code; } }
async function api(method, path, body) {
  let response;
  try {
    const headers = { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(teamKey ? { 'x-team-key': teamKey } : {}) };
    response = await fetch(API + path, { method, ...(Object.keys(headers).length ? { headers } : {}), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch { throw new ApiProblem('OFFLINE'); }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new ApiProblem(data?.error?.code ?? 'OFFLINE');
  return data;
}

const PROBLEMS = {
  OFFLINE: 'The app can’t reach its server. Check that it’s running, then try again.',
  STORE_NOT_FOUND: 'That store isn’t in the list.',
  RESEARCH_REQUIRED: 'Research this store first. The emails are built from what it finds.',
  RESEARCH_IN_PROGRESS: 'Wait for this store’s research to finish before writing emails.',
  FINDING_REQUIRED: 'Tick at least one finding to mention.',
  FINDING_NOT_AVAILABLE: 'One of those findings is no longer available. Check the list and try again.',
  DRAFT_WRITE_FAILED: 'The new emails could not be written. Your last good version is still here.',
  UNTICKED_BRAND_IN_DRAFT: 'A draft mentioned a brand you did not select, so it was not saved.',
  UNDO_REQUIRED: 'Undo the rejection before approving these emails.',
  RATE_LIMITED: 'Too many starts in a short time. Wait a minute and try again.',
  UNAUTHORIZED_TEAM_CALL: 'This team-only action needs the private team link.',
  SORT_FAILED: 'Sorting failed. The last saved reply groups are still shown.',
  NEWER_VERSION_EXISTS: 'There’s a newer version of these emails. Open it and approve that one.',
  SUBJECT_LENGTH: 'Every email needs a subject of up to 200 characters.',
  BODY_LENGTH: 'Every email needs some text, up to 6,000 characters.',
  MESSAGE_LENGTH: `The message needs between 1 and ${MAX_MESSAGE.toLocaleString('en-US')} characters.`
};
const explain = (error) => PROBLEMS[error.code] ?? 'Something went wrong. Try again.';
const FAILURES = {
  NO_DENIM_FOUND: 'The site opened, but we couldn’t find any jeans for sale on it.',
  SITE_BUSY: 'Their website asked us to slow down. Wait a few minutes, then try again.',
  TIMED_OUT: 'The site took too long to answer.',
  INTERRUPTED: 'The app restarted while it was reading the site.'
};

const SEGMENTS = { womens_mid: 'Women’s, mid-price', premium: 'Premium', mens: 'Men’s' };
const STATUS = {
  not_started: 'Not started', researching: 'Researching', research_ready: 'Research ready',
  drafts_ready: 'Drafts ready', approved: 'Approved', rejected: 'Rejected, needs rewrite'
};
const VOICES = {
  direct: ['Direct', 'Plain and practical. The closest to Srivant’s own emails.', 'Would you like to see the line? Reply here and I’ll set up a time that suits you.'],
  warm: ['Warm', 'A little more personal, for stores you’d like to know better.', 'I’d be glad to show you the line. Is there a day that suits you?'],
  brief: ['Brief', 'As few words as possible, for busy owners.', 'Worth a look?']
};
const FINDINGS = { brands: 'Customer’s current denim brands', prices: 'Customer’s shelf prices', margin: 'The customer margin comparison' };
const UNKNOWN = 'Couldn\'t determine';

const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const range = (a, b, show = money) => show(a) === show(b) ? show(a) : `${show(a)} to ${show(b)}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const date = (iso, time = false) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : { year: 'numeric' }) }).format(new Date(iso));
const path = (id, rest = '') => `/stores/${encodeURIComponent(id)}${rest}`;
const safeLink = (url) => /^https?:\/\//i.test(url) ? url : '#';
const chip = (status) => html`<span class="chip" data-status="${status}">${STATUS[status]}</span>`;
const arrow = html`<svg viewBox="0 0 16 16"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"/></svg>`;
const ICONS = {
  arrow, look: html`<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>`,
  pen: html`<svg viewBox="0 0 16 16"><path d="m3 13 .8-3.2L11 2.6 13.4 5l-7.2 7.2z"/></svg>`, tick: html`<svg viewBox="0 0 16 16"><path d="m3 8.5 3.2 3.2L13 4.8"/></svg>`
};
const inside = (label, icon) => html`<span class="m-btn__tile" aria-hidden="true">${ICONS[icon]}</span><span>${label}</span>`;
const button = (act, label, { icon = 'arrow', second = false, disabled = false } = {}) =>
  html`<button type="button" class="${second ? 'm-btn-2' : 'm-btn'}" data-act="${act}" ${disabled ? new Html('disabled') : ''}>${inside(label, icon)}</button>`;

let toastTimer;
function toast(text) {
  toastBox.hidden = false;
  toastBox.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastBox.hidden = true; }, 4000);
}

/* ---------- routing ---------- */

let visit = 0;          // goes up on every navigation, so late answers for an old screen are dropped
let cleanup = null;
const kept = { message: null, edits: new Map(), ticks: new Map(), filter: 'all' };   // unsaved work survives moving between screens

const onLeave = (fn) => { const before = cleanup; cleanup = () => { before?.(); fn(); }; };

async function route({ keepFocus = false } = {}) {
  const mine = ++visit;
  toastBox.hidden = true;
  cleanup?.();
  cleanup = null;
  const [, section = 'stores', rawId, tab] = location.hash.split('/');
  let id = rawId;
  try { id = rawId && decodeURIComponent(rawId); } catch { /* handled as an unknown store */ }
  const name = ['stores', 'message', 'replies'].includes(section) ? section : 'stores';
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === name) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  }
  const live = () => mine === visit;
  try {
    if (name === 'message') await messageView(live);
    else if (name === 'replies') await repliesView(live);
    else if (id) await (tab === 'drafts' ? draftsView(id, live) : researchView(id, live));
    else await storesView(live);
    if (!live()) return;
    const heading = main.querySelector('h1');
    document.title = `${heading?.textContent ?? 'Stores'} · Park Showroom`;
    if (!keepFocus) { scrollTo(0, 0); if (booted) main.focus({ preventScroll: true }); }
    booted = true;
  } catch (error) {
    if (!live()) return;
    if (!(error instanceof ApiProblem)) console.error(error);
    main.innerHTML = html`<section class="blank m-surface"><h1 class="title">This page didn’t open</h1><p>${explain(error)}</p>
      <div class="row">${button('retry', 'Try again')}<a class="m-link" href="#/stores">All stores</a></div></section>`;
    actions({ retry: () => route() });
  }
}
let booted = false;

/** Connects data-act buttons on the current screen and stops double clicks while one is working. */
function actions(map) {
  main.onclick = async (event) => {
    const target = event.target.closest('[data-act]');
    const run = target && !target.disabled && map[target.dataset.act];
    if (!run) return;
    target.setAttribute('aria-busy', 'true');
    target.disabled = true;
    try { await run(target); } catch (error) {
      if (!(error instanceof ApiProblem)) console.error(error);
      toast(explain(error));
    } finally {
      target.removeAttribute('aria-busy');
      target.disabled = false;
    }
  };
}

/* ---------- stores and the map ---------- */

const FILTERS = {
  all: ['All', () => true],
  todo: ['To research', (s) => s.status === 'not_started' || s.status === 'researching'],
  ready: ['To write', (s) => s.status === 'research_ready' || s.status === 'rejected'],
  review: ['To approve', (s) => s.status === 'drafts_ready'],
  approved: ['Approved', (s) => s.status === 'approved']
};

async function storesView(live) {
  const { stores } = await api('GET', '/stores');
  if (!live()) return;
  const byId = new Map(stores.map((store) => [store.id, store]));
  const count = (key) => stores.filter(FILTERS[key][1]).length;

  main.innerHTML = html`
    <header class="head"><div><h1 class="title">Stores</h1><p class="lead">${stores.length} independent denim stores in Southern California.</p></div></header>
    <div class="finder">
      <section class="finder-map" aria-label="Map of your stores">
        <div class="stage" id="map"></div>
        <div class="found" id="found" aria-live="polite"></div>
      </section>
      <section class="finder-list m-surface" aria-label="Store list">
        <div class="filters" role="group" aria-label="Show">${Object.entries(FILTERS).map(([key, [label]]) =>
          html`<button type="button" data-filter="${key}" aria-pressed="${key === kept.filter}">${label} <span>${count(key)}</span></button>`)}</div>
        <ul class="stores" id="list"></ul>
      </section>
    </div>`;

  const list = document.getElementById('list');
  const found = document.getElementById('found');
  const map = createMap(document.getElementById('map'), stores, { onPick: (id) => settle(id) });
  onLeave(() => map.stop());

  const drawList = () => {
    const rows = stores.filter(FILTERS[kept.filter][1]);
    list.innerHTML = rows.length ? html`${rows.map((s) => html`<li><a href="#${path(s.id)}" data-id="${s.id}"><span><strong>${s.name}</strong><small>${s.city.replace(', CA', '')} · ${SEGMENTS[s.segment]}</small></span>${chip(s.status)}</a></li>`)}`
      : html`<li class="none">No stores here right now.</li>`;
  };
  drawList();
  main.querySelector('.filters').addEventListener('click', (event) => {
    const pressed = event.target.closest('[data-filter]');
    if (!pressed) return;
    kept.filter = pressed.dataset.filter;
    for (const item of main.querySelectorAll('[data-filter]')) item.setAttribute('aria-pressed', item === pressed);
    drawList();
  });
  for (const [on, off] of [['pointerover', 'pointerout'], ['focusin', 'focusout']]) {
    list.addEventListener(on, (event) => map.highlight(event.target.closest('a')?.dataset.id));
    list.addEventListener(off, () => map.highlight(null));
  }

  const idle = () => {
    found.className = 'found';
    found.innerHTML = html`<p class="found-text">Let the glass pick one for you, or tap a pin.</p>${button('find', 'Find a store', { icon: 'look' })}`;
  };
  const show = (store) => {
    const has = !['not_started', 'researching'].includes(store.status);
    found.className = 'found is-open';
    found.innerHTML = html`
      <div class="found-text"><strong>${store.name}</strong><small>${store.city} · ${SEGMENTS[store.segment]}</small>${chip(store.status)}</div>
      <div class="row">
        ${store.status === 'researching' ? html`<a class="m-btn" href="#${path(store.id)}">${inside('Watch the research', 'look')}</a>`
          : button('research', has ? 'Research again' : 'Research this store', { icon: 'look', second: has })}
        ${has ? html`<a class="m-btn" href="#${path(store.id)}">${inside('See findings', 'arrow')}</a>` : ''}
        <button type="button" class="plain" data-act="find">Next store</button>
      </div>`;
    current = store;
  };
  let current = null;
  const seen = new Set();
  // New stores come up first, unless their site just failed. After that it goes round the rest without repeating one.
  const nextStore = () => {
    let pool = stores.filter((s) => !seen.has(s.id) && s.id !== current?.id);
    if (!pool.length) { seen.clear(); pool = stores.filter((s) => s.id !== current?.id); }
    const fresh = pool.filter((s) => s.status === 'not_started' && !s.statusNote);
    const from = fresh.length ? fresh : pool;
    return from[Math.floor(Math.random() * from.length)];
  };
  const settle = (id) => {
    show(byId.get(id));
    map.inspect(id);
  };
  const find = async () => {
    const store = nextStore();
    if (!store) return;
    seen.add(store.id);
    found.className = 'found is-looking';
    found.innerHTML = html`<p class="found-text" aria-hidden="true">Searching California…</p><span class="sr-only">Picking a store</span><button type="button" class="plain" data-act="skip">Skip</button>`;
    const text = found.querySelector('.found-text');
    pending = store;
    const landed = await map.search(store.id, (id) => { text.textContent = id ? `${byId.get(id).name}…` : 'Searching California…'; });
    if (landed && live()) { show(store); found.querySelector('.m-btn')?.focus({ preventScroll: true }); }
  };
  let pending = null;
  idle();
  actions({
    find: () => { void find(); },
    skip: () => settle(pending.id),
    research: async () => {
      await api('POST', path(current.id, '/research'));
      location.hash = path(current.id);
    }
  });
}

/* ---------- one store ---------- */

function storeHead(store, tab, draftsCount) {
  return html`
    <a class="m-link back" href="#/stores">All stores</a>
    <header class="head">
      <div><h1 class="title">${store.name}</h1>
        <p class="lead">${store.city} · ${SEGMENTS[store.segment]} · <a class="m-link" href="${safeLink(store.website)}" target="_blank" rel="noopener noreferrer">${new URL(store.website).hostname.replace(/^www\./, '')}</a></p></div>
      ${chip(store.status)}
    </header>
    <nav class="tabs" aria-label="${store.name}">
      <a href="#${path(store.id)}" ${tab === 'research' ? new Html('aria-current="page"') : ''}>Research</a>
      <a href="#${path(store.id, '/drafts')}" ${tab === 'drafts' ? new Html('aria-current="page"') : ''}>Emails${draftsCount ? html` <span>3</span>` : ''}</a>
    </nav>`;
}

const STEPS = [['reading_site', 'Read the website'], ['finding_brands', 'Find the denim brands'], ['checking_prices', 'Check full prices'], ['comparing_margin', 'Compare the margin']];

async function researchView(id, live) {
  const [store, data, drafts] = await Promise.all([api('GET', path(id)), api('GET', path(id, '/research')), api('GET', path(id, '/drafts'))]);
  if (!live()) return;
  const head = storeHead(store, 'research', drafts.versions.length);
  const start = async () => { await api('POST', path(id, '/research')); await route({ keepFocus: true }); };

  if (data.latestRun?.state === 'running') return watchRun(store, data.latestRun, head, live);

  const failure = data.failure && html`
    <section class="alert m-surface" role="alert"><h2>${data.failure === 'NO_DENIM_FOUND' ? 'No jeans found' : 'Couldn’t read this site'}</h2>
      <p>${FAILURES[data.failure] ?? 'The website didn’t let us in, or it’s busy. We tried twice.'}${data.shown ? ` The results from ${date(data.shown.savedOn)} are still here.` : ''}</p>
      <div class="row">${button('start', 'Try again', { icon: 'look' })}${data.shown ? button('saved', 'Use saved results', { second: true }) : ''}</div></section>`;
  const common = {
    start,
    saved: async () => { await api('POST', path(id, '/research/use-saved')); await route({ keepFocus: true }); }
  };

  if (!data.shown) {
    main.innerHTML = html`${head}${failure || html`
      <section class="blank m-surface"><h2 class="m-text-4">Nothing on file yet</h2>
        <p>We’ll open their public website, find the jeans they sell, and compare what they earn with what they’d earn on your line. It usually takes under a minute.</p>
        <div class="row">${button('start', 'Research this store', { icon: 'look' })}</div></section>`}`;
    return actions(common);
  }
  showResults(store, data, drafts.versions, head, failure, common);
}

function watchRun(store, run, head, live) {
  main.innerHTML = html`${head}
    <section class="watch">
      <div class="stage" id="map"></div>
      <div class="watch-card m-surface">
        <h2 class="m-text-4">Reading their website</h2>
        <ol class="steps">${STEPS.map(([key, label]) => html`<li data-step="${key}">${label}</li>`)}</ol>
        <p class="m-note watch-detail" aria-live="polite"></p>
        <p class="small">You can leave this page. It keeps going.</p>
      </div>
    </section>`;
  main.onclick = null;
  const detail = main.querySelector('.watch-detail');
  const paint = (now) => {
    for (const item of main.querySelectorAll('[data-step]')) {
      item.className = now.stepsDone.includes(item.dataset.step) ? 'is-done' : item.dataset.step === now.step ? 'is-now' : '';
    }
    const text = now.detail ?? 'Opening the website';
    if (detail.textContent !== text) detail.textContent = text;
  };
  paint(run);

  let timer, map, misses = 0;
  onLeave(() => { clearTimeout(timer); map?.stop(); });
  api('GET', '/stores').then(({ stores }) => {
    if (!live()) return;
    map = createMap(document.getElementById('map'), stores, { interactive: false });
    void map.inspect(store.id);
  }).catch(() => { /* the steps still show progress without the map */ });

  const poll = async () => {
    try {
      const now = await api('GET', path(store.id, `/research/${run.runId}`));
      if (!live()) return;
      misses = 0;
      paint(now);
      if (now.state === 'completed') {
        for (const item of main.querySelectorAll('[data-step]')) item.className = 'is-done';
        detail.textContent = 'Done';
        timer = setTimeout(() => live() && route({ keepFocus: true }), 700);
        return;
      }
      if (now.state === 'failed') return void route({ keepFocus: true });
    } catch {
      if (!live()) return;
      if (++misses === 3) detail.textContent = 'Lost touch with the server. Still trying';
    }
    timer = setTimeout(poll, misses ? 2500 : 800);
  };
  timer = setTimeout(poll, 500);
}

function showResults(store, data, versions, head, failure, common) {
  const { shown, findings, pricing } = data;
  const brands = [...shown.brands].sort((a, b) => (a.brand === UNKNOWN) - (b.brand === UNKNOWN) || b.stylesSeen - a.stylesSeen);
  const known = brands.filter((brand) => brand.brand !== UNKNOWN);
  const lows = brands.flatMap((b) => b.lowestPrice ?? []), highs = brands.flatMap((b) => b.highestPrice ?? []);
  const usable = findings.filter((f) => f.available).map((f) => f.key);
  const ticks = new Set((kept.ticks.get(store.id) ?? usable).filter((key) => usable.includes(key)));
  const SHORT = 6;

  main.innerHTML = html`${head}${failure || ''}
    <div class="results">
      <div class="results-main">
        ${data.shownIsSaved && !failure ? html`<p class="saved">Showing results saved on ${date(shown.savedOn)}.</p>` : ''}
        <dl class="facts m-surface">
          <div><dt>Denim brands</dt><dd>${known.length || UNKNOWN.replace('\'', '’')}</dd></div>
          <div><dt>Full-price jeans</dt><dd>${lows.length ? range(Math.min(...lows), Math.max(...highs)) : 'No US prices found'}</dd></div>
          <div><dt>Contact on their site</dt><dd class="fact-mail">${shown.contactEmail ?? 'Couldn’t determine'}</dd></div>
        </dl>
        <section class="brands m-surface" aria-labelledby="brands-title">
          <div class="brands-head"><h2 class="m-text-4" id="brands-title">What’s on their rack</h2>
            <p class="key"><span class="key-them">They keep now</span><span class="key-you">With your line</span></p></div>
          <ul>${brands.map((brand, i) => brandRow(brand, i >= SHORT))}</ul>
          ${brands.length > SHORT ? html`<button type="button" class="plain" data-act="more">Show all ${brands.length}</button>` : ''}
          <p class="small">Margins are estimates. We assume a store pays between 40% and 50% of the shelf price, and we only compare brands with three or more full-price styles. Your wholesale price here is ${money(pricing.wholesale)}, a placeholder until you confirm the real one.</p>
        </section>
        <p class="stamp-line small">${shown.summary.join(' ')} Read on ${date(shown.savedOn, true)}. <button type="button" class="plain" data-act="start">Research again</button></p>
      </div>
      <aside class="pick m-surface" aria-labelledby="pick-title">
        <h2 class="m-text-4" id="pick-title">What should the customer email mention?</h2>
        <fieldset><legend class="sr-only">Findings to mention</legend>${findings.map((f) => html`
          <label class="finding ${f.available ? '' : 'is-off'}"><input type="checkbox" value="${f.key}" ${ticks.has(f.key) ? new Html('checked') : ''} ${f.available ? '' : new Html('disabled')}>
            <span><strong>${FINDINGS[f.key]}</strong><small>${f.text ?? f.reason}</small></span></label>`)}</fieldset>
        ${button('write', versions.length ? 'Write three new emails' : 'Write three emails', { icon: 'pen', disabled: ticks.size === 0 })}
        <p class="small" id="pick-hint">${usable.length === 0 ? 'There isn’t enough here to write from. Try researching again.' : ticks.size ? 'They start from your outreach message. Nothing is sent.' : 'Tick at least one finding.'}</p>
        ${versions.length ? html`<a class="m-link" href="#${path(store.id, '/drafts')}">See the current emails</a>` : html`<a class="m-link" href="#/message">Change the message or voice</a>`}
      </aside>
    </div>`;

  const write = main.querySelector('[data-act="write"]');
  main.querySelector('fieldset').addEventListener('change', (event) => {
    if (event.target.checked) ticks.add(event.target.value); else ticks.delete(event.target.value);
    kept.ticks.set(store.id, [...ticks]);
    write.disabled = ticks.size === 0;
    document.getElementById('pick-hint').textContent = ticks.size ? 'They start from your outreach message. Nothing is sent.' : 'Tick at least one finding.';
  });
  actions({
    ...common,
    more: (target) => { for (const row of main.querySelectorAll('.brand[hidden]')) row.hidden = false; target.remove(); },
    write: async () => {
      await api('POST', path(store.id, '/drafts'), { selectedFindings: [...ticks] });
      kept.edits.delete(store.id);
      location.hash = path(store.id, '/drafts');
    }
  });
}

function brandRow(brand, hidden) {
  const them = brand.storeMargin, you = brand.ericLineMargin;
  const price = brand.lowestPrice == null ? 'No US price shown' : range(brand.lowestPrice, brand.highestPrice);
  const proof = brand.evidenceUrls.slice(0, 3);
  return html`<li class="brand" ${hidden ? new Html('hidden') : ''}>
    <div class="brand-name"><strong>${brand.brand.replace('\'t', '’t')}</strong><small>${plural(brand.stylesSeen, 'style')} · ${price}</small>
      <small class="proof">Seen on ${proof.map((url, i) => html`${i ? ', ' : ''}<a href="${safeLink(url)}" target="_blank" rel="noopener noreferrer">page ${i + 1}</a>`)}</small></div>
    ${them && you ? html`<div class="bars" role="img" aria-label="At ${money(brand.typicalPrice)}, they keep about ${range(...them.dollarsPerPair)} a pair. With your line, about ${money(you.dollarsPerPair[0])}.">
      <p class="bars-at">At ${money(brand.typicalPrice)} a pair</p>
      <div class="bar bar-them" style="--a:${them.percent[0]}%;--b:${them.percent[1]}%"><i></i><b>${range(...them.dollarsPerPair)}</b></div>
      <div class="bar bar-you" style="--a:${you.percent[0]}%"><i></i><b>${money(you.dollarsPerPair[0])}</b></div></div>`
    : html`<p class="no-margin">${brand.marginNote === 'Brand couldn\'t be determined' ? 'The site doesn’t name the brand, so there’s no comparison.'
      : brand.marginNote?.startsWith('Not enough') ? 'Too few full-price styles to compare.' : 'Their shelf price is below your wholesale price.'}</p>`}
  </li>`;
}

/* ---------- emails ---------- */

const EMAILS = [['first', 'First email'], ['followUp1', 'Follow-up 1'], ['followUp2', 'Follow-up 2']];

async function draftsView(id, live, openId) {
  const [store, { versions }, research] = await Promise.all([api('GET', path(id)), api('GET', path(id, '/drafts')), api('GET', path(id, '/research'))]);
  if (!live()) return;
  const head = storeHead(store, 'drafts', versions.length);
  if (!versions.length) {
    main.innerHTML = html`${head}<section class="blank m-surface"><h2 class="m-text-4">No emails yet</h2>
      <p>${research.shown ? 'Pick what to mention on the Research tab, and we’ll write a first email and two follow-ups.' : 'Research the store first. The emails are built from what it finds.'}</p>
      <div class="row"><a class="m-btn" href="#${path(id)}">${inside(research.shown ? 'Pick findings' : 'Go to research', 'arrow')}</a></div></section>`;
    main.onclick = null;
    return;
  }
  const latest = versions[0];
  const edit = kept.edits.get(id);
  const version = versions.find((v) => v.id === (edit?.baseVersionId ?? openId)) ?? latest;
  const old = version !== latest;
  const emails = edit?.emails ?? version.emails;
  const again = () => route({ keepFocus: true });

  const status = { draft: 'Waiting for your decision', approved: `Approved ${version.approvedAt ? date(version.approvedAt, true) : ''}`, rejected: 'Rejected, needs a rewrite' }[version.status];
  const bar = edit ? html`<p><strong>Editing</strong><small>Saving makes a new version. It will need approving again.</small></p>
      <div class="row">${button('save', 'Save changes', { icon: 'tick' })}<button type="button" class="plain" data-act="cancel">Discard changes</button></div>`
    : old ? html`<p><strong>You’re reading an older version</strong><small>Only the newest version can be approved.</small></p>
      <div class="row">${button('newest', 'Open the newest')}<button type="button" class="plain" data-act="edit">Edit from this one</button></div>`
    : html`<p><strong>${status}</strong><small>${version.status === 'approved' ? 'Nothing was sent. Copy them into your own email when you’re ready.' : 'Your decision covers all three emails.'}</small></p>
      <div class="row">${version.status === 'draft' ? html`${button('approve', 'Approve all three', { icon: 'tick' })}<button type="button" class="plain" data-act="reject">Reject</button>`
        : html`${version.status === 'rejected' ? button('rewrite', 'Write them again', { icon: 'pen' }) : ''}<button type="button" class="plain" data-act="undo">Undo</button>`}
        <button type="button" class="plain" data-act="edit">Edit</button></div>`;

  main.innerHTML = html`${head}
    <div class="version">
      <label>Version <select id="version" ${edit ? new Html('disabled') : ''}>${versions.map((v) => html`<option value="${v.id}" ${v === version ? new Html('selected') : ''}>${v.versionNumber}, ${v.origin === 'edited' ? 'edited' : 'written'} ${date(v.createdAt, true)}</option>`)}</select></label>
      <p class="small">To ${store.name}’s buyer or owner. From Eric at Park Showroom. Mentions ${version.selectedFindings.map((key) => FINDINGS[key].toLowerCase()).join(', ')}. ${VOICES[version.toneStyle][0]} variation of the saved Srivant writing style.</p>
      ${edit || old ? '' : html`<button type="button" class="plain" data-act="rewrite">Write again</button>`}
    </div>
    <form class="letters" id="letters" data-status="${edit ? 'editing' : version.status}" novalidate>${EMAILS.map(([key, label]) => html`
      <article class="letter m-surface" aria-label="${label}">
        <header><h2>${label}</h2><p class="m-note">${emails[key].timingLabel ?? 'Suggested: send this one first'}</p></header>
        ${edit ? html`<label for="${key}-s">Subject</label><input class="m-field" id="${key}-s" data-email="${key}" data-part="subject" maxlength="200" value="${emails[key].subject}">
          <label for="${key}-b">Email</label><textarea class="m-field" id="${key}-b" data-email="${key}" data-part="body" maxlength="6000">${emails[key].body}</textarea>`
        : html`<p class="subject">${emails[key].subject}</p><div class="body">${emails[key].body}</div>
          <button type="button" class="plain" data-act="copy" data-email="${key}">Copy</button>`}
      </article>`)}
      ${!edit && version.status !== 'draft' ? html`<p class="stamp" data-status="${version.status}" aria-hidden="true">${version.status}${version.status === 'approved' ? html`<small>not sent</small>` : ''}</p>` : ''}
    </form>
    <div class="decide m-surface">${bar}</div>`;

  const form = document.getElementById('letters');
  form.addEventListener('submit', (event) => event.preventDefault());
  const grow = (area) => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; };
  form.querySelectorAll('textarea').forEach(grow);
  form.addEventListener('input', (event) => {
    const { email, part } = event.target.dataset;
    edit.emails[email] = { ...edit.emails[email], [part]: event.target.value };
    if (part === 'body') grow(event.target);
  });
  const open = (which) => { if (live()) return draftsView(id, live, which); };
  document.getElementById('version').addEventListener('change', (event) => { open(event.target.value).catch((error) => toast(explain(error))); });

  const post = async (rest, done) => { await api('POST', path(id, `/drafts${rest}`)); await again(); if (done) toast(done); };
  actions({
    newest: () => open(latest.id),
    edit: async () => {
      kept.edits.set(id, { baseVersionId: version.id, emails: structuredClone(version.emails) });
      await again();
      main.querySelector('#first-s')?.focus();
    },
    cancel: async () => { kept.edits.delete(id); await again(); },
    save: async () => {
      await api('POST', path(id, '/drafts/versions'), edit);
      kept.edits.delete(id);
      await again();
      toast('Saved as a new version.');
    },
    approve: async () => {
      try { await post(`/versions/${version.id}/approve`, 'Approved. Nothing was sent.'); } catch (error) {
        if (error.code === 'NEWER_VERSION_EXISTS') await again();
        throw error;
      }
    },
    reject: () => post('/reject', 'Rejected. You can undo this or write them again.'),
    undo: () => post('/undo', 'Undone. They’re waiting for your decision again.'),
    rewrite: async () => {
      const usable = new Set(research.findings.filter((f) => f.available).map((f) => f.key));
      const selectedFindings = version.selectedFindings.filter((key) => usable.has(key));
      if (!selectedFindings.length) { location.hash = path(id); return; }
      await api('POST', path(id, '/drafts'), { selectedFindings });
      await again();
      toast('Three new emails. The old ones are in the version list.');
    },
    copy: async (target) => {
      const email = version.emails[target.dataset.email];
      try { await navigator.clipboard.writeText(`Subject: ${email.subject}\n\n${email.body}`); toast('Copied.'); } catch { toast('Your browser blocked copying. Select the text instead.'); }
    }
  });
}

/* ---------- outreach message and voice ---------- */

async function messageView(live) {
  const [saved, voice, { stores }, capabilities] = await Promise.all([api('GET', '/outreach-message'), api('GET', '/voice'), api('GET', '/stores'), api('GET', '/capabilities')]);
  if (!live()) return;
  let current = saved;
  const text = kept.message ?? saved.text;

  main.innerHTML = html`
    <header class="head"><div><h1 class="title">Your message</h1><p class="lead">Every first email starts with this. Changes apply to the next emails you write, not ones already written.</p></div></header>
    <div class="compose">
      <section class="m-surface sheet" aria-labelledby="msg-title">
        <div class="sheet-head"><h2 class="m-text-4" id="msg-title">How you introduce yourself</h2><button type="button" class="plain" data-act="insert">Add store name</button></div>
        <label class="sr-only" for="msg">Outreach message</label>
        <textarea class="m-field" id="msg" rows="9" aria-describedby="msg-help msg-count">${text}</textarea>
        <p class="small msg-foot"><span id="msg-help">${PLACEHOLDER} becomes each store’s name. The findings, the question and your sign-off are added for you.</span><span id="msg-count"></span></p>
        <div class="warn" id="msg-warn" role="alert" hidden></div>
        <div class="row">${button('save', 'Save message', { icon: 'tick' })}<span class="small" id="msg-state"></span></div>
      </section>
      <section class="m-surface sheet preview" aria-labelledby="pre-title">
        <div class="sheet-head"><h2 class="m-text-4" id="pre-title">How it opens</h2>
          <label><span class="sr-only">Preview for</span><select id="pre-store">${stores.map((s) => html`<option>${s.name}</option>`)}</select></label></div>
        <div class="body" id="pre"></div>
      </section>
    </div>
    <section class="voices" aria-labelledby="voice-title">
      <h2 class="m-text-4" id="voice-title">Voice</h2>
      <p class="lead">Written for Eric to send to each store’s buyer or owner, using the saved Srivant communication style.</p>
      <fieldset class="voice-grid"><legend class="sr-only">Choose a voice</legend>${Object.entries(VOICES).map(([key, [name, about, sample]]) => html`
        <label class="voice m-surface"><input type="radio" name="voice" value="${key}" ${voice.style === key ? new Html('checked') : ''} ${capabilities.teamActions ? '' : new Html('disabled')}><strong>${name}</strong><span>${about}</span><q>${sample}</q></label>`)}</fieldset>
      <details class="rules"><summary>The rules every email follows</summary><ul>${voice.rules.map((rule) => html`<li>${rule}</li>`)}</ul></details>
    </section>`;

  const area = document.getElementById('msg'), warn = document.getElementById('msg-warn'), state = document.getElementById('msg-state');
  const count = document.getElementById('msg-count'), pre = document.getElementById('pre'), pick = document.getElementById('pre-store');
  const save = main.querySelector('[data-act="save"]');
  const paint = () => {
    const value = area.value, changed = value.trim() !== current.text;
    kept.message = changed ? value : null;
    count.textContent = `${value.length.toLocaleString('en-US')} of ${MAX_MESSAGE.toLocaleString('en-US')}`;
    count.classList.toggle('is-over', value.length > MAX_MESSAGE);
    save.disabled = !changed || !value.trim() || value.length > MAX_MESSAGE;
    state.textContent = changed ? 'Not saved yet' : current.isSample ? 'This is our sample. Put it in your own words.' : `Saved ${date(current.updatedAt, true)}`;
    pre.textContent = value.trim() ? value.replaceAll(PLACEHOLDER, pick.value) : 'Your message will show here.';
  };
  area.addEventListener('input', () => { warn.hidden = true; paint(); });
  pick.addEventListener('change', paint);
  paint();

  const store = async (allowMissingName) => {
    try {
      current = await api('PUT', '/outreach-message', { text: area.value, allowMissingName });
      warn.hidden = true;
      toast('Message saved. The next emails will use it.');
    } catch (error) {
      if (error.code !== 'STORE_NAME_MISSING') throw error;
      warn.hidden = false;
      warn.innerHTML = html`<p>There’s no ${PLACEHOLDER} in this, so every store gets the same opening.</p><button type="button" class="plain" data-act="anyway">Save anyway</button>`;
    }
  };
  // `actions` re-enables its button when it finishes, so the screen is repainted just after.
  const thenPaint = (fn) => async () => { try { await fn(); } finally { setTimeout(() => live() && paint()); } };
  actions({
    save: thenPaint(() => store(false)),
    anyway: thenPaint(() => store(true)),
    insert: () => { area.focus(); area.setRangeText(PLACEHOLDER, area.selectionStart, area.selectionEnd, 'end'); warn.hidden = true; paint(); }
  });
  let chosen = voice.style;
  main.querySelector('.voice-grid').addEventListener('change', async (event) => {
    try {
      chosen = (await api('PUT', '/voice', { style: event.target.value })).style;
      toast(`${VOICES[chosen][0]} voice saved. The next emails will use it.`);
    } catch (error) {
      main.querySelector(`.voice-grid [value="${chosen}"]`).checked = true;
      toast(explain(error));
    }
  });
}

/* ---------- replies ---------- */

const CATEGORIES = {
  pricing: 'Wants prices', terms: 'Minimums and samples', margin_objection: 'Doubts the margin', other_brands: 'Has other brands', unclear: 'Not clear',
  out_of_office: 'Out of office', unsubscribe: 'Asked to stop', not_now: 'Not now', bounce: 'Didn’t arrive', wrong_contact: 'Wrong person'
};

async function repliesView(live, sorted) {
  const [replyData, capabilities] = await Promise.all([sorted ?? api('GET', '/replies'), api('GET', '/capabilities')]);
  const { replies } = replyData;
  if (!live()) return;
  const group = (title, about, items) => html`<section class="tray" aria-label="${title}"><header><h2 class="m-text-4">${title} <span>${items.length}</span></h2><p class="small">${about}</p></header>
    ${items.map((reply) => html`<article class="reply m-surface">
      <header><strong>${reply.from}</strong><span class="tag">${CATEGORIES[reply.category]}</span></header>
      <blockquote>${reply.body}</blockquote>
      <p class="small">${reply.reason}${reply.followUpsStopped ? html` <b>Follow-ups stopped.</b>` : ''}</p></article>`)}</section>`;
  main.innerHTML = html`
    <header class="head"><div><h1 class="title">Replies</h1><p class="lead">How answers would be sorted once you’re emailing stores.</p></div>${capabilities.teamActions ? button('sort', 'Sort again', { second: true }) : ''}</header>
    <p class="saved">These ten replies are samples we wrote. No store sent them, and no inbox is connected.</p>
    <div class="trays">${group('Needs Eric', 'A person should answer these.', replies.filter((r) => r.needsEric))}${group('Handled', 'Nothing for you to do here.', replies.filter((r) => !r.needsEric))}</div>`;
  actions({
    sort: async () => {
      const next = await api('POST', '/replies/sort');
      if (!live()) return;
      await repliesView(live, next);
      toast(`Sorted ${next.replies.length} replies again.`);
    }
  });
}

/* ---------- start ---------- */

addEventListener('hashchange', () => route());
addEventListener('beforeunload', (event) => { if (kept.message != null || kept.edits.size) event.preventDefault(); });
document.getElementById('sign-out').addEventListener('click', () => { try { sessionStorage.removeItem('park-demo'); } catch { /* nothing to clear */ } });
document.querySelector('.skip').addEventListener('click', (event) => { event.preventDefault(); main.focus(); });
route();
