// Token Radar's page: reads window.RADAR (written beside dashboard/ by main.ts) and renders the ranked
// board, filters, a per-protocol detail panel with the model's own arithmetic, and the live-token view.
// No network: every byte it shows is in data.js, and every string from the snapshot is escaped.
(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) return;
  var root = document.getElementById('radar');
  var drawer = document.getElementById('drawer');
  var params = new URLSearchParams(location.search);

  var state = {
    q: params.get('q') || '',
    sector: params.get('sector') || 'all',
    chain: params.get('chain') || 'all',
    watch: params.get('watch') === '1',
    tab: params.get('view') === 'live' ? 'live' : 'pre',
    sort: 'implied',
    dir: -1
  };
  var selected = params.get('slug') || null;

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cat(r) { return (r.category || '').trim() || 'Uncategorised'; }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(a >= 1e10 ? 1 : 2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '<span class="flat">n/a</span>';
    var cls = n > 0.05 ? 'up' : n < -0.05 ? 'down' : 'flat';
    return '<span class="' + cls + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  var sectors = [];
  var chainCounts = new Map();
  D.rows.forEach(function (r) {
    var c = cat(r);
    if (sectors.indexOf(c) < 0) sectors.push(c);
    r.chains.forEach(function (ch) { chainCounts.set(ch, (chainCounts.get(ch) || 0) + 1); });
  });
  sectors.sort();
  var chains = Array.from(chainCounts.keys()).sort(function (a, b) { return chainCounts.get(b) - chainCounts.get(a) || (a < b ? -1 : 1); }).slice(0, 14);

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.sector !== 'all' && cat(r) !== state.sector) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + cat(r) + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    rows.sort(function (a, b) {
      var v;
      if (state.sort === 'name') v = a.name.localeCompare(b.name);
      else if (state.sort === 'rank') v = a.rank - b.rank;
      else if (state.sort === 'tvl') v = a.tvl_usd - b.tvl_usd;
      else if (state.sort === 'change') v = (a.change_7d === null ? -Infinity : a.change_7d) - (b.change_7d === null ? -Infinity : b.change_7d);
      else if (state.sort === 'age') v = (a.age_days === null ? -1 : a.age_days) - (b.age_days === null ? -1 : b.age_days);
      else v = a.implied_value_usd - b.implied_value_usd;
      return v * state.dir;
    });
    return rows;
  }

  function header() {
    return '' +
      '<header class="top">' +
        '<div class="brand"><div class="mark" aria-hidden="true"></div><div>' +
          '<div class="wordmark">TOKEN RADAR</div>' +
          '<div class="tag">pre-token protocols &middot; implied value, from the sealed snapshot</div>' +
        '</div></div>' +
        '<div class="meta">' +
          '<div><span class="k">SNAPSHOT</span><span class="v">' + esc(D.as_of) + '</span></div>' +
          '<div><span class="k">PROTOCOLS</span><span class="v">' + D.protocols_size + '</span></div>' +
          '<div><span class="k">WATCHLIST</span><span class="v">' + D.watchlist_size + '</span></div>' +
          '<div><span class="k">RANKED</span><span class="v">' + D.board_size + '</span></div>' +
        '</div>' +
      '</header>';
  }

  function hero() {
    return '' +
      '<section class="hero">' +
        '<div class="hero-copy">' +
          '<h1>Find the launch <em>before</em> the token.</h1>' +
          '<p>' + D.pretoken_size + ' protocols record no token yet. The board ranks ' + D.board_size + ' of them &mdash; the ' +
            D.watchlist_size + '-protocol watchlist and ' + D.early_size + ' below the house&rsquo;s floor &mdash; by what a token could be worth if the ' +
            'protocol&rsquo;s record stayed as it is.</p>' +
        '</div>' +
        '<div class="method" aria-label="How implied value is built">' +
          '<div class="card"><div class="k">01 &middot; TVL</div><div class="v">deposits</div><div class="d">the protocol&rsquo;s own figure, in whole dollars</div></div>' +
          '<div class="card"><div class="k">02 &middot; SECTOR</div><div class="v">peer median</div><div class="d">' + D.sectors.length + ' sectors modelled on their live-token peers&rsquo; market cap &divide; TVL</div></div>' +
          '<div class="card"><div class="k">03 &middot; GROWTH &times; MATURITY</div><div class="v">7d &middot; age</div><div class="d">change clamped &minus;60&hellip;+150%; age to 4 years</div></div>' +
        '</div>' +
      '</section>';
  }

  function controls(rows) {
    var sectorOpts = ['<option value="all">All sectors</option>'].concat(sectors.map(function (s) {
      return '<option value="' + esc(s) + '"' + (state.sector === s ? ' selected' : '') + '>' + esc(s) + '</option>';
    })).join('');
    var chainOpts = ['<option value="all">All chains</option>'].concat(chains.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    })).join('');
    var sortOpts = [['implied', 'Implied value'], ['tvl', 'TVL'], ['change', '7-day change'], ['age', 'Age'], ['rank', 'Board rank'], ['name', 'Name']].map(function (o) {
      return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');
    return '' +
      '<section class="controls">' +
        '<label class="search"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path></svg>' +
          '<input id="q" type="search" placeholder="Search protocol, sector or chain" value="' + esc(state.q) + '" aria-label="Search"></label>' +
        '<div class="tabs" role="tablist">' +
          '<button data-tab="pre" class="' + (state.tab === 'pre' ? 'on' : '') + '">Pre-token board</button>' +
          '<button data-tab="live" class="' + (state.tab === 'live' ? 'on' : '') + '">Live tokens</button>' +
        '</div>' +
        (state.tab === 'pre' ? '<select id="sector" aria-label="Sector">' + sectorOpts + '</select>' +
          '<select id="chain" aria-label="Chain">' + chainOpts + '</select>' +
          '<select id="sort" aria-label="Sort">' + sortOpts + '</select>' +
          '<button class="dir" id="dir" title="Reverse order" aria-label="Reverse order">' + (state.dir === -1 ? '&#8595;' : '&#8593;') + '</button>' +
          '<label class="chip' + (state.watch ? ' on' : '') + '"><input id="watch" type="checkbox"' + (state.watch ? ' checked' : '') + '> Watchlist only</label>' : '') +
        '<span class="count">' + rows.length + ' shown' + (state.tab === 'pre' ? ' &middot; ranks 1&ndash;' + D.board_size : '') + '</span>' +
      '</section>';
  }

  function boardTable(rows) {
    var max = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
    var head = '<thead><tr>' +
      '<th>RANK</th><th>PROTOCOL</th><th>SECTOR</th><th>CHAINS</th>' +
      '<th class="num">TVL</th><th class="num">7-DAY</th><th class="num">AGE</th>' +
      '<th class="num sortable" data-sort="' + (state.sort === 'implied' ? 'tvl' : 'implied') + '">IMPLIED VALUE</th>' +
    '</tr></thead>';
    var body = rows.map(function (r) {
      var w = Math.max(2, Math.round((r.implied_value_usd / max) * 100));
      var chainText = r.chains.length === 0 ? '&mdash;' : esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '');
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.watchlist ? ' class="watch"' : '') + ' tabindex="0">' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="name"><div class="pname">' + esc(r.name) + (r.watchlist ? '<span class="wtag">WATCH</span>' : '') + '</div><div class="pslug">' + esc(r.slug) + '</div></td>' +
        '<td class="sector">' + esc(cat(r)) + '</td>' +
        '<td class="chains">' + chainText + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num imp"><div class="impwrap"><span class="impbar"><i style="width:' + w + '%"></i></span><span class="impval">' + fmtUsd(r.implied_value_usd) + '</span></div></td>' +
      '</tr>';
    }).join('');
    return '<table class="board">' + head + '<tbody>' + (body || '<tr><td class="empty" colspan="8">No protocol matches these filters.</td></tr>') + '</tbody></table>';
  }

  function liveTable() {
    var max = D.live.reduce(function (m, r) { return Math.max(m, r.mcap_usd || 0); }, 1);
    var head = '<thead><tr><th>PROTOCOL</th><th>SECTOR</th><th>CHAINS</th><th class="num">TVL</th><th class="num">MARKET CAP</th><th class="num">MCAP &divide; TVL</th><th class="num">7-DAY</th></tr></thead>';
    var body = D.live.map(function (r) {
      var w = Math.max(2, Math.round(((r.mcap_usd || 0) / max) * 100));
      var chainText = r.chains.length === 0 ? '&mdash;' : esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '');
      return '<tr data-slug="' + esc(r.slug) + '" tabindex="0">' +
        '<td class="name"><div class="pname">' + esc(r.name) + '</div><div class="pslug">' + esc(r.slug) + '</div></td>' +
        '<td class="sector">' + esc((r.category || '').trim() || 'Uncategorised') + '</td>' +
        '<td class="chains">' + chainText + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num imp"><div class="impwrap"><span class="impbar"><i style="width:' + w + '%"></i></span><span class="impval">' + fmtUsd(r.mcap_usd) + '</span></div></td>' +
        '<td class="num">' + (r.multiple === null ? 'n/a' : r.multiple.toFixed(2) + '&times;') + '</td>' +
        '<td class="num">' + fmtPct(r.change_7d) + '</td>' +
      '</tr>';
    }).join('');
    return '<table class="board">' + head + '<tbody>' + body + '</tbody></table>';
  }

  function foot(rows) {
    return '' +
      '<footer class="foot">' +
        '<p>Snapshot ' + esc(D.as_of) + ' &middot; ' + esc(D.source) + ' &middot; the board&rsquo;s implied value is the radar&rsquo;s claim, not make.fun&rsquo;s. ' +
          'The watchlist is the floor, never the ceiling; the token record is DefiLlama&rsquo;s, so a protocol that records no token may still have one.</p>' +
        '<p class="mono">' + rows.length + ' rows &middot; model ' + esc(D.model_version) + '</p>' +
      '</footer>';
  }

  function render() {
    var rows = filtered();
    root.innerHTML = header() + hero() + controls(rows) +
      '<section id="board" aria-live="polite">' + (state.tab === 'live' ? liveTable() : boardTable(rows)) + '</section>' + foot(rows);
    wire();
    renderDrawer();
  }

  function wire() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; render(); var n = document.getElementById('q'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
    ['sector', 'chain', 'sort'].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) node.addEventListener('change', function () {
        if (id === 'sort') { state.sort = node.value; state.dir = -1; } else state[id] = node.value;
        render();
      });
    });
    var dir = document.getElementById('dir');
    if (dir) dir.addEventListener('click', function () { state.dir = -state.dir; render(); });
    var watch = document.getElementById('watch');
    if (watch) watch.addEventListener('change', function () { state.watch = watch.checked; render(); });
    Array.prototype.forEach.call(root.querySelectorAll('[data-tab]'), function (b) {
      b.addEventListener('click', function () { state.tab = b.getAttribute('data-tab'); render(); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('th.sortable'), function (th) {
      th.addEventListener('click', function () { state.sort = th.getAttribute('data-sort'); state.dir = -1; render(); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('tbody tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { selected = tr.getAttribute('data-slug'); renderDrawer(); });
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') { selected = tr.getAttribute('data-slug'); renderDrawer(); } });
    });
  }

  function findRow(slug) {
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) return D.rows[i];
    return null;
  }

  function stepParts(text) {
    var m = /^(.*?)\sCost: (.*?)\.\sTime: (.*)\.$/.exec(text);
    if (!m) return { text: text, cost: '', time: '' };
    return { text: m[1], cost: m[2], time: m[3] };
  }

  function renderDrawer() {
    if (!selected) { drawer.hidden = true; drawer.innerHTML = ''; return; }
    var r = findRow(selected);
    if (!r) { drawer.hidden = true; return; }
    var age = r.age_days === null ? 'unknown &rarr; ' + D.model.unknown_age_days + 'd' : Math.round(r.age_days) + 'd';
    var peerText = r.sector_samples > 0 ? r.sector_samples + ' live peers' : 'no sector peers, global median ' + D.fallback_multiple.toFixed(2) + '&times;';
    var steps = r.farm_steps.map(function (s) {
      var p = stepParts(s);
      return '<li>' + esc(p.text) + '<div class="ct">' + (p.cost ? '<b>Cost</b> ' + esc(p.cost) : '') + (p.time ? '<b>Time</b> ' + esc(p.time) : '') + '</div></li>';
    }).join('');
    var chainChips = r.chains.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('');
    drawer.innerHTML = '' +
      '<div class="panel" role="dialog" aria-modal="true" aria-label="' + esc(r.name) + ' detail">' +
        '<div class="dhead"><span class="k">PROTOCOL ' + r.rank + ' OF ' + D.board_size + '</span><button class="close" id="closeDetail" aria-label="Close">&times;</button></div>' +
        '<div class="dtitle"><h2>' + esc(r.name) + '</h2><div class="s">' + esc(r.slug) + '</div>' +
          '<div class="chips"><span class="acc">' + esc(cat(r)) + '</span>' + chainChips + '<span>' + (r.watchlist ? 'on the watchlist' : 'beyond the watchlist floor') + '</span><span>no token on record</span></div>' +
        '</div>' +
        '<div class="bignum">' + fmtFull(r.implied_value_usd) + '</div><div class="biglabel">IMPLIED VALUE &middot; RANK ' + r.rank + '</div>' +
        '<div class="eq">' +
          '<b>' + fmtFull(r.tvl_usd) + '</b> TVL &times; ' +
          '<span class="g">' + r.sector_multiple.toFixed(2) + '&times;</span> sector (' + peerText + ') &times; ' +
          '<span class="g">' + r.growth_multiplier.toFixed(2) + '&times;</span> growth (' + (r.change_7d === null ? 'n/a' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + ') &times; ' +
          '<span class="g">' + r.maturity_multiplier.toFixed(2) + '&times;</span> maturity (' + age + ')<br>= <b>' + fmtFull(r.implied_value_usd) + '</b>' +
        '</div>' +
        '<div class="facts">' +
          '<div><div class="k">TVL</div><div class="v">' + fmtUsd(r.tvl_usd) + '</div></div>' +
          '<div><div class="k">7-DAY</div><div class="v">' + fmtPct(r.change_7d) + '</div></div>' +
          '<div><div class="k">AGE</div><div class="v">' + fmtAge(r.age_days) + '</div></div>' +
          '<div><div class="k">FIRST SEEN</div><div class="v">' + (r.listed_at ? esc(r.listed_at) : 'none') + '</div></div>' +
          '<div><div class="k">CHAINS</div><div class="v">' + r.chains.length + '</div></div>' +
          '<div><div class="k">TOKEN</div><div class="v">none recorded</div></div>' +
        '</div>' +
        '<div class="section"><h3>FARM PLAN &middot; 6 STEPS</h3><ol class="steps">' + steps + '</ol></div>' +
        '<p class="note">Steps are derived from the protocol&rsquo;s category, chains, TVL and age; costs are estimates in US dollars. ' +
          'The record says no token is recorded, never that none exists: check the protocol&rsquo;s own app before you commit capital.</p>' +
      '</div>';
    drawer.hidden = false;
    var close = document.getElementById('closeDetail');
    if (close) close.addEventListener('click', function () { selected = null; renderDrawer(); });
    drawer.addEventListener('click', function (e) { if (e.target === drawer) { selected = null; renderDrawer(); } });
  }

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && selected) { selected = null; renderDrawer(); } });
  render();
})();
