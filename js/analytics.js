/*
 * Dashboard-side session maths. Pure functions: no screen, no Bluetooth, no clock.
 * Everything comes from packets that were actually received.
 *
 * How a session works
 *  - The ESP32 counters (S = movement events, T = active seconds) count up since
 *    the ESP32 started. A session adds up only the CHANGES between packets that
 *    were received one after another. That is the "baseline" method.
 *  - If the link breaks, or no packet arrives for MAX_GAP_MS, the next packet is
 *    only a new starting point. Nothing from the unobserved time is counted
 *    and the session is marked incomplete.
 *  - If a counter goes backwards the ESP32 restarted. Its counters start at 0
 *    again, so the new values are added, and the session is marked incomplete.
 *  - Identical packets are kept. They are valid consecutive samples.
 *
 * Exact: active seconds (device timer, 1 s steps), movement events, max FSR.
 * Estimates: high-pressure duration (from packet timing), average FSR (over received samples).
 */
(function (root) {
  'use strict';

  var parser = (typeof module !== 'undefined' && module.exports)
    ? require('./parser.js') : root.ToothbrushParser;

  var MAX_GAP_MS = 2000;       // longer silence = missing data
  var STALE_MS = 2000;         // older than this = not live
  var TREND_BUCKET_MS = 5000;  // saved trend keeps the highest FSR of each 5 s
  var TREND_MAX_POINTS = 720;  // = 1 hour
  var DEFAULT_TARGET_SECONDS = 120;

  function snapshot(data, t) {
    return { events: data.events, seconds: data.seconds, high: data.highPressure, t: t };
  }

  /* options: {id, now, targetSeconds, baseline: {data, t} | null}
     baseline = the latest live packet when the session starts. */
  function createSession(options) {
    var session = {
      id: options.id,
      startedAt: options.now,
      endedAt: null,
      status: 'running',        // running | complete | incomplete
      reasons: [],
      targetSeconds: options.targetSeconds || DEFAULT_TARGET_SECONDS,
      prev: null,
      linkLost: false,
      samples: 0,
      sumFsr: 0,
      maxFsr: null,
      events: 0,
      activeSeconds: 0,
      highEpisodes: 0,
      highMs: 0,
      observedMs: 0,
      disconnections: 0,
      gaps: 0,
      gapMs: 0,
      resets: 0,
      lastSampleAt: null,
      trend: []
    };
    if (options.baseline) {
      session.prev = snapshot(options.baseline.data, options.baseline.t);
      if (options.baseline.data.highPressure) session.highEpisodes = 1;
    }
    return session;
  }

  function addTrend(session, fsr, t) {
    var bucket = Math.floor((t - session.startedAt) / TREND_BUCKET_MS);
    if (bucket < 0) bucket = 0;
    var last = session.trend[session.trend.length - 1];
    if (last && last[0] === bucket) {
      if (fsr > last[1]) last[1] = fsr;
    } else if (session.trend.length < TREND_MAX_POINTS) {
      session.trend.push([bucket, fsr]);
    }
  }

  /* data: a parsed packet from ToothbrushParser. t: arrival time in ms. */
  function addSample(session, data, t) {
    if (session.status !== 'running') return;

    session.samples++;
    session.sumFsr += data.fsr;
    if (session.maxFsr === null || data.fsr > session.maxFsr) session.maxFsr = data.fsr;
    session.lastSampleAt = t;
    session.linkLost = false;
    addTrend(session, data.fsr, t);

    var current = snapshot(data, t);
    var prev = session.prev;
    session.prev = current;

    if (!prev) {
      // New starting point: nothing to compare with.
      if (current.high) session.highEpisodes++;
      return;
    }

    var dt = t - prev.t;
    if (dt > MAX_GAP_MS || dt < 0) {
      session.gaps++;
      session.gapMs += Math.max(dt, 0);
      if (current.high) session.highEpisodes++;
      return;
    }

    if (parser.isCounterReset(prev, current)) {
      session.resets++;
      session.events += current.events;
      session.activeSeconds += current.seconds;
    } else {
      session.events += current.events - prev.events;
      session.activeSeconds += current.seconds - prev.seconds;
    }

    session.observedMs += dt;
    // Trapezoid estimate: a packet interval counts as high pressure in proportion
    // to how many of its two end packets were high.
    session.highMs += dt * ((prev.high ? 1 : 0) + (current.high ? 1 : 0)) / 2;
    if (current.high && !prev.high) session.highEpisodes++;
  }

  /* Call when Bluetooth disconnects. */
  function markDisconnected(session) {
    if (session.status !== 'running') return;
    if (!session.linkLost) session.disconnections++;
    session.linkLost = true;
    session.prev = null;
  }

  /* Problems seen so far that make a session incomplete. */
  function issues(session) {
    var list = [];
    if (session.disconnections > 0) {
      list.push('Bluetooth disconnected ' + session.disconnections + (session.disconnections === 1 ? ' time' : ' times'));
    }
    if (session.gaps > 0) {
      list.push('Missing notifications (' + session.gaps + (session.gaps === 1 ? ' gap)' : ' gaps)'));
    }
    if (session.resets > 0) list.push('ESP32 counter reset detected');
    return list;
  }

  /* Closes the session. options.extraReasons: extra text for "incomplete". */
  function finalize(session, t, options) {
    if (session.status !== 'running') return session;
    var reasons = ((options && options.extraReasons) || []).slice();
    if (session.samples === 0) reasons.push('No data received');
    reasons = reasons.concat(issues(session));
    session.endedAt = t;
    session.reasons = reasons;
    session.status = reasons.length ? 'incomplete' : 'complete';
    session.prev = null;
    return session;
  }

  function progressPercent(activeSeconds, targetSeconds) {
    if (!(targetSeconds > 0) || !(activeSeconds >= 0)) return 0;
    return Math.min(100, (activeSeconds / targetSeconds) * 100);
  }

  function summarize(session, now) {
    var end = session.endedAt === null ? now : session.endedAt;
    return {
      activeSeconds: session.activeSeconds,
      events: session.events,
      samples: session.samples,
      maxFsr: session.maxFsr,
      avgFsr: session.samples ? session.sumFsr / session.samples : null,
      highEpisodes: session.highEpisodes,
      estHighSeconds: session.highMs / 1000,
      observedSeconds: session.observedMs / 1000,
      elapsedSeconds: Math.max(0, (end - session.startedAt) / 1000),
      progress: progressPercent(session.activeSeconds, session.targetSeconds)
    };
  }

  /* 'none' = nothing received yet on this connection, 'live', or 'stale'. */
  function freshness(options) {
    if (!options.lastAt) return 'none';
    var fresh = options.connected &&
      options.lastAt >= (options.attemptStartedAt || 0) &&
      options.now - options.lastAt <= (options.staleMs || STALE_MS);
    return fresh ? 'live' : 'stale';
  }

  function formatDuration(totalSeconds) {
    if (typeof totalSeconds !== 'number' || !isFinite(totalSeconds) || totalSeconds < 0) return '—';
    var s = Math.floor(totalSeconds);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    return h > 0 ? h + ':' + pad(m) + ':' + pad(sec) : pad(m) + ':' + pad(sec);
  }

  var api = {
    MAX_GAP_MS: MAX_GAP_MS,
    STALE_MS: STALE_MS,
    TREND_BUCKET_MS: TREND_BUCKET_MS,
    TREND_MAX_POINTS: TREND_MAX_POINTS,
    DEFAULT_TARGET_SECONDS: DEFAULT_TARGET_SECONDS,
    createSession: createSession,
    addSample: addSample,
    markDisconnected: markDisconnected,
    finalize: finalize,
    issues: issues,
    summarize: summarize,
    progressPercent: progressPercent,
    freshness: freshness,
    formatDuration: formatDuration
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SmartBrushAnalytics = api;
})(typeof window !== 'undefined' ? window : globalThis);
