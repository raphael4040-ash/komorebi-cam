/* こもれび カメラ — 필름 효과 엔진
 * 사진 한 장을 받아 색감, 그레인, 빛샘, 먼지, 날짜 스탬프, 프레임을 입혀 캔버스로 돌려줍니다.
 */
(function (global) {
  'use strict';

  // ---------- 필름 색감 ----------
  // 곡선은 [입력, 출력] 점들(0~255). 점 사이는 부드럽게 이어집니다.
  const LOOKS = [
    {
      id: 'natsu', name: '나츠', jp: '夏', desc: '따뜻하고 바랜',
      swatch: 'linear-gradient(90deg,#f6c58c,#e7956a)',
      sat: 0.88,
      r: [[0, 24], [64, 82], [128, 150], [192, 214], [255, 250]],
      g: [[0, 18], [64, 70], [128, 136], [192, 200], [255, 240]],
      b: [[0, 26], [64, 62], [128, 114], [192, 176], [255, 214]],
      vignette: 0.32, grain: 1.0,
      css: 'sepia(.22) saturate(.95) contrast(.94) brightness(1.04) hue-rotate(-6deg)'
    },
    {
      id: 'ao', name: '아오', jp: '青', desc: '맑고 푸른',
      swatch: 'linear-gradient(90deg,#8fc9c2,#5f8fb0)',
      sat: 0.92,
      r: [[0, 14], [64, 58], [128, 124], [192, 196], [255, 246]],
      g: [[0, 22], [64, 74], [128, 138], [192, 204], [255, 248]],
      b: [[0, 36], [64, 84], [128, 142], [192, 200], [255, 238]],
      vignette: 0.28, grain: 0.9,
      css: 'saturate(.9) contrast(.96) brightness(1.04) hue-rotate(8deg)'
    },
    {
      id: 'yuu', name: '유우', jp: '夕', desc: '노을빛 진한',
      swatch: 'linear-gradient(90deg,#f0a046,#a8463a)',
      sat: 1.12,
      r: [[0, 10], [64, 66], [128, 150], [192, 222], [255, 255]],
      g: [[0, 6], [64, 52], [128, 122], [192, 192], [255, 236]],
      b: [[0, 12], [64, 40], [128, 96], [192, 160], [255, 206]],
      vignette: 0.42, grain: 1.1,
      css: 'sepia(.3) saturate(1.25) contrast(1.08) hue-rotate(-12deg)'
    },
    {
      id: 'sumi', name: '스미', jp: '墨', desc: '흑백',
      swatch: 'linear-gradient(90deg,#e8e4dc,#2a2826)',
      sat: 0, mono: true,
      r: [[0, 16], [48, 40], [128, 132], [208, 222], [255, 246]],
      g: null, b: null,
      vignette: 0.4, grain: 1.35,
      css: 'grayscale(1) contrast(1.12) brightness(1.02)'
    },
    {
      id: 'hinata', name: '히나타', jp: '陽', desc: '따뜻한 네거티브',
      swatch: 'linear-gradient(90deg,#f3d9a4,#9aa678)',
      sat: 1.0,
      // 그늘은 살짝 초록빛으로 들뜨고, 밝은 곳은 크림색으로 부드럽게
      r: [[0, 22], [64, 80], [128, 152], [192, 218], [255, 252]],
      g: [[0, 24], [64, 77], [128, 139], [192, 202], [255, 240]],
      b: [[0, 24], [64, 66], [128, 118], [192, 178], [255, 214]],
      vignette: 0.3, grain: 1.0,
      css: 'sepia(.12) saturate(1.02) contrast(.95) brightness(1.04) hue-rotate(-3deg)',
      tint: 'rgba(240,196,130,.22)'
    },
    {
      id: 'iroase', name: '이로아세', jp: '褪', desc: '바랜 슬라이드',
      swatch: 'linear-gradient(90deg,#e6c3c8,#8fa0b4)',
      sat: 0.72,
      // 검은색이 붕 뜨고 대비가 낮은, 오래된 슬라이드처럼 분홍빛으로 바랜 색
      r: [[0, 44], [64, 92], [128, 150], [192, 204], [255, 236]],
      g: [[0, 34], [64, 78], [128, 130], [192, 186], [255, 226]],
      b: [[0, 52], [64, 92], [128, 140], [192, 190], [255, 226]],
      vignette: 0.22, grain: 0.9,
      css: 'saturate(.7) contrast(.82) brightness(1.06) sepia(.1) hue-rotate(-14deg)',
      tint: 'rgba(214,128,176,.22)'
    },
    {
      id: 'yoru', name: '요루', jp: '夜', desc: '푸르고 깊은 밤',
      swatch: 'linear-gradient(90deg,#9fb9e0,#1f2f5a)',
      sat: 0.9,
      // 전구 빛에 맞춘 필름처럼 전체가 푸르고, 그늘이 깊은 남색으로
      r: [[0, 8], [64, 46], [128, 112], [192, 186], [255, 240]],
      g: [[0, 14], [64, 60], [128, 128], [192, 198], [255, 246]],
      b: [[0, 34], [64, 92], [128, 162], [192, 220], [255, 252]],
      vignette: 0.45, grain: 1.3,
      css: 'saturate(.88) contrast(1.06) brightness(.98) hue-rotate(6deg)',
      tint: 'rgba(40,92,200,.34)'
    },
    {
      id: 'midori', name: '미도리', jp: '森', desc: '숲빛 초록',
      swatch: 'linear-gradient(90deg,#b8d4b0,#3f6b5e)',
      sat: 0.88,
      // 빨강은 차분하게, 초록과 청록이 살아나는 서늘한 색
      r: [[0, 16], [64, 58], [128, 124], [192, 196], [255, 244]],
      g: [[0, 26], [64, 78], [128, 142], [192, 206], [255, 246]],
      b: [[0, 28], [64, 72], [128, 128], [192, 190], [255, 232]],
      vignette: 0.32, grain: 1.0,
      css: 'saturate(.88) contrast(.95) brightness(1.03) hue-rotate(6deg)',
      tint: 'rgba(60,150,112,.2)'
    }
  ];

  // ---------- 렌즈 효과 ----------
  const LENSES = [
    { id: 'none', name: '없음' },
    { id: 'vignette', name: '가장자리 어둡게' },
    { id: 'soft', name: '빛 번짐' },
    { id: 'toy', name: '토이 카메라' }
  ];

  // ---------- 도구 ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gaussFrom(rand) {
    // Box-Muller
    let u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // 단조 3차 보간(Fritsch-Carlson)으로 256칸 LUT 만들기
  function buildLUT(points) {
    const n = points.length;
    const xs = points.map(p => p[0]);
    const ys = points.map(p => p[1]);
    const d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) {
      m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    }
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
    const lut = new Uint8ClampedArray(256);
    let k = 0;
    for (let x = 0; x < 256; x++) {
      while (k < n - 2 && x > xs[k + 1]) k++;
      const h = xs[k + 1] - xs[k];
      const t = Math.min(1, Math.max(0, (x - xs[k]) / h));
      const t2 = t * t, t3 = t2 * t;
      const y = (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] +
        (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
      lut[x] = y;
    }
    return lut;
  }

  const lutCache = {};
  function lutsFor(look) {
    if (!lutCache[look.id]) {
      const r = buildLUT(look.r);
      lutCache[look.id] = {
        r, g: look.g ? buildLUT(look.g) : r, b: look.b ? buildLUT(look.b) : r
      };
    }
    return lutCache[look.id];
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.round(w);
    c.height = Math.round(h);
    return c;
  }

  // ---------- 1. 자르기 ----------
  function cropTo(src, srcW, srcH, aspect, maxSide, mirror, bright) {
    let cw = srcW, ch = srcW / aspect;
    if (ch > srcH) { ch = srcH; cw = srcH * aspect; }
    const sx = (srcW - cw) / 2, sy = (srcH - ch) / 2;
    const scale = Math.min(1, maxSide / Math.max(cw, ch));
    const out = makeCanvas(cw * scale, ch * scale);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    if (mirror) { ctx.translate(out.width, 0); ctx.scale(-1, 1); }
    // 밝기 조절(기기가 노출을 못 바꿀 때 쓰는 소프트웨어 방식)
    if (bright && Math.abs(bright - 1) > 0.001) ctx.filter = `brightness(${bright})`;
    ctx.drawImage(src, sx, sy, cw, ch, 0, 0, out.width, out.height);
    ctx.filter = 'none';
    // 뒤집기를 풀어 둬요. 안 그러면 뒤에 그리는 날짜 스탬프와 빛샘까지 거울처럼 뒤집혀요
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return out;
  }

  // ---------- 2. 색감 + 비네팅 + 고운 노이즈 ----------
  // strength: 1이 기본, 작으면 원래 색에 가깝게, 크면 더 진하게
  function applyLook(canvas, look, grainLevel, rand, strength) {
    const k = typeof strength === 'number' ? strength : 1;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const img = ctx.getImageData(0, 0, w, h);
    const px = img.data;
    const L = lutsFor(look);
    const sat = look.sat;
    const mono = !!look.mono;
    const vig = look.vignette;

    // 고운 노이즈 표(가우스) — 픽셀마다 새로 뽑으면 느려서 표를 돌려 씁니다.
    const NT = 1 << 16;
    const noise = new Float32Array(NT);
    for (let i = 0; i < NT; i++) noise[i] = gaussFrom(rand);
    // 화질을 덮지 않는 세기. 예전 값(4, 6.5, 9)은 굵은 입자와 겹치면 잔무늬가 다 뭉개졌어요
    const fineAmp = [0, 1.2, 2.2, 4][grainLevel] * look.grain;
    let nIdx = Math.floor(rand() * NT);
    const nStep = 7919; // 소수로 건너뛰어 무늬가 반복돼 보이지 않게

    const cx = w / 2, cy = h / 2;
    const maxD2 = cx * cx + cy * cy;

    for (let y = 0; y < h; y++) {
      const dy2 = (y - cy) * (y - cy);
      let i = y * w * 4;
      for (let x = 0; x < w; x++, i += 4) {
        let r = px[i], g = px[i + 1], b = px[i + 2];
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        // 강도 조절의 기준 색 (흑백 필름은 흑백을 유지한 채 곡선만 약하게, 진하게)
        const r0 = mono ? l : r, g0 = mono ? l : g, b0 = mono ? l : b;
        if (mono) {
          r = g = b = l;
        } else if (sat !== 1) {
          r = l + (r - l) * sat;
          g = l + (g - l) * sat;
          b = l + (b - l) * sat;
        }
        r = L.r[r < 0 ? 0 : r > 255 ? 255 : r | 0];
        g = L.g[g < 0 ? 0 : g > 255 ? 255 : g | 0];
        b = L.b[b < 0 ? 0 : b > 255 ? 255 : b | 0];

        // 비네팅: 가장자리로 갈수록 살짝 어둡게
        const d = ((x - cx) * (x - cx) + dy2) / maxD2;
        const v = 1 - vig * d * d * 1.6;
        r *= v; g *= v; b *= v;
        if (k !== 1) {
          r = r0 + (r - r0) * k;
          g = g0 + (g - g0) * k;
          b = b0 + (b - b0) * k;
        }

        if (fineAmp > 0) {
          // 중간 밝기에서 가장 잘 보이게
          const lw = 1 - Math.abs(l / 255 - 0.5) * 1.1;
          nIdx = (nIdx + nStep) & (NT - 1);
          const n = noise[nIdx] * fineAmp * lw;
          r += n; g += n; b += n;
        }
        px[i] = r; px[i + 1] = g; px[i + 2] = b;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // ---------- 2-1. 렌즈 효과 ----------
  // 캔버스를 작게 줄였다 다시 키워서 흐리게 만들어요 (어떤 브라우저에서도 같은 결과)
  function blurred(src, div) {
    const w = src.width, h = src.height;
    const sw = Math.max(2, Math.round(w / div)), sh = Math.max(2, Math.round(h / div));
    const a = makeCanvas(sw, sh);
    const ax = a.getContext('2d');
    ax.imageSmoothingQuality = 'high';
    ax.drawImage(src, 0, 0, sw, sh);
    // 한 번 더 반으로 줄였다 키워서 계단 무늬 없이 부드럽게
    const b = makeCanvas(Math.max(1, sw >> 1), Math.max(1, sh >> 1));
    const bx = b.getContext('2d');
    bx.imageSmoothingQuality = 'high';
    bx.drawImage(a, 0, 0, b.width, b.height);
    ax.clearRect(0, 0, sw, sh);
    ax.drawImage(b, 0, 0, sw, sh);
    const out = makeCanvas(w, h);
    const ox = out.getContext('2d');
    ox.imageSmoothingQuality = 'high';
    ox.drawImage(a, 0, 0, w, h);
    return out;
  }

  // 가운데는 그대로, 가장자리로 갈수록 어둡게 (곱하기)
  function darkEdges(canvas, inner, edge) {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext('2d');
    const R = Math.hypot(w, h) / 2;
    const g = ctx.createRadialGradient(w / 2, h / 2, R * inner, w / 2, h / 2, R);
    g.addColorStop(0, 'rgb(255,255,255)');
    g.addColorStop(0.5, `rgb(${Math.round(255 - (255 - edge) * 0.35)},${Math.round(255 - (255 - edge) * 0.36)},${Math.round(255 - (255 - edge) * 0.38)})`);
    g.addColorStop(1, `rgb(${edge},${edge - 3},${edge - 6})`);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 토이 카메라: 가운데가 부풀어 보이는 술통 왜곡 + 가장자리 색 번짐(색수차)
  function toyWarp(canvas) {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext('2d');
    const src = ctx.getImageData(0, 0, w, h).data;
    const out = ctx.createImageData(w, h);
    const d = out.data;
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    const R = Math.hypot(cx, cy);
    const K = 0.16;              // 왜곡 세기 (모서리는 모서리에 그대로 닿아요)
    const CA = 0.006;            // 가장자리에서 빨강과 파랑이 어긋나는 정도
    const sample = (x, y, c) => {
      if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
      if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
      const x0 = x | 0, y0 = y | 0;
      const x1 = x0 < w - 1 ? x0 + 1 : x0, y1 = y0 < h - 1 ? y0 + 1 : y0;
      const fx = x - x0, fy = y - y0;
      const i00 = (y0 * w + x0) * 4 + c, i10 = (y0 * w + x1) * 4 + c;
      const i01 = (y1 * w + x0) * 4 + c, i11 = (y1 * w + x1) * 4 + c;
      const top = src[i00] + (src[i10] - src[i00]) * fx;
      const bot = src[i01] + (src[i11] - src[i01]) * fx;
      return top + (bot - top) * fy;
    };
    let i = 0;
    for (let y = 0; y < h; y++) {
      const dy = y - cy;
      for (let x = 0; x < w; x++, i += 4) {
        const dx = x - cx;
        const r2 = (dx * dx + dy * dy) / (R * R);
        const s = (1 + K * r2) / (1 + K);
        const ca = CA * r2;
        d[i] = sample(cx + dx * s * (1 + ca), cy + dy * s * (1 + ca), 0);
        d[i + 1] = sample(cx + dx * s, cy + dy * s, 1);
        d[i + 2] = sample(cx + dx * s * (1 - ca), cy + dy * s * (1 - ca), 2);
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  }

  // 가장자리만 흐리게 (싼 플라스틱 렌즈 느낌)
  function softEdges(canvas, amount) {
    const w = canvas.width, h = canvas.height;
    const b = blurred(canvas, Math.max(4, Math.max(w, h) / 260));
    const bx = b.getContext('2d');
    const R = Math.hypot(w, h) / 2;
    const g = bx.createRadialGradient(w / 2, h / 2, R * 0.35, w / 2, h / 2, R);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${amount})`);
    bx.globalCompositeOperation = 'destination-in';
    bx.fillStyle = g;
    bx.fillRect(0, 0, w, h);
    canvas.getContext('2d').drawImage(b, 0, 0);
  }

  // 빛 번짐: 밝은 곳 둘레로 따뜻한 빛이 번지고(할레이션), 전체가 살짝 뿌옇게
  function bloom(canvas, mono) {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext('2d');
    const div = Math.max(4, Math.max(w, h) / 220);
    const sw = Math.max(2, Math.round(w / div)), sh = Math.max(2, Math.round(h / div));
    const small = makeCanvas(sw, sh);
    const sx = small.getContext('2d');
    sx.imageSmoothingQuality = 'high';
    sx.drawImage(canvas, 0, 0, sw, sh);
    const img = sx.getImageData(0, 0, sw, sh);
    const p = img.data;
    for (let i = 0; i < p.length; i += 4) {
      const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
      let v = (l - 178) / 72;
      v = v <= 0 ? 0 : Math.pow(Math.min(1, v), 1.1);
      if (mono) { p[i] = p[i + 1] = p[i + 2] = 255 * v; }
      else { p[i] = 255 * v; p[i + 1] = 170 * v; p[i + 2] = 110 * v; } // 붉은 주황 할레이션
      p[i + 3] = 255;
    }
    sx.putImageData(img, 0, 0);
    const glow = blurred(blurred(small, 6), 3);
    const halo = blurred(small, 1.5);
    const mist = blurred(canvas, div * 1.5);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 1;
    ctx.drawImage(glow, 0, 0, w, h);
    ctx.globalAlpha = 0.6;
    ctx.drawImage(halo, 0, 0, w, h);
    ctx.globalAlpha = 0.16; // 미스트 필터처럼 전체를 조금 뿌옇게
    ctx.drawImage(mist, 0, 0);
    ctx.restore();
  }

  // 모양을 바꾸는 효과는 색감을 입히기 전에
  function applyLensShape(canvas, lens) {
    if (lens === 'toy') toyWarp(canvas);
  }
  // 빛과 관련된 효과는 색감을 입힌 뒤에
  function applyLensLight(canvas, lens, mono) {
    if (lens === 'vignette') darkEdges(canvas, 0.32, 108);
    else if (lens === 'soft') bloom(canvas, mono);
    else if (lens === 'toy') { softEdges(canvas, 0.9); darkEdges(canvas, 0.22, 62); }
  }

  // ---------- 3. 굵은 그레인(뭉친 입자) ----------
  function applyGrain(canvas, look, grainLevel, rand) {
    if (!grainLevel) return;
    const w = canvas.width, h = canvas.height;
    // 사진이 커져도 입자 크기가 사진에 비해 같아 보이도록 (2048px 기준)
    const cell = 1.8 * Math.max(1, Math.max(w, h) / 2048);
    const gw = Math.max(1, Math.round(w / cell)), gh = Math.max(1, Math.round(h / cell));
    const g = makeCanvas(gw, gh);
    const gctx = g.getContext('2d');
    const img = gctx.createImageData(gw, gh);
    const amp = [0, 6, 11, 22][grainLevel] * look.grain;
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = 128 + gaussFrom(rand) * amp;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
    gctx.putImageData(img, 0, 0);
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.55;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(g, 0, 0, w, h);
    ctx.restore();
  }

  // ---------- 4. 빛샘 ----------
  const LEAK_COLORS = [
    [255, 96, 24], [255, 140, 40], [255, 60, 50], [255, 186, 90], [255, 120, 70], [240, 70, 110]
  ];

  function applyLeak(canvas, rand, mono) {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext('2d');
    const S = Math.max(w, h);
    // 가끔은 거의 안 보이게, 가끔은 진하게
    const strength = 0.35 + rand() * 0.65;
    if (rand() < 0.1) return; // 10%는 빛샘 없음

    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // 빛이 들어올 가장자리 고르기
    const side = Math.floor(rand() * 4); // 0 왼쪽 1 오른쪽 2 위 3 아래
    const blobs = 1 + Math.floor(rand() * 3);
    for (let k = 0; k < blobs; k++) {
      const along = rand();
      let x, y;
      if (side === 0) { x = -S * 0.05; y = along * h; }
      else if (side === 1) { x = w + S * 0.05; y = along * h; }
      else if (side === 2) { x = along * w; y = -S * 0.05; }
      else { x = along * w; y = h + S * 0.05; }
      const rad = S * (0.25 + rand() * 0.45);
      let c = LEAK_COLORS[Math.floor(rand() * LEAK_COLORS.length)];
      if (mono) c = [235, 232, 226]; // 흑백 필름은 하얗게 번져요
      const a = (0.45 + rand() * 0.45) * strength * (mono ? 0.7 : 1);
      const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${a})`);
      grd.addColorStop(0.45, `rgba(${c[0]},${c[1] * 0.8 | 0},${c[2] * 0.6 | 0},${a * 0.55})`);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
    }

    // 필름 끝에 생기는 띠 모양 빛 (가끔)
    if (rand() < 0.45) {
      let c = LEAK_COLORS[Math.floor(rand() * LEAK_COLORS.length)];
      if (mono) c = [235, 232, 226];
      const a = (0.25 + rand() * 0.35) * strength * (mono ? 0.7 : 1);
      const vertical = side < 2;
      const pos = side === 0 || side === 2 ? rand() * 0.25 : 0.75 + rand() * 0.25;
      const bw = 0.06 + rand() * 0.16;
      const grd = vertical
        ? ctx.createLinearGradient((pos - bw) * w, 0, (pos + bw) * w, 0)
        : ctx.createLinearGradient(0, (pos - bw) * h, 0, (pos + bw) * h);
      grd.addColorStop(0, 'rgba(0,0,0,0)');
      grd.addColorStop(0.5, `rgba(${c[0]},${c[1]},${c[2]},${a})`);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  // ---------- 5. 먼지와 머리카락 ----------
  function applyDust(canvas, rand) {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext('2d');
    const u = Math.max(w, h) / 1000;
    ctx.save();
    const specks = 6 + Math.floor(rand() * 18);
    for (let i = 0; i < specks; i++) {
      const light = rand() < 0.6;
      ctx.fillStyle = light ? `rgba(255,252,240,${0.25 + rand() * 0.5})` : `rgba(20,16,12,${0.25 + rand() * 0.45})`;
      ctx.beginPath();
      const r = (0.6 + rand() * 2.2) * u;
      ctx.ellipse(rand() * w, rand() * h, r, r * (0.6 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    const hairs = Math.floor(rand() * 3);
    for (let i = 0; i < hairs; i++) {
      const light = rand() < 0.5;
      ctx.strokeStyle = light ? `rgba(255,250,235,${0.25 + rand() * 0.3})` : `rgba(18,14,10,${0.3 + rand() * 0.3})`;
      ctx.lineWidth = (0.6 + rand() * 0.9) * u;
      ctx.lineCap = 'round';
      const x0 = rand() * w, y0 = rand() * h;
      const len = (40 + rand() * 120) * u;
      const ang = rand() * Math.PI * 2;
      const x1 = x0 + Math.cos(ang) * len, y1 = y0 + Math.sin(ang) * len;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(
        x0 + (rand() - 0.5) * len, y0 + (rand() - 0.5) * len,
        x1 + (rand() - 0.5) * len, y1 + (rand() - 0.5) * len,
        x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------- 6. 날짜 스탬프 (7세그먼트 숫자) ----------
  const STAMP_COLORS = {
    orange: { core: '#ff9f45', glow: 'rgba(255,96,10,1)' },
    red: { core: '#ff6a4a', glow: 'rgba(255,30,10,1)' },
    yellow: { core: '#ffe070', glow: 'rgba(255,180,20,1)' },
    white: { core: '#fffaf0', glow: 'rgba(255,236,210,0.85)' }
  };

  //            a  b  c  d  e  f  g
  const SEG = {
    '0': [1, 1, 1, 1, 1, 1, 0], '1': [0, 1, 1, 0, 0, 0, 0], '2': [1, 1, 0, 1, 1, 0, 1],
    '3': [1, 1, 1, 1, 0, 0, 1], '4': [0, 1, 1, 0, 0, 1, 1], '5': [1, 0, 1, 1, 0, 1, 1],
    '6': [1, 0, 1, 1, 1, 1, 1], '7': [1, 1, 1, 0, 0, 0, 0], '8': [1, 1, 1, 1, 1, 1, 1],
    '9': [1, 1, 1, 1, 0, 1, 1]
  };

  function stampText(date, format) {
    const y = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, ' ');
    const dd = String(date.getDate()).padStart(2, '0');
    const yy = String(y % 100).padStart(2, '0');
    const m2 = String(date.getMonth() + 1).padStart(2, '0');
    if (format === 'mm-dd-yy') return `${mm} ${dd} '${yy}`;
    if (format === 'yyyy.mm.dd') return `${y}.${m2}.${dd}`;
    return `'${yy} ${mm} ${dd}`;
  }

  // 한 칸의 너비(숫자 높이 h 기준)
  function charAdvance(ch, h) {
    if (ch === "'") return h * 0.28;
    if (ch === '.') return h * 0.3;
    if (ch === ' ') return h * 0.42;
    return h * 0.62;
  }

  function segPath(ctx, x, y, len, t, horizontal) {
    // 양끝이 뾰족한 육각형 세그먼트
    const ht = t / 2;
    ctx.beginPath();
    if (horizontal) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + ht, y - ht);
      ctx.lineTo(x + len - ht, y - ht);
      ctx.lineTo(x + len, y);
      ctx.lineTo(x + len - ht, y + ht);
      ctx.lineTo(x + ht, y + ht);
    } else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + ht, y + ht);
      ctx.lineTo(x + ht, y + len - ht);
      ctx.lineTo(x, y + len);
      ctx.lineTo(x - ht, y + len - ht);
      ctx.lineTo(x - ht, y + ht);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawChar(ctx, ch, x, y, h) {
    // (x, y) = 글자 왼쪽 위
    const t = h * 0.12;
    const w = h * 0.48;
    const gap = t * 0.18;
    const half = h / 2;
    if (ch === "'") {
      ctx.fillRect(x + t * 0.4, y, t * 0.85, h * 0.3);
      return;
    }
    if (ch === '.') {
      ctx.fillRect(x + t * 0.5, y + h - t, t, t);
      return;
    }
    const s = SEG[ch];
    if (!s) return;
    const L = x, R = x + w, T = y, M = y + half, B = y + h;
    if (s[0]) segPath(ctx, L + gap, T, w - 2 * gap, t, true);
    if (s[1]) segPath(ctx, R, T + gap, half - 2 * gap, t, false);
    if (s[2]) segPath(ctx, R, M + gap, half - 2 * gap, t, false);
    if (s[3]) segPath(ctx, L + gap, B, w - 2 * gap, t, true);
    if (s[4]) segPath(ctx, L, M + gap, half - 2 * gap, t, false);
    if (s[5]) segPath(ctx, L, T + gap, half - 2 * gap, t, false);
    if (s[6]) segPath(ctx, L + gap, M, w - 2 * gap, t, true);
  }

  // 사진(또는 미리보기) 캔버스 오른쪽 아래에 스탬프를 찍습니다.
  function drawStamp(ctx, w, h, stamp, rand) {
    const text = stampText(stamp.date || new Date(), stamp.format || 'yy-mm-dd');
    const col = STAMP_COLORS[stamp.color] || STAMP_COLORS.orange;
    const dh = Math.min(w, h) * 0.05; // 숫자 높이
    let total = 0;
    for (const ch of text) total += charAdvance(ch, dh);
    const x0 = w - w * 0.06 - total;
    const y0 = h - h * 0.05 - dh;
    const jitter = rand ? (rand() - 0.5) * dh * 0.15 : 0;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    // 살짝 기울여 손맛
    ctx.translate(x0 + jitter, y0);
    ctx.transform(1, 0, -0.08, 1, 0, 0);

    const pass = (blur, color, alpha, mode) => {
      ctx.globalCompositeOperation = mode;
      ctx.shadowBlur = blur;
      ctx.shadowColor = col.glow;
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      let x = 0;
      for (const ch of text) { drawChar(ctx, ch, x, 0, dh); x += charAdvance(ch, dh); }
    };
    pass(dh * 0.9, col.glow, 0.7, 'screen'); // 번지는 빛
    pass(dh * 0.25, col.core, 0.92, 'source-over'); // 또렷한 숫자
    ctx.restore();
  }

  // ---------- 7. 프레임 ----------
  function paperTexture(ctx, w, h, rand) {
    ctx.fillStyle = '#f4f0e6';
    ctx.fillRect(0, 0, w, h);
    const grd = ctx.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, 'rgba(255,255,255,0.35)');
    grd.addColorStop(1, 'rgba(210,200,180,0.25)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
    // 종이 결
    const n = Math.round(w * h / 900);
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.5)';
      ctx.fillRect(rand() * w, rand() * h, 1.5, 1.5);
    }
  }

  // 둥근 네모 경로
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function rotate90(src, clockwise) {
    const c = makeCanvas(src.height, src.width);
    const x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2);
    x.rotate((clockwise ? 1 : -1) * Math.PI / 2);
    x.drawImage(src, -src.width / 2, -src.height / 2);
    return c;
  }

  // 필름 가장자리: 필름 띠 위에 사진이 놓이고, 긴 변을 따라 구멍과 컷 번호가 찍혀요.
  // 가로로 놓고 그린 다음, 세로 사진이면 다시 세워요 (글자가 필름 띠 방향을 따라가요).
  function filmEdge(photo, rand, o) {
    const portrait = photo.height > photo.width;
    const p = portrait ? rotate90(photo, false) : photo;
    const W = p.width, H = p.height;      // 가로로 놓인 사진
    const S = H;                           // 짧은 변
    const band = Math.round(S * 0.2);      // 위아래 필름 띠
    const end = Math.round(S * 0.07);      // 양 끝 (다음 칸과의 틈)
    const out = makeCanvas(W + end * 2, H + band * 2);
    const ctx = out.getContext('2d');
    const OW = out.width, OH = out.height;
    const mono = !!o.mono;
    const no = Math.max(1, Math.min(99, o.frameNo || 1));

    // 필름 바탕 (살짝 따뜻한 검정, 가장자리로 갈수록 조금 밝게)
    ctx.fillStyle = mono ? '#141414' : '#17110d';
    ctx.fillRect(0, 0, OW, OH);
    const base = ctx.createLinearGradient(0, 0, 0, OH);
    base.addColorStop(0, mono ? 'rgba(70,70,70,0.35)' : 'rgba(90,54,30,0.35)');
    base.addColorStop(0.5, 'rgba(0,0,0,0)');
    base.addColorStop(1, mono ? 'rgba(70,70,70,0.35)' : 'rgba(90,54,30,0.35)');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, OW, OH);

    // 구멍 (빛이 그대로 비쳐 밝게 보여요)
    const holeW = S * 0.058, holeH = S * 0.082, pitch = S * 0.165;
    const holeTop = S * 0.03;
    const count = Math.floor((OW - pitch * 0.2) / pitch);
    const startX = (OW - (count - 1) * pitch - holeW) / 2 + (rand() - 0.5) * pitch * 0.3;
    ctx.save();
    ctx.shadowColor = 'rgba(255,244,220,0.55)';
    ctx.shadowBlur = S * 0.012;
    ctx.fillStyle = '#f3ede1';
    for (let i = -1; i <= count; i++) {
      const x = startX + i * pitch;
      if (x + holeW < 0 || x > OW) continue;
      roundRect(ctx, x, holeTop, holeW, holeH, holeW * 0.22); ctx.fill();
      roundRect(ctx, x, OH - holeTop - holeH, holeW, holeH, holeW * 0.22); ctx.fill();
    }
    ctx.restore();

    // 가장자리 글자 (구멍과 사진 사이)
    const ink = mono ? '#dcd6cb' : '#f0a640';
    const glow = mono ? 'rgba(220,214,203,0.5)' : 'rgba(255,140,30,0.6)';
    const fs = Math.max(8, Math.round(S * 0.04));
    const gapTxt = band - holeTop - holeH;   // 구멍과 사진 사이 높이
    const textTop = holeTop + holeH + (gapTxt - fs) / 2 + fs * 0.85;
    const textBot = OH - band + (gapTxt - fs) / 2 + fs * 0.85;
    ctx.save();
    ctx.font = `700 ${fs}px "Courier New", ui-monospace, monospace`;
    ctx.fillStyle = ink;
    ctx.shadowColor = glow;
    ctx.shadowBlur = fs * 0.35;
    ctx.textBaseline = 'alphabetic';
    const arrow = (x, y, s) => {
      ctx.beginPath();
      ctx.moveTo(x, y - s * 0.62);
      ctx.lineTo(x + s * 0.62, y - s * 0.32);
      ctx.lineTo(x, y - s * 0.02);
      ctx.closePath();
      ctx.fill();
    };
    // 위: 이름과 컷 번호
    ctx.textAlign = 'left';
    ctx.fillText('KOMOREBI 400', end + W * 0.06, textTop);
    ctx.textAlign = 'right';
    ctx.fillText(String(no), end + W * 0.94, textTop);
    // 아래: 화살표와 반 칸 번호
    ctx.textAlign = 'left';
    const x1 = end + W * 0.08;
    arrow(x1, textBot, fs);
    ctx.fillText(String(no), x1 + fs * 0.85, textBot);
    const x2 = end + W * 0.58;
    arrow(x2, textBot, fs);
    ctx.fillText(no + 'A', x2 + fs * 0.85, textBot);
    ctx.restore();

    // 사진 (모서리를 아주 살짝 둥글게)
    ctx.save();
    roundRect(ctx, end, band, W, H, S * 0.012);
    ctx.clip();
    ctx.drawImage(p, end, band);
    // 사진 테두리 쪽이 살짝 흐려지는 느낌
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = Math.max(1, S * 0.006);
    ctx.stroke();
    ctx.restore();

    // 필름 결 (아주 옅은 먼지)
    const n = Math.round(OW * OH / 6000);
    for (let i = 0; i < n; i++) {
      const y = rand() < 0.5 ? rand() * band : OH - rand() * band;
      ctx.fillStyle = `rgba(255,240,220,${0.04 + rand() * 0.06})`;
      ctx.fillRect(rand() * OW, y, 1.5, 1.5);
    }
    return portrait ? rotate90(out, true) : out;
  }

  function applyFrame(photo, frame, rand, o) {
    if (frame === 'film') return filmEdge(photo, rand, o || {});
    if (frame === 'polaroid') {
      const P = photo.width;
      const B = Math.min(photo.width, photo.height); // 여백은 짧은 변 기준
      const side = Math.round(B * 0.07), top = side, bottom = Math.round(B * 0.28);
      const out = makeCanvas(P + side * 2, photo.height + top + bottom);
      const ctx = out.getContext('2d');
      paperTexture(ctx, out.width, out.height, rand);
      ctx.drawImage(photo, side, top);
      // 사진 테두리 안쪽 그림자
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = Math.max(1, P / 900);
      ctx.strokeRect(side, top, P, photo.height);
      return out;
    }
    if (frame === 'border') {
      const m = Math.round(Math.max(photo.width, photo.height) * 0.035);
      const out = makeCanvas(photo.width + m * 2, photo.height + m * 2);
      const ctx = out.getContext('2d');
      paperTexture(ctx, out.width, out.height, rand);
      ctx.drawImage(photo, m, m);
      return out;
    }
    return photo;
  }

  const leakRand = (seed) => mulberry32(((seed || 1) ^ 0x2545F491) >>> 0);
  const dustRand = (seed) => mulberry32(((seed || 1) ^ 0x6C8E9CF5) >>> 0);

  // 찍기 전 화면용: 다음 사진에 들어갈 빛샘(screen으로 겹칠 것)과 먼지를 그려요.
  // full: 사진 전체 크기, slice: 그중 화면에 보일 부분 (하프 프레임에서 한 칸)
  function drawPreviewFx(leakCtx, dustCtx, w, h, o) {
    const fw = o.fullW || w, fh = o.fullH || h;
    const sx = o.sliceX || 0, sw = o.sliceW || fw;
    const look = LOOKS.find(l => l.id === o.look) || LOOKS[0];
    if (o.leak && leakCtx) {
      const c = makeCanvas(fw, fh);
      applyLeak(c, leakRand(o.seed), !!look.mono);
      leakCtx.drawImage(c, sx, 0, sw, fh, 0, 0, w, h);
    }
    if (o.dust && dustCtx) {
      const c = makeCanvas(fw, fh);
      applyDust(c, dustRand(o.seed));
      dustCtx.drawImage(c, sx, 0, sw, fh, 0, 0, w, h);
    }
  }

  // ---------- 전체 ----------
  function render(source, srcW, srcH, opts) {
    const look = LOOKS.find(l => l.id === opts.look) || LOOKS[0];
    const rand = mulberry32(opts.seed || 1);
    const aspect = opts.aspect || (opts.frame === 'polaroid' ? 1 : 3 / 4);
    const photo = cropTo(source, srcW, srcH, aspect, opts.maxSide || 2048, opts.mirror, opts.bright);
    const lens = opts.lens || 'none';
    applyLensShape(photo, lens);
    applyLook(photo, look, opts.grain, rand, opts.strength);
    applyLensLight(photo, lens, !!look.mono);
    applyGrain(photo, look, opts.grain, rand);
    // 빛샘과 먼지는 따로 뽑아서, 찍기 전 화면에 같은 모양을 미리 보여 줄 수 있어요
    if (opts.leak) applyLeak(photo, leakRand(opts.seed), !!look.mono);
    if (opts.dust) applyDust(photo, dustRand(opts.seed));
    if (opts.stamp && opts.stamp.on) drawStamp(photo.getContext('2d'), photo.width, photo.height, opts.stamp, rand);
    return applyFrame(photo, opts.frame, rand, { mono: !!look.mono, frameNo: opts.frameNo });
  }

  // ---------- 이중 노출 ----------
  // 필름에 빛을 두 번 받는 것처럼 두 장을 겹쳐요. 한 장씩 조금 어둡게 받은 뒤 빛을 더하듯(screen) 합쳐서
  // 밝은 곳은 서로 비치고, 어두운 곳에는 다른 장면이 드러나요.
  // a가 기준이고 b는 a 크기에 맞춰 가운데를 채워요. flipB: b를 좌우로 뒤집어 맞출 때
  function doubleExpose(a, b, flipB) {
    const w = a.width, h = a.height;
    const out = makeCanvas(w, h);
    const ctx = out.getContext('2d');
    ctx.drawImage(a, 0, 0, w, h);
    const A = ctx.getImageData(0, 0, w, h);
    const bc = makeCanvas(w, h);
    const bx = bc.getContext('2d');
    const k = Math.max(w / b.width, h / b.height);
    const bw = b.width * k, bh = b.height * k;
    if (flipB) { bx.translate(w, 0); bx.scale(-1, 1); }
    bx.imageSmoothingQuality = 'high';
    bx.drawImage(b, (w - bw) / 2, (h - bh) / 2, bw, bh);
    const B = bx.getImageData(0, 0, w, h);
    const pa = A.data, pb = B.data;
    const K = 0.8; // 한 장당 받는 빛 (조금 덜 받아야 합쳤을 때 하얗게 날아가지 않아요)
    for (let i = 0; i < pa.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const x = pa[i + c] * K, y = pb[i + c] * K;
        pa[i + c] = 255 - (255 - x) * (255 - y) / 255;
      }
      pa[i + 3] = 255;
    }
    ctx.putImageData(A, 0, 0);
    return out;
  }

  // 화면 미리보기용 CSS 필터를 강도에 맞게 바꿔요
  function lookCss(look, k) {
    if (typeof k !== 'number' || k === 1) return look.css;
    return look.css.replace(/([a-z-]+)\(([-\d.]+)(deg)?\)/g, (m, fn, num, unit) => {
      const v = parseFloat(num);
      let out;
      if (fn === 'grayscale') out = v; // 흑백은 그대로
      else if (fn === 'sepia' || fn === 'hue-rotate') out = v * k;
      else out = 1 + (v - 1) * k; // saturate, contrast, brightness
      if (fn !== 'hue-rotate') out = Math.max(0, out);
      return `${fn}(${out.toFixed(3)}${unit || ''})`;
    });
  }

  // CSS 필터 글을 같은 뜻의 4x5 색 행렬로 바꿔요 (앱의 폰 카메라 미리보기용).
  // tint: 부드러운 빛(soft-light)으로 덧칠하던 색. 중간 밝기에서 같은 만큼 바뀌도록 색마다 곱해요
  function cssMatrix(css, tint, tintAlpha) {
    let m = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0]; // 3행 5열 (알파 행은 마지막에)
    const mul = (a, b) => { // a를 b 다음에 적용
      const o = new Array(15);
      for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) {
        let v = x === 4 ? a[y * 5 + 4] : 0;
        for (let k = 0; k < 3; k++) v += a[y * 5 + k] * b[k * 5 + x];
        o[y * 5 + x] = v;
      }
      return o;
    };
    const rows = (a) => [a[0], a[1], a[2], 0, 0, a[3], a[4], a[5], 0, 0, a[6], a[7], a[8], 0, 0];
    const re = /([a-z-]+)\(([-\d.]+)(deg)?\)/g;
    let t;
    while ((t = re.exec(css))) {
      const fn = t[1], v = parseFloat(t[2]);
      let f = null;
      if (fn === 'brightness') f = [v, 0, 0, 0, 0, 0, v, 0, 0, 0, 0, 0, v, 0, 0];
      else if (fn === 'contrast') { const c = 127.5 * (1 - v); f = [v, 0, 0, 0, c, 0, v, 0, 0, c, 0, 0, v, 0, c]; }
      else if (fn === 'saturate') f = rows([.213 + .787 * v, .715 - .715 * v, .072 - .072 * v, .213 - .213 * v, .715 + .285 * v, .072 - .072 * v, .213 - .213 * v, .715 - .715 * v, .072 + .928 * v]);
      else if (fn === 'grayscale') { const k = 1 - Math.min(1, v); f = rows([.2126 + .7874 * k, .7152 - .7152 * k, .0722 - .0722 * k, .2126 - .2126 * k, .7152 + .2848 * k, .0722 - .0722 * k, .2126 - .2126 * k, .7152 - .7152 * k, .0722 + .9278 * k]); }
      else if (fn === 'sepia') { const k = 1 - Math.min(1, v); f = rows([.393 + .607 * k, .769 - .769 * k, .189 - .189 * k, .349 - .349 * k, .686 + .314 * k, .168 - .168 * k, .272 - .272 * k, .534 - .534 * k, .131 + .869 * k]); }
      else if (fn === 'hue-rotate') {
        const c = Math.cos(v * Math.PI / 180), n = Math.sin(v * Math.PI / 180);
        f = rows([.213 + c * .787 - n * .213, .715 - c * .715 - n * .715, .072 - c * .072 + n * .928,
          .213 - c * .213 + n * .143, .715 + c * .285 + n * .140, .072 - c * .072 - n * .283,
          .213 - c * .213 - n * .787, .715 - c * .715 + n * .715, .072 + c * .928 + n * .072]);
      }
      if (f) m = mul(f, m);
    }
    const c = /rgba\(([\d.]+),([\d.]+),([\d.]+),([\d.]+)\)/.exec(tint || '');
    if (c) {
      const a = Number(c[4]) * (typeof tintAlpha === 'number' ? tintAlpha : 1);
      const g = [1, 2, 3].map((i) => {
        const s = Number(c[i]) / 255;
        const mid = s <= 0.5 ? 0.5 - (1 - 2 * s) * 0.25 : 0.5 + (2 * s - 1) * (Math.SQRT1_2 - 0.5);
        return 1 + a * (mid / 0.5 - 1);
      });
      m = mul([g[0], 0, 0, 0, 0, 0, g[1], 0, 0, 0, 0, 0, g[2], 0, 0], m);
    }
    return [...m, 0, 0, 0, 1, 0];
  }

  global.FILM = { LOOKS, LENSES, render, drawStamp, stampText, drawPreviewFx, lookCss, cssMatrix, doubleExpose };
})(window);
