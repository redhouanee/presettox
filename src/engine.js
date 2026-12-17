// GPU render engine (WebGL2). Approximates Lightroom's develop pipeline on 8-bit photos.
'use strict';

const Curves = (() => {
  // Monotone cubic (Fritsch–Carlson) through [[x,y],...] in 0..1
  function monotone(points) {
    const p = points.slice().sort((a, b) => a[0] - b[0]);
    const n = p.length;
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    const d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
      if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    return (x) => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0;
      while (i < n - 2 && x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h;
      const t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }

  function parametric(pr) {
    const s1 = pr.s1 / 100, s2 = pr.s2 / 100, s3 = pr.s3 / 100;
    const bands = [
      [pr.shadows, s1 * 0.55, Math.max(0.08, s1 * 0.6)],
      [pr.darks, (s1 + s2) / 2, Math.max(0.08, (s2 - s1) * 0.75)],
      [pr.lights, (s2 + s3) / 2, Math.max(0.08, (s3 - s2) * 0.75)],
      [pr.highlights, s3 + (1 - s3) * 0.45, Math.max(0.08, (1 - s3) * 0.6)],
    ].filter((b) => b[0]);
    if (!bands.length) return null;
    return (x) => {
      let y = x;
      for (const [amt, c, w] of bands) y += (amt / 100) * 0.16 * Math.exp(-(((x - c) / w) ** 2)) * Math.min(1, 6 * x * (1 - x) + 0.15);
      return Math.min(1, Math.max(0, y));
    };
  }

  // Float32 RGBA LUT, 1024 entries; curves blended by `amount` (0..2)
  function buildLUT(s, amount) {
    const N = 1024, out = new Float32Array(N * 4);
    const par = parametric(s.param);
    const fm = s.curve ? monotone(s.curve) : null;
    const fc = [s.curveR, s.curveG, s.curveB].map((c) => (c ? monotone(c) : null));
    const blend = (x, f) => (f ? x + (f(x) - x) * amount : x);
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1);
      let y = par ? par(x) : x;
      y = blend(y, fm);
      for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.min(1, Math.max(0, blend(y, fc[c])));
      out[i * 4 + 3] = 1;
    }
    return out;
  }

  return { monotone, buildLUT };
})();

const VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
uniform float uFlip;
void main(){
  vUv = aPos * 0.5 + 0.5;
  if (uFlip > 0.5) vUv.y = 1.0 - vUv.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uImg;
uniform sampler2D uLut;
uniform vec2 uSize;
uniform float uMaxLod;
uniform int uMode;          // 0 = edited, 1 = original
uniform float uSplit;       // <0 none, else x position of split (left = original)
uniform float uWbT, uWbTint, uExp, uCon, uHi, uSh, uWh, uBl;
uniform float uTex, uCla, uDeh, uVib, uSat, uSharp, uGray;
uniform float uHH[8];
uniform float uHS[8];
uniform float uHL[8];
uniform vec3 uGS, uGM, uGH, uGG;
uniform float uGBal, uGBlend;
uniform vec4 uVig;          // amount(-1..1), midpoint, feather, roundness (0..1/-1..1)
uniform vec3 uGrain;        // amount, size, roughness (0..1)
uniform float uSeed;
uniform float uGScale;

const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
float luma(vec3 c){ return dot(c, LW); }
vec3 toLin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c){ c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
vec3 hue2rgb(float h){ h = fract(h / 360.0) * 6.0; return clamp(vec3(abs(h - 3.0) - 1.0, 2.0 - abs(h - 2.0), 2.0 - abs(h - 4.0)), 0.0, 1.0); }
vec3 rgb2hsl(vec3 c){
  float mx = max(max(c.r, c.g), c.b), mn = min(min(c.r, c.g), c.b);
  float l = (mx + mn) * 0.5, d = mx - mn, h = 0.0, s = 0.0;
  if (d > 1e-5) {
    s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn);
    if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h *= 60.0;
  }
  return vec3(h, s, l);
}
vec3 hsl2rgb(vec3 hsl){ float C = (1.0 - abs(2.0 * hsl.z - 1.0)) * hsl.y; return (hue2rgb(hsl.x) - 0.5) * C + hsl.z; }
vec2 tuv(vec2 uv){ return vec2(uv.x, 1.0 - uv.y); }
float blurL(vec2 uv, float lod){
  lod = clamp(lod, 0.0, uMaxLod);
  vec2 d = exp2(lod) / uSize;
  float s = luma(textureLod(uImg, uv, lod).rgb) * 0.36;
  s += luma(textureLod(uImg, uv + vec2( d.x,  d.y), lod).rgb) * 0.16;
  s += luma(textureLod(uImg, uv + vec2(-d.x,  d.y), lod).rgb) * 0.16;
  s += luma(textureLod(uImg, uv + vec2( d.x, -d.y), lod).rgb) * 0.16;
  s += luma(textureLod(uImg, uv + vec2(-d.x, -d.y), lod).rgb) * 0.16;
  return s;
}
float tone(float x){
  float xc = clamp(x, 0.0, 1.0);
  float s = xc * xc * (3.0 - 2.0 * xc);
  if (uCon >= 0.0) x = mix(x, s + (x - xc), uCon * 0.55);
  else x = mix(x, 2.0 * x - s, -uCon * 0.5);
  xc = clamp(x, 0.0, 1.0);
  x += uHi * 0.20 * (xc * xc * xc * (1.0 - xc)) / 0.1055;
  x += min(uHi, 0.0) * 0.7 * max(x - 1.0, 0.0);
  x += uSh * 0.20 * (xc * pow(1.0 - xc, 3.0)) / 0.1055;
  x += uWh * 0.16 * smoothstep(0.45, 1.0, xc) * xc;
  x += uBl * 0.10 * (1.0 - smoothstep(0.0, 0.42, xc));
  return x;
}
float lut(float x, int ch){
  float f = clamp(x, 0.0, 1.0) * 1023.0;
  int i = int(floor(f)); int j = min(i + 1, 1023);
  return mix(texelFetch(uLut, ivec2(i, 0), 0)[ch], texelFetch(uLut, ivec2(j, 0), 0)[ch], fract(f));
}
vec3 tintOf(vec3 g){ vec3 col = hue2rgb(g.x); col -= luma(col); return col * g.y * 0.38; }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }

void main(){
  vec2 uv = tuv(vUv);
  vec3 src = texture(uImg, uv).rgb;
  if (uMode == 1 || (uSplit >= 0.0 && vUv.x < uSplit)) { outColor = vec4(src, 1.0); return; }

  vec3 c = src;
  if (uSharp > 0.0) {
    vec2 px = 1.0 / uSize;
    vec3 n = (texture(uImg, uv + vec2(px.x, 0.0)).rgb + texture(uImg, uv - vec2(px.x, 0.0)).rgb +
              texture(uImg, uv + vec2(0.0, px.y)).rgb + texture(uImg, uv - vec2(0.0, px.y)).rgb) * 0.25;
    c = clamp(c + (c - n) * uSharp * 1.6, 0.0, 1.0);
  }

  // local-contrast references from the source
  float big = max(uSize.x, uSize.y);
  float Ls = luma(src);
  float claLod = log2(big / 48.0);
  float dCla = Ls - blurL(uv, claLod);
  float dTex = Ls - blurL(uv, max(claLod - 3.5, 1.0));
  float hazeL = blurL(uv, log2(big / 6.0));

  // white balance + exposure in linear light
  vec3 lin = toLin(c);
  vec3 wb = vec3(1.0 + 0.28 * uWbT + 0.06 * uWbTint, 1.0 - 0.22 * uWbTint, 1.0 - 0.28 * uWbT + 0.06 * uWbTint);
  wb /= luma(wb);
  lin *= wb * exp2(uExp);
  c = toSrgb(lin);

  // tone (contrast, highlights, shadows, whites, blacks) on luminance, colour-preserving
  float L = luma(c);
  float L2 = tone(L);
  vec3 ratio = c * (L2 / max(L, 1e-4));
  vec3 add = c + (L2 - L);
  c = mix(add, ratio, clamp(L * 4.0, 0.0, 1.0) * 0.65);

  // presence: clarity / texture / dehaze
  float mid = clamp(4.0 * L2 * (1.0 - L2), 0.0, 1.0);
  c += dCla * uCla * 1.3 * mid + dTex * uTex * 1.1;
  if (uDeh > 0.0) {
    c = (c - uDeh * 0.12 * hazeL) / (1.0 - uDeh * 0.12);
    c = mix(vec3(luma(c)), c, 1.0 + uDeh * 0.25);
  } else if (uDeh < 0.0) {
    c = mix(c, vec3(0.35 + hazeL * 0.55), -uDeh * 0.38);
  }
  c = clamp(c, 0.0, 1.0);

  // HSL mixer
  vec3 hsl = rgb2hsl(c);
  float h = hsl.x;
  float cen[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0);
  int i0 = 0;
  for (int i = 0; i < 8; i++) { if (h >= cen[i]) i0 = i; }
  int i1 = (i0 + 1) % 8;
  float c1 = i0 == 7 ? 360.0 : cen[i1];
  float t = (h - cen[i0]) / (c1 - cen[i0]);
  float dh = mix(uHH[i0], uHH[i1], t), ds = mix(uHS[i0], uHS[i1], t), dl = mix(uHL[i0], uHL[i1], t);
  float sw = smoothstep(0.0, 0.22, hsl.y);
  hsl.x = mod(h + dh * 30.0 * sw + 360.0, 360.0);
  hsl.y = clamp(hsl.y * (1.0 + ds), 0.0, 1.0);
  float ls = mix(0.32, 0.75, uGray);
  hsl.z = clamp(hsl.z * (1.0 + dl * ls * sw), 0.0, 1.0);
  c = hsl2rgb(hsl);

  // vibrance / saturation
  float l = luma(c);
  float sat = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
  float skin = (h > 12.0 && h < 50.0) ? 0.5 : 0.0;
  float f = 1.0 + uSat;
  f += uVib > 0.0 ? uVib * (1.0 - sat) * (1.0 - skin) * 0.9 : uVib * (1.0 - sat * 0.5) * 0.8;
  c = mix(vec3(l), c, max(f, 0.0));
  c = mix(c, vec3(luma(c)), uGray);

  // colour grading / split toning
  l = clamp(luma(c), 0.0, 1.0);
  float piv = 0.5 - 0.22 * uGBal;
  float wdt = 0.06 + 0.34 * uGBlend;
  float hiW = smoothstep(piv - wdt, piv + wdt, l);
  float shW = 1.0 - hiW;
  float midW = 1.0 - smoothstep(0.0, 0.2 + 0.25 * uGBlend, abs(l - 0.5));
  c += tintOf(uGS) * shW + tintOf(uGM) * midW + tintOf(uGH) * hiW + tintOf(uGG);
  c += (uGS.z * shW + uGM.z * midW + uGH.z * hiW + uGG.z) * 0.15;

  // tone curves (parametric + point + RGB) via LUT
  c = clamp(c, 0.0, 1.0);
  c = vec3(lut(c.r, 0), lut(c.g, 1), lut(c.b, 2));

  // post-crop vignette
  if (uVig.x != 0.0) {
    vec2 p = (vUv - 0.5) * 2.0;
    float asp = uSize.x / uSize.y;
    if (uVig.w > 0.0) { if (asp > 1.0) p.x *= mix(1.0, asp, uVig.w); else p.y *= mix(1.0, 1.0 / asp, uVig.w); }
    float e = uVig.w < 0.0 ? mix(2.0, 7.0, -uVig.w) : 2.0;
    float d = pow(pow(abs(p.x), e) + pow(abs(p.y), e), 1.0 / e);
    float st = mix(0.25, 1.25, uVig.y);
    float v = smoothstep(st - uVig.z * 0.55, st + 0.04 + uVig.z * 0.6, d);
    if (uVig.x < 0.0) c *= 1.0 + uVig.x * v * 0.95;
    else c = mix(c, vec3(1.0), uVig.x * v * 0.9);
  }

  // grain
  if (uGrain.x > 0.0) {
    float sz = max(1.0, (1.0 + uGrain.y * 3.0) * uGScale);
    vec2 gp = floor(gl_FragCoord.xy / sz);
    float n = hash(gp) + hash(gp + vec2(17.31, 9.17)) - 1.0;
    n = mix(n, (hash(floor(gl_FragCoord.xy / (sz * 2.0))) - 0.5), 1.0 - uGrain.z) ;
    float lg = luma(c);
    c += n * uGrain.x * 0.17 * (0.35 + 2.6 * lg * (1.0 - lg));
  }

  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 is not available on this computer.');
    this.gl = gl;
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.prog = this._program(VS, FS);
    this.locs = {};
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;
    this.lutTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.params = null;
    this._setParams(Preset.defaults(), 1, 0);
  }

  _program(vs, fs) {
    const gl = this.gl;
    const mk = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  _u(name) {
    if (!(name in this.locs)) this.locs[name] = this.gl.getUniformLocation(this.prog, name);
    return this.locs[name];
  }

  // source: ImageBitmap / canvas. Returns texture handle.
  createTexture(source) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const w = source.width, h = source.height;
    return { tex, w, h, maxLod: Math.floor(Math.log2(Math.max(w, h))) };
  }

  deleteTexture(t) { if (t) this.gl.deleteTexture(t.tex); }

  // s: effective (already amount-scaled) settings; curveAmount: preset amount for point curves
  _setParams(s, curveAmount, seed) {
    const gl = this.gl;
    this.params = s;
    this.seed = seed || 0;
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1024, 1, 0, gl.RGBA, gl.FLOAT, Curves.buildLUT(s, curveAmount));
  }
  setParams(s, curveAmount, seed) { this._setParams(s, curveAmount, seed); }

  _uniforms(texInfo, mode, split, flip, gscale = 1) {
    const gl = this.gl, s = this.params, u = (n) => this._u(n);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texInfo.tex);
    gl.uniform1i(u('uImg'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.uniform1i(u('uLut'), 1);
    gl.uniform2f(u('uSize'), texInfo.w, texInfo.h);
    gl.uniform1f(u('uMaxLod'), texInfo.maxLod);
    gl.uniform1i(u('uMode'), mode === 'before' ? 1 : 0);
    gl.uniform1f(u('uSplit'), split == null ? -1 : split);
    gl.uniform1f(u('uFlip'), flip ? 1 : 0);
    gl.uniform1f(u('uWbT'), s.temp / 100);
    gl.uniform1f(u('uWbTint'), s.tint / 100);
    gl.uniform1f(u('uExp'), s.exposure);
    gl.uniform1f(u('uCon'), s.contrast / 100);
    gl.uniform1f(u('uHi'), s.highlights / 100);
    gl.uniform1f(u('uSh'), s.shadows / 100);
    gl.uniform1f(u('uWh'), s.whites / 100);
    gl.uniform1f(u('uBl'), s.blacks / 100);
    gl.uniform1f(u('uTex'), s.texture / 100);
    gl.uniform1f(u('uCla'), s.clarity / 100);
    gl.uniform1f(u('uDeh'), s.dehaze / 100);
    gl.uniform1f(u('uVib'), s.vibrance / 100);
    gl.uniform1f(u('uSat'), s.saturation / 100);
    gl.uniform1f(u('uSharp'), s.sharpness / 150);
    gl.uniform1f(u('uGray'), s.grayAmt != null ? s.grayAmt : (s.gray ? 1 : 0));
    gl.uniform1fv(u('uHH'), s.hslHue.map((v) => v / 100));
    gl.uniform1fv(u('uHS'), s.hslSat.map((v) => v / 100));
    gl.uniform1fv(u('uHL'), s.hslLum.map((v) => v / 100));
    const g = (o) => [o.h, o.s / 100, o.l / 100];
    gl.uniform3fv(u('uGS'), g(s.gradeSh));
    gl.uniform3fv(u('uGM'), g(s.gradeMid));
    gl.uniform3fv(u('uGH'), g(s.gradeHi));
    gl.uniform3fv(u('uGG'), g(s.gradeGlobal));
    gl.uniform1f(u('uGBal'), s.gradeBalance / 100);
    gl.uniform1f(u('uGBlend'), s.gradeBlend / 100);
    gl.uniform4f(u('uVig'), s.vignette / 100, s.vigMid / 100, s.vigFeather / 100, s.vigRound / 100);
    gl.uniform3f(u('uGrain'), s.grain / 100, s.grainSize / 100, s.grainRough / 100);
    gl.uniform1f(u('uSeed'), this.seed);
    gl.uniform1f(u('uGScale'), gscale);
    gl.bindVertexArray(this.vao);
  }

  // views: [{x, y, w, h, mode:'after'|'before', split:null|0..1}] in device pixels, origin top-left
  draw(texInfo, views, bg = [0.086, 0.086, 0.086]) {
    const gl = this.gl, cv = this.canvas;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!texInfo) return;
    for (const v of views) {
      gl.viewport(Math.round(v.x), Math.round(cv.height - v.y - v.h), Math.round(v.w), Math.round(v.h));
      this._uniforms(texInfo, v.mode, v.split, false, Math.max(v.w, v.h) / 1600);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  // Render to an offscreen buffer and read pixels back (top-down rows).
  renderPixels(texInfo, w, h, mode = 'after') {
    const gl = this.gl;
    const target = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, w, h);
    this._uniforms(texInfo, mode, null, true, Math.max(w, h) / 1600);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    const px = new Uint8ClampedArray(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(target);
    return px;
  }
}
