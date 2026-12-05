/* Helpers used by both pages (workout-log.js and workout-graph.js), kept in one place so they can't drift apart.
   Everything here is pure: the unit system and data are passed in, nothing reads page state.
   Load this file before either page's script. */
(function () {
  'use strict';
  var KM_TO_MI = 0.621371, KG_TO_LB = 2.20462, M_TO_FT = 3.28084;
  var UNITS_KEY = 'workout-log-units-v1';
  var E1RM_MAX_REPS = 12; // an estimated 1RM is only trusted for sets of 1 to 12 reps

  function imperial(sys) { return sys === 'imperial'; }

  // Colour themes: accent plus a soft tint and border for light mode. "dark" is the lighter accent used in dark mode.
  var THEME_KEY = 'workout-log-theme-v1';
  var THEMES = [
    { name: "Terracotta", accent: "#b5502f", bg: "#fbe9e2", border: "#e0a68e", dark: "#d9724f" },
    { name: "Fresh Meadow", accent: "#1f9a45", bg: "#d8f2cd", border: "#a1d5b1", dark: "#5ddc7b" },
    { name: "Alpine Lake", accent: "#1976d2", bg: "#d0e6ff", border: "#9ec5ec", dark: "#5aa9ff" },
    { name: "Magenta Night", accent: "#be2b65", bg: "#f8e2eb", border: "#e1a3bb", dark: "#fd558a" },
    { name: "Sunrise Canyon", accent: "#e8590c", bg: "#ffe9d9", border: "#f5b999", dark: "#ff9a50" },
    { name: "Midnight", accent: "#2b3563", bg: "#e6e9f4", border: "#aeb5d5", dark: "#9fb0ff" },
    { name: "Spring Blossom", accent: "#e0426f", bg: "#fddbe6", border: "#f2b0c3", dark: "#ff7aa0" },
    { name: "Deep Ocean", accent: "#016893", bg: "#dcf4fe", border: "#92d6f2", dark: "#00aee9" },
    { name: "Periwinkle", accent: "#5061c3", bg: "#e4e7f6", border: "#aab1da", dark: "#5c9cfe" },
    { name: "Amber Pop", accent: "#b87200", bg: "#fef1dc", border: "#f3ce91", dark: "#ffa914" }
  ];

  window.WorkoutShared = {
    KM_TO_MI: KM_TO_MI, KG_TO_LB: KG_TO_LB, M_TO_FT: M_TO_FT, UNITS_KEY: UNITS_KEY, E1RM_MAX_REPS: E1RM_MAX_REPS,
    // movement patterns for the weekly balance view
    PATTERNS: [
      { id: 'vpush', label: 'Vertical push', short: 'V push', color: '#d9534f' },
      { id: 'hpush', label: 'Horizontal push', short: 'H push', color: '#e8913a' },
      { id: 'vpull', label: 'Vertical pull', short: 'V pull', color: '#2f7a5c' },
      { id: 'hpull', label: 'Horizontal pull', short: 'H pull', color: '#3aa6a0' },
      { id: 'core', label: 'Core', short: 'Core', color: '#8a4fb5' },
      { id: 'legs', label: 'Legs', short: 'Legs', color: '#3061b0' },
      { id: 'mobility', label: 'Mobility', short: 'Mobility', color: '#b58a2f' }
    ],
    // best guess from the name, used when an exercise has no pattern set and is not in the library
    guessPattern: function (name) {
      var n = String(name || '').toLowerCase();
      if (/stretch|mobility|\bcars\b|rotation|cat-?cow|child|pose|slides|angels|couch|pigeon|90\/90|pancake|roller|wrist (rock|conditioning|warm)|shoulder (circle|flexion)|arm circle|leg swing|deep squat/.test(n)) return 'mobility';
      if (/plank|hollow|dragon|l[ -]?sit|leg raise|knee raise|dead bug|bird dog|\bcore\b|crunch|toes.?to.?bar|mountain/.test(n)) return 'core';
      if (/pull-?up|pull up|chin|muscle|scap|dead hang|\bneg\b|archer|soviet|\bwide\b|\bhigh\b|one[ -]?arm|face pull|\bhang\b/.test(n)) return 'vpull';
      if (/\brows?\b|lever|ice cream|human flag/.test(n)) return 'hpull';
      if (/hspu|handstand|pike|\bdips?\b|parallette support|assisted hs/.test(n)) return 'vpush';
      if (/push|planche|tricep|pseudo|\boap\b/.test(n)) return 'hpush';
      if (/squat|lunge|nordic|pistol|calf|glute|bridge|step-?up|\brun|sprint|trail|5k|jump|burpee|\bleg|walk|hike|ruck/.test(n)) return 'legs';
      return '';
    },
    patternOf: function (exObj, name) { return (exObj && exObj.pattern) || window.WorkoutShared.guessPattern(name); },
    // straight-arm skills (planche, levers, handstands, supports) load the elbows and wrists
    guessStraightArm: function (name) {
      var n = String(name || '').toLowerCase();
      if (/\brows?\b|pull|push-?up|hspu|press|shrug/.test(n)) return false;
      return /planche|lever|handstand|human flag|maltese|iron cross|l[ -]?sit|support hold/.test(n);
    },
    isStraightArm: function (exObj, name) {
      if (exObj && exObj.straightArm !== undefined) return !!exObj.straightArm;
      return window.WorkoutShared.guessStraightArm(name);
    },
    // reps/seconds of a set for bests and progression; a set flagged "form broke" does not count
    // a band-assisted set (flagged, or logged with negative weight) is its own load: it never counts as an unassisted best
    isAssisted: function (s) { return !!s && typeof s === 'object' && (s.assisted === true || Number(s.kg) < 0); },
    cleanReps: function (s) { var S = window.WorkoutShared; return s && (s.formBroke || S.isAssisted(s)) ? 0 : S.setReps(s); },
    // weekly straight-arm holding time (last 8 weeks), plus warnings. entries: flat list; isSA(name) -> bool
    straightArmReport: function (entries, isSA, ws, todayISO) {
      var S = window.WorkoutShared;
      function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
      function back(days) { var d = new Date(todayISO + 'T00:00:00'); d.setDate(d.getDate() - days); return iso(d); }
      var base = new Date(S.weekStartISO(todayISO, ws) + 'T00:00:00'), rows = [], idx = {}, i;
      for (i = 7; i >= 0; i--) { var d = new Date(base); d.setDate(d.getDate() - 7 * i); var k = iso(d); idx[k] = rows.length; rows.push({ week: k, sec: 0, sets: 0, hard: 0 }); }
      var cut14 = back(14), cut7 = back(7), days = {}, pain = [], hasData = false;
      entries.forEach(function (e) {
        if (!e || !e.date) return;
        var sa = isSA(e.exercise), r = rows[idx[S.weekStartISO(e.date, ws)]];
        (e.sets || []).forEach(function (s) {
          if (!s || typeof s !== 'object') return;
          if (s.pain && e.date >= cut14) pain.push(e.exercise);
          if (!sa || !r) return;
          hasData = true; r.sets++;
          if (e.isometric) r.sec += (s.reps != null ? Number(s.reps) || 0 : (Number(s.left) || 0) + (Number(s.right) || 0));
          if (Number(s.rpe) >= 9 && e.date >= cut7) r.hard++;
        });
        if (sa && r) { (e.attempts || []).forEach(function (a) { r.sec += Number(a) || 0; }); if (e.date >= cut14) days[e.date] = 1; }
      });
      var flags = [], cur = rows[rows.length - 1], prev = rows.slice(-5, -1);
      var avg = prev.reduce(function (a, r) { return a + r.sec; }, 0) / 4;
      if (avg >= 60 && cur.sec > 1.3 * avg && cur.sec - avg >= 45) flags.push(['warn', 'Straight-arm holding is up ' + Math.round((cur.sec / avg - 1) * 100) + '% on your 4-week average (' + Math.round(cur.sec) + ' s vs ' + Math.round(avg) + ' s). Build up by roughly 10 to 20% a week.']);
      var run = 0, best = 0;
      for (i = 13; i >= 0; i--) { if (days[back(i)]) { run++; if (run > best) best = run; } else run = 0; }
      if (best >= 3) flags.push(['warn', 'Straight-arm work on ' + best + ' days in a row. Leave about 48 hours between hard sessions.']);
      if (pain.length) {
        var uniq = pain.filter(function (x, j) { return pain.indexOf(x) === j; });
        flags.push(['warn', 'Pain flagged on ' + pain.length + (pain.length === 1 ? ' set' : ' sets') + ' in the last 14 days (' + uniq.slice(0, 4).join(', ') + '). Back off those moves for a few days, and get it checked if it lingers.']);
      }
      if (cur.hard >= 3) flags.push(['note', cur.hard + ' straight-arm sets at RPE 9 or more in the last 7 days. Keep most holds around RPE 7 to 8.']);
      if (!flags.length && hasData) flags.push(['ok', 'Straight-arm load looks steady.']);
      return { rows: rows, flags: flags, hasData: hasData, avg: avg };
    },
    // remembers which sections are folded up or open (this browser only)
    ui: (function () {
      var KEY = 'workout-log-ui-v1';
      function all() { try { var o = JSON.parse(localStorage.getItem(KEY)); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
      function get(k, d) { var o = all(); return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : d; }
      function set(k, v) { var o = all(); o[k] = v; try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } }
      // a <details> element keeps its open or closed state
      function details(el, key) { if (!el) return; var v = get(key); if (typeof v === 'boolean') el.open = v; el.addEventListener('toggle', function () { set(key, el.open); }); }
      // a chevron button that folds a section up and down
      function collapse(btn, body, key) {
        if (!btn || !body) return;
        function apply(c) {
          body.classList.toggle('hidden', c);
          btn.innerHTML = '<i class="fa-solid fa-chevron-' + (c ? 'right' : 'down') + '" aria-hidden="true"></i>';
          btn.title = c ? 'Expand' : 'Collapse';
          btn.setAttribute('aria-label', (c ? 'Expand' : 'Collapse') + ' section');
          btn.setAttribute('aria-expanded', String(!c));
        }
        apply(!!get(key, false));
        btn.onclick = function () { var c = !body.classList.contains('hidden'); apply(c); set(key, c); };
      }
      return { KEY: KEY, get: get, set: set, details: details, collapse: collapse };
    })(),
    // the look of both pages: glass on or off, and the background behind everything (preset gradient or your own picture)
    look: (function () {
      var KEY = 'workout-log-look-v1', IMG_KEY = 'workout-log-bg-image-v1';
      var PRESETS = [
        { id: 'glow', name: 'Theme glow', css: '' },
        { id: 'aurora', name: 'Aurora', css: 'radial-gradient(60% 40% at 85% 12%, rgba(255,255,255,0.28), transparent 70%), linear-gradient(135deg, #00c9a7 0%, #4f46e5 55%, #c026d3 100%)' },
        { id: 'sunset', name: 'Sunset', css: 'radial-gradient(60% 40% at 15% 10%, rgba(255,255,255,0.3), transparent 70%), linear-gradient(135deg, #ffb347 0%, #ff5f6d 50%, #845ec2 100%)' },
        { id: 'ocean', name: 'Deep ocean', css: 'radial-gradient(60% 40% at 80% 10%, rgba(255,255,255,0.25), transparent 70%), linear-gradient(160deg, #0a3d62 0%, #0097c7 58%, #7be0e8 100%)' },
        { id: 'neon', name: 'Neon night', css: 'radial-gradient(55% 40% at 85% 85%, rgba(253,40,107,0.55), transparent 70%), radial-gradient(50% 40% at 10% 12%, rgba(92,156,254,0.4), transparent 70%), linear-gradient(145deg, #1b2038 0%, #2d2b5c 100%)' },
        { id: 'meadow', name: 'Meadow', css: 'radial-gradient(60% 40% at 80% 10%, rgba(255,255,255,0.28), transparent 70%), linear-gradient(150deg, #134e4a 0%, #2f9e6e 58%, #d9f99d 100%)' },
        { id: 'graphite', name: 'Graphite', css: 'radial-gradient(60% 40% at 20% 10%, rgba(255,255,255,0.22), transparent 70%), linear-gradient(160deg, #1f2937 0%, #4b5563 60%, #9ca3af 100%)' },
        { id: 'none', name: 'Plain', css: '' }
      ];
      function defaults() { return { glass: true, bg: 'glow', blur: 0, dim: 0.15 }; }
      function read() {
        try { var o = JSON.parse(localStorage.getItem(KEY)); return Object.assign(defaults(), o && typeof o === 'object' && !Array.isArray(o) ? o : {}); } catch (e) { return defaults(); }
      }
      function write(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* ignore */ } }
      function image() { try { return localStorage.getItem(IMG_KEY) || ''; } catch (e) { return ''; } }
      function ensure() {
        var el = document.getElementById('appBackdrop');
        if (!el) { el = document.createElement('div'); el.id = 'appBackdrop'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = '<div class="bd-layer"></div><div class="bd-dim"></div>'; document.body.insertBefore(el, document.body.firstChild); }
        return el;
      }
      function apply() {
        var s = read(), root = document.documentElement;
        root.classList.toggle('glass', !!s.glass);
        if (!document.body) return s;
        var el = ensure(), layer = el.firstChild, bg = s.bg, css = '', img = '';
        if (bg === 'image') { img = image(); if (!img) bg = 'glow'; }
        if (bg === 'none') { el.style.display = 'none'; return s; }
        el.style.display = '';
        if (bg === 'image') css = 'url("' + img + '")';
        else { var p = PRESETS.filter(function (x) { return x.id === bg; })[0]; css = p && p.css ? p.css : ''; }
        layer.className = 'bd-layer' + (css ? '' : ' bd-glow');
        layer.style.backgroundImage = css;
        el.style.setProperty('--bd-blur', (+s.blur || 0) + 'px');
        el.style.setProperty('--bd-dim', String(+s.dim || 0));
        return s;
      }
      return {
        KEY: KEY, IMG_KEY: IMG_KEY, PRESETS: PRESETS, get: read, image: image, apply: apply,
        set: function (patch) { var o = Object.assign(read(), patch); write(o); apply(); return o; },
        setImage: function (dataUrl) { localStorage.setItem(IMG_KEY, dataUrl); },   // throws when the browser is out of space
        clearImage: function () { try { localStorage.removeItem(IMG_KEY); } catch (e) { /* ignore */ } }
      };
    })(),
    WEEK_KEY: 'workout-log-weekstart-v1',
    // 1 = weeks start on Monday (default), 0 = Sunday; used by both pages
    loadWeekStart: function () {
      try { var v = localStorage.getItem('workout-log-weekstart-v1'); if (v === '0' || v === '1') return +v; } catch (e) { /* ignore */ }
      return 1;
    },
    weekStartISO: function (dateStr, ws) {
      var d = new Date(dateStr + 'T00:00:00');
      d.setDate(d.getDate() - ((d.getDay() - ws + 7) % 7));
      return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    },
    COLOR_PALETTE: ['#b5502f', '#2f7a5c', '#3061b0', '#8a4fb5', '#b58a2f', '#2f9cb5', '#b52f74', '#5c8a2f'],
    DISTANCE_CATEGORY_PATTERN: /run|walk|ruck|jog|hike/i,

    // ---- colour theme (used by both pages so they always match) ----
    THEME_KEY: THEME_KEY,
    THEMES: THEMES,
    loadTheme: function () {
      try {
        var n = parseInt(localStorage.getItem(THEME_KEY), 10);
        if (!isNaN(n) && THEMES[n]) return n;
      } catch (e) { /* ignore */ }
      return 0;
    },
    // text colour for use ON an accent colour: white unless the accent is too light for it
    onAccent: function (hex) {
      function lum(h) { var c = [1, 3, 5].map(function (i) { var v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
      return (1.05 / (lum(hex) + 0.05)) >= 3 ? '#ffffff' : '#16140f';
    },
    applyTheme: function (idx, mode) {
      var t = THEMES[idx] || THEMES[0], root = document.documentElement.style;
      var accent = (mode === 'dark' && t.dark) ? t.dark : t.accent;
      root.setProperty('--accent', accent);
      root.setProperty('--on-accent', window.WorkoutShared.onAccent(accent));
      if (mode === 'dark') {
        // pastel tints read poorly on a dark surface, so use a translucent wash of the accent itself
        root.setProperty('--accent-bg', accent + '2a');
        root.setProperty('--accent-border', accent + '70');
      } else {
        root.setProperty('--accent-bg', t.bg);
        root.setProperty('--accent-border', t.border);
      }
    },

    // ---- units (sys is 'metric' or 'imperial'; only the shown number changes, stored values stay km / kg / m) ----
    loadUnits: function () {
      try {
        var saved = localStorage.getItem(UNITS_KEY);
        if (saved === 'metric' || saved === 'imperial') return saved;
      } catch (e) { /* ignore */ }
      return 'metric';
    },
    distanceUnitLabel: function (sys) { return imperial(sys) ? 'mi' : 'km'; },
    weightUnitLabel: function (sys) { return imperial(sys) ? 'lb' : 'kg'; },
    elevationUnitLabel: function (sys) { return imperial(sys) ? 'ft' : 'm'; },
    kmToDisplay: function (sys, km) { return imperial(sys) ? km * KM_TO_MI : km; },
    kgToDisplay: function (sys, kg) { return imperial(sys) ? kg * KG_TO_LB : kg; },
    mToDisplay: function (sys, m) { return imperial(sys) ? m * M_TO_FT : m; },

    // ---- formatting ----
    round2: function (n) { return Math.round(n * 100) / 100; },
    formatDuration: function (totalMinutes) {
      if (totalMinutes == null || isNaN(totalMinutes)) return '';
      var h = Math.floor(totalMinutes / 60), m = totalMinutes % 60;
      return h > 0 ? h + 'h' + String(m).padStart(2, '0') + 'm' : m + 'm';
    },
    // minutes per distance unit -> "M:SS"
    formatPace: function (minutesPerUnit) {
      if (minutesPerUnit == null || !isFinite(minutesPerUnit) || minutesPerUnit <= 0) return null;
      var mins = Math.floor(minutesPerUnit), secs = Math.round((minutesPerUnit - mins) * 60);
      if (secs === 60) { secs = 0; mins += 1; }
      return mins + ':' + String(secs).padStart(2, '0');
    },
    paceForEntry: function (sys, entry) {
      if (!entry || entry.distance == null || entry.distance <= 0 || entry.timeMinutes == null) return null;
      return window.WorkoutShared.formatPace(entry.timeMinutes / window.WorkoutShared.kmToDisplay(sys, entry.distance));
    },
    // safe for text and for attribute values (quotes are escaped too)
    escapeHtml: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    },
    // exercise names compared loosely: case, spaces, punctuation, "tucked" vs "tuck" and a plural s are ignored
    exKey: function (n) { return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/tucked/g, 'tuck').replace(/s$/, ''); },
    // today as YYYY-MM-DD in local time
    todayISO: function () { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); },
    isDistanceCategoryName: function (cat) { return /run|walk|ruck|jog|hike/i.test(cat || ''); },

    // ---- strength maths ----
    // Reps of one set. For left/right sets, the weaker side, to stay conservative.
    // Also accepts the oldest format, where a set was just a number.
    setReps: function (s) {
      if (s == null) return 0;
      if (typeof s !== 'object') { var n0 = Number(s); return isNaN(n0) ? 0 : n0; }
      if (s.left !== undefined) return Math.min(Number(s.left) || 0, Number(s.right) || 0);
      var n = Number(s.reps);
      return isNaN(n) ? 0 : n;
    },
    // Epley on the TOTAL load (bodyweight + added), minus bodyweight = estimated 1RM of the added load.
    // With no bodyweight (0) this is plain Epley on the added weight. A single rep is just the load itself.
    est1rmAdded: function (bwKg, addedKg, reps) {
      if (!(addedKg > 0) || reps < 1 || reps > E1RM_MAX_REPS) return null;
      if (reps === 1) return addedKg;
      return ((bwKg || 0) + addedKg) * (1 + reps / 30) - (bwKg || 0);
    },
    // Latest weigh-in on or before a date from a log sorted oldest to newest; before the first one, the first one.
    bodyweightKgOn: function (sortedLog, dateStr) {
      if (!sortedLog || !sortedLog.length) return null;
      var found = null;
      for (var i = 0; i < sortedLog.length; i++) { if (sortedLog[i].date <= dateStr) found = sortedLog[i]; else break; }
      return found ? { kg: found.kg, approx: false } : { kg: sortedLog[0].kg, approx: true };
    }
  };
  // draw the background as soon as the page body exists
  (function () { function go() { window.WorkoutShared.look.apply(); } if (document.body) go(); else document.addEventListener('DOMContentLoaded', go); })();
})();
