// Token Launch Radar — dashboard logic. Renders window.RADAR (data.js),
// which main.ts writes beside this page from the sealed snapshot.
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) return;

  // Rows arrive as compact arrays in rank order; decode them once.
  R.rows = R.rows.map(function (a, i) {
    return {
      slug: a[0], name: a[1], cat: a[2],
      chains: a[3] ? a[3].split(', ') : [], nChains: a[4],
      rank: i + 1, tvl: a[5], chg: a[6], age: a[7],
      mult: a[8], src: a[9], n: a[10], growth: a[11], mat: a[12],
      odds: a[13], implied: a[14], wallets: a[15], ev: a[16],
      cap: a[17], netH: a[18], verdict: a[19], band: a[20],
      confidence: a[21], watchlist: a[22] === 1, signal: a[23],
      breakEven: a[24], farmAt: a[25], maxGas: a[26],
    };
  });

  function money(x) {
    var a = Math.abs(x);
    if (a >= 1e9) return '$' + (x / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (x / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (x / 1e3).toFixed(1) + 'k';
    return '$' + Math.round(x);
  }
  function signedMoney(x) {
    return (x < 0 ? '-$' : '$') + Math.abs(Math.round(x));
  }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // --- masthead -------------------------------------------------------------
  document.getElementById('snapshot-line').textContent =
    'Snapshot of ' + R.asOf + ' · model radar-4 · ' + R.counts.protocols +
    ' protocols read from DefiLlama, ranked with no network and no hand-kept list';

  var stats = [
    ['Protocols scanned', R.counts.protocols],
    ['On the watchlist', R.counts.watchlist],
    ['Ranked pre-token', R.counts.ranked],
    ['Early, below the floor', R.counts.belowFloor],
    ['Total implied value', money(R.totalImpliedUsd)],
    ['Global mcap / TVL', R.globalGeoMeanMultiple.toFixed(2) + 'x'],
  ];
  document.getElementById('stats').innerHTML = stats.map(function (s) {
    return '<div><dt>' + esc(s[0]) + '</dt><dd>' + esc(s[1]) + '</dd></div>';
  }).join('');

  // --- held-out strip ---------------------------------------------------------
  document.getElementById('heldout-live').textContent = R.heldOut.live;

  function heldRow(label, s, shipped) {
    return '<tr' + (shipped ? ' class="shipped"' : '') + '><td>' + esc(label) + '</td><td>' +
      s.ratio.toFixed(2) + '</td><td>' + s.logErr.toFixed(2) + '</td><td>' + pct(s.within2x) + '</td></tr>';
  }
  document.querySelector('#heldout-table tbody').innerHTML =
    heldRow('This board (shrunk)', R.heldOut.shrunk, true) +
    heldRow('Previous rule (flat global fallback)', R.heldOut.previous, false);

  document.querySelector('#odds-table tbody').innerHTML = R.oddsBuckets.map(function (b) {
    return '<tr><td>' + esc(b.bucket) + '</td><td>' + b.total + '</td><td>' + b.issued +
      '</td><td>' + pct(b.odds) + '</td></tr>';
  }).join('');

  document.querySelector('#category-table tbody').innerHTML = R.categoryTable.map(function (c) {
    return '<tr><td>' + esc(c[0]) + '</td><td>' + c[1] + '</td><td>' + c[2].toFixed(2) +
      'x</td><td>' + c[3] + '</td></tr>';
  }).join('');

  document.getElementById('accounting-line').textContent =
    'All ' + R.counts.protocols + ' protocols are accounted for: ' + R.counts.ranked +
    ' ranked pre-token on this board, ' + R.counts.live + ' already record a token, and ' +
    R.counts.setAside + ' set aside (wrapped, staked or bridged products of live tokens, ' +
    'versioned siblings, and above-floor names the house watchlist left out). ' +
    'Verdicts on the board: ' + R.verdictCounts.farm + ' farm, ' + R.verdictCounts.thin +
    ' thin, ' + R.verdictCounts.skip + ' skip.';

  // --- board ------------------------------------------------------------------
  var state = { lane: '', category: '', verdict: '', search: '', sortKey: 'rank', sortDir: 1 };

  var catSelect = document.getElementById('filter-category');
  var categories = [];
  R.rows.forEach(function (r) {
    var c = r.cat || '(none)';
    if (categories.indexOf(c) === -1) categories.push(c);
  });
  categories.sort();
  catSelect.innerHTML = '<option value="">All categories</option>' + categories.map(function (c) {
    return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
  }).join('');

  function verdictPill(r) {
    return '<span class="pill ' + r.verdict + '">' + r.verdict + ' ' + signedMoney(r.netH) + '/h</span>';
  }

  function visibleRows() {
    var rows = R.rows.filter(function (r) {
      if (state.lane === 'watchlist' && !r.watchlist) return false;
      if (state.lane === 'below' && r.tvl >= R.floorUsd) return false;
      if (state.lane === 'farm' && r.verdict !== 'farm') return false;
      if (state.category && (r.cat || '(none)') !== state.category) return false;
      if (state.verdict && r.verdict !== state.verdict) return false;
      if (state.search) {
        var q = state.search.toLowerCase();
        if (r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      }
      return true;
    });
    var key = state.sortKey;
    rows.sort(function (a, b) {
      var va = a[key], vb = b[key];
      if (typeof va === 'string') return state.sortDir * va.localeCompare(vb);
      return state.sortDir * ((va || 0) - (vb || 0));
    });
    return rows;
  }

  function renderBoard() {
    var rows = visibleRows();
    document.getElementById('showing-line').textContent =
      'showing ' + rows.length + ' of ' + R.rows.length + ' ranked';
    document.getElementById('board-body').innerHTML = rows.map(function (r) {
      var sub = (r.cat || 'Uncategorised') + ' · ' + (r.chains[0] || '');
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td><span class="proto-name">' + esc(r.name) + '</span>' +
        (r.watchlist ? '<span class="watchlist-tag">WATCHLIST</span>' : '') +
        '<span class="proto-sub">' + esc(sub) + '</span></td>' +
        '<td class="num"><span class="signal"><span style="width:' + r.signal + '%"></span></span>' + r.signal + '</td>' +
        '<td class="num">' + money(r.tvl) + '</td>' +
        '<td class="num">' + r.mult.toFixed(2) + 'x</td>' +
        '<td class="num">' + pct(r.odds) + '</td>' +
        '<td class="num">' + money(r.implied) +
        '<span class="proto-sub">' + money(r.implied / r.band) + ' – ' + money(r.implied * r.band) + '</span></td>' +
        '<td class="num">' + verdictPill(r) + '</td></tr>';
    }).join('');
  }

  document.getElementById('filter-lane').addEventListener('change', function (e) {
    state.lane = e.target.value;
    renderBoard();
  });
  catSelect.addEventListener('change', function () {
    state.category = catSelect.value;
    renderBoard();
  });
  document.getElementById('filter-verdict').addEventListener('change', function (e) {
    state.verdict = e.target.value;
    renderBoard();
  });
  document.getElementById('filter-search').addEventListener('input', function (e) {
    state.search = e.target.value;
    renderBoard();
  });
  document.querySelectorAll('#board th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-sort');
      if (state.sortKey === key) state.sortDir *= -1;
      else { state.sortKey = key; state.sortDir = key === 'name' ? 1 : -1; }
      renderBoard();
    });
  });

  // --- detail drawer ------------------------------------------------------------
  var drawer = document.getElementById('drawer');

  function planSteps(r) {
    var firstChain = r.chains[0] || 'its main chain';
    var chainList = r.chains.slice(0, 4).join(', ');
    var opp = r.cap * 0.05 * (14 / 365);
    var steps = [
      'Create a fresh wallet and fund it on ' + firstChain + '; set aside about $19 for gas across the whole ' + r.name + ' plan.',
      'Deposit ' + money(r.cap) + ' into ' + r.name + ' (' + (r.cat || 'uncategorised') + ') and leave it in place for 14 days; at 5% APY the locked capital costs about ' + money(opp) + '.',
      'Use ' + r.name + ' like a real user for those two weeks: a transaction every few days, not one deposit and silence.',
    ];
    if (r.nChains > 1) {
      steps.push(r.name + ' runs on ' + r.nChains + ' chains (' + chainList +
        (r.nChains > 4 ? ', and more' : '') + '); bridge once and repeat the deposit on a second chain to widen the activity footprint.');
    }
    steps.push('Keep the same wallet through any points, season or snapshot announcement; check eligibility with it before moving funds.');
    steps.push('The maths at this size: if 5% of the implied value is shared across roughly ' +
      Math.round(r.wallets).toLocaleString('en-US') + ' farming wallets, one wallet expects about ' +
      money(r.ev) + '; net of gas and capital cost that is ' + signedMoney(r.netH) +
      '/hour over ~1.7 active hours, a ' + r.verdict + ' verdict.');
    steps.push('Break-even check before spending: this plan needs an implied value of at least ' +
      money(r.breakEven) + ' to cover its costs and ' + money(r.farmAt) +
      ' to clear $10/hour; it can spend at most ' + money(Math.max(0, r.maxGas)) +
      ' on gas before the expected share is gone, so skip weeks when ' + firstChain + ' gas runs hot.');
    return steps;
  }

  function openDetail(slug) {
    var r = null;
    R.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) return;
    var srcText = r.src === 'category'
      ? 'category mean of ' + r.n + ' live peers'
      : r.src === 'shrunk'
        ? 'shrunk from ' + r.n + ' live peer' + (r.n === 1 ? '' : 's') + ' toward the global mean'
        : 'global geometric mean (no live peer in this category)';
    document.getElementById('drawer-body').innerHTML =
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="slug-line">' + esc(r.slug) + ' · rank #' + r.rank + ' of ' + R.rows.length + '</p>' +
      '<dl class="kv">' +
      '<div><dt>Implied value</dt><dd>' + money(r.implied) + '</dd></div>' +
      '<div><dt>Typical range</dt><dd>' + money(r.implied / r.band) + ' – ' + money(r.implied * r.band) + '</dd></div>' +
      '<div><dt>TVL</dt><dd>' + money(r.tvl) + '</dd></div>' +
      '<div><dt>Token odds</dt><dd>' + pct(r.odds) + '</dd></div>' +
      '<div><dt>Signal / confidence</dt><dd>' + r.signal + ' / ' + r.confidence + '</dd></div>' +
      '<div><dt>Farm verdict</dt><dd>' + verdictPill(r) + '</dd></div>' +
      '</dl>' +
      '<h3>THE MODEL, ON THIS PROTOCOL</h3>' +
      '<p>Multiple ' + r.mult.toFixed(2) + 'x (' + srcText + ') x growth ' + r.growth.toFixed(2) +
      ' (7-day TVL change ' + (r.chg === null ? 'unreported' : r.chg.toFixed(1) + '%') + ') x maturity ' +
      r.mat.toFixed(2) + ' (' + (r.age === null ? 'age unreported' : r.age + ' days tracked') +
      ') x token odds ' + pct(r.odds) + ', applied to ' + money(r.tvl) + ' of TVL across ' +
      esc(r.chains.join(', ')) + '. DefiLlama records no token for ' + esc(r.name) +
      '; that is a record, not proof one does not exist.</p>' +
      '<h3>FARM VERDICT — NET OF THE PLAN\'S OWN COSTS</h3>' +
      '<p>Verdict: ' + r.verdict + ' ' + signedMoney(r.netH) + '/hour. One wallet\'s expected share is about ' +
      money(r.ev) + ' if 5% of the implied value is distributed across roughly ' +
      Math.round(r.wallets).toLocaleString('en-US') + ' wallets; the plan spends about $19 on gas and locks ' +
      money(r.cap) + ' for 14 days. It breaks even at an implied value of ' + money(r.breakEven) +
      ', clears $10/hour at ' + money(r.farmAt) + ', and can spend at most ' +
      money(Math.max(0, r.maxGas)) + ' on gas.</p>' +
      '<h3>FARM PLAN</h3><ol>' +
      planSteps(r).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol>';
    drawer.hidden = false;
  }

  function closeDetail() {
    drawer.hidden = true;
    if (location.hash.indexOf('detail=') !== -1) history.replaceState(null, '', location.pathname);
  }
  document.getElementById('drawer-close').addEventListener('click', closeDetail);
  document.getElementById('board-body').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) {
      location.hash = 'detail=' + tr.getAttribute('data-slug');
      openDetail(tr.getAttribute('data-slug'));
    }
  });

  // --- hash state: #detail=<slug> and #category=<name> -------------------------
  function applyHash() {
    var h = location.hash.replace(/^#/, '');
    var params = {};
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) params[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
    });
    if (params.category) {
      state.category = params.category;
      catSelect.value = params.category;
    }
    if (params.lane) {
      state.lane = params.lane;
      document.getElementById('filter-lane').value = params.lane;
    }
    renderBoard();
    if (params.detail) openDetail(params.detail);
  }
  window.addEventListener('hashchange', applyHash);
  applyHash();
})();
