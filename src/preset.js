// Lightroom preset reading: DNG (XMP packet inside the TIFF), .xmp and .lrtemplate.
// Produces a normalized settings object used by the render engine.
'use strict';

const Preset = (() => {
  const HSL_COLORS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'];

  function defaults() {
    return {
      exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
      temp: 0, tint: 0, vibrance: 0, saturation: 0,
      texture: 0, clarity: 0, dehaze: 0,
      sharpness: 0,
      vignette: 0, vigMid: 50, vigFeather: 50, vigRound: 0,
      grain: 0, grainSize: 25, grainRough: 50,
      hslHue: new Array(8).fill(0), hslSat: new Array(8).fill(0), hslLum: new Array(8).fill(0),
      gray: false,
      gradeSh: { h: 0, s: 0, l: 0 }, gradeMid: { h: 0, s: 0, l: 0 },
      gradeHi: { h: 0, s: 0, l: 0 }, gradeGlobal: { h: 0, s: 0, l: 0 },
      gradeBlend: 50, gradeBalance: 0,
      param: { shadows: 0, darks: 0, lights: 0, highlights: 0, s1: 25, s2: 50, s3: 75 },
      curve: null, curveR: null, curveG: null, curveB: null,
    };
  }

  // ---------- byte helpers ----------
  function latin1(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    }
    return s;
  }

  // Find every <x:xmpmeta> packet in a file (DNG/TIFF/JPEG/XMP) and return the one carrying crs: settings.
  function extractXmp(u8) {
    const s = latin1(u8);
    const packets = [];
    let from = 0;
    while (true) {
      const a = s.indexOf('<x:xmpmeta', from);
      if (a < 0) break;
      const b = s.indexOf('</x:xmpmeta>', a);
      if (b < 0) break;
      const end = b + '</x:xmpmeta>'.length;
      packets.push(new TextDecoder('utf-8').decode(u8.subarray(a, end)));
      from = end;
    }
    if (!packets.length) {
      // bare rdf without xmpmeta wrapper
      const a = s.indexOf('<rdf:RDF');
      const b = s.indexOf('</rdf:RDF>');
      if (a >= 0 && b > a) packets.push(new TextDecoder('utf-8').decode(u8.subarray(a, b + 10)));
    }
    packets.sort((p, q) => (q.match(/crs:/g) || []).length - (p.match(/crs:/g) || []).length);
    return packets[0] || null;
  }

  // ---------- XMP -> raw key/value ----------
  function parseXmp(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid XMP');
    const raw = {};
    const descs = Array.from(doc.getElementsByTagName('rdf:Description'))
      .filter((d) => d.parentElement && d.parentElement.tagName === 'rdf:RDF');
    for (const d of descs) {
      for (const attr of Array.from(d.attributes)) {
        if (attr.name.startsWith('crs:')) raw[attr.name.slice(4)] = attr.value;
      }
      for (const el of Array.from(d.children)) {
        if (!el.tagName.startsWith('crs:')) continue;
        const key = el.tagName.slice(4);
        const seq = el.getElementsByTagName('rdf:Seq')[0];
        const alt = el.getElementsByTagName('rdf:Alt')[0];
        if (seq) raw[key] = Array.from(seq.getElementsByTagName('rdf:li')).map((li) => li.textContent.trim());
        else if (alt) { const li = alt.getElementsByTagName('rdf:li')[0]; raw[key] = li ? li.textContent.trim() : ''; }
        else if (!el.children.length) raw[key] = el.textContent.trim();
      }
    }
    return raw;
  }

  // ---------- .lrtemplate (Lua table) -> raw ----------
  function parseLrTemplate(text) {
    const raw = {};
    const title = text.match(/title\s*=\s*"([^"]*)"/);
    if (title) raw.Name = title[1];
    const sIdx = text.indexOf('settings');
    const body = sIdx >= 0 ? text.slice(sIdx) : text;
    const reNum = /([A-Za-z0-9_]+)\s*=\s*(-?[0-9.]+|true|false|"[^"]*")\s*,/g;
    let m;
    while ((m = reNum.exec(body))) {
      let v = m[2];
      if (v.startsWith('"')) v = v.slice(1, -1);
      if (!(m[1] in raw)) raw[m[1]] = v;
    }
    const reArr = /(ToneCurvePV2012(?:Red|Green|Blue)?)\s*=\s*\{([^}]*)\}/g;
    while ((m = reArr.exec(body))) {
      const nums = m[2].split(',').map((x) => parseFloat(x)).filter((x) => !isNaN(x));
      const pts = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push(`${nums[i]}, ${nums[i + 1]}`);
      raw[m[1]] = pts;
    }
    return raw;
  }

  // ---------- raw -> normalized ----------
  const num = (v, d = 0) => {
    if (v === undefined || v === null || v === '') return d;
    const n = parseFloat(String(v).replace(',', '.'));
    return isNaN(n) ? d : n;
  };
  const pick = (raw, ...keys) => { for (const k of keys) if (raw[k] !== undefined) return raw[k]; return undefined; };

  function parseCurve(arr) {
    if (!Array.isArray(arr) || arr.length < 2) return null;
    const pts = arr.map((s) => String(s).split(',').map((x) => parseFloat(x)))
      .filter((p) => p.length >= 2 && !isNaN(p[0]) && !isNaN(p[1]))
      .map(([x, y]) => [x / 255, y / 255]);
    if (pts.length < 2) return null;
    const identity = pts.every(([x, y]) => Math.abs(x - y) < 1e-3);
    return identity ? null : pts;
  }

  function normalize(raw) {
    const s = defaults();
    s.exposure = num(pick(raw, 'Exposure2012', 'Exposure'));
    s.contrast = num(pick(raw, 'Contrast2012', 'Contrast'));
    s.highlights = num(pick(raw, 'Highlights2012', 'HighlightRecovery'));
    s.shadows = num(pick(raw, 'Shadows2012', 'FillLight'));
    s.whites = num(raw.Whites2012);
    s.blacks = num(raw.Blacks2012);
    s.vibrance = num(raw.Vibrance);
    s.saturation = num(raw.Saturation);
    s.texture = num(raw.Texture);
    s.clarity = num(pick(raw, 'Clarity2012', 'Clarity'));
    s.dehaze = num(raw.Dehaze);
    // DNG presets carry raw-default sharpening (40); a JPEG is already sharpened, so keep it gentle.
    s.sharpness = num(raw.Sharpness) * 0.5;

    // White balance: incremental (JPEG presets) or absolute Kelvin (raw/DNG presets)
    if (raw.IncrementalTemperature !== undefined || raw.IncrementalTint !== undefined) {
      s.temp = num(raw.IncrementalTemperature);
      s.tint = num(raw.IncrementalTint);
    } else if (raw.Temperature !== undefined && !/as shot|auto/i.test(String(raw.WhiteBalance || 'Custom'))) {
      const k = num(raw.Temperature, 5500);
      s.temp = Math.max(-100, Math.min(100, (1e6 / 5500 - 1e6 / k) * 0.6));
      s.tint = Math.max(-100, Math.min(100, num(raw.Tint) * 0.66));
    }

    HSL_COLORS.forEach((c, i) => {
      s.hslHue[i] = num(raw['HueAdjustment' + c]);
      s.hslSat[i] = num(raw['SaturationAdjustment' + c]);
      s.hslLum[i] = num(raw['LuminanceAdjustment' + c]);
    });

    if (String(raw.ConvertToGrayscale).toLowerCase() === 'true') {
      s.gray = true;
      HSL_COLORS.forEach((c, i) => {
        s.hslLum[i] = num(raw['GrayMixer' + c]);
        s.hslSat[i] = 0; s.hslHue[i] = 0;
      });
    }

    s.gradeSh = { h: num(raw.SplitToningShadowHue), s: num(raw.SplitToningShadowSaturation), l: num(raw.ColorGradeShadowLum) };
    s.gradeHi = { h: num(raw.SplitToningHighlightHue), s: num(raw.SplitToningHighlightSaturation), l: num(raw.ColorGradeHighlightLum) };
    s.gradeMid = { h: num(raw.ColorGradeMidtoneHue), s: num(raw.ColorGradeMidtoneSat), l: num(raw.ColorGradeMidtoneLum) };
    s.gradeGlobal = { h: num(raw.ColorGradeGlobalHue), s: num(raw.ColorGradeGlobalSat), l: num(raw.ColorGradeGlobalLum) };
    s.gradeBlend = num(raw.ColorGradeBlending, 50);
    s.gradeBalance = num(raw.SplitToningBalance);

    s.param = {
      shadows: num(raw.ParametricShadows), darks: num(raw.ParametricDarks),
      lights: num(raw.ParametricLights), highlights: num(raw.ParametricHighlights),
      s1: num(raw.ParametricShadowSplit, 25), s2: num(raw.ParametricMidtoneSplit, 50), s3: num(raw.ParametricHighlightSplit, 75),
    };
    s.curve = parseCurve(raw.ToneCurvePV2012 || raw.ToneCurve);
    s.curveR = parseCurve(raw.ToneCurvePV2012Red);
    s.curveG = parseCurve(raw.ToneCurvePV2012Green);
    s.curveB = parseCurve(raw.ToneCurvePV2012Blue);

    s.vignette = num(raw.PostCropVignetteAmount);
    s.vigMid = num(raw.PostCropVignetteMidpoint, 50);
    s.vigFeather = num(raw.PostCropVignetteFeather, 50);
    s.vigRound = num(raw.PostCropVignetteRoundness);
    s.grain = num(raw.GrainAmount);
    s.grainSize = num(raw.GrainSize, 25);
    s.grainRough = num(raw.GrainFrequency, 50);
    return s;
  }

  function countAdjustments(s) {
    const d = defaults();
    let n = 0;
    for (const k of Object.keys(d)) {
      if (typeof d[k] === 'number' && Math.abs(s[k] - d[k]) > 1e-6) n++;
    }
    n += s.hslHue.concat(s.hslSat, s.hslLum).filter((v) => v !== 0).length;
    if (s.curve || s.curveR || s.curveG || s.curveB) n++;
    if (s.gradeSh.s || s.gradeHi.s || s.gradeMid.s || s.gradeGlobal.s) n++;
    if (s.gray) n++;
    return n;
  }

  // Parse one file. Returns {name, group, settings} or throws.
  function fromFile(fileName, bytes, group) {
    const ext = fileName.split('.').pop().toLowerCase();
    let raw;
    if (ext === 'lrtemplate') {
      raw = parseLrTemplate(new TextDecoder('utf-8').decode(bytes));
    } else {
      const xml = extractXmp(bytes);
      if (!xml) throw new Error('No Lightroom settings found in this file');
      raw = parseXmp(xml);
    }
    const settings = normalize(raw);
    if (countAdjustments(settings) === 0) throw new Error('This file has no Lightroom adjustments');
    const baseName = fileName.replace(/\.[^.]+$/, '');
    const name = (ext !== 'dng' && raw.Name) ? raw.Name : baseName;
    return { name, group: group || raw.Group || 'Imported', settings };
  }

  function hasSettings(bytes) {
    const xml = extractXmp(bytes);
    if (!xml) return false;
    try { return countAdjustments(normalize(parseXmp(xml))) > 2; } catch { return false; }
  }

  // Scale a settings object by preset "Amount" (0..2). Hues/positions are not scaled.
  function scale(s, a) {
    const o = JSON.parse(JSON.stringify(s));
    const keys = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temp', 'tint',
      'vibrance', 'saturation', 'texture', 'clarity', 'dehaze', 'sharpness', 'vignette', 'grain'];
    for (const k of keys) o[k] = s[k] * a;
    o.hslHue = s.hslHue.map((v) => v * a);
    o.hslSat = s.hslSat.map((v) => v * a);
    o.hslLum = s.hslLum.map((v) => v * a);
    for (const g of ['gradeSh', 'gradeMid', 'gradeHi', 'gradeGlobal']) { o[g].s = s[g].s * a; o[g].l = s[g].l * a; }
    for (const k of ['shadows', 'darks', 'lights', 'highlights']) o.param[k] = s.param[k] * a;
    o.grayAmt = s.gray ? Math.min(1, a) : 0; // partial B&W below 100 %
    return o;
  }

  return { defaults, fromFile, hasSettings, scale, countAdjustments, extractXmp, parseXmp, normalize };
})();
