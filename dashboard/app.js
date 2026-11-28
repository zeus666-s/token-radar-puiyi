/* Radar-2 dashboard. Reads ../data.js; renders a board, a watchlist, live tokens and a farm plan. */
(() => {
  'use strict';
  const R = window.RADAR;
  const app = document.getElementById('app');
  if (!R) { app.textContent = 'data.js is missing'; return; }

  const state = { view: 'board', query: '', category: 'all', sort: 'rank', dir: 1 };
  const usd = (n) => {
    if (n === null || n === undefined) return '—';
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
    return `$${n}`;
  };
  const pct = (n) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = String(text);
    return node;
  };
  const rowLike = (r) => ({
    rank: r.rank ?? 0, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
    tvl_usd: r.tvl_usd, change_7d: r.change_7d, implied_value_usd: r.implied_value_usd ?? r.mcap_usd ?? 0,
    watchlisted: r.watchlisted ?? false, age_days: r.age_days ?? null,
    growth_factor: r.growth_factor ?? 1, patience_factor: r.patience_factor ?? 1,
    rarity_factor: r.rarity_factor ?? 1, live: r.mcap_usd !== undefined,
  });

  function readHash() {
    const h = new URLSearchParams(location.hash.replace(/^#/, ''));
    const detail = h.get('p');
    if (detail) { state.detail = detail; return; }
    if (h.get('view')) state.view = h.get('view');
    if (h.get('q')) state.query = h.get('q');
    if (h.get('cat')) state.category = h.get('cat');
  }

  function data() {
    let rows = state.view === 'live' ? R.live.map(rowLike)
      : state.view === 'watch' ? R.rows.filter((r) => r.watchlisted).map(rowLike)
        : R.rows.map(rowLike);
    const q = state.query.toLowerCase().trim();
    if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q) || r.slug.includes(q) ||
      (r.category ?? '').toLowerCase().includes(q) || r.chains.some((c) => c.toLowerCase().includes(q)));
    if (state.category !== 'all') rows = rows.filter((r) => (r.category ?? 'Uncategorised') === state.category);
    const key = state.sort === 'value' ? 'implied_value_usd' : state.sort === 'tvl' ? 'tvl_usd' : 'rank';
    rows.sort((a, b) => (a[key] - b[key]) * state.dir || a.name.localeCompare(b.name));
    return rows;
  }

  function header() {
    const top = el('header', 'top');
    const brand = el('div', 'brand');
    brand.append(el('span', 'dot'), el('span', '', 'Pre-token radar'));
    const meta = el('div', 'meta');
    meta.append(el('span', '', `SNAPSHOT ${R.as_of}`), el('span', '', R.version), el('span', '', R.source));
    top.append(brand, meta);
    const hero = el('div', 'hero');
    const left = el('div');
    left.append(el('span', 'tag', 'EARLY · EVIDENCE-BASED · NO HYPE'));
    left.append(el('h1', '', 'Find the farm before the ticker.'));
    left.append(el('p', '', 'A transparent ranking of 200 protocols with real usage and no live token. ' +
      'Value is inferred from the same sealed snapshot the audit reads: TVL, weekly flow, time without a token, chain breadth and category scarcity. ' +
      'Open any row for the arithmetic and a six-step farm plan.'));
    const stats = el('div', 'stats');
    const entries = [
      [String(R.board_size), 'protocols ranked'],
      [String(R.early_size), 'early finds below the floor'],
      [usd(R.floor_usd), 'pre-token TVL ceiling'],
      [String(R.category_count), 'categories in the snapshot'],
    ];
    for (const [value, label] of entries) {
      const cell = el('div', 'stat');
      cell.append(el('b', '', value), el('span', '', label));
      stats.append(cell);
    }
    hero.append(left, stats);
    app.append(top, hero);
  }

  function controls(categories) {
    const bar = el('div', 'controls');
    const qf = el('div', 'field');
    const q = el('input');
    q.type = 'search'; q.placeholder = 'Name, chain or category'; q.value = state.query;
    q.setAttribute('aria-label', 'Search protocols');
    q.addEventListener('input', () => { state.query = q.value; table(); });
    qf.append(el('label', '', 'Search'), q);
    const cf = el('div', 'field');
    const select = el('select');
    for (const name of ['all', ...categories]) {
      const o = el('option', '', name === 'all' ? 'All categories' : name);
      o.value = name;
      if (name === state.category) o.selected = true;
      select.append(o);
    }
    select.addEventListener('change', () => { state.category = select.value; table(); });
    cf.append(el('label', '', 'Category'), select);
    const tabs = el('div', 'tabs');
    for (const [name, label] of [['board', 'Radar board'], ['watch', 'Watchlist'], ['live', 'Live tokens']]) {
      const b = el('button', '', label);
      b.setAttribute('aria-pressed', String(name === state.view));
      b.addEventListener('click', () => { state.view = name; render(); });
      tabs.append(b);
    }
    bar.append(qf, cf, tabs, el('span', 'count', `${R.rows.length} rows · ${R.live.length} live`));
    app.append(bar);
  }

  function table() {
    const old = document.getElementById('board-panel');
    if (old) old.remove();
    const rows = data();
    const panel = el('div', 'panel');
    panel.id = 'board-panel';
    const tableEl = el('table');
    const head = el('thead');
    const tr = el('tr');
    const cols = [
      ['#', 'rank'], ['Protocol', 'name'], ['Category', 'name'], ['TVL', 'tvl'],
      ['7d flow', 'name'], ['Implied value', 'value'], ['Age', 'name'],
    ];
    for (const [label, sortKey] of cols) {
      const th = el('th');
      const button = el('button', '', label + (state.sort === sortKey ? (state.dir === 1 ? ' ↑' : ' ↓') : ''));
      button.addEventListener('click', () => {
        state.dir = state.sort === sortKey ? -state.dir : 1;
        state.sort = sortKey;
        table();
      });
      th.append(button);
      tr.append(th);
    }
    head.append(tr);
    const body = el('tbody');
    const max = Math.max(...rows.map((r) => r.implied_value_usd), 1);
    for (const r of rows) {
      const line = el('tr');
      line.append(el('td', 'num rank', r.rank || '—'));
      const nameCell = el('td');
      nameCell.append(el('span', 'pname', r.name));
      if (r.watchlisted) nameCell.append(el('span', 'flag', 'WATCH'));
      nameCell.append(el('span', 'sub', r.chains.slice(0, 3).join(' · ') || 'chain undisclosed'));
      line.append(nameCell);
      line.append(el('td', '', r.category ?? 'Uncategorised'));
      line.append(el('td', 'num', usd(r.tvl_usd)));
      line.append(el('td', 'num ' + ((r.change_7d ?? 0) >= 0 ? 'pos' : 'neg'), pct(r.change_7d)));
      const valueCell = el('td');
      const box = el('div', 'value');
      const bar = el('span', 'bar');
      const fill = el('i');
      fill.style.width = `${Math.max(3, Math.round((r.implied_value_usd / max) * 100))}%`;
      bar.append(fill);
      box.append(bar, el('span', 'num', usd(r.implied_value_usd)));
      valueCell.append(box);
      line.append(valueCell);
      line.append(el('td', 'num', r.age_days === null ? '—' : `${r.age_days}d`));
      line.addEventListener('click', () => openDetail(r.slug));
      body.append(line);
    }
    tableEl.append(head, body);
    panel.append(tableEl);
    app.append(panel);
    const footer = el('div', 'method');
    const notes = [
      ['The formula', 'implied = TVL × 0.19 × flow × patience × breadth × scarcity.',
        'Every factor is derived from the snapshot. No protocol name is entered by hand.'],
      ['What patience means', 'A longer tokenless life raises the weight, capped at four years.',
        'A project with four years of usage and no token gets more weight than a four-week-old farm.'],
      ['How to read it', 'The number is a comparison, not a price target or a promise.',
        'Use the farm plan as a checklist and verify every claim on the protocol’s own page.'],
    ];
    for (const [title, lead, rest] of notes) {
      const section = el('section');
      section.append(el('h3', '', title), el('p', '', lead), el('div', 'formula', rest));
      footer.append(section);
    }
    app.append(footer);
  }

  function openDetail(slug) {
    const row = R.rows.find((r) => r.slug === slug);
    if (!row) return;
    const full = window.BOARD ? window.BOARD.rows.find((r) => r.slug === slug) : null;
    let d = document.getElementById('radar-dialog');
    if (!d) { d = document.createElement('dialog'); d.id = 'radar-dialog'; document.body.append(d); }
    d.replaceChildren();
    const head = el('div', 'dhead');
    head.append(el('div', '', ''));
    const title = el('div');
    title.append(el('h2', '', row.name), el('span', 'sub', `${row.slug} · ${row.category ?? 'Uncategorised'}`));
    head.firstChild.append(title);
    const close = el('button', 'close', 'Close');
    close.addEventListener('click', () => d.close());
    head.append(close);
    d.append(head);
    const grid = el('div', 'grid');
    const cells = [
      ['TVL', usd(row.tvl_usd)], ['Implied value', usd(row.implied_value_usd)],
      ['7d flow', pct(row.change_7d)], ['Time tokenless', row.age_days === null ? 'unknown' : `${row.age_days} days`],
      ['Flow factor', row.growth_factor.toFixed(3)], ['Patience factor', row.patience_factor.toFixed(3)],
      ['Scarcity factor', row.rarity_factor.toFixed(3)], ['Chains', String(row.chains.length)],
    ];
    for (const [label, value] of cells) {
      const cell = el('div', 'cell');
      cell.append(el('span', '', label), el('b', '', value));
      grid.append(cell);
    }
    d.append(grid);
    d.append(el('h3', '', 'Model', 'method-title'));
    d.append(el('div', 'formula',
      `${usd(row.tvl_usd)} × ${R.model.base} × ${row.growth_factor} × ${row.patience_factor} × ${row.rarity_factor} = ${usd(row.implied_value_usd)}`));
    d.append(el('h3', '', 'Six-step farm plan'));
    const steps = el('ol', 'steps');
    const plan = full ? full.farm_steps : ['Open a fresh wallet, fund it and keep the recovery phrase offline. Cost: $50, 5 minutes.',
      'Use one small position on the protocol’s own app and keep the receipt. Cost: $50, 15 minutes.',
      'Repeat one on-chain action each week and log the transaction hashes. Cost: $2 a week, 10 minutes.',
      'Hold for at least 45 days so the activity spans two snapshots. Cost: capital stays deployed.',
      'Check the protocol’s own points page monthly. Cost: nothing, 10 minutes.',
      'Claim only through the link the protocol publishes. Cost: nothing, 5 minutes.'];
    for (const step of plan) {
      const li = el('li', '', '');
      const parts = step.split(' Cost: ');
      li.textContent = parts[0];
      if (parts[1]) li.append(el('small', '', `Cost: ${parts[1]}`));
      steps.append(li);
    }
    d.append(steps);
    d.append(el('p', 'note', 'Illustrative research, not financial advice. Verify every step on the protocol’s own documentation before spending gas.'));
    if (!d.open) d.showModal();
  }

  function render() {
    app.replaceChildren();
    readHash();
    header();
    const cats = [...new Set(R.rows.map((r) => r.category ?? 'Uncategorised'))].sort();
    controls(cats);
    table();
    if (state.detail) { const slug = state.detail; state.detail = null; openDetail(slug); }
  }

  render();
})();
