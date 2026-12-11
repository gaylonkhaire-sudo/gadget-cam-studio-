// GPU renderer: framing, crop to any shape, color, looks and LUT in one pass. Preview and recording use the same code,
// so what you see is what gets recorded.

const ADJ_DEFAULT = {
  zoom: 100, panX: 0, panY: 0, rot: 0, mirror: false,
  exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  temp: 0, tint: 0, saturation: 0, vibrance: 0, sharpness: 0,
  look: 'Natural',
};
const LOOK_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'temp', 'tint', 'saturation', 'vibrance', 'sharpness'];
const L = o => ({ ...Object.fromEntries(LOOK_KEYS.map(k => [k, 0])), ...o });
const LOOKS = {
  'Natural':        L({}),
  'Bright & Clean': L({ exposure: 15, shadows: 20, highlights: -10, contrast: 5, vibrance: 15, sharpness: 15 }),
  'Product Pop':    L({ exposure: 5, contrast: 10, shadows: 15, highlights: -10, vibrance: 25, sharpness: 35 }),
  'Warm':           L({ temp: 22, tint: 4, vibrance: 10, highlights: -10 }),
  'Cool Studio':    L({ temp: -18, contrast: 10, saturation: -5, sharpness: 15 }),
  'Moody':          L({ exposure: -10, contrast: 25, highlights: -20, shadows: -20, saturation: -25, temp: -10 }),
  'Low Light':      L({ exposure: 35, shadows: 40, contrast: 5, sharpness: 10, saturation: -5 }),
};

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }`;

const FS = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler2D vid; uniform sampler3D lut;
uniform vec2 texel; uniform vec4 crop; uniform mat2 rotM; uniform vec2 flipv; uniform float zoom; uniform vec2 pan;
uniform float exposure, contrast, highs, shads, temp, tint, sat, vib, sharp;
uniform float lutAmt, lscale, loff; uniform vec3 dmin, dmax;
in vec2 uv; out vec4 o;
float luma(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
void main(){
  vec2 u = crop.xy + uv*crop.zw;
  vec2 q = (u - .5)/zoom + pan*(.5 - .5/zoom);
  q = rotM * q; q *= flipv;
  vec2 s = q + .5;
  vec3 c = texture(vid, s).rgb;
  if (sharp > 0.) {
    vec3 n = texture(vid, s - vec2(texel.x,0.)).rgb + texture(vid, s + vec2(texel.x,0.)).rgb
           + texture(vid, s - vec2(0.,texel.y)).rgb + texture(vid, s + vec2(0.,texel.y)).rgb;
    c = clamp(c + (c - n*.25)*sharp*3., 0., 1.);
  }
  c *= exp2(exposure);
  c *= vec3(1. + temp*.22 + tint*.05, 1. - tint*.18, 1. - temp*.22 + tint*.05);
  float l = luma(c);
  c += (1. - smoothstep(0., .55, l)) * shads * .3;
  c += smoothstep(.45, 1., l) * highs * .3;
  c = (c - .5) * (1. + contrast) + .5;
  c = clamp(c, 0., 1.);
  l = luma(c);
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  c = mix(vec3(l), c, 1. + vib*(1. - (mx - mn))*1.2);
  c = clamp(mix(vec3(l), c, 1. + sat), 0., 1.);
  if (lutAmt > 0.) {
    vec3 n = clamp((c - dmin) / (dmax - dmin), 0., 1.);
    c = mix(c, texture(lut, n*lscale + loff).rgb, lutAmt);
  }
  o = vec4(c, 1.);
}`;

function makeRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, desynchronized: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uc = {}; const U = n => (n in uc) ? uc[n] : (uc[n] = gl.getUniformLocation(prog, n));
  const f1 = (n, v) => gl.uniform1f(U(n), v), f2 = (n, a, b) => gl.uniform2f(U(n), a, b);
  gl.uniform1i(U('vid'), 0); gl.uniform1i(U('lut'), 1);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const tex = (unit, target) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  };
  const vtex = tex(0, gl.TEXTURE_2D), ltex = tex(1, gl.TEXTURE_3D);
  let hasLut = false;
  function setLut(l) {
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, ltex);
    if (!l) { hasLut = false; gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, 2, 2, 2, 0, gl.RGB, gl.FLOAT, new Float32Array(24)); return; }
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, l.size, l.size, l.size, 0, gl.RGB, gl.FLOAT, l.data);
    f1('lscale', (l.size - 1) / l.size); f1('loff', .5 / l.size);
    gl.uniform3fv(U('dmin'), l.dmin); gl.uniform3fv(U('dmax'), l.dmax);
    hasLut = true;
  }
  setLut(null);

  // opts: { lutAmt, aspect (w/h to crop to), cx, cy (-100..100 crop position), out: {w,h} | null, maxW }
  function draw(video, a, opts) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return false;
    const k = ((a.rot || 0) / 90) % 4, swap = k % 2 === 1;
    const W0 = swap ? vh : vw, H0 = swap ? vw : vh, cur = W0 / H0;
    let crop = [0, 0, 1, 1], cw = W0, ch = H0;
    const t = opts.aspect;
    if (t && Math.abs(cur - t) > 0.01) {
      if (cur > t) { const f = t / cur; crop = [clamp((1 - f) / 2 + (opts.cx || 0) / 100 * (1 - f) / 2, 0, 1 - f), 0, f, 1]; cw = H0 * t; }
      else { const f = cur / t; crop = [0, clamp((1 - f) / 2 + (opts.cy || 0) / 100 * (1 - f) / 2, 0, 1 - f), 1, f]; ch = W0 / t; }
    }
    let W, H;
    if (opts.out) { W = opts.out.w; H = opts.out.h; }
    else {
      W = cw; H = ch;
      if (opts.maxW && W > opts.maxW) { const s = opts.maxW / W; W *= s; H *= s; }
      W = Math.max(2, Math.round(W / 2) * 2); H = Math.max(2, Math.round(H / 2) * 2);
    }
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, vtex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    const ang = -k * Math.PI / 2, cs = Math.cos(ang), sn = Math.sin(ang);
    gl.uniformMatrix2fv(U('rotM'), false, [cs, sn, -sn, cs]);
    gl.uniform4f(U('crop'), ...crop);
    f2('flipv', a.mirror ? -1 : 1, 1);
    f1('zoom', Math.max(1, a.zoom / 100)); f2('pan', a.panX / 100, a.panY / 100);
    f2('texel', 1 / vw, 1 / vh);
    f1('exposure', a.exposure / 50); f1('contrast', a.contrast / 100);
    f1('highs', a.highlights / 100); f1('shads', a.shadows / 100); f1('temp', a.temp / 100); f1('tint', a.tint / 100);
    f1('sat', a.saturation / 100); f1('vib', a.vibrance / 100); f1('sharp', a.sharpness / 100);
    f1('lutAmt', hasLut ? (opts.lutAmt || 0) : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
  function destroy() { const ext = gl.getExtension('WEBGL_lose_context'); ext && ext.loseContext(); }
  return { setLut, draw, destroy, canvas };
}

const adjActive = a => a.zoom !== 100 || a.panX || a.panY || a.rot || a.mirror || LOOK_KEYS.some(k => a[k]);
