/*
 * Session history, settings and CSV export.
 * Uses LocalStorage. If LocalStorage is blocked or full, the page keeps working
 * and the data lives only in memory until the page closes (reported to the user).
 */
(function (root) {
  'use strict';

  var KEYS = {
    sessions: 'smartbrush.sessions.v1',
    draft: 'smartbrush.draft.v1',
    settings: 'smartbrush.settings.v1',
    corrupt: 'smartbrush.sessions.corrupt-backup'
  };
  var MAX_SESSIONS = 200;
  var DEFAULT_SETTINGS = { theme: 'system', targetSeconds: 120 };

  function validSession(s) {
    return s && typeof s === 'object' && typeof s.id === 'string' &&
      typeof s.startedAt === 'number' && typeof s.activeSeconds === 'number' &&
      typeof s.events === 'number';
  }

  /* storage: window.localStorage, a fake for tests, or null. */
  function createStore(storage) {
    var memory = {};
    var persistent = !!storage;

    if (storage) {
      try {
        storage.setItem('smartbrush.probe', '1');
        storage.removeItem('smartbrush.probe');
      } catch (error) {
        persistent = false;
      }
    }

    function read(key) {
      if (persistent) {
        try {
          return storage.getItem(key);
        } catch (error) {
          persistent = false;
        }
      }
      return key in memory ? memory[key] : null;
    }

    // Returns null on success, or an error message.
    function write(key, value) {
      memory[key] = value;
      if (!persistent) return 'Browser storage is unavailable. Data is kept only until this page closes.';
      try {
        storage.setItem(key, value);
        return null;
      } catch (error) {
        return 'Browser storage is full or blocked. Data is kept only until this page closes.';
      }
    }

    function remove(key) {
      delete memory[key];
      if (persistent) {
        try { storage.removeItem(key); } catch (error) { /* ignore */ }
      }
    }

    function loadSessions() {
      var raw = read(KEYS.sessions);
      if (raw === null) return { sessions: [], error: null };
      try {
        var parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) throw new Error('not a list');
        return { sessions: parsed.filter(validSession), error: null };
      } catch (error) {
        write(KEYS.corrupt, raw); // keep the damaged text instead of destroying it
        remove(KEYS.sessions);
        return { sessions: [], error: 'Saved history was damaged and could not be read. A backup copy was kept.' };
      }
    }

    function storeSessions(sessions) {
      return write(KEYS.sessions, JSON.stringify(sessions));
    }

    function toRecord(session) {
      var copy = JSON.parse(JSON.stringify(session));
      delete copy.prev;
      return copy;
    }

    return {
      isPersistent: function () { return persistent; },
      loadSessions: loadSessions,

      /* Newest first. Returns {ok, error}. */
      addSession: function (session) {
        var list = loadSessions().sessions.filter(function (s) { return s.id !== session.id; });
        list.unshift(toRecord(session));
        if (list.length > MAX_SESSIONS) list.length = MAX_SESSIONS;
        var error = storeSessions(list);
        return { ok: !error, error: error };
      },

      removeSession: function (id) {
        var list = loadSessions().sessions.filter(function (s) { return s.id !== id; });
        var error = storeSessions(list);
        return { ok: !error, error: error };
      },

      clearSessions: function () {
        remove(KEYS.sessions);
        remove(KEYS.corrupt);
      },

      saveDraft: function (session) {
        return write(KEYS.draft, JSON.stringify(toRecord(session)));
      },
      loadDraft: function () {
        var raw = read(KEYS.draft);
        if (raw === null) return null;
        try {
          var draft = JSON.parse(raw);
          return validSession(draft) ? draft : null;
        } catch (error) {
          return null;
        }
      },
      clearDraft: function () { remove(KEYS.draft); },

      loadSettings: function () {
        var settings = { theme: DEFAULT_SETTINGS.theme, targetSeconds: DEFAULT_SETTINGS.targetSeconds };
        try {
          var raw = read(KEYS.settings);
          var saved = raw ? JSON.parse(raw) : {};
          if (['system', 'light', 'dark'].indexOf(saved.theme) >= 0) settings.theme = saved.theme;
          if (typeof saved.targetSeconds === 'number' && saved.targetSeconds >= 30 && saved.targetSeconds <= 1800) {
            settings.targetSeconds = saved.targetSeconds;
          }
        } catch (error) { /* use defaults */ }
        return settings;
      },
      saveSettings: function (settings) {
        return write(KEYS.settings, JSON.stringify(settings));
      }
    };
  }

  /* ---------- CSV ---------- */

  var CSV_COLUMNS = [
    ['session_id', function (s) { return s.id; }],
    ['started_at', function (s) { return iso(s.startedAt); }],
    ['ended_at', function (s) { return iso(s.endedAt); }],
    ['status', function (s) { return s.status; }],
    ['incomplete_reasons', function (s) { return (s.reasons || []).join('; '); }],
    ['target_seconds', function (s) { return s.targetSeconds; }],
    ['active_seconds_device_timer', function (s) { return s.activeSeconds; }],
    ['progress_percent', function (s) { return round(s.targetSeconds > 0 ? Math.min(100, s.activeSeconds / s.targetSeconds * 100) : 0, 1); }],
    ['movement_events', function (s) { return s.events; }],
    ['samples_received', function (s) { return s.samples; }],
    ['max_fsr_raw_adc', function (s) { return s.maxFsr; }],
    ['avg_fsr_raw_adc_estimate', function (s) { return s.samples ? round(s.sumFsr / s.samples, 1) : null; }],
    ['high_pressure_episodes', function (s) { return s.highEpisodes; }],
    ['high_pressure_seconds_estimate', function (s) { return round(s.highMs / 1000, 1); }],
    ['observed_seconds', function (s) { return round(s.observedMs / 1000, 1); }],
    ['bluetooth_disconnections', function (s) { return s.disconnections; }],
    ['missing_data_gaps', function (s) { return s.gaps; }],
    ['esp32_counter_resets', function (s) { return s.resets; }]
  ];

  function iso(ms) {
    return typeof ms === 'number' && isFinite(ms) ? new Date(ms).toISOString() : null;
  }

  function round(value, digits) {
    var factor = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
  }

  // Text is always quoted. Text starting with = + - @ is defused so a
  // spreadsheet cannot run it as a formula.
  function csvCell(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') return isFinite(value) ? String(value) : '';
    var text = String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function toCsv(sessions) {
    var lines = [CSV_COLUMNS.map(function (c) { return c[0]; }).join(',')];
    sessions.forEach(function (session) {
      lines.push(CSV_COLUMNS.map(function (c) { return csvCell(c[1](session)); }).join(','));
    });
    return lines.join('\r\n') + '\r\n';
  }

  var api = {
    KEYS: KEYS,
    MAX_SESSIONS: MAX_SESSIONS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    createStore: createStore,
    toCsv: toCsv,
    csvCell: csvCell
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SmartBrushStorage = api;
})(typeof window !== 'undefined' ? window : globalThis);
