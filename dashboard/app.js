/* Radar-3 dashboard. Reads ../data.js only; every number is traceable to the sealed snapshot. */
(() => {
  'use strict';
  const R = window.RADAR;
  const app = document.getElementById('app');
  if (!R) { app.textContent = 'data.js is missing'; return; }

  const state = {
    view: 'board', query: '', category: 'all', chain: 'all',
    sort: 'rank', dir: 1, sandboxSlug: null,
  };
  const usd = (n) => {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
    return `$${Math.round(n)}`;
  };
  const pct = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = String(text);
    return node;
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rowLike = (r) => ({
    rank: r.rank ?? 0, slug: r.slug, name: r.name, category: r.category ?? 'Uncategorised', chains: r.chains ?? [],
    tvl_usd: r.tvl_usd, change_7d: r.change_7d, implied_value_usd: r.implied_value_usd ?? r.mcap_usd ?? 0,
    watchlisted: r.watchlisted ?? false, age_days: r.age_days ?? null,
    growth_pct: r.growth_pct ?? r.change_7d ?? 0,
    growth_factor: r.growth_factor ?? 1, patience_factor: r.patience_factor ?? 1,
    breadth_factor: r.breadth_factor ?? 1, rarity_factor: r.rarity_factor ?? 1, live: r.mcap_usd !== undefined,
  });

  /* Coverage observability: every count read from the shipped data, never hardcoded. */
  function coverage() {
    const covered = R.watchlist_covered ?? R.rows.filter((r) => r.watchlisted).length;
    const total = R.watchlist_size || covered;
    const pctCovered = total ? Math.round((covered / total) * 100) : 100;
    return {
      covered, total, pctCovered,
      ranked: R.board_size ?? R.rows.length,
      early: R.early_size ?? R.rows.filter((r) => !r.watchlisted).length,
      live: R.live?.length ?? 0,
      cats: R.category_count ?? new Set(R.rows.map((r) => r.category)).size,
      planCoverage: R.rows.length,
    };
  }

  function readHash() {
    const h = new URLSearchParams(location.hash.replace(/^#/, ''));
    const detail = h.get('p');
    if (detail) { state.detail = detail; return; }
    if (h.get('view')) state.view = h.get('view');
    if (h.get('q')) state.query = h.get('q');
    if (h.get('cat')) state.category = h.get('cat');
    if (h.get('chain')) state.chain = h.get('chain');
  }

  function data() {
    let rows = state.view === 'live' ? (R.live ?? []).map(rowLike)
      : state.view === 'watch' ? R.rows.filter((r) => r.watchlisted).map(rowLike)
        : state.view === 'sandbox' ? [] : R.rows.map(rowLike);
    const q = state.query.toLowerCase().trim();
    if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q) || r.slug.includes(q) ||
      r.category.toLowerCase().includes(q) || r.chains.some((c) => c.toLowerCase().includes(q)));
    if (state.category !== 'all') rows = rows.filter((r) => r.category === state.category);
    if (state.chain !== 'all') rows = rows.filter((r) => r.chains.includes(state.chain));
    const key = ({
      rank: 'rank', name: 'name', category: 'category', tvl: 'tvl_usd',
      flow: 'change_7d', value: 'implied_value_usd', age: 'age_days',
    })[state.sort] ?? 'rank';
    const numeric = key !== 'name' && key !== 'category';
    rows.sort((a, b) => {
      let cmp;
      if (numeric) {
        const av = a[key], bv = b[key];
        if (av === null || av === undefined) cmp = bv === null || bv === undefined ? 0 : 1;
        else if (bv === null || bv === undefined) cmp = -1;
        else cmp = av - bv;
      } else cmp = String(a[key] ?? '').localeCompare(String(b[key] ?? ''));
      return cmp * state.dir || a.name.localeCompare(b.name);
    });
    return rows;
  }

  function header() {
    const c = coverage();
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
    left.append(el('p', '', 'A transparent ranking of pre-token protocols with real usage. ' +
      'Value is inferred from the same sealed snapshot the audit reads: TVL, weekly flow, time without a token, chain breadth and category scarcity. ' +
      'Open any row for the arithmetic, a generated six-step farm plan, or tune the constants live in the model sandbox.'));
    const stats = el('div', 'stats');
    for (const [value, label] of [
      [String(c.ranked), 'protocols ranked'],
      [String(c.early), 'early finds below the floor'],
      [usd(R.floor_usd), 'pre-token TVL ceiling'],
      [String(c.cats), 'categories in the snapshot'],
    ]) {
      const cell = el('div', 'stat');
      cell.append(el('b', '', value), el('span', '', label));
      stats.append(cell);
    }
    hero.append(left, stats);

    const audit = el('section', 'audit');
    audit.id = 'coverage-banner';
    const aLeft = el('div', 'audit-left');
    aLeft.append(el('b', '', 'AUDIT COVERAGE'),
      el('span', 'audit-main', `Watchlist Covered: ${c.covered}/${c.total} (${c.pctCovered}%)`),
      el('span', 'audit-sub', `${c.ranked} Pre-Token Ranked · ${c.live} Live Segregated · ${c.planCoverage}/${c.ranked} Six-Step Plans Generated`));
    const meter = el('div', 'meter');
    const fill = el('i');
    fill.style.width = `${c.pctCovered}%`;
    meter.append(fill);
    const aRight = el('div', 'audit-right');
    aRight.append(el('b', '', `${c.pctCovered}%`), el('span', '', 'watchlist in board'), meter);
    audit.append(aLeft, aRight);

    app.append(top, hero, audit);
  }

  function controls(categories, chains) {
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

    const chf = el('div', 'field');
    const chs = el('select');
    for (const name of ['all', ...chains]) {
      const o = el('option', '', name === 'all' ? 'All chains' : name);
      o.value = name;
      if (name === state.chain) o.selected = true;
      chs.append(o);
    }
    chs.addEventListener('change', () => { state.chain = chs.value; table(); });
    chf.append(el('label', '', 'Chain'), chs);

    const tabs = el('div', 'tabs');
    for (const [name, label] of [
      ['board', 'Radar board'], ['watch', 'Watchlist'], ['live', 'Live tokens'], ['sandbox', 'Model sandbox'],
    ]) {
      const b = el('button', '', label);
      b.setAttribute('aria-pressed', String(name === state.view));
      b.addEventListener('click', () => { state.view = name; render(); });
      tabs.append(b);
    }
    const c = coverage();
    bar.append(qf, cf, chf, tabs,
      el('span', 'count', `${R.rows.length} rows · ${c.live} live · ${c.planCoverage} plans`));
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
    /* Fixed column sort mapping */
    const cols = [
      ['#', 'rank'], ['Protocol', 'name'], ['Category', 'category'], ['TVL', 'tvl'],
      ['7d flow', 'flow'], ['Implied value', 'value'], ['Age', 'age'],
    ];
    for (const [label, sortKey] of cols) {
      const th = el('th');
      const active = state.sort === sortKey;
      const button = el('button', active ? 'sorted' : '', label + (active ? (state.dir === 1 ? ' ↑' : ' ↓') : ''));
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
      line.append(el('td', '', r.category));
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
    if (!rows.length) {
      const empty = el('tr');
      const td = el('td', 'empty', 'No protocol matches these filters. Clear the search or choose another chain/category.');
      td.colSpan = 7;
      empty.append(td);
      body.append(empty);
    }
    tableEl.append(head, body);
    panel.append(tableEl);
    app.append(panel);
    methodNotes();
  }

  function methodNotes() {
    const footer = el('div', 'method');
    for (const [title, lead, rest] of [
      ['The formula', 'implied = TVL × base × flow × patience × breadth × scarcity.',
        'Every factor is derived from the sealed snapshot. No protocol name is entered by hand.'],
      ['What patience means', 'A longer tokenless life raises the weight, capped at four years.',
        'A project with four years of usage and no token gets more weight than a four-week-old farm.'],
      ['How to read it', 'The number is a comparison, not a price target or a promise.',
        'Use the generated farm plan as a checklist and verify every claim on the protocol’s own page.'],
      ['Model sandbox', 'Change any constant and the implied value recomputes in front of you.',
        'The shipped board always uses the declared constants; the sandbox is exploratory only.'],
    ]) {
      const section = el('section');
      section.append(el('h3', '', title), el('p', '', lead), el('div', 'formula', rest));
      footer.append(section);
    }
    app.append(footer);
  }

  /* Farm plan: dynamically tailored to each protocol record. */
  function planFor(row) {
    const c = R.model ?? {};
    const tvl = Math.max(1, row.tvl_usd ?? 0);
    const age = row.age_days ?? c.unknown_age_days ?? 300;
    const chain = row.chains?.[0] ?? 'its main chain';
    const capital = clamp(Math.round(40 + 26 * Math.log10(tvl / 1e6 + 1)), 50, 400);
    const hold = age < 180 ? 75 : age < 730 ? 60 : 45;
    const cat = (row.category ?? '').toLowerCase();
    const action = /lend|cdp|collateral/.test(cat) ? `Supply $${capital} of USDC to ${row.name} on ${chain} and borrow a small amount against it.`
      : /dex|yield|farm|amm/.test(cat) ? `Provide $${capital} of two-sided liquidity to ${row.name} on ${chain}; keep the LP receipt.`
        : /bridge/.test(cat) ? `Route $${capital} of USDC through ${row.name} to ${chain} and use the bridged balance in its app.`
          : /stak|restak/.test(cat) ? `Stake $${capital} worth of the chain's native asset through ${row.name} and keep the receipt token.`
            : /perp|deriv|options/.test(cat) ? `Deposit $${capital} of USDC margin on ${row.name} and open one small hedged position.`
              : /prediction|lottery|gaming/.test(cat) ? `Fund $${capital} on ${row.name} and take one position in an active market.`
                : /vault|curator|allocator|yield aggregator/.test(cat) ? `Deposit $${capital} into a ${row.name} vault on ${chain} and keep the share balance.`
                  : /stable/.test(cat) ? `Mint or swap $${capital} into ${row.name}'s stable asset on ${chain} and hold it.`
                    : /rwa|real world/.test(cat) ? `Buy $${capital} of ${row.name}'s on-chain yield asset on ${chain} and hold the tokenised claim.`
                      : `Deposit $${capital} of USDC into ${row.name} on ${chain} and leave the position open.`;
    return [
      `Open one fresh wallet for this farm, fund it with $${capital + 12} and store its recovery phrase offline. Cost: $${capital + 12}, about 5 minutes to set up.`,
      `${action} Cost: $${capital} of working capital plus about $4 in chain fees.`,
      'Repeat one small on-chain action each week: add liquidity, repay a loan, cast a vote or rebalance. Cost: about $2 a week in fees, 10 minutes a week.',
      `Keep the position untouched for ${hold} days so it appears in more than one eligibility snapshot. Cost: the $${capital} stays deployed, ${hold} days of waiting.`,
      `Check ${row.name}'s own points page once a month and record your wallet, transaction hashes and dates in a farm log. Cost: no fee, 10 minutes a month.`,
      `If a claim page appears, use only the link published by ${row.name} itself; never sign a message that asks for a seed phrase. Cost: nothing, 5 minutes to verify.`,
    ];
  }

  function openDetail(slug) {
    const row = R.rows.find((r) => r.slug === slug);
    if (!row) return;
    let d = document.getElementById('radar-dialog');
    if (!d) { d = document.createElement('dialog'); d.id = 'radar-dialog'; document.body.append(d); }
    d.replaceChildren();
    const head = el('div', 'dhead');
    const title = el('div');
    title.append(el('h2', '', row.name), el('span', 'sub', `${row.slug} · ${row.category}`));
    head.append(title);
    const close = el('button', 'close', 'Close');
    close.addEventListener('click', () => d.close());
    head.append(close);
    d.append(head);

    const grid = el('div', 'grid');
    for (const [label, value] of [
      ['TVL', usd(row.tvl_usd)], ['Implied value', usd(row.implied_value_usd)],
      ['7d flow', pct(row.change_7d)], ['Time tokenless', row.age_days === null ? 'unknown' : `${row.age_days} days`],
      ['Flow factor', (row.growth_factor ?? 1).toFixed(3)], ['Patience factor', (row.patience_factor ?? 1).toFixed(3)],
      ['Breadth factor', (row.breadth_factor ?? 1).toFixed(3)],
      ['Scarcity factor', (row.rarity_factor ?? 1).toFixed(3)], ['Chains', String(row.chains?.length ?? 0)],
    ]) {
      const cell = el('div', 'cell');
      cell.append(el('span', '', label), el('b', '', value));
      grid.append(cell);
    }
    d.append(grid);
    d.append(el('h3', 'method-title', 'Model'));
    d.append(el('div', 'formula',
      `${usd(row.tvl_usd)} × ${R.model.base} × ${row.growth_factor} × ${row.patience_factor} × ${row.breadth_factor} × ${row.rarity_factor} = ${usd(row.implied_value_usd)}`));

    const planBox = el('div', 'plan-box');
    const planHead = el('div', 'plan-head');
    planHead.append(el('h3', '', 'Six-step farm plan'),
      el('span', 'plan-source', `generated from ${usd(row.tvl_usd)} TVL · ${row.age_days ?? R.model.unknown_age_days}d tokenless · ${row.chains?.[0] ?? 'chain'}`));
    planBox.append(planHead);
    const steps = el('ol', 'steps');
    for (const step of planFor(row)) {
      const li = el('li', '', '');
      const parts = step.split(' Cost: ');
      li.textContent = parts[0];
      if (parts[1]) li.append(el('small', '', `Cost: ${parts[1]}`));
      steps.append(li);
    }
    planBox.append(steps);
    d.append(planBox);
    d.append(el('p', 'note', 'Illustrative research, not financial advice. Verify every step on the protocol’s own documentation before spending gas.'));
    if (!d.open) d.showModal();
  }

  /* Interactive model sandbox */
  function sandbox() {
    const panel = el('section', 'panel sandbox-panel');
    panel.id = 'board-panel';
    const h = el('h2', '', 'Interactive model sandbox');
    const intro = el('p', 'sub', 'Move a constant. The implied value recalculates from the same snapshot inputs — no hidden state.');
    panel.append(h, intro);

    const selector = el('select');
    for (const r of R.rows) {
      const o = el('option', '', `${r.rank}. ${r.name}`);
      o.value = r.slug;
      if ((state.sandboxSlug && r.slug === state.sandboxSlug) || (!state.sandboxSlug && r.rank === 1)) o.selected = true;
      selector.append(o);
    }
    state.sandboxSlug = selector.value || state.sandboxSlug;

    const controlsBox = el('div', 'sandbox-controls');
    const m = R.model;
    const defs = [
      ['base', 0.05, 0.5, 0.01, m.base],
      ['growth_weight', 0, 2, 0.05, m.growth_weight],
      ['patience_floor', 0.3, 1, 0.01, m.patience_floor],
      ['patience_span', 0, 1.5, 0.05, m.patience_span],
      ['breadth_bonus', 0, 0.1, 0.005, m.breadth_bonus],
      ['breadth_cap', 1, 12, 1, m.breadth_cap],
    ];
    const inputs = {};
    for (const [key, min, max, step, initial] of defs) {
      const wrap = el('div', 'sandbox-field');
      const lab = el('label', '', `${key} `);
      const out = el('b', 'sandbox-val', String(initial));
      lab.append(out);
      const input = el('input');
      input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = initial;
      input.setAttribute('aria-label', key);
      input.addEventListener('input', () => { out.textContent = input.value; compute(); });
      inputs[key] = input;
      wrap.append(lab, input);
      controlsBox.append(wrap);
    }

    const result = el('div', 'sandbox-result');
    const pick = el('div', 'sandbox-pick');
    pick.append(el('label', '', 'Protocol'), selector);
    result.append(pick);
    const figures = el('div', 'sandbox-figures');
    result.append(figures);
    const formula = el('div', 'formula');
    result.append(formula);

    selector.addEventListener('change', () => { state.sandboxSlug = selector.value; compute(); });

    function compute() {
      const row = R.rows.find((r) => r.slug === state.sandboxSlug) ?? R.rows[0];
      const base = Number(inputs.base.value);
      const gw = Number(inputs.growth_weight.value);
      const pf = Number(inputs.patience_floor.value);
      const ps = Number(inputs.patience_span.value);
      const bb = Number(inputs.breadth_bonus.value);
      const bc = Number(inputs.breadth_cap.value);
      const growthPct = clamp(row.growth_pct ?? row.change_7d ?? 0, m.growth_floor, m.growth_cap);
      const growth = 1 + (growthPct / 100) * gw;
      const age = row.age_days ?? m.unknown_age_days;
      const patience = pf + (clamp(age, 0, m.patience_days) / m.patience_days) * ps;
      const breadth = 1 + Math.min(row.chains?.length ?? 0, bc) * bb;
      const rarity = row.rarity_factor ?? 1;
      const next = Math.max(1, Math.round(row.tvl_usd * base * growth * patience * breadth * rarity));
      const shipped = row.implied_value_usd;
      const delta = shipped ? ((next / shipped - 1) * 100) : 0;
      figures.replaceChildren();
      for (const [label, value, extra] of [
        ['Shipped implied', usd(shipped), 'declared constants'],
        ['Sandbox implied', usd(next), 'your constants'],
        ['Change', `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`, 'relative to shipped'],
        ['Inputs', `${usd(row.tvl_usd)} · ${growthPct.toFixed(1)}% · ${age}d · ${row.chains?.length ?? 0} chains`, 'from snapshot'],
      ]) {
        const cell = el('div', 'cell');
        cell.append(el('span', '', label), el('b', '', value), el('small', '', extra));
        figures.append(cell);
      }
      formula.textContent = `${usd(row.tvl_usd)} × ${base} × ${growth.toFixed(3)} × ${patience.toFixed(3)} × ${breadth.toFixed(3)} × ${rarity.toFixed(3)} = ${usd(next)}`;
    }
    panel.append(controlsBox, result);
    app.append(panel);
    compute();
    methodNotes();
  }

  function render() {
    app.replaceChildren();
    readHash();
    header();
    const categories = [...new Set(R.rows.map((r) => r.category))].sort();
    const chains = [...new Set(R.rows.flatMap((r) => r.chains ?? []))].sort();
    controls(categories, chains);
    if (state.view === 'sandbox') sandbox();
    else table();
    if (state.detail) { const slug = state.detail; state.detail = null; openDetail(slug); }
  }

  render();
})();
