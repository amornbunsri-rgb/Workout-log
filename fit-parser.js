/* Reads a Garmin / Zepp / Amazfit .fit activity file in the browser (no libraries, works offline).
   Only what the workout log needs: running activities, laps, heart rate, calories, cadence, ascent.
   Exposes window.FitParser.parseRun(arrayBuffer) -> { startedAt, date, timeMinutes, distance, elevation,
   variation, avgHr, maxHr, calories, cadence, laps:[{ distance, seconds, avgHr, cadence, ascent }] } or null. */
(function (root) {
  'use strict';
  var FIT_EPOCH = 631065600;            // 1989-12-31T00:00:00Z as Unix seconds
  var MSG_SESSION = 18, MSG_LAP = 19, MSG_ACTIVITY = 34;
  var SPORT_RUNNING = 1;
  var SUB_SPORT_NAMES = { 0: 'Free run', 2: 'Free run', 3: 'Trail', 4: 'Track' }; // FIT sub_sport enum; anything else -> Free run
  var TS_FIELD = 253;

  // size in bytes of each FIT base type (lower 5 bits of the type byte)
  var BASE = { 0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 7: 1, 8: 4, 9: 8, 10: 1, 11: 2, 12: 4, 13: 1, 14: 8, 15: 8, 16: 8 };

  function readScalar(dv, pos, size, base, little) {
    var signed = base === 1 || base === 3 || base === 5 || base === 14;
    var v;
    if (size === 1) v = signed ? dv.getInt8(pos) : dv.getUint8(pos);
    else if (size === 2) v = signed ? dv.getInt16(pos, little) : dv.getUint16(pos, little);
    else if (size === 4) v = signed ? dv.getInt32(pos, little) : dv.getUint32(pos, little);
    else if (size === 8) { var hi = little ? dv.getUint32(pos + 4, true) : dv.getUint32(pos, false); var lo = little ? dv.getUint32(pos, true) : dv.getUint32(pos + 4, false); v = hi * 4294967296 + lo; }
    else return null;
    if (base === 8 || base === 9) v = size === 4 ? dv.getFloat32(pos, little) : dv.getFloat64(pos, little);
    // "invalid" marker: all bits set (the value FIT uses for "no data")
    if (!(base === 8 || base === 9) && (v === 255 || v === 65535 || v === 4294967295 || v === -1)) return null;
    return v;
  }

  function parseFit(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf);
    if (u8.length < 14 || String.fromCharCode(u8[8], u8[9], u8[10], u8[11]) !== '.FIT') throw new Error('That is not a .fit file');
    var hdrSize = u8[0];
    var dataEnd = Math.min(u8.length, hdrSize + dv.getUint32(4, true));
    var defs = {}, out = { session: null, laps: [], activity: null };
    var pos = hdrSize, lastTs = null;

    while (pos < dataEnd) {
      var rh = u8[pos++], local, ts = null, isDef = false, isDev = false, offsetTs = null;
      if (rh & 0x80) {                              // compressed timestamp header: a data message
        local = (rh >> 5) & 0x03; offsetTs = rh & 0x1F;
        if (lastTs !== null) { var t = (lastTs & ~0x1F) + offsetTs; if (offsetTs < (lastTs & 0x1F)) t += 0x20; lastTs = t; ts = t; }
      } else {
        isDef = (rh & 0x40) !== 0; isDev = (rh & 0x20) !== 0; local = rh & 0x0F;
      }
      if (isDef) {
        pos++;                                      // reserved byte
        var little = u8[pos++] === 0;
        var gnum = little ? dv.getUint16(pos, true) : dv.getUint16(pos, false); pos += 2;
        var n = u8[pos++], fields = [], devSize = 0;
        for (var i = 0; i < n; i++) { fields.push({ num: u8[pos], size: u8[pos + 1], base: u8[pos + 2] & 0x1F }); pos += 3; }
        if (isDev) { var dn = u8[pos++]; for (var j = 0; j < dn; j++) { devSize += u8[pos + 1]; pos += 3; } }
        defs[local] = { gnum: gnum, little: little, fields: fields, devSize: devSize };
        continue;
      }
      var def = defs[local];
      if (!def) break;                              // corrupt file: stop reading
      var f = {}, p = pos;
      for (var k = 0; k < def.fields.length; k++) {
        var fd = def.fields[k], elem = BASE[fd.base] || 1, val = null;
        if (fd.base === 7) { var s = ''; for (var q = 0; q < fd.size; q++) { var c = u8[p + q]; if (!c) break; s += String.fromCharCode(c); } val = s; }
        else if (fd.size === elem) val = readScalar(dv, p, fd.size, fd.base, def.little);
        f[fd.num] = val;
        p += fd.size;
      }
      p += def.devSize;
      pos = p;
      if (ts !== null) f[TS_FIELD] = ts;
      else if (f[TS_FIELD] != null) lastTs = f[TS_FIELD];
      if (def.gnum === MSG_SESSION && !out.session) out.session = f;
      else if (def.gnum === MSG_LAP) out.laps.push(f);
      else if (def.gnum === MSG_ACTIVITY && !out.activity) out.activity = f;
    }
    return out;
  }

  function parseRun(buf) {
    var r = parseFit(buf), s = r.session;
    if (!s || s[5] !== SPORT_RUNNING) return null;
    var dist = s[9] != null ? s[9] / 100000 : 0;              // FIT stores centimetres x100 -> km
    var localSec = r.activity && r.activity[5] != null ? r.activity[5] : (s[2] + 25200);   // watch local clock
    var startedAtUtc = (s[2] + FIT_EPOCH) * 1000;
    var d = new Date((localSec + FIT_EPOCH) * 1000);           // UTC getters below give the watch's local date
    var date = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    var laps = r.laps.map(function (l) {
      return {
        distance: l[9] != null ? l[9] / 100000 : null,
        seconds: l[8] != null ? Math.round(l[8] / 1000) : null,
        avgHr: l[15] != null ? l[15] : null,
        cadence: l[17] != null ? l[17] : null,
        ascent: l[21] != null ? l[21] : null
      };
    });
    return {
      startedAt: startedAtUtc,
      date: date,
      timeMinutes: s[8] != null ? Math.round(s[8] / 60000) : null,
      distance: dist,
      elevation: s[22] != null ? s[22] : null,
      variation: SUB_SPORT_NAMES[s[6]] || 'Free run',
      avgHr: s[16] != null ? s[16] : null,
      maxHr: s[17] != null ? s[17] : null,
      calories: s[11] != null ? s[11] : null,
      cadence: s[18] != null ? s[18] * 2 : null,            // FIT stores one leg; steps per minute = 2 x
      laps: laps
    };
  }

  var api = { parseRun: parseRun, parseFit: parseFit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FitParser = api;
})(typeof window !== 'undefined' ? window : this);
