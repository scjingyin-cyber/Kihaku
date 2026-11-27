/* =========================================================
 *  粒子云引擎（纯 WebGL，无依赖）
 *  一个粒子群在不同"事象"之间重组：图片 / 图标 / 卡片 / 尘埃
 * ========================================================= */
(function () {
  'use strict';

  const MOBILE = Math.min(window.innerWidth, window.innerHeight) < 600;
  const N = MOBILE ? 16000 : 34000;
  const FOV = 45 * Math.PI / 180;
  const CAM_D = 5;
  const TAN = Math.tan(FOV / 2);

  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const tgt = new Float32Array(N * 3), tcol = new Float32Array(N * 3);
  const dust = new Float32Array(N * 3), dcol = new Float32Array(N * 3);
  const size = new Float32Array(N), stiff = new Float32Array(N), phase = new Float32Array(N);
  const amp = new Float32Array(N), baseAmp = new Float32Array(N);
  const perm = new Uint32Array(N);

  const view = { w: 1, h: 1, halfW: 1, halfH: TAN * CAM_D, wpp: 0.01 };
  const rot = { x: 0, y: 0 };
  const st = {
    t: 0, gx: 0, gy: 0, tgx: 0, tgy: 0, tilt: 0.3, ttilt: 0.3, repel: 1, trepel: 1,
    baseRotX: 0, baseRotY: 0, tbaseRotX: 0, tbaseRotY: 0,
    rotX: 0, rotY: 0, mx: 0, my: 0, mActive: 0, mTarget: 0, mvx: 0, mvy: 0, lwx: null, lwy: null,
    freezeUntil: 0, stiffMul: 1
  };

  let gl, canvas, dpr = 1, bufPos, bufCol, uMVP, uScale, uTime, last = 0;

  /* ---------------- math ---------------- */
  function perspective(f, a, n, fa) {
    const t = 1 / Math.tan(f / 2), nf = 1 / (n - fa);
    return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) * nf, -1, 0, 0, 2 * fa * n * nf, 0];
  }
  function mul(a, b) {
    const o = new Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
    return o;
  }
  const translate = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
  const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; } }

  /* ---------------- shaders ---------------- */
  const VS = `
    attribute vec3 aPos; attribute vec3 aCol; attribute float aSize;
    uniform mat4 uMVP; uniform float uScale; uniform float uTime;
    varying vec3 vCol; varying float vFade; varying float vBokeh;
    void main(){
      vec4 p = uMVP * vec4(aPos, 1.0);
      gl_Position = p;
      float defocus = clamp(abs(p.w - 5.0) * 0.24 - 0.12, 0.0, 1.15);
      float bokeh = 1.0 + defocus;
      gl_PointSize = clamp(aSize * bokeh * uScale / p.w, 1.0, 64.0);
      float shimmer = 0.9 + 0.1 * sin(uTime * 1.9 + aSize * 3700.0 + aPos.x * 3.1);
      vCol = aCol * shimmer;
      vBokeh = defocus;
      float atten = 1.0 / (1.0 + defocus * defocus * 0.85);
      vFade = clamp(1.62 - p.w * 0.115, 0.22, 1.0) * atten;
    }`;
  const FS = `
    precision mediump float;
    varying vec3 vCol; varying float vFade; varying float vBokeh;
    void main(){
      vec2 d = gl_PointCoord - 0.5;
      float r2 = dot(d, d);
      if (r2 > 0.25) discard;
      float core = exp(-r2 * mix(62.0, 18.0, clamp(vBokeh, 0.0, 1.0)));
      float halo = exp(-r2 * 12.5);
      float a = (core * 0.8 + halo * 0.26) * vFade;
      gl_FragColor = vec4(vCol * a, a);
    }`;

  function compile(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function attrib(prog, name, data, n, usage) {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    const loc = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
    return b;
  }

  /* ---------------- init ---------------- */
  function init(cv) {
    canvas = cv;
    gl = canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);

    for (let i = 0; i < N; i++) {
      perm[i] = i;
      const r = Math.random();
      size[i] = (0.52 + r * r * 1.38) * 0.022;
      stiff[i] = 0.016 + Math.random() * 0.034;
      phase[i] = Math.random() * Math.PI * 2;
      baseAmp[i] = 0.0035 + Math.random() * 0.015;
      pos[i * 3] = (Math.random() - 0.5) * 16;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 10;
      pos[i * 3 + 2] = -6 + Math.random() * 6;
    }
    bufPos = attrib(prog, 'aPos', pos, 3, gl.DYNAMIC_DRAW);
    bufCol = attrib(prog, 'aCol', col, 3, gl.DYNAMIC_DRAW);
    attrib(prog, 'aSize', size, 1, gl.STATIC_DRAW);
    uMVP = gl.getUniformLocation(prog, 'uMVP');
    uScale = gl.getUniformLocation(prog, 'uScale');
    uTime = gl.getUniformLocation(prog, 'uTime');

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 0);

    resize();
    setShape(null);
    last = performance.now();
    requestAnimationFrame(loop);
    return true;
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.w = window.innerWidth; view.h = window.innerHeight;
    canvas.width = view.w * dpr; canvas.height = view.h * dpr;
    view.halfH = TAN * CAM_D; view.halfW = view.halfH * view.w / view.h;
    view.wpp = 2 * view.halfH / view.h;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      dust[i3] = (Math.random() * 2 - 1) * view.halfW * 1.6;
      dust[i3 + 1] = (Math.random() * 2 - 1) * view.halfH * 1.4;
      dust[i3 + 2] = -4.5 + Math.random() * 6.2;
      const q = Math.random();
      const b = q < 0.72 ? (0.012 + Math.random() * 0.038) : q < 0.95 ? (0.055 + Math.random() * 0.095) : (0.16 + Math.random() * 0.14);
      dcol[i3] = b; dcol[i3 + 1] = b; dcol[i3 + 2] = b;
    }
  }

  /* pts: Float32Array [x,y,z,r,g,b]*n ；o: {scale, ox, oy, tilt, repel, baseRotX, baseRotY, keepOrder} */
  function setShape(pts, o) {
    o = o || {};
    const sc = o.scale || 1;
    const n = pts ? Math.min(N, pts.length / 6) : 0;
    st.tgx = o.ox || 0; st.tgy = o.oy || 0;
    st.ttilt = o.tilt != null ? o.tilt : 0.3;
    st.trepel = o.repel != null ? o.repel : 1;
    st.tbaseRotX = o.baseRotX || 0;
    st.tbaseRotY = o.baseRotY || 0;
    if (!o.keepOrder) shuffle(perm);
    for (let i = 0; i < N; i++) {
      const p = perm[i], p3 = p * 3;
      if (i < n) {
        const j = i * 6;
        tgt[p3] = pts[j] * sc; tgt[p3 + 1] = pts[j + 1] * sc; tgt[p3 + 2] = pts[j + 2] * sc;
        tcol[p3] = pts[j + 3]; tcol[p3 + 1] = pts[j + 4]; tcol[p3 + 2] = pts[j + 5];
        amp[p] = baseAmp[p];
      } else {
        tgt[p3] = dust[p3] - st.tgx; tgt[p3 + 1] = dust[p3 + 1] - st.tgy; tgt[p3 + 2] = dust[p3 + 2];
        tcol[p3] = dcol[p3]; tcol[p3 + 1] = dcol[p3 + 1]; tcol[p3 + 2] = dcol[p3 + 2];
        amp[p] = baseAmp[p] * 8;
      }
    }
  }

  function setPointer(nx, ny) { st.mx = nx; st.my = ny; st.mTarget = 1; }
  function pointerLeave() { st.mTarget = 0; st.lwx = null; }

  /* 四散飞走 */
  function explode() {
    st.freezeUntil = st.t + 0.75; st.stiffMul = 0;
    for (let i = 0; i < N; i++) {
      const i3 = i * 3;
      let dx = pos[i3] + (Math.random() - 0.5) * 0.6, dy = pos[i3 + 1] - st.tgy * 0 + (Math.random() - 0.5) * 0.6;
      const d = Math.hypot(dx, dy) + 1e-3;
      const sp = 0.06 + Math.random() * Math.random() * 0.32;
      vel[i3] += dx / d * sp; vel[i3 + 1] += dy / d * sp; vel[i3 + 2] += (Math.random() - 0.5) * 0.35;
    }
  }
  /* 轻微扰动 */
  function pulse(s) {
    s = s || 0.03;
    for (let i = 0; i < N * 3; i++) vel[i] += (Math.random() - 0.5) * s;
  }

  /* ---------------- simulation ---------------- */
  let frameHook = null;
  function onFrame(fn) { frameHook = fn; }

  function step(dt) {
    st.t += dt / 60;
    const t = st.t;
    const e = 1 - Math.pow(0.93, dt);
    st.gx += (st.tgx - st.gx) * e; st.gy += (st.tgy - st.gy) * e;
    st.tilt += (st.ttilt - st.tilt) * e; st.repel += (st.trepel - st.repel) * e;
    st.baseRotX += (st.tbaseRotX - st.baseRotX) * e;
    st.baseRotY += (st.tbaseRotY - st.baseRotY) * e;
    st.mActive += (st.mTarget - st.mActive) * e;

    const wx = st.mx * view.halfW, wy = st.my * view.halfH;
    if (st.lwx !== null) {
      st.mvx += ((wx - st.lwx) / dt - st.mvx) * 0.3; st.mvy += ((wy - st.lwy) / dt - st.mvy) * 0.3;
    }
    st.lwx = wx; st.lwy = wy;
    st.mvx *= 0.9; st.mvy *= 0.9;
    const mx = wx - st.gx, my = wy - st.gy, mvx = st.mvx, mvy = st.mvy;

    const trY = st.baseRotY + st.mx * st.tilt * st.mActive + Math.sin(t * 0.35) * 0.06 * st.tilt * 3;
    const trX = st.baseRotX - st.my * st.tilt * 0.6 * st.mActive + Math.cos(t * 0.27) * 0.03;
    st.rotY += (trY - st.rotY) * 0.05 * dt; st.rotX += (trX - st.rotX) * 0.05 * dt;
    rot.x = st.rotX; rot.y = st.rotY;
    if (frameHook) frameHook(rot);

    const frozen = t < st.freezeUntil;
    if (frozen) st.stiffMul = 0; else st.stiffMul = Math.min(1, st.stiffMul + 0.014 * dt);
    const sm = st.stiffMul * st.stiffMul;
    const damp = Math.pow(frozen ? 0.975 : 0.9, dt);
    const R = 0.6 * st.repel, R2 = R * R, str = 0.013 * st.repel * st.mActive * dt;
    const ce = 1 - Math.pow(0.95, dt);

    for (let i = 0; i < N; i++) {
      const i3 = i * 3, ph = phase[i], a = amp[i];
      const tx = tgt[i3] + Math.sin(t * 0.8 + ph) * a;
      const ty = tgt[i3 + 1] + Math.cos(t * 0.67 + ph * 1.7) * a;
      const tz = tgt[i3 + 2] + Math.sin(t * 0.5 + ph * 2.3) * a;
      const px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
      let vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];
      const k = stiff[i] * sm * dt;
      vx += (tx - px) * k; vy += (ty - py) * k; vz += (tz - pz) * k;
      if (str > 0) {
        const dx = px - mx, dy = py - my, d2 = dx * dx + dy * dy;
        if (d2 < R2) {
          const d = Math.sqrt(d2) + 1e-4, f = 1 - d / R, ff = f * f * str;
          vx += dx / d * ff + mvx * f * 0.12 * dt;
          vy += dy / d * ff + mvy * f * 0.12 * dt;
          vz += (ph > Math.PI ? ff : -ff) * 1.4;
        }
      }
      vx *= damp; vy *= damp; vz *= damp;
      vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;
      pos[i3] = px + vx * dt; pos[i3 + 1] = py + vy * dt; pos[i3 + 2] = pz + vz * dt;
      col[i3] += (tcol[i3] - col[i3]) * ce;
      col[i3 + 1] += (tcol[i3 + 1] - col[i3 + 1]) * ce;
      col[i3 + 2] += (tcol[i3 + 2] - col[i3 + 2]) * ce;
    }
  }

  function render() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    let M = mul(perspective(FOV, view.w / view.h, 0.1, 100), translate(st.gx, st.gy, -CAM_D));
    M = mul(M, rotY(st.rotY)); M = mul(M, rotX(st.rotX));
    gl.uniformMatrix4fv(uMVP, false, new Float32Array(M));
    gl.uniform1f(uScale, canvas.height / (2 * TAN));
    gl.uniform1f(uTime, st.t);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufCol); gl.bufferSubData(gl.ARRAY_BUFFER, 0, col);
    gl.drawArrays(gl.POINTS, 0, N);
  }

  function loop(now) {
    const dt = Math.min(3, Math.max(0.2, (now - last) / 16.667));
    last = now;
    step(dt); render();
    requestAnimationFrame(loop);
  }

  /* =========================================================
   *  形状采样
   * ========================================================= */
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  const cap = n => Math.min(n, Math.floor(N * 0.92));

  function sampleCanvas(c, count, o) {
    o = o || {};
    const w = c.width, h = c.height;
    const data = c.getContext('2d').getImageData(0, 0, w, h).data;
    const cand = [];
    const lumMin = o.lumMin != null ? o.lumMin : -1;
    const lumWeight = !!o.lumWeight;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (data[k + 3] < 128) continue;
      const r = data[k] / 255, g = data[k + 1] / 255, b = data[k + 2] / 255;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l < lumMin) continue;
      cand.push(x, y, r, g, b, l);
    }
    const nC = cand.length / 6;
    if (!nC) return null;
    count = cap(count);
    const out = new Float32Array(count * 6);
    const s = 2 / Math.max(w, h);
    const thick = o.thickness != null ? o.thickness : 0.25;
    const dome = o.dome || 0, lumDepth = o.lumDepth || 0, gain = o.gain || 0.55, sat = o.sat != null ? o.sat : 0;
    for (let i = 0; i < count; i++) {
      let j = (Math.random() * nC | 0) * 6;
      if (lumWeight && Math.random() > 0.28 + 0.72 * cand[j + 5]) {
        j = (Math.random() * nC | 0) * 6;
      }
      const x = (cand[j] + Math.random() - w / 2) * s;
      const y = -(cand[j + 1] + Math.random() - h / 2) * s;
      const rr = Math.min(1, x * x + y * y);
      let z = (Math.random() * 2 - 1) * (thick * 0.5 + dome * (1 - rr));
      z += (cand[j + 5] - 0.6) * lumDepth;
      const l = cand[j + 5];
      const jit = 0.85 + Math.random() * 0.3;
      out[i * 6] = x; out[i * 6 + 1] = y; out[i * 6 + 2] = z;
      out[i * 6 + 3] = Math.max(0, l + (cand[j + 2] - l) * sat) * gain * jit;
      out[i * 6 + 4] = Math.max(0, l + (cand[j + 3] - l) * sat) * gain * jit;
      out[i * 6 + 5] = Math.max(0, l + (cand[j + 4] - l) * sat) * gain * jit;
    }
    return out;
  }

  function ell(x, cx, cy, rx, ry, rot, c) { x.beginPath(); x.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); x.fillStyle = c; x.fill(); }
  function rrect(x, X, Y, w, h, r) {
    x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r);
    x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
  }

  const shapes = {
    /* 图片（异步） */
    fromImage(src, count) {
      return new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => {
          try {
            const S = 380, k = S / Math.max(img.width, img.height);
            const c = makeCanvas(Math.round(img.width * k), Math.round(img.height * k));
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
            const p = sampleCanvas(c, count, { lumMin: 0.15, lumWeight: true, thickness: 0.15, dome: 0.32, lumDepth: 0.24, gain: 0.62, sat: 0 });
            p ? res(p) : rej(new Error('empty image'));
          } catch (e) { rej(e); }
        };
        img.onerror = rej;
        img.src = src;
      });
    },

    text(str, count) {
      const c = makeCanvas(640, 200), x = c.getContext('2d');
      x.font = '900 150px "Arial Black", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = '#fff'; x.fillText(str, 320, 105, 620);
      return sampleCanvas(c, count, { thickness: 0.3, gain: 0.55, sat: 0 });
    },

    /* QQ 企鹅 */
    penguin(count) {
      const c = makeCanvas(256, 256), x = c.getContext('2d');
      const body = '#b0b0b0', white = '#ffffff', light = '#dcdcdc', bright = '#f0f0f0';
      ell(x, 62, 170, 18, 44, 0.35, body); ell(x, 194, 170, 18, 44, -0.35, body);
      ell(x, 128, 165, 70, 78, 0, body);
      ell(x, 128, 86, 60, 58, 0, body);
      ell(x, 128, 178, 50, 58, 0, white);
      ell(x, 107, 82, 16, 22, 0, white); ell(x, 149, 82, 16, 22, 0, white);
      x.globalCompositeOperation = 'destination-out';
      ell(x, 111, 86, 7, 10, 0, '#000'); ell(x, 145, 86, 7, 10, 0, '#000');
      x.globalCompositeOperation = 'source-over';
      ell(x, 128, 112, 22, 10, 0, light);
      x.fillStyle = bright; rrect(x, 62, 126, 132, 18, 9); x.fill(); rrect(x, 146, 136, 22, 42, 8); x.fill();
      ell(x, 98, 238, 28, 11, 0, light); ell(x, 158, 238, 28, 11, 0, light);
      return sampleCanvas(c, count, { thickness: 0.45, dome: 0.15, gain: 0.56, sat: 0 });
    },

    /* 大写 M */
    letterM(count) {
      const c = makeCanvas(256, 256), x = c.getContext('2d');
      let fs = 240;
      x.textAlign = 'center'; x.textBaseline = 'middle';
      do { x.font = `900 ${fs}px "Arial Black", "Segoe UI Black", sans-serif`; fs -= 8; } while (x.measureText('M').width > 230 && fs > 60);
      const g = x.createLinearGradient(0, 20, 256, 236);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#e2e2e2'); g.addColorStop(1, '#c6c6c6');
      x.fillStyle = g; x.fillText('M', 128, 136);
      return sampleCanvas(c, count, { thickness: 0.5, gain: 0.56, sat: 0 });
    },

    /* 电话 */
    phone(count) {
      const c = makeCanvas(256, 256), x = c.getContext('2d');
      const p = new Path2D('M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z');
      x.translate(128, 128); x.scale(11, 11); x.translate(-12, -12);
      const g = x.createLinearGradient(3, 3, 21, 21);
      g.addColorStop(0, '#d2d2d2'); g.addColorStop(0.6, '#eaeaea'); g.addColorStop(1, '#ffffff');
      x.fillStyle = g; x.fill(p);
      return sampleCanvas(c, count, { thickness: 0.5, gain: 0.56, sat: 0 });
    },

    /* 手柄 */
    gamepad(count) {
      const c = makeCanvas(256, 256), x = c.getContext('2d');
      const body = '#dcdcdc';
      x.translate(128, 128); x.scale(1.14, 1.14); x.translate(-128, -144);
      x.fillStyle = body; rrect(x, 30, 78, 196, 92, 46); x.fill();
      ell(x, 72, 160, 36, 52, 0.45, body); ell(x, 184, 160, 36, 52, -0.45, body);
      x.globalCompositeOperation = 'destination-out';
      x.fillRect(66, 112, 40, 13); x.fillRect(79.5, 98.5, 13, 40);
      rrect(x, 110, 106, 15, 7, 3); x.fill(); rrect(x, 131, 106, 15, 7, 3); x.fill();
      ell(x, 104, 150, 13, 13, 0, '#000'); ell(x, 152, 150, 13, 13, 0, '#000');
      ell(x, 171, 102, 11, 11, 0, '#000'); ell(x, 189, 119, 11, 11, 0, '#000');
      ell(x, 153, 119, 11, 11, 0, '#000'); ell(x, 171, 136, 11, 11, 0, '#000');
      x.globalCompositeOperation = 'source-over';
      ell(x, 104, 150, 8, 8, 0, '#ffffff'); ell(x, 152, 150, 8, 8, 0, '#ffffff');
      ell(x, 171, 102, 7.5, 7.5, 0, '#ffffff'); ell(x, 189, 119, 7.5, 7.5, 0, '#ffffff');
      ell(x, 153, 119, 7.5, 7.5, 0, '#ffffff'); ell(x, 171, 136, 7.5, 7.5, 0, '#ffffff');
      return sampleCanvas(c, count, { thickness: 0.4, dome: 0.18, gain: 0.56, sat: 0 });
    },

    /* 3D 厚度粒子块写入辅助：含正背面云边、四面侧壁厚度、四角厚度柱及体积雾 */
    card(w, h, count) {
      return shapes.listScene([{ x: 0, y: 0, w, h, depth: Math.min(w, h) * 0.24, bright: 1, weight: 1 }], count);
    },

    drum(cards, R_w, count) {
      count = cap(count);
      if (!cards || !cards.length) return null;
      const out = new Float32Array(count * 6);
      let totalW = 0;
      for (let i = 0; i < cards.length; i++) totalW += cards[i].weight;
      let cursor = 0;
      for (let idx = 0; idx < cards.length; idx++) {
        const c = cards[idx];
        const cCount = idx === cards.length - 1 ? (count - cursor) : Math.round(count * c.weight / totalW);
        if (cCount <= 0) continue;
        const cosA = Math.cos(c.angleRad), sinA = Math.sin(c.angleRad);
        const xf = (lx, ly, lz) => {
          const rz = R_w + lz;
          return [lx, ly * cosA + rz * sinA, -ly * sinA + rz * cosA - R_w];
        };
        writeCardCluster(out, cursor, cCount, c, xf);
        cursor += cCount;
      }
      return out;
    },

    listScene(items, count) {
      count = cap(count);
      if (!items || !items.length) return null;
      const out = new Float32Array(count * 6);
      let totalW = 0;
      for (let i = 0; i < items.length; i++) totalW += items[i].weight;
      let cursor = 0;
      for (let idx = 0; idx < items.length; idx++) {
        const it = items[idx];
        const cCount = idx === items.length - 1 ? (count - cursor) : Math.round(count * it.weight / totalW);
        if (cCount <= 0) continue;
        const xf = (lx, ly, lz) => [it.x + lx, it.y + ly, lz];
        writeCardCluster(out, cursor, cCount, it, xf);
        cursor += cCount;
      }
      return out;
    }
  };

  /* 将单张具有厚度的 3D 粒子卡片（含内部图片槽粒子云框与按钮粒子云块）写入输出缓冲 */
  function writeCardCluster(out, start, count, spec, xf) {
    if (spec.isButton) {
      writeSlabCloud(out, start, count, 0, 0, spec.w, spec.h, spec.depth * 0.45, -spec.depth * 0.55, spec.bright, 0.016, 0.14, 0.12, xf);
      return;
    }
    const hasMedia = !!spec.media, hasLink = !!spec.link;
    const nMedia = hasMedia ? Math.floor(count * 0.22) : 0;
    const nLink = hasLink ? Math.floor(count * 0.08) : 0;
    const nMain = count - nMedia - nLink;
    const d = spec.depth;
    let cur = start;
    writeSlabCloud(out, cur, nMain, 0, 0, spec.w, spec.h, d * 0.28, -d * 0.72, spec.bright, 0.028, 0.20, 0.085, xf);
    cur += nMain;
    if (nMedia > 0) {
      const m = spec.media;
      const isSquareIcon = spec.mediaFilled && Math.abs(m.w - m.h) < Math.max(m.w, m.h) * 0.12;
      const mw = spec.mediaFilled ? m.w * 1.03 : m.w;
      const mh = spec.mediaFilled ? m.h * 1.03 : m.h;
      const mCr = isSquareIcon ? 0.48 : 0.085;
      const mistRatio = spec.mediaFilled ? 0.02 : 0.24;
      writeSlabCloud(out, cur, nMedia, m.x, m.y, mw, mh, d * 0.34, -d * 0.22, spec.bright * 0.88, 0.020, mistRatio, mCr, xf);
      cur += nMedia;
    }
    if (nLink > 0) {
      const l = spec.link;
      writeSlabCloud(out, cur, nLink, l.x, l.y, l.w, l.h, d * 0.42, d * 0.02, spec.bright * 0.96, 0.015, 0.16, 0.14, xf);
    }
  }

  function sampleRoundRect(hw, hh, cr) {
    const sx = hw - cr, sy = hh - cr;
    const top = 2 * sx, right = 2 * sy, arc = 0.5 * Math.PI * cr;
    let t = Math.random() * (2 * top + 2 * right + 4 * arc);
    let x, y, nx, ny, corner = false;
    if (t < top) { x = -sx + t; y = hh; nx = 0; ny = 1; }
    else if ((t -= top) < arc) { const a = 0.5 * Math.PI - t / cr; nx = Math.cos(a); ny = Math.sin(a); x = sx + cr * nx; y = sy + cr * ny; corner = true; }
    else if ((t -= arc) < right) { x = hw; y = sy - t; nx = 1; ny = 0; }
    else if ((t -= right) < arc) { const a = -t / cr; nx = Math.cos(a); ny = Math.sin(a); x = sx + cr * nx; y = -sy + cr * ny; corner = true; }
    else if ((t -= arc) < top) { x = sx - t; y = -hh; nx = 0; ny = -1; }
    else if ((t -= top) < arc) { const a = -0.5 * Math.PI - t / cr; nx = Math.cos(a); ny = Math.sin(a); x = -sx + cr * nx; y = -sy + cr * ny; corner = true; }
    else if ((t -= arc) < right) { x = -hw; y = -sy + t; nx = -1; ny = 0; }
    else { t -= right; const a = Math.PI - t / cr; nx = Math.cos(a); ny = Math.sin(a); x = -sx + cr * nx; y = sy + cr * ny; corner = true; }
    return [x, y, nx, ny, corner];
  }

  function writeSlabCloud(out, start, count, cx, cy, w, h, zFront, zBack, bright, spread, mistFrac, crRatio, xf) {
    const hw = w * 0.5, hh = h * 0.5, depth = zFront - zBack;
    const cr = Math.min(hw, hh) * (crRatio || 0.085);
    const nMist = Math.floor(count * mistFrac);
    const rem = count - nMist;
    const nFront = Math.floor(rem * 0.27);
    const nBack = Math.floor(rem * 0.20);
    const nCorners = Math.floor(rem * 0.13);
    const strata = [0.24, 0.52, 0.78];

    for (let i = 0; i < count; i++) {
      let lx, ly, lz, lum;
      const fuzzX = (Math.random() + Math.random() - 1) * spread;
      const fuzzY = (Math.random() + Math.random() - 1) * spread;
      const fuzzZ = (Math.random() + Math.random() - 1) * spread * 0.75;

      if (i < nFront || i < nFront + nBack) {
        const isFront = i < nFront;
        const rr = sampleRoundRect(hw, hh, cr);
        const drift = Math.pow(Math.random(), 2.5) * Math.min(w, h) * 0.075;
        lx = rr[0] - rr[2] * drift + fuzzX;
        ly = rr[1] - rr[3] * drift + fuzzY;
        lz = (isFront ? zFront : zBack) + fuzzZ;
        lum = (isFront ? 0.34 : 0.22) * (rr[4] ? 1.25 : 1.0) * (0.76 + Math.random() * 0.48);
      } else if (i < nFront + nBack + nCorners) {
        const q = i & 3;
        const baseA = q * 0.5 * Math.PI + (0.15 + Math.random() * 0.7) * 0.5 * Math.PI;
        const cnx = Math.cos(baseA), cny = Math.sin(baseA);
        lx = (cnx >= 0 ? hw - cr : -(hw - cr)) + cr * cnx + fuzzX * 0.65;
        ly = (cny >= 0 ? hh - cr : -(hh - cr)) + cr * cny + fuzzY * 0.65;
        const u = Math.random();
        lz = zBack + u * depth;
        lum = (0.32 + 0.24 * u) * (0.8 + Math.random() * 0.4);
      } else if (i < rem) {
        const rr = sampleRoundRect(hw, hh, cr);
        const stratified = Math.random() < 0.34;
        const u = stratified ? strata[(Math.random() * 3) | 0] + (Math.random() - 0.5) * 0.05 : Math.random();
        lz = zBack + Math.max(0, Math.min(1, u)) * depth + fuzzZ * 0.35;
        lx = rr[0] + fuzzX * 0.6;
        ly = rr[1] + fuzzY * 0.6;
        lum = (0.15 + 0.23 * u) * (stratified ? 1.22 : 1.0) * (0.76 + Math.random() * 0.48);
      } else {
        lx = (Math.random() - 0.5) * (w - cr * 0.4);
        ly = (Math.random() - 0.5) * (h - cr * 0.4);
        const faceBias = Math.random() < 0.55 ? (Math.random() < 0.6 ? 1 - Math.pow(Math.random(), 2) * 0.35 : Math.pow(Math.random(), 2) * 0.35) : Math.random();
        lz = zBack + faceBias * depth;
        lum = (0.042 + Math.random() * 0.06) * (0.75 + 0.4 * faceBias);
      }

      const p = xf(cx + lx, cy + ly, lz);
      const j = (start + i) * 6;
      const c = lum * bright;
      out[j] = p[0]; out[j + 1] = p[1]; out[j + 2] = p[2];
      out[j + 3] = c; out[j + 4] = c; out[j + 5] = c;
    }
  }

  window.ParticleEngine = { init, resize, setShape, setPointer, pointerLeave, explode, pulse, onFrame, rot, view, shapes, N };
})();
