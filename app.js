/* こもれび カメラ — 화면과 카메라 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const { Album, Sound, readPhotoDate, withPhotoDate } = window.EXTRAS;

  const video = $('video');
  const overlay = $('overlay');
  const finder = $('finder');
  const camMsg = $('camMsg');
  const camMsgText = $('camMsgText');
  const retryCam = $('retryCam');
  const shutter = $('shutter');
  const thumb = $('thumb');

  // ---------- 설정 (기기에 저장) ----------
  const DEFAULTS = {
    look: 'natsu',
    stampOn: true,
    stampColor: 'orange',
    stampFormat: 'yy-mm-dd',
    stampDateMode: 'today',
    stampDate: '',
    frame: 'none',
    leak: true,
    dust: true,
    grain: 2,
    facing: 'environment',
    timer: 0,
    flash: false,
    sound: true,
    autoSave: true
  };
  let S;
  try { S = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem('komorebi.settings') || '{}')); }
  catch (e) { S = Object.assign({}, DEFAULTS); }
  const save = () => { try { localStorage.setItem('komorebi.settings', JSON.stringify(S)); } catch (e) { /* 저장 못해도 계속 */ } };

  // 스탬프 날짜: 직접 고른 날짜 > 사진에 적힌 날짜 > 오늘
  function stampDate(photoDate) {
    if (S.stampDateMode === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(S.stampDate)) {
      const [y, m, d] = S.stampDate.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    return photoDate || new Date();
  }
  const stampOpts = (photoDate) => ({ on: S.stampOn, color: S.stampColor, format: S.stampFormat, date: stampDate(photoDate) });

  // ---------- 인앱 브라우저 안내 ----------
  (function detectInApp() {
    const ua = navigator.userAgent || '';
    const inApp = /KAKAOTALK|Instagram|FBAN|FBAV|FB_IAB|\bLine\/|NAVER\(inapp|DaumApps|everytimeApp|; wv\)/i.test(ua);
    if (!inApp) return;
    const url = location.href;
    const link = $('openChrome');
    if (/KAKAOTALK/i.test(ua)) {
      link.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url);
    } else if (/Android/i.test(ua)) {
      link.href = 'intent://' + location.host + location.pathname + location.search +
        '#Intent;scheme=https;package=com.android.chrome;end';
    } else {
      link.textContent = '주소 복사';
      link.addEventListener('click', (e) => {
        e.preventDefault();
        navigator.clipboard && navigator.clipboard.writeText(url);
        link.textContent = '복사했어요';
      });
    }
    $('inapp').classList.remove('hidden');
    $('closeInapp').addEventListener('click', () => $('inapp').classList.add('hidden'));
  })();

  // ---------- 카메라 ----------
  let stream = null;
  let track = null;
  let caps = {};          // 기기가 지원하는 기능 (zoom, torch, exposure)
  let isFront = false;
  let starting = false;
  let zoom = 1;           // 지금 배율
  let ev = 0;             // 밝기 (노출 보정 값)

  function showCamMsg(text, canRetry) {
    camMsgText.textContent = text;
    retryCam.classList.toggle('hidden', !canRetry);
    camMsg.classList.remove('hidden');
  }
  function hideCamMsg() { camMsg.classList.add('hidden'); }

  function stopCamera() {
    cancelCountdown();
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    track = null;
    caps = {};
    video.srcObject = null;
  }

  async function startCamera() {
    if (starting) return;
    starting = true;
    try {
      if (!window.isSecureContext) {
        showCamMsg('카메라는 https 주소에서만 켜져요.\n아래 버튼으로 사진을 찍어 불러올 수는 있어요.', false);
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showCamMsg('이 브라우저는 카메라 화면을 지원하지 않아요.\nChrome에서 열거나, 아래 버튼으로 사진을 찍어 불러와 주세요.', false);
        return;
      }
      showCamMsg('카메라를 켜는 중이에요…', false);
      stopCamera();
      const want = {
        audio: false,
        video: { facingMode: { ideal: S.facing }, width: { ideal: 2560 }, height: { ideal: 1920 } }
      };
      try {
        stream = await navigator.mediaDevices.getUserMedia(want);
      } catch (e) {
        if (e && (e.name === 'OverconstrainedError' || e.name === 'NotReadableError')) {
          // 해상도 요구를 빼고 한 번 더
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: S.facing } });
        } else {
          throw e;
        }
      }
      video.srcObject = stream;
      await video.play().catch(() => {});
      track = stream.getVideoTracks()[0];
      const settings = track.getSettings ? track.getSettings() : {};
      isFront = settings.facingMode ? settings.facingMode === 'user' : S.facing === 'user';
      video.dataset.mirror = isFront ? '1' : '';
      hideCamMsg();
      readCaps();
    } catch (e) {
      stopCamera();
      const name = e && e.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        showCamMsg('카메라 권한이 꺼져 있어요.\n주소창 왼쪽 아이콘 → 권한 → 카메라를 "허용"으로 바꾼 뒤\n"카메라 다시 켜기"를 눌러 주세요.', true);
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        showCamMsg('이 기기에서 카메라를 찾지 못했어요.\n아래 버튼으로 사진을 찍어 불러와 주세요.', true);
      } else if (name === 'NotReadableError' || name === 'AbortError') {
        showCamMsg('다른 앱이 카메라를 쓰고 있는 것 같아요.\n다른 카메라 앱을 닫고 다시 켜 주세요.', true);
      } else {
        showCamMsg('카메라를 켜지 못했어요. (' + (name || '알 수 없는 오류') + ')\n아래 버튼으로 사진을 찍어 불러올 수 있어요.', true);
      }
      syncTools();
    } finally {
      starting = false;
    }
  }

  // 기기가 줌, 플래시, 밝기 조절을 지원하는지 확인
  function readCaps() {
    let c = {};
    try { c = (track && track.getCapabilities) ? track.getCapabilities() : {}; } catch (e) { c = {}; }
    const range = (r) => (r && typeof r.max === 'number' && r.max > r.min) ? r : null;
    caps = {
      zoom: range(c.zoom),
      torch: !!c.torch,
      exposure: range(c.exposureCompensation)
    };
    zoom = caps.zoom ? clamp(1, caps.zoom.min, caps.zoom.max) : 1;
    if (caps.zoom) applyTrack({ zoom });
    ev = 0;
    if (caps.exposure) applyTrack({ exposureCompensation: clamp(0, caps.exposure.min, caps.exposure.max) });
    setupEvSlider();
    syncTools();
    applyPreview();
  }

  // 기기가 기능이 있다고 해 놓고 실제로는 무시하는 경우가 있어요.
  // 값을 넣고 잠시 뒤 확인해서, 안 먹으면 앱이 대신 처리하는 방식으로 바꿔요.
  const verifyTimers = {};
  function verifyTrack(key, value, tol, onFail) {
    clearTimeout(verifyTimers[key]);
    const t = track;
    verifyTimers[key] = setTimeout(() => {
      if (!t || t !== track || !t.getSettings) return;
      const got = t.getSettings()[key];
      if (typeof got !== 'number' || Math.abs(got - value) > tol) onFail();
    }, 500);
  }

  function zoomFallback() {
    if (!caps.zoom) return;
    caps.zoom = null;
    setZoom(zoom);
  }
  function exposureFallback() {
    if (!caps.exposure) return;
    caps.exposure = null;
    const keep = ev;
    setupEvSlider();
    evSlider.value = clamp(keep, Number(evSlider.min), Number(evSlider.max));
    setEv(evSlider.value);
  }

  function applyTrack(c) {
    if (!track || !track.applyConstraints) return Promise.resolve();
    return track.applyConstraints({ advanced: [c] }).catch(() => {});
  }

  retryCam.addEventListener('click', startCamera);
  $('switchCam').addEventListener('click', () => {
    S.facing = S.facing === 'user' ? 'environment' : 'user';
    save();
    $('captureInput').setAttribute('capture', S.facing === 'user' ? 'user' : 'environment');
    startCamera();
  });

  // 화면을 벗어나면 카메라를 끄고, 돌아오면 다시 켜요 (배터리, 다른 앱 충돌 방지)
  document.addEventListener('visibilitychange', () => {
    // 권한을 바꾸러 설정에 다녀온 경우에도 돌아오면 다시 켜 봐요
    if (document.hidden) stopCamera();
    else if (!stream) startCamera();
  });

  // ---------- 줌 ----------
  const DIGITAL_MAX = 4;
  const zoomRange = () => caps.zoom ? { min: caps.zoom.min, max: caps.zoom.max } : { min: 1, max: DIGITAL_MAX };
  const digitalZoom = () => caps.zoom ? 1 : zoom; // 기기 줌이 없으면 사진 가운데를 잘라서 확대

  let zoomRaf = 0;
  function setZoom(z) {
    const r = zoomRange();
    zoom = clamp(z, r.min, r.max);
    if (caps.zoom && !zoomRaf) {
      zoomRaf = requestAnimationFrame(() => {
        zoomRaf = 0;
        if (!caps.zoom) return;
        const z = zoom;
        applyTrack({ zoom: z }).then(() => verifyTrack('zoom', z, Math.max((caps.zoom && caps.zoom.step) || 0.1, 0.1) * 1.5, zoomFallback));
      });
    }
    applyVideoTransform();
    const shown = Math.round(zoom * 10) / 10;
    $('zoomBtn').textContent = (Number.isInteger(shown) ? String(shown) : shown.toFixed(1)) + '×';
  }

  $('zoomBtn').addEventListener('click', () => {
    const r = zoomRange();
    const steps = [1, 2, 3, 5].filter((s) => s >= r.min && s <= r.max);
    const next = steps.find((s) => s > zoom + 0.05);
    setZoom(next !== undefined ? next : r.min);
  });

  // 두 손가락으로 벌리고 오므려서 확대, 축소
  const pts = new Map();
  let pinch = null;
  finder.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zoom };
    }
  });
  finder.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2 && stream) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      setZoom(pinch.z * d / pinch.d);
    }
  });
  const endPt = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
  finder.addEventListener('pointerup', endPt);
  finder.addEventListener('pointercancel', endPt);
  finder.addEventListener('pointerleave', endPt);

  function applyVideoTransform() {
    const d = digitalZoom();
    const mx = video.dataset.mirror ? -d : d;
    video.style.transform = (mx === 1 && d === 1) ? '' : `scale(${mx}, ${d})`;
  }

  // ---------- 밝기 ----------
  const evSlider = $('ev');
  const swBright = () => caps.exposure ? 1 : Math.pow(2, ev * 0.5); // 기기 노출 조절이 없으면 사진 밝기로

  function setupEvSlider() {
    if (caps.exposure) {
      evSlider.min = caps.exposure.min;
      evSlider.max = caps.exposure.max;
      evSlider.step = caps.exposure.step || 0.1;
    } else {
      evSlider.min = -1.5; evSlider.max = 1.5; evSlider.step = 0.1;
    }
    evSlider.value = 0;
    showEv();
  }
  function showEv() {
    const v = Math.round(ev * 10) / 10;
    const label = v === 0 ? '0' : (v > 0 ? '+' : '') + v.toFixed(1);
    $('evVal').textContent = label;
    $('evState').textContent = v === 0 ? '밝기' : '밝기 ' + label;
    $('evBtn').classList.toggle('on', v !== 0 || !$('evBar').classList.contains('hidden'));
  }
  function setEv(v) {
    ev = Number(v) || 0;
    if (caps.exposure) {
      const v = ev;
      applyTrack({ exposureCompensation: v })
        .then(() => verifyTrack('exposureCompensation', v, Math.max(caps.exposure ? caps.exposure.step || 0.1 : 0.1, 0.1) * 1.5, exposureFallback));
    }
    showEv();
    applyPreview();
  }
  evSlider.addEventListener('input', (e) => setEv(e.target.value));
  $('evReset').addEventListener('click', () => { evSlider.value = 0; setEv(0); });
  $('evBtn').addEventListener('click', () => { $('evBar').classList.toggle('hidden'); showEv(); });

  // ---------- 플래시, 타이머 ----------
  const flashAvailable = () => !!stream && (caps.torch || isFront); // 앞 카메라는 화면을 밝혀서
  $('flashBtn').addEventListener('click', () => { S.flash = !S.flash; save(); syncTools(); });
  $('timerBtn').addEventListener('click', () => {
    S.timer = S.timer === 0 ? 3 : S.timer === 3 ? 10 : 0;
    save();
    syncTools();
  });

  function syncTools() {
    const live = !!stream;
    $('tools').classList.toggle('hidden', !live);
    $('zoomBtn').classList.toggle('hidden', !live);
    if (!live) $('evBar').classList.add('hidden');
    $('flashBtn').classList.toggle('hidden', !flashAvailable());
    $('flashBtn').classList.toggle('on', S.flash);
    $('flashState').textContent = S.flash ? '켬' : '끔';
    $('timerBtn').classList.toggle('on', S.timer > 0);
    $('timerState').textContent = S.timer ? S.timer + '초' : '끔';
    setZoom(zoom);
  }

  // ---------- 미리보기 (필름 색감 + 스탬프 위치) ----------
  function currentLook() { return FILM.LOOKS.find(l => l.id === S.look) || FILM.LOOKS[0]; }

  function drawOverlay() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(finder.clientWidth * dpr), h = Math.round(finder.clientHeight * dpr);
    if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (S.stampOn) FILM.drawStamp(ctx, w, h, stampOpts(), null);
  }

  function applyPreview() {
    const b = swBright();
    video.style.filter = currentLook().css + (Math.abs(b - 1) > 0.001 ? ` brightness(${b.toFixed(3)})` : '');
    finder.classList.toggle('square', S.frame === 'polaroid');
    applyVideoTransform();
    // 칸 크기가 바뀐 다음 다시 그리기
    requestAnimationFrame(() => requestAnimationFrame(drawOverlay));
  }
  window.addEventListener('resize', () => requestAnimationFrame(drawOverlay));

  // ---------- 필름 고르기 ----------
  const films = $('films');
  FILM.LOOKS.forEach(l => {
    const b = document.createElement('button');
    b.className = 'film';
    b.dataset.v = l.id;
    b.innerHTML = `<b>${l.name} ${l.jp}</b><span>${l.desc}</span><span class="sw" style="background:${l.swatch}"></span>`;
    b.addEventListener('click', () => { S.look = l.id; save(); syncUI(); });
    films.appendChild(b);
  });

  // ---------- 설정 화면 ----------
  function bindSeg(id, key, parse) {
    const el = $(id);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      S[key] = parse ? parse(b.dataset.v) : b.dataset.v;
      save();
      syncUI();
    });
  }
  bindSeg('stampColor', 'stampColor');
  bindSeg('stampFormat', 'stampFormat');
  bindSeg('stampDateMode', 'stampDateMode');
  bindSeg('frame', 'frame');
  bindSeg('grain', 'grain', Number);

  const bindSwitch = (id, key) => $(id).addEventListener('change', (e) => { S[key] = e.target.checked; save(); syncUI(); });
  bindSwitch('stampOn', 'stampOn');
  bindSwitch('leakOn', 'leak');
  bindSwitch('dustOn', 'dust');
  bindSwitch('soundOn', 'sound');
  bindSwitch('autoSaveOn', 'autoSave');

  $('stampDate').addEventListener('change', (e) => { S.stampDate = e.target.value; save(); syncUI(); });
  $('quickStamp').addEventListener('click', () => { S.stampOn = !S.stampOn; save(); syncUI(); });

  function setSeg(id, value) {
    $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', String(b.dataset.v) === String(value)));
  }

  function syncUI() {
    films.querySelectorAll('.film').forEach(b => b.classList.toggle('on', b.dataset.v === S.look));
    $('stampOn').checked = S.stampOn;
    $('leakOn').checked = S.leak;
    $('dustOn').checked = S.dust;
    $('soundOn').checked = S.sound;
    $('autoSaveOn').checked = S.autoSave;
    setSeg('stampColor', S.stampColor);
    setSeg('stampFormat', S.stampFormat);
    setSeg('stampDateMode', S.stampDateMode);
    setSeg('frame', S.frame);
    setSeg('grain', S.grain);
    ['stampColor', 'stampFormat', 'stampDateMode'].forEach(id => $(id).classList.toggle('disabled', !S.stampOn));
    const di = $('stampDate');
    di.classList.toggle('hidden', !(S.stampOn && S.stampDateMode === 'custom'));
    if (!S.stampDate) {
      const t = new Date();
      S.stampDate = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    }
    di.value = S.stampDate;
    $('quickStampState').textContent = S.stampOn ? '켜짐' : '꺼짐';
    syncTools();
    applyPreview();
  }

  // 안드로이드 뒤로 가기 버튼을 누르면 앱이 꺼지지 않고 열린 창만 닫히게 해요
  const sheetStack = [];
  function hideSheet(id) {
    $(id).classList.add('hidden');
    if (id === 'album') clearGrid();
  }
  function openSheet(id) {
    if (!$(id).classList.contains('hidden')) return;
    $(id).classList.remove('hidden');
    sheetStack.push(id);
    try { history.pushState({ komorebiSheet: id }, ''); } catch (e) { /* 안 되면 그냥 둠 */ }
  }
  function closeSheet(id) {
    if ($(id).classList.contains('hidden')) return;
    if (sheetStack[sheetStack.length - 1] === id && history.state && history.state.komorebiSheet === id) {
      history.back(); // popstate에서 닫혀요
      return;
    }
    const i = sheetStack.lastIndexOf(id);
    if (i >= 0) sheetStack.splice(i, 1);
    hideSheet(id);
  }
  window.addEventListener('popstate', () => {
    const id = sheetStack.pop();
    if (id) hideSheet(id);
  });
  $('openSettings').addEventListener('click', () => openSheet('settings'));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeSheet(b.dataset.close)));
  document.querySelectorAll('.sheet').forEach(s => s.addEventListener('click', (e) => { if (e.target === s) closeSheet(s.id); }));

  // ---------- 촬영과 현상 ----------
  // 다시 뽑기용 원본은 이번에 켠 동안 찍은 최근 몇 장만 들고 있어요
  const sources = new Map(); // 앨범 id → { source, opts, seed }
  const KEEP_SOURCE = 6;

  // 원본을 (줌만큼 가운데를 잘라) 긴 변 2400px로 줄여서 들고 있기
  function snapshotSource(src, w, h, z) {
    z = z || 1;
    const sw = w / z, sh = h / z, sx = (w - sw) / 2, sy = (h - sh) / 2;
    const k = Math.min(1, 2400 / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.round(sw * k);
    c.height = Math.round(sh * k);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }

  function fileName(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `komorebi_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg`;
  }

  const toBlob = (canvas, q) => new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));

  // 효과를 입혀 JPEG와 작은 미리보기를 만들어요
  function develop(source, opts, seed, photoDate) {
    return new Promise((resolve, reject) => {
      // 셔터 애니메이션이 먼저 보이도록 한 박자 쉬고 처리
      setTimeout(async () => {
        try {
          const out = FILM.render(source, source.width, source.height, Object.assign({}, opts, { seed }));
          const raw = await toBlob(out, 0.92);
          const blob = await withPhotoDate(raw, photoDate);
          const k = 360 / Math.max(out.width, out.height);
          const t = document.createElement('canvas');
          t.width = Math.round(out.width * k);
          t.height = Math.round(out.height * k);
          const tctx = t.getContext('2d');
          tctx.imageSmoothingQuality = 'high';
          tctx.drawImage(out, 0, 0, t.width, t.height);
          const thumbBlob = await toBlob(t, 0.8);
          resolve({ blob, thumb: thumbBlob });
        } catch (e) { reject(e); }
      }, 60);
    });
  }

  let thumbUrl = null;
  function setThumb(rec) {
    if (thumbUrl) URL.revokeObjectURL(thumbUrl);
    thumbUrl = rec ? URL.createObjectURL(rec.thumb || rec.blob) : null;
    thumb.style.backgroundImage = thumbUrl ? `url(${thumbUrl})` : '';
  }

  // 휴대폰에 바로 내려받기 (Download 폴더 → 갤러리에도 보여요)
  function downloadRec(rec) {
    try {
      const u = URL.createObjectURL(rec.blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = rec.name;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 15000);
    } catch (e) { /* 실패해도 앨범에는 남아 있어요 */ }
  }

  let busy = false;
  // photoDate: 사진이 찍힌 때 (카메라는 지금, 불러온 사진은 그 사진의 날짜)
  async function takeFrom(src, w, h, { mirror = false, zoom: z = 1, bright = 1, photoDate = null } = {}) {
    busy = true;
    shutter.disabled = true;
    const when = photoDate || new Date();
    try {
      const source = snapshotSource(src, w, h, z);
      const opts = {
        look: S.look, grain: S.grain, leak: S.leak, dust: S.dust, frame: S.frame,
        mirror, bright, stamp: stampOpts(photoDate), maxSide: 2048
      };
      const seed = (Math.random() * 2 ** 31) | 0;
      const dev = await develop(source, opts, seed, when);
      const rec = await Album.add({ name: fileName(when), created: Date.now(), date: when.getTime(), blob: dev.blob, thumb: dev.thumb });
      sources.set(rec.id, { source, opts, seed });
      if (sources.size > KEEP_SOURCE) sources.delete(sources.keys().next().value);
      Album.askPersist();
      if (S.autoSave) downloadRec(rec);
      setThumb(rec);
      thumb.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
      return rec;
    } catch (e) {
      alert('사진을 만드는 중에 문제가 생겼어요. 다시 찍어 주세요.');
      return null;
    } finally {
      busy = false;
      shutter.disabled = false;
    }
  }

  function screenFlash(on) { $('screenFlash').classList.toggle('on', on); }

  async function capture() {
    if (busy || !stream || !video.videoWidth) return;
    busy = true;
    const useTorch = S.flash && caps.torch;
    const useScreen = S.flash && !caps.torch && isFront;
    let frame = null;
    try {
      if (useTorch) { await applyTrack({ torch: true }); await sleep(450); }
      if (useScreen) { screenFlash(true); await sleep(280); }
      if (S.sound) Sound.shutter();
      if (!useScreen) {
        const f = $('flash');
        f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
      }
      if (navigator.vibrate) navigator.vibrate(25);
      // 이 순간의 화면을 바로 떠 둬요
      frame = snapshotSource(video, video.videoWidth, video.videoHeight, digitalZoom());
    } catch (e) {
      frame = null;
    } finally {
      if (useTorch) applyTrack({ torch: false });
      if (useScreen) setTimeout(() => screenFlash(false), 120);
      busy = false;
    }
    if (!frame) { alert('사진을 찍지 못했어요. 다시 눌러 주세요.'); return; }
    const rec = await takeFrom(frame, frame.width, frame.height, {
      mirror: !!video.dataset.mirror, bright: swBright()
    });
    if (rec && !localStorage.getItem('komorebi.tipShown')) {
      localStorage.setItem('komorebi.tipShown', '1');
      openViewer([rec], 0);
    }
  }

  // 셀프 타이머
  let countdown = null;
  function cancelCountdown() {
    if (!countdown) return;
    clearTimeout(countdown.t);
    countdown = null;
    $('countdown').classList.add('hidden');
    shutter.classList.remove('counting');
  }
  function startCountdown(sec) {
    let left = sec;
    const el = $('countdown');
    shutter.classList.add('counting');
    countdown = { t: 0 };
    const step = () => {
      if (!countdown) return;
      if (left <= 0) {
        el.classList.add('hidden');
        shutter.classList.remove('counting');
        countdown = null;
        capture();
        return;
      }
      el.textContent = left;
      el.classList.remove('hidden', 'pop'); void el.offsetWidth; el.classList.add('pop');
      if (S.sound) Sound.tick(left === 1);
      left -= 1;
      countdown.t = setTimeout(step, 1000);
    };
    step();
  }

  shutter.addEventListener('click', () => {
    Sound.unlock();
    if (countdown) { cancelCountdown(); return; }
    if (!stream || !video.videoWidth) {
      $('captureInput').click();
      return;
    }
    if (busy) return;
    if (S.timer > 0) startCountdown(S.timer);
    else capture();
  });

  // fromAlbum: 앨범에서 고른 사진이면 그 사진에 적힌 날짜를 써요
  async function fromFile(file, fromAlbum) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      let photoDate = null;
      if (fromAlbum) {
        photoDate = await readPhotoDate(file);
        if (!photoDate && file.lastModified) photoDate = new Date(file.lastModified);
      }
      const img = new Image();
      img.src = url;
      await img.decode();
      const rec = await takeFrom(img, img.naturalWidth, img.naturalHeight, { photoDate });
      if (rec) openViewer([rec], 0);
    } catch (e) {
      alert('사진을 불러오지 못했어요.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  $('captureInput').addEventListener('change', (e) => { fromFile(e.target.files[0], false); e.target.value = ''; });
  $('pickInput').addEventListener('change', (e) => { fromFile(e.target.files[0], true); e.target.value = ''; });

  // ---------- 앨범 ----------
  let gridUrls = [];
  function clearGrid() {
    gridUrls.forEach((u) => URL.revokeObjectURL(u));
    gridUrls = [];
    $('albumGrid').innerHTML = '';
  }

  async function renderAlbum() {
    const rows = await Album.list();
    clearGrid();
    const grid = $('albumGrid');
    $('albumEmpty').classList.toggle('hidden', rows.length > 0);
    $('albumCount').textContent = rows.length ? rows.length + '장' : '';
    $('albumMemNote').classList.toggle('hidden', !Album.isMemoryOnly());
    rows.forEach((r, i) => {
      const b = document.createElement('button');
      b.className = 'cell';
      const u = URL.createObjectURL(r.thumb || r.blob);
      gridUrls.push(u);
      b.style.backgroundImage = `url(${u})`;
      b.setAttribute('aria-label', '사진 ' + (i + 1));
      b.addEventListener('click', () => openViewer(rows, i));
      grid.appendChild(b);
    });
    return rows;
  }

  thumb.addEventListener('click', async () => {
    openSheet('album');
    await renderAlbum();
  });

  // ---------- 사진 보기, 저장, 공유, 지우기 ----------
  const canShareFiles = (() => {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] })); }
    catch (e) { return false; }
  })();
  if (canShareFiles) $('shareBtn').classList.remove('hidden');

  let viewList = [];
  let viewIdx = -1;
  let viewUrl = null;

  function openViewer(list, i) {
    viewList = list;
    showAt(i);
    openSheet('result');
  }

  function showAt(i) {
    if (i < 0 || i >= viewList.length) return;
    viewIdx = i;
    const rec = viewList[i];
    if (viewUrl) URL.revokeObjectURL(viewUrl);
    viewUrl = URL.createObjectURL(rec.blob);
    $('resultImg').src = viewUrl;
    const a = $('saveBtn');
    a.href = viewUrl;
    a.download = rec.name;
    $('reroll').classList.toggle('hidden', !sources.has(rec.id));
    $('prevBtn').classList.toggle('hidden', viewList.length < 2 || i === 0);
    $('nextBtn').classList.toggle('hidden', viewList.length < 2 || i === viewList.length - 1);
    const d = new Date(rec.date || rec.created);
    $('resultTitle').textContent = viewList.length > 1 ? `${i + 1} / ${viewList.length}` : '찍은 사진';
    $('resultDate').textContent = `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
  }

  $('prevBtn').addEventListener('click', () => showAt(viewIdx - 1));
  $('nextBtn').addEventListener('click', () => showAt(viewIdx + 1));

  // 옆으로 밀어서 넘기기
  let swipeX = null;
  $('resultImg').addEventListener('touchstart', (e) => { swipeX = e.touches[0].clientX; }, { passive: true });
  $('resultImg').addEventListener('touchend', (e) => {
    if (swipeX == null) return;
    const dx = e.changedTouches[0].clientX - swipeX;
    swipeX = null;
    if (Math.abs(dx) > 50) showAt(viewIdx + (dx < 0 ? 1 : -1));
  });

  $('reroll').addEventListener('click', async () => {
    const rec = viewList[viewIdx];
    const src = rec && sources.get(rec.id);
    if (!src) return;
    const btn = $('reroll');
    btn.disabled = true;
    try {
      src.seed = (Math.random() * 2 ** 31) | 0;
      const dev = await develop(src.source, src.opts, src.seed, new Date(rec.date || rec.created));
      rec.blob = dev.blob;
      rec.thumb = dev.thumb;
      await Album.put(rec);
      showAt(viewIdx);
      const latest = await Album.latest();
      if (latest && latest.id === rec.id) setThumb(rec);
      if (!$('album').classList.contains('hidden')) renderAlbum();
    } catch (e) {
      alert('다시 뽑지 못했어요.');
    } finally {
      btn.disabled = false;
    }
  });

  $('shareBtn').addEventListener('click', async () => {
    const rec = viewList[viewIdx];
    if (!rec) return;
    try {
      await navigator.share({ files: [new File([rec.blob], rec.name, { type: 'image/jpeg' })] });
    } catch (e) { /* 사용자가 닫으면 그냥 둠 */ }
  });

  $('deleteBtn').addEventListener('click', async () => {
    const rec = viewList[viewIdx];
    if (!rec) return;
    if (!confirm('이 사진을 앱에서 지울까요? 휴대폰에 저장해 둔 파일은 그대로 남아요.')) return;
    await Album.remove(rec.id);
    sources.delete(rec.id);
    viewList.splice(viewIdx, 1);
    setThumb(await Album.latest());
    if (!$('album').classList.contains('hidden')) renderAlbum();
    if (!viewList.length) { closeSheet('result'); return; }
    showAt(Math.min(viewIdx, viewList.length - 1));
  });

  // ---------- 시작 ----------
  $('captureInput').setAttribute('capture', S.facing === 'user' ? 'user' : 'environment');
  syncUI();
  Album.latest().then(setThumb).catch(() => {});
  startCamera();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
