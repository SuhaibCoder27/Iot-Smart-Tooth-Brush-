/*
 * SmartBrush IoT dashboard: connects Bluetooth, parser, analytics, storage and screens.
 * Only real packets from the ESP32 are shown. Nothing is simulated here.
 * The dashboard only LISTENS. It never writes to the ESP32.
 */
(function () {
  'use strict';

  var A = window.SmartBrushAnalytics;
  var S = window.SmartBrushStorage;
  var P = window.ToothbrushParser;
  var B = window.ToothbrushBluetooth;
  var C = window.SmartBrushChart;

  var THRESHOLD = P.PRESSURE_THRESHOLD;
  var LIVE_WINDOW_MS = 60000;
  var RING_LENGTH = 2 * Math.PI * 88;
  var NO_DATA_HINT_MS = 4000;
  var MAX_LOG_LINES = 200;

  var $ = function (id) { return document.getElementById(id); };

  function safeStorage() {
    try { return window.localStorage; } catch (error) { return null; }
  }
  var store = S.createStore(safeStorage());

  var state = {
    conn: 'disconnected',
    device: '',
    attemptStartedAt: 0,
    connectedAt: 0,
    last: null,
    lastAt: 0,
    lastRaw: '',
    counts: { total: 0, valid: 0, invalid: 0, maxLen: 0, len20: 0 },
    buffer: [],
    session: null,   // running session
    ended: null,     // finished but not yet saved/discarded
    settings: store.loadSettings(),
    logLines: [],
    errors: {},      // kind -> message
    notice: '',
    view: 'dashboard'
  };

  /* ---------- small helpers ---------- */

  function setText(id, text) {
    var node = $(id);
    if (node && node.textContent !== String(text)) node.textContent = text;
  }
  function setState(id, value) {
    var node = $(id);
    if (node && node.getAttribute('data-state') !== value) node.setAttribute('data-state', value);
  }
  function setIcon(id, name) {
    var node = $(id);
    if (node) node.setAttribute('href', '#i-' + name);
  }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function when(ms) {
    return typeof ms === 'number'
      ? new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  }
  function clock(ms) { return new Date(ms).toLocaleTimeString(); }
  function newId() { return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function fmtInt(n) { return typeof n === 'number' ? String(Math.round(n)) : '—'; }
  function fmtEst(seconds) { return '≈ ' + seconds.toFixed(1) + ' s'; }

  function log(message) {
    state.logLines.push(clock(Date.now()) + '  ' + message);
    if (state.logLines.length > MAX_LOG_LINES) state.logLines.shift();
  }

  function setError(message, kind) {
    state.errors[kind] = message;
    log('ERROR: ' + message);
  }
  function clearError(kind) { delete state.errors[kind]; }

  function freshness(now) {
    return A.freshness({
      connected: state.conn === 'connected',
      lastAt: state.lastAt,
      attemptStartedAt: state.attemptStartedAt,
      now: now
    });
  }

  /* ---------- Bluetooth ---------- */

  var connection = B.createConnection({
    bluetooth: navigator.bluetooth,
    onState: onConnectionState,
    onPacket: onPacket,
    onLog: log,
    onError: function (message) { setError(message, 'conn'); render(); }
  });

  function onConnectionState(next, name) {
    var previous = state.conn;
    state.conn = next;
    state.device = name || '';
    if (next === 'connecting') state.attemptStartedAt = Date.now();
    if (next === 'connected') {
      state.connectedAt = Date.now();
      clearError('conn');
    }
    if (next === 'disconnected' && previous === 'connected' && state.session) {
      A.markDisconnected(state.session);
      persistDraft();
    }
    log('State: ' + next);
    render();
  }

  function onPacket(text) {
    var counts = state.counts;
    counts.total++;
    counts.maxLen = Math.max(counts.maxLen, text.length);
    if (text.length === 20) counts.len20++;
    state.lastRaw = text;

    var result = P.parsePacket(text);
    if (!result.ok) {
      counts.invalid++;
      if (counts.invalid <= 10 || counts.invalid % 50 === 0) {
        log('Rejected packet "' + text + '" (' + text.length + ' chars): ' + result.error);
      }
      setError('Invalid packet ignored: ' + result.error, 'packet');
      render();
      return;
    }

    var now = Date.now();
    counts.valid++;
    if (P.isCounterReset(state.last, result.data)) {
      log('Counters went backwards: the ESP32 probably restarted');
    }
    result.warnings.forEach(function (warning) { log('WARNING: ' + warning); });
    if (counts.valid <= 3) log('Packet: ' + text);

    clearError('packet');
    state.last = result.data;
    state.lastAt = now;
    state.buffer.push({ x: now, y: result.data.fsr });
    while (state.buffer.length && now - state.buffer[0].x > LIVE_WINDOW_MS + 30000) state.buffer.shift();
    if (state.session) {
      A.addSample(state.session, result.data, now);
      if (state.session.samples === 1 || now - lastDraftAt >= 2000) persistDraft();
    }
    render();
  }

  /* ---------- Sessions (dashboard side only) ---------- */

  var lastDraftAt = 0;
  function persistDraft() {
    if (!state.session) return;
    lastDraftAt = Date.now();
    store.saveDraft(state.session);
  }

  function startSession() {
    if (state.conn !== 'connected' || state.session) return;
    if (state.ended && !window.confirm('Discard the session that just ended? It has not been saved.')) return;
    state.ended = null;
    var now = Date.now();
    var live = freshness(now) === 'live';
    state.session = A.createSession({
      id: newId(),
      now: now,
      targetSeconds: state.settings.targetSeconds,
      baseline: live ? { data: state.last, t: state.lastAt } : null
    });
    persistDraft();
    log('Session started');
    render();
  }

  function endSession() {
    if (!state.session) return;
    A.finalize(state.session, Date.now());
    state.ended = state.session;
    state.session = null;
    store.clearDraft();
    log('Session ended (' + state.ended.status + ')');
    render();
  }

  function resetSession() {
    if (!state.session) return;
    if (!window.confirm('Reset this session? The data collected so far will be discarded. The ESP32 is not affected.')) return;
    state.session = null;
    store.clearDraft();
    log('Session reset');
    render();
  }

  function saveEnded() {
    if (!state.ended) return;
    var result = store.addSession(state.ended);
    if (!result.ok) setError(result.error, 'storage');
    else clearError('storage');
    state.notice = 'Session saved to History.';
    state.ended = null;
    render();
    renderHistory();
  }

  function discardEnded() {
    if (!state.ended) return;
    if (!window.confirm('Discard this session? It has not been saved and cannot be recovered.')) return;
    state.ended = null;
    render();
  }

  // A session that was still running when the page closed is kept, marked incomplete.
  function recoverDraft() {
    var draft = store.loadDraft();
    if (!draft) return;
    store.clearDraft();
    if (draft.status !== 'running' || !draft.samples) return;
    A.finalize(draft, draft.lastSampleAt || draft.startedAt,
      { extraReasons: ['Page was closed or reloaded before the session was ended'] });
    var result = store.addSession(draft);
    state.notice = 'A session that was still running when the page closed was saved as incomplete.';
    if (!result.ok) setError(result.error, 'storage');
  }

  /* ---------- Rendering: dashboard ---------- */

  var CONN_LABEL = { disconnected: 'Disconnected', selecting: 'Choosing device…', connecting: 'Connecting…', connected: 'Connected' };
  var CONN_STATE = { disconnected: 'none', selecting: 'warn', connecting: 'warn', connected: 'good' };

  function currentView() { return state.session || state.ended; }

  function renderBanners(now, fresh) {
    var errors = Object.keys(state.errors).map(function (k) { return state.errors[k]; });
    var errorBox = $('banner-error');
    errorBox.hidden = !errors.length;
    setText('banner-error', errors.length ? '⚠ ' + errors.join(' ') : '');

    var stale = '';
    if (fresh === 'stale') {
      var ago = Math.round((now - state.lastAt) / 1000);
      stale = state.conn === 'connected'
        ? '⚠ No new data for ' + ago + ' s. The values shown are OLD, not live.'
        : '⚠ Not connected. The values shown are OLD (last received ' + clock(state.lastAt) + ') and are not live.';
    } else if (state.conn === 'connected' && fresh === 'none' && now - state.connectedAt > NO_DATA_HINT_MS) {
      stale = '⚠ Connected, but no valid data has arrived. Check the Serial Monitor: if it says "Motion sensor ERROR", the ESP32 sends nothing.';
    }
    $('banner-stale').hidden = !stale;
    setText('banner-stale', stale);

    $('banner-notice').hidden = !state.notice;
    setText('banner-notice', state.notice);
  }

  function renderConnection(now, fresh) {
    setText('conn-pill-text', CONN_LABEL[state.conn]);
    setState('conn-pill', CONN_STATE[state.conn]);
    setText('c-status', CONN_LABEL[state.conn]);
    setText('c-device', state.device || '—');
    var badge = { live: '● LIVE', stale: '⚠ OLD DATA', none: 'No data yet' }[fresh];
    setText('c-live', badge);
    setState('c-live', fresh);
    setText('c-last', state.lastAt
      ? clock(state.lastAt) + (fresh === 'live' ? '' : ' (' + Math.round((now - state.lastAt) / 1000) + ' s ago)')
      : '—');

    var supported = !!navigator.bluetooth && window.isSecureContext;
    $('btn-connect').disabled = !supported || state.conn !== 'disconnected';
    $('btn-disconnect').disabled = state.conn === 'disconnected';
    $('btn-start').disabled = state.conn !== 'connected' || !!state.session;
    $('btn-end').disabled = !state.session;
    $('btn-reset').disabled = !state.session;
  }

  function renderTiles(fresh) {
    var data = state.last;
    var hasData = !!data && fresh !== 'none';
    var live = fresh === 'live';
    $('view-dashboard').classList.toggle('is-stale', hasData && !live);

    setText('t-fsr', hasData ? data.fsr : '—');
    var fsrTile = $('tile-fsr');
    fsrTile.querySelector('.tile-sub').textContent = hasData && !live ? 'OLD reading, not live' : 'Raw ADC 0–4095 (not newtons)';

    var pressureState = 'none', pressureText = '—', pressureIcon = 'minus';
    if (hasData) {
      var high = data.highPressure;
      pressureText = high ? 'HIGH PRESSURE' : 'Below threshold';
      pressureIcon = high ? 'alert' : 'check';
      pressureState = live ? (high ? 'bad' : 'good') : 'none';
      if (!live) pressureText += ' (old)';
    }
    setText('t-pressure-text', pressureText);
    setIcon('t-pressure-icon', pressureIcon);
    setState('tile-pressure', pressureState);

    var view = currentView();
    setText('t-events', view ? view.events : '—');
    setText('t-events-sub', (view ? 'This session' : 'No session') + ' · ESP32 total: ' + (data ? data.events : '—'));

    var activeState = 'none', activeText = '—', activeIcon = 'minus';
    if (hasData) {
      if (live) {
        activeState = data.active ? 'active' : 'paused';
        activeText = data.active ? 'ACTIVE' : 'PAUSED';
        activeIcon = data.active ? 'play' : 'pause';
      } else {
        activeState = 'warn';
        activeText = 'No live data';
        activeIcon = 'alert';
      }
    }
    setText('t-active-text', activeText);
    setIcon('t-active-icon', activeIcon);
    setState('tile-active', activeState);
    setText('brush-chip-text', activeText);
    setIcon('brush-chip-icon', activeIcon);
    setState('brush-chip', activeState === 'active' ? 'active' : activeState);
  }

  function renderTimer(now) {
    var view = currentView();
    var target = view ? view.targetSeconds : state.settings.targetSeconds;
    setText('timer-goal', 'Goal ' + A.formatDuration(target));
    if (!view) {
      setText('timer-text', '--:--');
      setText('timer-pct', '—');
      $('ring-bar').style.strokeDashoffset = RING_LENGTH;
    } else {
      var sum = A.summarize(view, now);
      setText('timer-text', A.formatDuration(sum.activeSeconds));
      setText('timer-pct', Math.floor(sum.progress) + '% of goal');
      $('ring-bar').style.strokeDashoffset = RING_LENGTH * (1 - sum.progress / 100);
    }

    var note;
    if (state.session) {
      note = 'Session running since ' + clock(state.session.startedAt) + '. Only data received from the toothbrush is counted.';
      var issues = A.issues(state.session);
      if (issues.length) note += ' Incomplete so far: ' + issues.join(', ') + '.';
    } else if (state.ended) {
      note = '';
    } else {
      note = state.conn === 'connected' ? 'Press Start to begin a session.' : 'Connect to the toothbrush, then press Start.';
    }
    setText('session-note', note);
    $('session-note').hidden = !note;

    $('ended-panel').hidden = !state.ended;
    if (state.ended) {
      var s = A.summarize(state.ended, now);
      setText('ended-text', 'Active ' + A.formatDuration(s.activeSeconds) + ', ' + s.events + ' movement events. ' +
        (state.ended.status === 'complete' ? 'Complete.' : 'Incomplete: ' + state.ended.reasons.join(', ') + '.'));
    }
  }

  function renderSummary(now) {
    var view = currentView();
    var sum = view ? A.summarize(view, now) : null;
    var has = sum && sum.samples > 0;
    var values = {
      max: has ? fmtInt(sum.maxFsr) : '—',
      avg: has ? '≈ ' + fmtInt(sum.avgFsr) : '—',
      episodes: has ? String(sum.highEpisodes) : '—',
      high: has ? fmtEst(sum.estHighSeconds) : '—'
    };
    Array.prototype.forEach.call(document.querySelectorAll('[data-bind]'), function (node) {
      var value = values[node.getAttribute('data-bind')];
      if (node.textContent !== value) node.textContent = value;
    });
    setText('summary-hint', !view ? 'Start a session to see these values.'
      : state.session ? 'Based only on packets received during this session.'
      : 'Showing the session that just ended (not saved yet).');
  }

  function renderLiveChart(now, fresh) {
    var live = fresh === 'live';
    var end = live || !state.lastAt ? now : state.lastAt;
    C.drawChart($('live-chart'), {
      points: state.buffer,
      xMin: end - LIVE_WINDOW_MS,
      xMax: end,
      yMax: 4095,
      threshold: THRESHOLD,
      breakGap: A.MAX_GAP_MS,
      dim: !live,
      leftLabel: '−60 s',
      rightLabel: live ? 'now' : 'last data',
      emptyText: 'Waiting for data from the toothbrush'
    });
  }

  /* ---------- Rendering: analytics ---------- */

  function renderAnalytics(now) {
    var view = currentView();
    $('a-empty').hidden = !!view;
    $('a-body').hidden = !view;
    if (!view) return;

    var sum = A.summarize(view, now);
    var has = sum.samples > 0;
    var status = view.status === 'running' ? ['RUNNING', 'info']
      : view.status === 'complete' ? ['Complete', 'good'] : ['Incomplete', 'warn'];
    setText('a-status', status[0]);
    setState('a-status', status[1]);

    var reasons = view.status === 'running' ? A.issues(view) : view.reasons;
    $('a-reasons').hidden = !reasons.length;
    setText('a-reasons', (view.status === 'running' ? 'Incomplete so far: ' : 'Incomplete because: ') + reasons.join(', ') + '.');

    $('a-bar').style.width = sum.progress + '%';
    $('a-bar-wrap').setAttribute('aria-valuenow', String(Math.round(sum.progress)));
    setText('a-progress-text', Math.floor(sum.progress) + '% of the ' + A.formatDuration(view.targetSeconds) + ' goal (a progress target, not a clinical result)');

    setText('a-active', A.formatDuration(sum.activeSeconds));
    setText('a-events', sum.events);
    setText('a-max', has ? fmtInt(sum.maxFsr) : '—');
    setText('a-avg', has ? '≈ ' + fmtInt(sum.avgFsr) : '—');
    setText('a-episodes', has ? sum.highEpisodes : '—');
    setText('a-high', has ? fmtEst(sum.estHighSeconds) : '—');
    setText('a-start', clock(view.startedAt));
    setText('a-end', (view.endedAt ? clock(view.endedAt) : 'running') + ' / ' + A.formatDuration(sum.elapsedSeconds));
    setText('a-samples', sum.samples);
    setText('a-observed', A.formatDuration(sum.observedSeconds));
    setText('a-disc', view.disconnections);
    setText('a-gaps', view.gaps);
    setText('a-resets', view.resets);

    drawTrend($('trend-chart'), view, sum.elapsedSeconds);
  }

  function drawTrend(canvas, session, elapsedSeconds) {
    var bucket = A.TREND_BUCKET_MS / 1000;
    var points = session.trend.map(function (p) { return { x: p[0] * bucket, y: p[1] }; });
    var lastX = points.length ? points[points.length - 1].x + bucket : 0;
    var xMax = Math.max(30, elapsedSeconds, lastX);
    C.drawChart(canvas, {
      points: points,
      xMin: 0,
      xMax: xMax,
      yMax: 4095,
      threshold: THRESHOLD,
      breakGap: bucket,
      leftLabel: '0:00',
      rightLabel: A.formatDuration(xMax),
      emptyText: 'No data received'
    });
  }

  /* ---------- Rendering: history ---------- */

  function sessionRow(dl, label, value) {
    dl.appendChild(el('dt', '', label));
    dl.appendChild(el('dd', '', value));
  }

  function renderHistory() {
    var loaded = store.loadSessions();
    var sessions = loaded.sessions;
    if (loaded.error) setError(loaded.error, 'history');
    setText('h-count', sessions.length);
    $('h-empty').hidden = sessions.length > 0;
    $('btn-export').disabled = !sessions.length;
    $('btn-copy-csv').disabled = !sessions.length;
    $('btn-clear-history').disabled = !sessions.length;
    $('btn-export2').disabled = !sessions.length;
    $('btn-clear2').disabled = !sessions.length;

    var list = $('history-list');
    list.textContent = '';
    sessions.forEach(function (session) {
      var sum = A.summarize(session, session.endedAt || session.startedAt);
      var has = sum.samples > 0;
      var details = el('details', 'session');
      var summary = el('summary');
      var top = el('div', 'session-top');
      top.appendChild(el('span', 'session-date', when(session.startedAt)));
      var badge = el('span', 'badge', session.status === 'complete' ? 'Complete' : 'Incomplete');
      badge.setAttribute('data-state', session.status === 'complete' ? 'good' : 'warn');
      top.appendChild(badge);
      summary.appendChild(top);
      summary.appendChild(el('span', 'session-line',
        'Active ' + A.formatDuration(sum.activeSeconds) + ' · ' + sum.events + ' movement events'));
      summary.appendChild(el('span', 'session-line', has
        ? 'Max FSR ' + fmtInt(sum.maxFsr) + ' · ' + sum.highEpisodes + ' high-pressure episode' + (sum.highEpisodes === 1 ? '' : 's')
        : 'No data received'));
      details.appendChild(summary);

      var body = el('div', 'session-body');
      var dl = el('dl', 'rows');
      sessionRow(dl, 'Started', when(session.startedAt));
      sessionRow(dl, 'Ended', when(session.endedAt));
      sessionRow(dl, 'Elapsed', A.formatDuration(sum.elapsedSeconds));
      sessionRow(dl, 'Active brushing (exact)', A.formatDuration(sum.activeSeconds));
      sessionRow(dl, 'Goal progress', Math.floor(sum.progress) + '% of ' + A.formatDuration(session.targetSeconds));
      sessionRow(dl, 'Movement events (exact)', String(sum.events));
      sessionRow(dl, 'Samples received', String(sum.samples));
      sessionRow(dl, 'Max FSR (raw)', has ? fmtInt(sum.maxFsr) : '—');
      sessionRow(dl, 'Average FSR (estimate)', has ? '≈ ' + fmtInt(sum.avgFsr) : '—');
      sessionRow(dl, 'High-pressure episodes', has ? String(sum.highEpisodes) : '—');
      sessionRow(dl, 'High-pressure time (estimate)', has ? fmtEst(sum.estHighSeconds) : '—');
      sessionRow(dl, 'Disconnections / gaps / resets', session.disconnections + ' / ' + session.gaps + ' / ' + session.resets);
      body.appendChild(dl);
      if (session.reasons && session.reasons.length) {
        body.appendChild(el('p', 'note', 'Incomplete because: ' + session.reasons.join(', ') + '.'));
      }
      var canvas = el('canvas', 'chart');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Pressure trend for this saved session');
      body.appendChild(canvas);
      body.appendChild(el('p', 'note small', 'Highest FSR reading in each 5 second period.'));

      var remove = el('button', 'btn danger', 'Delete this session');
      remove.type = 'button';
      remove.addEventListener('click', function () {
        if (!window.confirm('Delete this saved session? This cannot be undone.')) return;
        var result = store.removeSession(session.id);
        if (!result.ok) setError(result.error, 'storage');
        renderHistory();
      });
      var actions = el('div', 'actions');
      actions.appendChild(remove);
      body.appendChild(actions);
      details.appendChild(body);

      details.addEventListener('toggle', function () {
        if (details.open) drawTrend(canvas, session, sum.elapsedSeconds);
      });
      list.appendChild(details);
    });

    setText('h-note', store.isPersistent()
      ? 'Sessions are stored only in this browser on this device.'
      : 'Browser storage is unavailable here. Sessions are kept only until this page closes. Use Export to keep them.');
  }

  /* ---------- Rendering: settings ---------- */

  function renderSettings() {
    setText('d-state', CONN_LABEL[state.conn]);
    setText('d-total', state.counts.total);
    setText('d-valid', state.counts.valid);
    setText('d-invalid', state.counts.invalid);
    setText('d-maxlen', state.counts.maxLen ? state.counts.maxLen + ' chars' : '—');
    setText('d-len20', state.counts.len20);
    setText('d-s', state.last ? state.last.events : '—');
    setText('d-t', state.last ? state.last.seconds + ' s' : '—');
    setText('d-raw', state.lastRaw || '—');
    var logBox = $('d-log');
    var text = state.logLines.join('\n');
    if (logBox.textContent !== text) {
      logBox.textContent = text;
      logBox.scrollTop = logBox.scrollHeight;
    }
    var count = store.loadSessions().sessions.length;
    setText('d-storage', (store.isPersistent() ? 'Browser storage is working. ' : 'Browser storage is NOT available. ') +
      count + ' saved session' + (count === 1 ? '' : 's') + '.');
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-choice]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-theme-choice') === state.settings.theme));
    });
  }

  /* ---------- Main render ---------- */

  function render() {
    var now = Date.now();
    var fresh = freshness(now);
    renderBanners(now, fresh);
    renderConnection(now, fresh);
    if (state.view === 'dashboard') {
      renderTiles(fresh);
      renderTimer(now);
      renderSummary(now);
      renderLiveChart(now, fresh);
    } else if (state.view === 'analytics') {
      renderAnalytics(now);
    } else if (state.view === 'settings') {
      renderSettings();
    }
  }

  /* ---------- Navigation ---------- */

  function showView(name) {
    if (!$('view-' + name)) name = 'dashboard';
    state.view = name;
    state.notice = '';
    ['dashboard', 'analytics', 'history', 'settings'].forEach(function (view) {
      $('view-' + view).hidden = view !== name;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
      if (tab.getAttribute('data-view') === name) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    });
    try { history.replaceState(null, '', '#' + name); } catch (error) { /* ignore */ }
    if (name === 'history') renderHistory();
    window.scrollTo(0, 0);
    render();
  }

  /* ---------- Theme ---------- */

  function effectiveDark() {
    var theme = state.settings.theme;
    if (theme === 'dark') return true;
    if (theme === 'light') return false;
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function applyTheme() {
    var root = document.documentElement;
    if (state.settings.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', state.settings.theme);
    setIcon('theme-icon', effectiveDark() ? 'sun' : 'moon');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', effectiveDark() ? '#0a1317' : '#0e9488');
  }

  function chooseTheme(theme) {
    state.settings.theme = theme;
    var error = store.saveSettings(state.settings);
    if (error) log('Settings not saved: ' + error);
    applyTheme();
    render();
  }

  /* ---------- CSV export ---------- */

  function csvText() { return S.toCsv(store.loadSessions().sessions); }

  function exportCsv() {
    if (!store.loadSessions().sessions.length) {
      state.notice = 'Nothing to export yet.';
      return render();
    }
    try {
      var blob = new Blob(['﻿' + csvText()], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      var stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      link.href = url;
      link.download = 'smartbrush-sessions-' + stamp + '.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      state.notice = 'CSV export started. If nothing downloads in this browser, use Copy instead.';
    } catch (error) {
      setError('Could not create the CSV file: ' + error.message + '. Try Copy instead.', 'export');
    }
    render();
  }

  function copyCsv() {
    if (!navigator.clipboard) {
      setError('Copy is not supported in this browser.', 'export');
      return render();
    }
    navigator.clipboard.writeText(csvText()).then(function () {
      clearError('export');
      state.notice = 'CSV copied. Paste it into a text file or spreadsheet.';
      render();
    }, function () {
      setError('Copy was blocked by the browser.', 'export');
      render();
    });
  }

  function clearHistory() {
    var count = store.loadSessions().sessions.length;
    if (!count) return;
    if (!window.confirm('Delete all ' + count + ' saved session' + (count === 1 ? '' : 's') + '? This cannot be undone.')) return;
    store.clearSessions();
    clearError('history');
    state.notice = 'History deleted.';
    renderHistory();
    render();
  }

  /* ---------- Wire up ---------- */

  function init() {
    applyTheme();

    $('target-minutes').value = String(state.settings.targetSeconds / 60);

    if (!window.isSecureContext) {
      setError('This page is not secure. Open it using an https:// address.', 'support');
    } else if (!navigator.bluetooth || typeof navigator.bluetooth.requestDevice !== 'function') {
      setError('Web Bluetooth is not available in this browser. On iPhone, open this page in Bluefy (not Safari).', 'support');
    }

    $('btn-connect').addEventListener('click', function () {
      clearError('conn');
      connection.connect();
    });
    $('btn-disconnect').addEventListener('click', function () { connection.disconnect(); });
    $('btn-start').addEventListener('click', function () { state.notice = ''; startSession(); });
    $('btn-end').addEventListener('click', endSession);
    $('btn-reset').addEventListener('click', resetSession);
    $('btn-save').addEventListener('click', saveEnded);
    $('btn-discard').addEventListener('click', discardEnded);

    $('btn-export').addEventListener('click', exportCsv);
    $('btn-export2').addEventListener('click', exportCsv);
    $('btn-copy-csv').addEventListener('click', copyCsv);
    $('btn-clear-history').addEventListener('click', clearHistory);
    $('btn-clear2').addEventListener('click', clearHistory);

    $('theme-toggle').addEventListener('click', function () { chooseTheme(effectiveDark() ? 'light' : 'dark'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-choice]'), function (button) {
      button.addEventListener('click', function () { chooseTheme(button.getAttribute('data-theme-choice')); });
    });

    $('target-minutes').addEventListener('change', function () {
      var minutes = parseFloat($('target-minutes').value);
      if (!(minutes >= 0.5 && minutes <= 30)) {
        setText('target-msg', 'Please enter a number from 0.5 to 30.');
        $('target-minutes').value = String(state.settings.targetSeconds / 60);
        return;
      }
      state.settings.targetSeconds = Math.round(minutes * 60);
      var error = store.saveSettings(state.settings);
      if (state.session) state.session.targetSeconds = state.settings.targetSeconds;
      setText('target-msg', error ? 'Used for now, but could not be saved: ' + error : 'Saved. Goal is now ' + A.formatDuration(state.settings.targetSeconds) + '.');
      render();
    });

    $('btn-copy-log').addEventListener('click', function () {
      if (!navigator.clipboard) return log('Copy not supported here. Take a screenshot instead.');
      navigator.clipboard.writeText(state.logLines.join('\n')).then(
        function () { log('Log copied'); },
        function () { log('Copy failed. Take a screenshot instead.'); });
    });

    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (tab) {
      tab.addEventListener('click', function () { showView(tab.getAttribute('data-view')); });
    });

    setInterval(render, 250);
    window.addEventListener('pagehide', persistDraft);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') persistDraft();
    });
    window.addEventListener('resize', render);

    log('Dashboard loaded. Browser: ' + navigator.userAgent);
    showView((location.hash || '').replace('#', '') || 'dashboard');
    recoverDraft(); // after showView, so its message is not cleared
    renderHistory();
    render();
  }

  init();
})();
