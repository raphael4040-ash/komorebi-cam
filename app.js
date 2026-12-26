/* こもれび カメラ — 화면과 카메라 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const { Album, Sound, readPhotoDate, withPhotoDate } = window.EXTRAS;
  // 업데이트 직후 예전 extras.js가 잠깐 섞여도 앱은 열리게
  const HalfKeep = window.EXTRAS.HalfKeep || { save() {}, clear() {}, load: async () => null };

  const video = $('video');
  const overlay = $('overlay');
  const finder = $('finder');
  const camMsg = $('camMsg');
  const camMsgText = $('camMsgText');
  const retryCam = $('retryCam');
  const shutter = $('shutter');
  const thumb = $('thumb');

  // 안드로이드 앱(APK) 안에서 열렸을 때만 있는 연결. 갤러리 저장, 볼륨 버튼, 공유를 맡아요
  const NATIVE = (window.KomorebiNative && typeof window.KomorebiNative.saveImage === 'function') ? window.KomorebiNative : null;
  if (NATIVE) document.documentElement.classList.add('native-app');
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }
  // 갤러리(사진/Komorebi 앨범)에 바로 저장. 잘 되면 true
  async function nativeSave(blob, name, date) {
    try {
      const err = NATIVE.saveImage(await blobToBase64(blob), name, Number(date) || Date.now());
      return !err;
    } catch (e) { return false; }
  }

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
    autoSave: true,
    aspect: '3:4',
    fxPreview: true,
    saveOriginal: false,
    grid: false,
    level: false,
    mirrorFront: true,
    lensId: '',
    strengths: {},  // 필름마다 색감 강도 (1이 보통)
    roll: 0,        // 필름 한 롤 모드: 0(끔), 24, 36
    volumeShutter: true, // 앱에서 볼륨 버튼으로 찍기
    double: false,      // 겹쳐 찍기(이중 노출)
    lens: 'none',       // 렌즈 효과: none, vignette, soft, toy
    photoSize: 'large', // 저장 크기: normal(긴 변 2048), large(3072), max(4096)
    hqCapture: true,    // 폰 사진 모드로 최대 해상도 받기
    nativeCam: true,    // 앱(APK)에서 폰 카메라로 직접 찍기
    realZoom: true,     // 카메라 움직임 권한을 받아 카메라 자체 줌 쓰기
    ptzDenied: false    // 그 권한을 거절해서 다시 묻지 않을 때
  };
  let S;
  try {
    const stored = JSON.parse(localStorage.getItem('komorebi.settings') || '{}');
    S = Object.assign({}, DEFAULTS, stored);
    // 예전 버전은 폴라로이드면 정사각형이었어요
    if (!('aspect' in stored) && stored.frame === 'polaroid') S.aspect = '1:1';
    if (!FILM.LENSES.some((l) => l.id === S.lens)) S.lens = 'none';
  } catch (e) { S = Object.assign({}, DEFAULTS); }

  // 화면비 (가로 / 세로)
  const ASPECTS = { '3:4': 3 / 4, '1:1': 1, '3:2': 3 / 2, 'half': 0.72 };
  const ASPECT_LABEL = { '3:4': '3:4', '1:1': '1:1', '3:2': '3:2', 'half': '하프' };
  if (!ASPECTS[S.aspect]) S.aspect = '3:4';
  const HALF_GAP = 0.03; // 하프 프레임 두 칸 사이 틈 (칸 너비 대비)
  let halfFirst = null;   // 하프 프레임 첫 칸 { panel, bright }
  // 첫 칸은 카메라를 바꾸거나 앱을 껐다 켜도 남도록 기기에도 적어 둬요
  function setHalf(v) {
    halfFirst = v;
    if (!v) { HalfKeep.clear(); return; }
    HalfKeep.save(() => new Promise((res) => v.panel.toBlob(res, 'image/jpeg', 0.95)), v.bright);
  }
  // 저장 크기 (사진 긴 변 픽셀)
  const SIZES = { normal: 2048, large: 3072, max: 4096 };
  if (!SIZES[S.photoSize]) S.photoSize = 'large';
  const maxSide = () => SIZES[S.photoSize] || 3072;
  // 효과 넣기 전 사진은 조금 더 크게 들고 있어요 (세로로 자르면 긴 변이 줄어서)
  const sourceCap = () => Math.round(maxSide() * 4 / 3);
  const save = () => { try { localStorage.setItem('komorebi.settings', JSON.stringify(S)); } catch (e) { /* 저장 못해도 계속 */ } };

  // 스탬프 날짜: 직접 고른 날짜 > 사진에 적힌 날짜 > 오늘
  function stampDate(photoDate) {
    if (S.stampDateMode === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(S.stampDate)) {
      const [y, m, d] = S.stampDate.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    return photoDate || new Date();
  }
  const strengthOf = (id) => {
    const v = S.strengths && S.strengths[id];
    return typeof v === 'number' ? v : 1;
  };
  const stampOpts = (photoDate) => ({ on: S.stampOn, color: S.stampColor, format: S.stampFormat, date: stampDate(photoDate) });

  // ---------- 인앱 브라우저 안내 ----------
  (function detectInApp() {
    const ua = navigator.userAgent || '';
    const inApp = /KAKAOTALK|Instagram|FBAN|FBAV|FB_IAB|\bLine\/|NAVER\(inapp|DaumApps|everytimeApp|; wv\)/i.test(ua);
    if (!inApp || NATIVE) return;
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

  // ---------- 앱(APK)의 폰 카메라 ----------
  // 웹의 카메라는 영상용이라 화면도 사진도 흐려요. 앱에서는 폰 카메라를 직접 켜서
  // 미리보기는 웹 화면 뒤에 깔고(뷰파인더 자리를 투명하게 비워요), 사진은 카메라의 사진 모드로 받아요.
  const NATIVE_CAM = !!NATIVE && typeof NATIVE.camStart === 'function';
  const nat = { on: false, broken: false, info: null, wait: null, shot: null };
  const useNativeCam = () => NATIVE_CAM && S.nativeCam && !nat.broken;
  // 지금 찍을 수 있는 상태인지 (앱 카메라는 video를 쓰지 않아요)
  const camLive = () => !!stream && (nat.on || !!video.videoWidth);
  window.komorebiCam = (ev) => {
    if (!ev) return;
    if (ev.type === 'opening') { if (nat.wait) nat.wait.opening(); return; }
    if (ev.type === 'ready') { if (nat.wait) nat.wait.done(ev); return; }
    if (ev.type === 'error') {
      if (nat.wait) { nat.wait.done(ev); return; }
      if (!nat.on) return;
      stopCamera();
      syncTools();
      applyPreview();
      showCamMsg('카메라가 꺼졌어요.\n다른 앱이 카메라를 쓰고 있다면 닫고 "카메라 다시 켜기"를 눌러 주세요.', true);
      return;
    }
    if ((ev.type === 'photo' || ev.type === 'photoError') && nat.shot) {
      const done = nat.shot;
      nat.shot = null;
      done(ev);
    }
  };
  // 켜질 때까지 기다려요. { type: 'ready' | 'error' | 'aborted' }
  function openNative() {
    return new Promise((resolve) => {
      let timer = 0;
      const w = {
        opening() { clearTimeout(timer); timer = setTimeout(() => w.done({ type: 'error', code: 'timeout' }), 9000); },
        done(ev) {
          if (nat.wait !== w) return;
          clearTimeout(timer);
          nat.wait = null;
          resolve(ev);
        }
      };
      nat.wait = w;
      syncHole();
      sendFilter();
      NATIVE.camStart(S.facing);
    });
  }
  function closeNative() {
    if (!NATIVE_CAM) return;
    if (nat.wait) nat.wait.done({ type: 'aborted' });
    if (nat.shot) { const d = nat.shot; nat.shot = null; d({ type: 'photoError', detail: 'closed' }); }
    if (nat.on || document.documentElement.classList.contains('native-cam')) {
      nat.on = false;
      nat.info = null;
      document.documentElement.classList.remove('native-cam');
    }
    try { NATIVE.camStop(); } catch (e) { /* 그냥 둠 */ }
  }
  // 앱 카메라로 한 장. { blob, info } 또는 null
  async function shootNative(flash) {
    if (nat.shot) return null;
    const ev = await new Promise((resolve) => {
      const t = setTimeout(() => { if (nat.shot) { nat.shot = null; resolve({ type: 'photoError' }); } }, 30000); // 어두운 곳에서 플래시까지 쓰면 몇 초 걸려요
      nat.shot = (e) => { clearTimeout(t); resolve(e); };
      NATIVE.camShoot(!!flash);
    });
    if (ev.type !== 'photo') return null;
    const b64 = NATIVE.camPhoto(String(ev.id));
    if (!b64) return null;
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return { blob: new Blob([u8], { type: 'image/jpeg' }), info: { via: ev.via, w: ev.w, h: ev.h } };
  }
  // 받은 사진을 현상할 수 있게 풀어요 (사진에 적힌 방향대로 바로 세워져요)
  async function decodeShot(blob, cap) {
    const bmp = await decodeCapped(blob, cap);
    const c = snapshotSource(bmp, bmp.width, bmp.height, 1, cap);
    bmp.close && bmp.close();
    return c;
  }
  // 뷰파인더가 있는 자리를 앱에 알려 줘서 미리보기를 딱 맞춰요
  let holeKey = '';
  function syncHole() {
    if (!NATIVE_CAM) return;
    const b = finder.getBoundingClientRect();
    const key = [b.left, b.top, b.width, b.height, window.innerWidth].map((v) => v.toFixed(2)).join('|');
    if (key === holeKey || !b.width) return;
    holeKey = key;
    const h = $('camHole').style;
    h.left = b.left + 'px'; h.top = b.top + 'px'; h.width = b.width + 'px'; h.height = b.height + 'px';
    NATIVE.camLayout(b.left, b.top, b.width, b.height, window.innerWidth);
  }
  if (NATIVE_CAM) {
    if (window.ResizeObserver) new ResizeObserver(syncHole).observe(finder);
    window.addEventListener('scroll', syncHole, { passive: true });
    window.addEventListener('resize', syncHole);
    setInterval(() => { if (nat.on && !document.hidden) syncHole(); }, 300); // 안내 배너가 열리고 닫힐 때 등
  }
  // 미리보기 색감은 CSS 필터 대신 같은 뜻의 색 행렬로 보내요
  let filterKey = '';
  function sendFilter() {
    if (!NATIVE_CAM) return;
    const m = FILM.cssMatrix(previewCss(), currentLook().tint, Math.min(1, strengthOf(S.look)));
    const csv = m.map((v) => v.toFixed(4)).join(',');
    if (csv === filterKey) return;
    filterKey = csv;
    NATIVE.camFilter(csv);
  }

  // ---------- 카메라 ----------
  let stream = null;
  let track = null;
  let imageCapture = null; // 폰 사진 모드로 찍기 (ImageCapture)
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
    closeNative();
    releaseAwake();
    clearTimeout(focusReset);
    track = null;
    caps = {};
    video.srcObject = null;
  }

  // 켜는 중에 앞뒤나 렌즈를 또 바꾸면, 다 켜진 뒤 마지막에 고른 카메라로 다시 켜요
  const camKey = () => [S.facing, S.lensId, S.realZoom, S.nativeCam].join('|');
  let startedKey = '';
  async function startCamera() {
    if (starting) return;
    starting = true;
    startedKey = camKey();
    try {
      if (useNativeCam()) {
        showCamMsg('카메라를 켜는 중이에요…', false);
        stopCamera();
        const ev = await openNative();
        if (ev.type === 'aborted' || document.hidden) { stopCamera(); return; }
        if (ev.type === 'ready') { nativeStarted(ev); return; }
        if (ev.code === 'denied') throw { name: 'NotAllowedError' };
        if (ev.code === 'busy') throw { name: 'NotReadableError' };
        // 앱 카메라를 못 켜는 폰이면 예전 방식(웹 카메라)으로 켜요
        nat.broken = true;
        closeNative();
        setTimeout(() => toast('폰 카메라를 직접 켜지 못해서 웹 카메라로 찍어요. 화질이 떨어질 수 있어요', 4200), 600);
      }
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
      const useLens = S.facing === 'environment' && S.lensId;
      // 실제 줌: zoom을 달라고 하면 브라우저가 "카메라 사용 및 이동" 권한을 물어요
      const askPtz = S.realZoom && !S.ptzDenied && ptzSupported();
      const want = {
        audio: false,
        video: Object.assign(
          useLens ? { deviceId: { exact: S.lensId } } : { facingMode: { ideal: S.facing } },
          { width: { ideal: 2560 }, height: { ideal: 1920 } },
          askPtz ? { zoom: true } : {})
      };
      try {
        stream = await navigator.mediaDevices.getUserMedia(want);
      } catch (e0) {
        let e = e0;
        // 움직임 권한만 거절한 경우: 줌 없이 한 번 더 (카메라는 허용돼 있으면 켜져요)
        if (askPtz && e && (e.name === 'NotAllowedError' || e.name === 'OverconstrainedError' || e.name === 'TypeError')) {
          delete want.video.zoom;
          try {
            stream = await navigator.mediaDevices.getUserMedia(want);
            S.ptzDenied = true;
            save();
            // 앱(APK)은 이 권한을 받을 수 없는 경우가 많아서, 설정으로 보내지 않아요
            setTimeout(() => toast(NATIVE
              ? '이 앱에서는 카메라 자체 줌을 쓸 수 없어서 화면을 키우는 방식으로 확대해요'
              : '실제 줌 권한이 없어서 화면을 키우는 방식으로 확대해요. 설정 → 화질에서 다시 켤 수 있어요', 4200), 600);
            e = null;
          } catch (e1) { e = e1; }
        }
        if (!e) { /* 줌 없이 켜졌어요 */ } else if (e && (e.name === 'OverconstrainedError' || e.name === 'NotReadableError' || e.name === 'NotFoundError')) {
          // 고른 렌즈가 없어졌거나 해상도를 못 맞추면 기본 카메라로 한 번 더
          if (useLens && S.lensId === want.video.deviceId.exact) { S.lensId = ''; startedKey = camKey(); save(); }
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: S.facing } });
        } else {
          throw e;
        }
      }
      // 켜는 사이에 앱을 나갔으면 카메라를 켜 둔 채로 두지 않아요 (돌아오면 다시 켜요)
      if (document.hidden) { stopCamera(); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      if (!stream || document.hidden) { stopCamera(); return; }
      track = stream.getVideoTracks()[0];
      watchEnded(track);
      imageCapture = null;
      hqFailures = 0;
      const settings = track.getSettings ? track.getSettings() : {};
      isFront = settings.facingMode ? settings.facingMode === 'user' : S.facing === 'user';
      video.dataset.mirror = isFront ? '1' : '';
      hideCamMsg();
      readCaps();
      keepAwake();
      findLenses();
    } catch (e) {
      stopCamera();
      const name = e && e.name;
      if ((name === 'NotAllowedError' || name === 'SecurityError') && NATIVE) {
        showCamMsg('카메라 권한이 꺼져 있어요.\n휴대폰 설정 → 애플리케이션 → こもれび → 권한에서\n카메라를 "허용"으로 바꾼 뒤 "카메라 다시 켜기"를 눌러 주세요.', true);
      } else if (name === 'NotAllowedError' || name === 'SecurityError') {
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
      if (camKey() !== startedKey && !document.hidden) startCamera();
    }
  }

  function nativeStarted(info) {
    nat.on = true;
    nat.info = info;
    stream = { getTracks: () => [] };
    track = null;
    imageCapture = null;
    isFront = info.facing === 'user';
    video.dataset.mirror = isFront ? '1' : '';
    document.documentElement.classList.add('native-cam');
    hideCamMsg();
    readCaps();
    keepAwake();
    lenses = [];
    syncTools();
  }

  // 다른 앱이나 전화가 카메라를 가져가면 화면이 멈춘 채로 있지 않고 다시 켜는 버튼을 보여 줘요
  function watchEnded(t) {
    t.addEventListener('ended', () => {
      if (t !== track) return;
      stopCamera();
      syncTools();
      applyPreview();
      showCamMsg('카메라가 꺼졌어요.\n다른 앱이 카메라를 쓰고 있다면 닫고 "카메라 다시 켜기"를 눌러 주세요.', true);
    });
  }

  function ptzSupported() {
    try {
      const sc = navigator.mediaDevices.getSupportedConstraints ? navigator.mediaDevices.getSupportedConstraints() : {};
      return !!sc.zoom;
    } catch (e) { return false; }
  }

  // 기기가 줌, 플래시, 밝기 조절을 지원하는지 확인
  function readCaps() {
    let c = {};
    try { c = (track && track.getCapabilities) ? track.getCapabilities() : {}; } catch (e) { c = {}; }
    const range = (r) => (r && typeof r.max === 'number' && r.max > r.min) ? r : null;
    caps = nat.on ? {
      // 폰 카메라의 진짜 줌, 노출, 플래시
      zoom: { min: Math.min(1, nat.info.zoomMin || 1), max: Math.max(1, nat.info.zoomMax || 1), step: 0.1 },
      torch: !!nat.info.flash,
      exposure: range({ min: nat.info.evMin, max: nat.info.evMax, step: nat.info.evStep }),
      focus: ['single-shot']
    } : {
      zoom: range(c.zoom),
      torch: !!c.torch,
      exposure: range(c.exposureCompensation),
      focus: Array.isArray(c.focusMode) ? c.focusMode : []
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
    if (nat.on) {
      if ('zoom' in c) NATIVE.camZoom(c.zoom);
      if ('exposureCompensation' in c) NATIVE.camExposure(c.exposureCompensation);
      return Promise.resolve();
    }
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
    startGrain();
  });

  // ---------- 화면 꺼짐 막기 ----------
  let wakeLock = null;
  async function keepAwake() {
    try {
      if (!('wakeLock' in navigator) || wakeLock || document.hidden) return;
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (e) { wakeLock = null; }
  }
  function releaseAwake() {
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }

  // ---------- 후면 렌즈 바꾸기 (광각, 초광각 등을 웹에 따로 보여 주는 휴대폰만) ----------
  let lenses = [];
  async function findLenses() {
    lenses = [];
    try {
      if (!isFront && navigator.mediaDevices.enumerateDevices) {
        const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        lenses = all.filter((d) => {
          let facing = [];
          try { facing = (d.getCapabilities && d.getCapabilities().facingMode) || []; } catch (e) { facing = []; }
          if (facing.includes('environment')) return true;
          if (facing.includes('user')) return false;
          return /back|rear|environment|후면/i.test(d.label);
        });
      }
    } catch (e) { lenses = []; }
    syncTools();
  }
  $('lensBtn').addEventListener('click', () => {
    if (lenses.length < 2) return;
    const cur = track && track.getSettings ? track.getSettings().deviceId : S.lensId;
    const i = lenses.findIndex((d) => d.deviceId === cur);
    S.lensId = lenses[(i + 1) % lenses.length].deviceId;
    save();
    startCamera();
  });
  function lensLabel() {
    const cur = track && track.getSettings ? track.getSettings().deviceId : '';
    const i = lenses.findIndex((d) => d.deviceId === cur);
    return '렌즈 ' + (i >= 0 ? i + 1 : 1) + '/' + lenses.length;
  }

  // ---------- 터치로 초점 맞추기 ----------
  let focusReset = 0;
  let focusWarned = false;
  function focusSupported() {
    const sc = navigator.mediaDevices && navigator.mediaDevices.getSupportedConstraints
      ? navigator.mediaDevices.getSupportedConstraints() : {};
    return !!sc.pointsOfInterest && caps.focus && caps.focus.length > 0;
  }
  function showFocusRing(x, y) {
    const ring = $('focusRing');
    ring.style.left = x + 'px';
    ring.style.top = y + 'px';
    ring.classList.remove('hidden', 'on'); void ring.offsetWidth; ring.classList.add('on');
    clearTimeout(focusReset);
  }
  function focusAt(clientX, clientY) {
    if (!camLive()) return;
    const r = finder.getBoundingClientRect();
    if (nat.on) {
      NATIVE.camFocus((clientX - r.left) / r.width, (clientY - r.top) / r.height);
      showFocusRing(clientX - r.left, clientY - r.top);
      focusReset = setTimeout(() => $('focusRing').classList.add('hidden'), 1800);
      return;
    }
    if (!focusSupported()) {
      if (!focusWarned) { focusWarned = true; toast('이 휴대폰은 웹에서 터치 초점을 쓸 수 없어서 자동 초점으로 찍혀요'); }
      return;
    }
    // 화면 위치를 카메라 영상 위치로 바꿔요 (좌우 반전, 디지털 줌, 꽉 채우기 잘림 고려)
    const d = digitalZoom();
    const mx = video.dataset.mirror ? -d : d;
    const dx = (clientX - (r.left + r.width / 2)) / mx;
    const dy = (clientY - (r.top + r.height / 2)) / d;
    const vw = video.videoWidth, vh = video.videoHeight;
    const k = Math.max(r.width / vw, r.height / vh);
    const x = clamp((vw / 2 + dx / k) / vw, 0, 1);
    const y = clamp((vh / 2 + dy / k) / vh, 0, 1);
    const mode = caps.focus.includes('single-shot') ? 'single-shot' : caps.focus.includes('continuous') ? 'continuous' : caps.focus[0];
    applyTrack({ pointsOfInterest: [{ x, y }], focusMode: mode });
    showFocusRing(clientX - r.left, clientY - r.top);
    // 잠시 뒤 다시 자동 초점으로
    focusReset = setTimeout(() => {
      $('focusRing').classList.add('hidden');
      if (caps.focus.includes('continuous')) applyTrack({ focusMode: 'continuous' });
    }, 5000);
  }

  // ---------- 짧은 안내 ----------
  let toastTimer = 0;
  function toast(text, ms) {
    const el = $('toast');
    el.textContent = text;
    el.classList.toggle('float', sheetStack.length > 0);
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    if (ms !== 0) toastTimer = setTimeout(() => el.classList.add('hidden'), ms || 2600);
  }
  function hideToast() { clearTimeout(toastTimer); $('toast').classList.add('hidden'); }

  // ---------- 기울기: 수평계와 가로 사진 ----------
  // 휴대폰을 옆으로 눕혀 찍으면 사진도 가로로 세워 줘요
  let tilt = null;      // 화면 기준으로 휴대폰이 시계 방향으로 돈 각도
  let holdRot = 0;      // 0, 90, 180, 270
  let gx = 0, gy = 0, gz = 0;
  function screenAngle() {
    const a = (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') ? window.screen.orientation.angle
      : (typeof window.orientation === 'number' ? window.orientation : 0);
    return a || 0;
  }
  window.addEventListener('devicemotion', (e) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null) return;
    // 흔들림을 줄이려고 조금씩 따라가요
    gx += (g.x - gx) * 0.2; gy += (g.y - gy) * 0.2; gz += ((g.z || 0) - gz) * 0.2;
    const inPlane = Math.hypot(gx, gy);
    if (inPlane < 3.5) { tilt = null; updateLevel(); return; } // 거의 눕혀 놓은 상태
    let t = -Math.atan2(gx, gy) * 180 / Math.PI + screenAngle();
    t = ((t % 360) + 540) % 360 - 180; // -180 ~ 180
    tilt = t;
    // 45도에서 왔다 갔다 하지 않도록 10도 여유를 둬요
    const snap = ((Math.round(t / 90) * 90) % 360 + 360) % 360;
    const diff = Math.abs((((t - holdRot) % 360) + 540) % 360 - 180);
    if (diff > 55) holdRot = snap;
    updateLevel();
  });
  let levelRaf = 0;
  function updateLevel() {
    if (levelRaf) return;
    levelRaf = requestAnimationFrame(() => {
      levelRaf = 0;
      const el = $('level');
      const show = S.level && !!stream && tilt !== null;
      el.classList.toggle('hidden', !show);
      if (!show) return;
      const off = (((tilt - holdRot) % 360) + 540) % 360 - 180;
      el.style.transform = `translate(-50%, -50%) rotate(${(-tilt).toFixed(1)}deg)`;
      el.classList.toggle('ok', Math.abs(off) < 1);
    });
  }

  // 화면에 보이던 그대로(앞 카메라는 거울처럼) 만든 뒤, 휴대폰을 돌린 만큼 세워요
  function orient(src, mirrorShown, rot, flipAfter) {
    const c = document.createElement('canvas');
    const swap = rot === 90 || rot === 270;
    c.width = swap ? src.height : src.width;
    c.height = swap ? src.width : src.height;
    const x = c.getContext('2d');
    if (flipAfter) { x.translate(c.width, 0); x.scale(-1, 1); }
    x.translate(c.width / 2, c.height / 2);
    x.rotate(rot * Math.PI / 180);
    if (mirrorShown) x.scale(-1, 1);
    x.drawImage(src, -src.width / 2, -src.height / 2);
    return c;
  }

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
    // 초광각이 있는 폰은 1보다 작은 배율(예: 0.6×)도 돼요
    if (r.max <= r.min + 0.05) return;
    const steps = [...(r.min < 0.95 ? [Math.round(r.min * 10) / 10] : []), 1, 2, 3, 5].filter((s) => s >= r.min - 0.001 && s <= r.max);
    const next = steps.find((s) => s > zoom + 0.05);
    setZoom(next !== undefined ? next : r.min);
  });

  // 두 손가락으로 벌리고 오므려서 확대, 축소
  const pts = new Map();
  let pinch = null;
  let tap = null;
  finder.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap = (pts.size === 1 && !e.target.closest('button, input, label, .ev-bar'))
      ? { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId } : null;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zoom };
    }
  });
  finder.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (tap && (pts.size > 1 || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 12)) tap = null;
    if (pinch && pts.size === 2 && stream) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      setZoom(pinch.z * d / pinch.d);
    }
  });
  const endPt = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (e.type !== 'pointerup') tap = null; };
  finder.addEventListener('pointerup', (e) => {
    const t = tap;
    tap = null;
    endPt(e);
    if (t && t.id === e.pointerId && Date.now() - t.t < 500 && pts.size === 0) focusAt(e.clientX, e.clientY);
  });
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
  // 위쪽 버튼이 두 줄이 되면 밝기 막대가 버튼을 가리지 않게 그 아래로 내려요
  function placeEvBar() { $('evBar').style.top = ($('tools').offsetHeight + 16) + 'px'; }
  $('evBtn').addEventListener('click', () => { $('evBar').classList.toggle('hidden'); placeEvBar(); showEv(); });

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
    $('dxBtn').classList.toggle('hidden', S.aspect === 'half');
    $('dxBtn').classList.toggle('on', dxOn());
    $('dxState').textContent = dxOn() ? '겹치기 켬' : '겹치기';
    $('timerBtn').classList.toggle('on', S.timer > 0);
    $('timerState').textContent = S.timer ? S.timer + '초' : '끔';
    syncRoll();
    $('lensBtn').classList.toggle('hidden', !live || isFront || lenses.length < 2);
    if (lenses.length > 1) $('lensBtn').textContent = lensLabel();
    $('grid').classList.toggle('hidden', !live || !S.grid);
    placeEvBar();
    updateLevel();
    setZoom(zoom);
  }

  // ---------- 미리보기 (필름 색감 + 스탬프 위치) ----------
  function currentLook() { return FILM.LOOKS.find(l => l.id === S.look) || FILM.LOOKS[0]; }

  // 다음 사진에 들어갈 빛샘과 먼지 모양 (찍기 전에 미리 정해 두고 화면에 보여 줘요)
  const newSeed = () => ((Math.random() * 2 ** 31) | 0) || 1;
  let nextSeed = newSeed();

  function fxOpts(w, h) {
    const o = { seed: nextSeed, look: S.look, leak: S.leak, dust: S.dust };
    if (S.aspect === 'half') {
      const gap = Math.round(w * HALF_GAP);
      o.fullW = w * 2 + gap; o.fullH = h;
      o.sliceX = halfFirst ? w + gap : 0; o.sliceW = w;
    }
    return o;
  }

  const fxLeak = $('fxLeak');
  let fxKey = '';
  let fxDust = null;
  function drawOverlay() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(finder.clientWidth * dpr), h = Math.round(finder.clientHeight * dpr);
    if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    // 빛샘은 부드러워서 화면 픽셀 절반 크기로 그려도 충분해요
    const lw = Math.max(1, Math.round(finder.clientWidth / 2)), lh = Math.max(1, Math.round(finder.clientHeight / 2));
    const on = S.fxPreview && w > 0 && h > 0;
    // 밝기 막대를 움직일 때마다 다시 그리지 않도록, 바뀐 게 있을 때만 새로 그려요
    const key = on ? [nextSeed, S.look, S.leak, S.dust, S.aspect, !!halfFirst, w, h].join('|') : 'off';
    if (key !== fxKey) {
      fxKey = key;
      if (fxLeak.width !== lw || fxLeak.height !== lh) { fxLeak.width = lw; fxLeak.height = lh; }
      const lctx = fxLeak.getContext('2d');
      lctx.clearRect(0, 0, lw, lh);
      fxDust = null;
      if (on) {
        try {
          FILM.drawPreviewFx(lctx, null, lw, lh, fxOpts(lw, lh));
          if (S.dust) {
            fxDust = document.createElement('canvas');
            fxDust.width = w; fxDust.height = h;
            FILM.drawPreviewFx(null, fxDust.getContext('2d'), w, h, fxOpts(w, h));
          }
        } catch (e) { /* 미리보기는 못 그려도 촬영에는 지장 없음 */ }
      }
    }
    if (fxDust) ctx.drawImage(fxDust, 0, 0);
    if (S.stampOn) FILM.drawStamp(ctx, w, h, stampOpts(), null);
  }

  // 움직이는 그레인 (찍을 때 들어가는 입자를 흉내 내요)
  const fxGrain = $('fxGrain');
  let grainTiles = null;
  let grainTimer = 0;
  function makeGrainTiles() {
    const tiles = [];
    for (let k = 0; k < 3; k++) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      const img = g.createImageData(128, 128);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        // 대략 가우스 분포
        const n = (Math.random() + Math.random() + Math.random() - 1.5) * 1.4;
        if (nat.on) {
          // 앱 카메라 화면은 웹 뒤에 있어서 겹치기(overlay)가 안 돼요. 희고 검은 반투명 점으로 비슷하게
          d[i] = d[i + 1] = d[i + 2] = n > 0 ? 255 : 0;
          d[i + 3] = Math.min(255, Math.abs(n) * 110);
        } else {
          d[i] = d[i + 1] = d[i + 2] = 128 + n * 70;
          d[i + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      tiles.push(c);
    }
    return tiles;
  }
  function grainActive() { return S.fxPreview && S.grain > 0 && !!stream && !document.hidden; }
  function grainFrame() {
    grainTimer = 0;
    const ctx = fxGrain.getContext('2d');
    if (!grainActive()) { ctx.clearRect(0, 0, fxGrain.width, fxGrain.height); fxGrain.style.opacity = 0; return; }
    if (!grainTiles || grainTiles.native !== nat.on) { grainTiles = makeGrainTiles(); grainTiles.native = nat.on; }
    // 화면 픽셀에 가깝게 그려야 입자가 고와요 (CSS 픽셀로 그리면 3배로 커져서 화면이 거칠어 보여요)
    const gk = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(finder.clientWidth * gk)), h = Math.max(1, Math.round(finder.clientHeight * gk));
    if (fxGrain.width !== w || fxGrain.height !== h) { fxGrain.width = w; fxGrain.height = h; }
    const tile = grainTiles[(Math.random() * grainTiles.length) | 0];
    const pat = ctx.createPattern(tile, 'repeat');
    const ox = (Math.random() * 128) | 0, oy = (Math.random() * 128) | 0;
    ctx.save();
    ctx.translate(-ox, -oy);
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w + 128, h + 128);
    ctx.restore();
    fxGrain.style.opacity = ([0, 0.07, 0.12, 0.22][S.grain] || 0) * (currentLook().grain || 1);
    grainTimer = setTimeout(() => requestAnimationFrame(grainFrame), 90);
  }
  function startGrain() { if (!grainTimer && grainActive()) grainFrame(); else if (!grainActive()) grainFrame(); }

  function updateHalfBadge() {
    const hb = $('halfBadge');
    hb.classList.toggle('hidden', S.aspect !== 'half' || !stream);
    hb.textContent = halfFirst ? '하프 2/2 · 누르면 처음부터' : '하프 1/2';
    hb.classList.toggle('on', !!halfFirst);
  }

  function previewCss() {
    const b = swBright();
    const soft = S.lens === 'soft' ? ' contrast(.92) brightness(1.03)' : '';
    return FILM.lookCss(currentLook(), strengthOf(S.look)) + soft + (Math.abs(b - 1) > 0.001 ? ` brightness(${b.toFixed(3)})` : '');
  }
  function applyPreview() {
    video.style.filter = nat.on ? '' : previewCss();
    sendFilter();
    dxGhost.style.filter = FILM.lookCss(currentLook(), strengthOf(S.look));
    // 색을 따로 덧칠해야 비슷해 보이는 필름 (푸른 밤 등)
    const tint = $('lookTint');
    tint.style.background = currentLook().tint || 'transparent';
    tint.style.opacity = String(Math.min(1, strengthOf(S.look)));
    $('lensFx').dataset.lens = S.lens;
    updateDxBadge();
    const r = ASPECTS[S.aspect] || 0.75;
    finder.style.aspectRatio = String(r);
    finder.style.width = `min(100%, calc((100dvh - 290px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)) * ${r.toFixed(4)}))`;
    startGrain();
    updateHalfBadge();
    applyVideoTransform();
    // 칸 크기가 바뀐 다음 다시 그리기
    requestAnimationFrame(() => requestAnimationFrame(drawOverlay));
  }
  window.addEventListener('resize', () => requestAnimationFrame(() => { placeEvBar(); drawOverlay(); }));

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
  bindSeg('lens', 'lens');
  bindSeg('photoSize', 'photoSize');
  $('realZoomOn').addEventListener('change', (e) => {
    S.realZoom = e.target.checked;
    S.ptzDenied = false; // 다시 켜면 한 번 더 물어봐요
    save();
    syncUI();
    startCamera();
  });
  // 폴라로이드를 고르면 정사각형으로 맞춰 줘요 (나중에 바꿀 수 있어요)
  $('frame').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && b.dataset.v === 'polaroid' && S.aspect !== '1:1') setAspect('1:1');
  });
  $('aspect').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setAspect(b.dataset.v);
  });
  $('aspectBtn').addEventListener('click', () => {
    const order = ['3:4', '1:1', '3:2', 'half'];
    setAspect(order[(order.indexOf(S.aspect) + 1) % order.length]);
  });
  function setAspect(v) {
    if (!ASPECTS[v]) return;
    if (v !== S.aspect && halfFirst) setHalf(null);
    if (v === 'half') clearDx(); // 하프 프레임에서는 겹쳐 찍기를 쓰지 않아요
    S.aspect = v;
    save();
    syncUI();
  }
  $('halfBadge').addEventListener('click', () => {
    if (!halfFirst) return;
    if (confirm('하프 프레임 첫 칸을 지우고 다시 찍을까요?')) { setHalf(null); syncUI(); }
  });
  bindSeg('grain', 'grain', Number);
  $('strength').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S.strengths = Object.assign({}, S.strengths, { [S.look]: Number(b.dataset.v) });
    save();
    syncUI();
  });
  $('rollSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const v = Number(b.dataset.v);
    if (v === S.roll) return;
    if (S.roll && roll.used > 0 && !confirm('필름 롤을 바꾸면 지금까지 센 장수가 처음부터 다시 시작돼요. 바꿀까요?')) return;
    S.roll = v;
    roll = { size: v, used: 0 };
    saveRoll();
    save();
    syncUI();
  });

  const bindSwitch = (id, key) => $(id).addEventListener('change', (e) => { S[key] = e.target.checked; save(); syncUI(); });
  bindSwitch('stampOn', 'stampOn');
  bindSwitch('leakOn', 'leak');
  bindSwitch('dustOn', 'dust');
  bindSwitch('soundOn', 'sound');
  bindSwitch('autoSaveOn', 'autoSave');
  bindSwitch('fxPreviewOn', 'fxPreview');
  bindSwitch('gridOn', 'grid');
  bindSwitch('levelOn', 'level');
  bindSwitch('mirrorFrontOn', 'mirrorFront');
  bindSwitch('saveOriginalOn', 'saveOriginal');
  bindSwitch('volumeShutterOn', 'volumeShutter');
  bindSwitch('hqCaptureOn', 'hqCapture');
  if (NATIVE_CAM) {
    $('nativeCamRow').classList.remove('hidden');
    $('nativeCamHint').classList.remove('hidden');
    $('nativeCamOn').addEventListener('change', (e) => {
      S.nativeCam = e.target.checked;
      nat.broken = false; // 다시 켜면 한 번 더 시도해요
      save();
      syncUI();
      startCamera();
    });
  } else if (NATIVE) $('updateAppHint').classList.remove('hidden');
  if (NATIVE) {
    $('volumeRow').classList.remove('hidden');
    $('autoSaveLabel').textContent = '찍을 때마다 갤러리에 자동 저장';
    // 앱에서는 내려받기 대신 갤러리에 들어가고, 앨범은 앱 안에 보관돼요
    $('saveHint').textContent = '저장하면 갤러리의 Komorebi 앨범에 들어가요. 자동 저장이 켜져 있으면 찍을 때 이미 저장돼 있어요. 사진에 찍은 날짜가 들어 있어서 갤러리에서도 그날 사진으로 정리돼요.';
    $('albumFoot').textContent = '사진은 이 앱 안에 보관돼요. 앱을 지우면 함께 지워지니, 오래 남길 사진은 갤러리에 저장해 두세요.';
  }

  $('stampDate').addEventListener('change', (e) => { S.stampDate = e.target.value; save(); syncUI(); });
  $('quickStamp').addEventListener('click', () => { S.stampOn = !S.stampOn; save(); syncUI(); });

  function setSeg(id, value) {
    $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', String(b.dataset.v) === String(value)));
  }

  function syncUI() {
    films.querySelectorAll('.film').forEach(b => b.classList.toggle('on', b.dataset.v === S.look));
    const onFilm = films.querySelector('.film.on');
    if (onFilm && films.scrollWidth > films.clientWidth) {
      const l = onFilm.offsetLeft - films.offsetLeft, r = l + onFilm.offsetWidth;
      if (l < films.scrollLeft || r > films.scrollLeft + films.clientWidth) films.scrollTo({ left: Math.max(0, l - 24), behavior: 'smooth' });
    }
    $('stampOn').checked = S.stampOn;
    $('leakOn').checked = S.leak;
    $('dustOn').checked = S.dust;
    $('soundOn').checked = S.sound;
    $('autoSaveOn').checked = S.autoSave;
    $('fxPreviewOn').checked = S.fxPreview;
    $('gridOn').checked = S.grid;
    $('levelOn').checked = S.level;
    $('mirrorFrontOn').checked = S.mirrorFront;
    $('saveOriginalOn').checked = S.saveOriginal;
    $('volumeShutterOn').checked = S.volumeShutter;
    syncVolumeKeys(); // 창 목록이 아직 없으면 안에서 조용히 넘어가요
    setSeg('aspect', S.aspect);
    $('aspectBtn').textContent = ASPECT_LABEL[S.aspect];
    setSeg('stampColor', S.stampColor);
    setSeg('stampFormat', S.stampFormat);
    setSeg('stampDateMode', S.stampDateMode);
    setSeg('frame', S.frame);
    setSeg('lens', S.lens);
    setSeg('photoSize', S.photoSize);
    $('hqCaptureOn').checked = S.hqCapture;
    $('realZoomOn').checked = S.realZoom;
    $('nativeCamOn').checked = S.nativeCam;
    $('webCamRows').classList.toggle('hidden', NATIVE_CAM && S.nativeCam); // 폰 카메라로 직접 찍을 때는 필요 없는 설정
    syncPresetState();
    setSeg('grain', S.grain);
    setSeg('strength', strengthOf(S.look));
    $('strengthLook').textContent = currentLook().name;
    setSeg('rollSeg', S.roll);
    syncRoll();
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
  // 앱에서는 카메라 화면이 보일 때만 볼륨 버튼이 셔터가 돼요 (창이 열려 있으면 원래대로 소리 크기)
  function syncVolumeKeys() {
    if (!NATIVE || typeof NATIVE.setVolumeShutter !== 'function') return;
    try { NATIVE.setVolumeShutter(!!S.volumeShutter && sheetStack.length === 0); } catch (e) { /* 그냥 둠 */ }
  }
  window.komorebiNativeShutter = () => { if (!sheetStack.length && stream) { skipClick = false; shutter.click(); } };
  function hideSheet(id) {
    $(id).classList.add('hidden');
    setTimeout(syncVolumeKeys, 0);
    if (id === 'album') { setSelMode(false); clearGrid(); }
    if (id === 'redev') rd = null;
    if (id === 'presets') $('presetName').blur();
  }
  function openSheet(id) {
    if (!$(id).classList.contains('hidden')) return;
    $(id).classList.remove('hidden');
    sheetStack.push(id);
    syncVolumeKeys();
    try { history.pushState({ komorebiSheet: id }, ''); } catch (e) { /* 안 되면 그냥 둠 */ }
  }
  let closingTimer = 0; // 뒤로 가기가 처리되는 동안 ✕를 또 누르면 창이 두 개 닫히지 않게
  function closeSheet(id) {
    if ($(id).classList.contains('hidden') || closingTimer) return;
    if (sheetStack[sheetStack.length - 1] === id && history.state && history.state.komorebiSheet === id) {
      closingTimer = setTimeout(() => { closingTimer = 0; }, 800);
      history.back(); // popstate에서 닫혀요
      return;
    }
    const i = sheetStack.lastIndexOf(id);
    if (i >= 0) sheetStack.splice(i, 1);
    hideSheet(id);
  }
  window.addEventListener('popstate', () => {
    clearTimeout(closingTimer);
    closingTimer = 0;
    const id = sheetStack.pop();
    if (id) hideSheet(id);
  });
  $('openSettings').addEventListener('click', () => openSheet('settings'));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeSheet(b.dataset.close)));
  document.querySelectorAll('.sheet').forEach(s => s.addEventListener('click', (e) => { if (e.target === s) closeSheet(s.id); }));

  // ---------- 설정 묶음 ----------
  // 필름, 색감 강도, 렌즈 효과, 프레임, 화면비, 날짜 스탬프, 질감을 이름 붙여 저장하고 한 번에 불러와요
  const PRESET_KEYS = ['look', 'strength', 'lens', 'frame', 'aspect', 'stampOn', 'stampColor', 'stampFormat', 'leak', 'dust', 'grain'];
  const PRESET_MAX = 20;
  let presets = [];
  try {
    const p = JSON.parse(localStorage.getItem('komorebi.presets') || '[]');
    if (Array.isArray(p)) presets = p.filter((x) => x && typeof x.name === 'string' && x.cfg && typeof x.cfg === 'object');
  } catch (e) { presets = []; }
  function savePresets() {
    try { localStorage.setItem('komorebi.presets', JSON.stringify(presets)); } catch (e) { toast('설정 묶음을 저장하지 못했어요'); }
  }
  function currentCfg() {
    return {
      look: S.look, strength: strengthOf(S.look), lens: S.lens, frame: S.frame, aspect: S.aspect,
      stampOn: S.stampOn, stampColor: S.stampColor, stampFormat: S.stampFormat,
      leak: S.leak, dust: S.dust, grain: S.grain
    };
  }
  function sameCfg(a, b) { return PRESET_KEYS.every((k) => a[k] === b[k]); }
  const FRAME_LABEL = { none: '프레임 없음', polaroid: '폴라로이드', border: '흰 테두리', film: '필름 가장자리' };
  const STRENGTH_LABEL = { 0.5: '약하게', 1: '보통', 1.4: '진하게' };
  const COLOR_LABEL = { orange: '주황', red: '빨강', yellow: '노랑', white: '흰색' };
  const GRAIN_LABEL = ['그레인 없음', '그레인 약하게', '그레인 보통', '그레인 강하게'];
  function presetSummary(c) {
    const look = FILM.LOOKS.find((l) => l.id === c.look);
    const lens = FILM.LENSES.find((l) => l.id === c.lens);
    return [
      (look ? look.name : '필름') + ' ' + (STRENGTH_LABEL[c.strength] || '보통'),
      lens && lens.id !== 'none' ? lens.name : '렌즈 효과 없음',
      FRAME_LABEL[c.frame] || '프레임 없음',
      ASPECT_LABEL[c.aspect] || '3:4',
      c.stampOn ? '날짜 ' + (COLOR_LABEL[c.stampColor] || '') : '날짜 없음',
      GRAIN_LABEL[c.grain] || ''
    ].filter(Boolean).join(' · ');
  }
  function syncPresetState() {
    const cur = currentCfg();
    const hit = presets.find((p) => sameCfg(p.cfg, cur));
    $('presetState').textContent = hit ? hit.name : (presets.length ? '고르기' : '만들기');
    return hit;
  }
  function renderPresets() {
    const list = $('presetList');
    list.textContent = '';
    const cur = currentCfg();
    presets.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'preset' + (sameCfg(p.cfg, cur) ? ' on' : '');
      const use = document.createElement('button');
      use.className = 'use';
      const b = document.createElement('b');
      b.textContent = p.name;
      const sp = document.createElement('span');
      sp.textContent = presetSummary(p.cfg);
      use.append(b, sp);
      use.addEventListener('click', () => {
        applyPreset(p);
        closeSheet('presets');
      });
      const del = document.createElement('button');
      del.className = 'del';
      del.setAttribute('aria-label', p.name + ' 지우기');
      del.textContent = '✕';
      del.addEventListener('click', () => {
        if (!confirm(`"${p.name}" 묶음을 지울까요?`)) return;
        presets = presets.filter((x) => x !== p);
        savePresets();
        renderPresets();
        syncPresetState();
      });
      row.append(use, del);
      list.appendChild(row);
    });
    $('presetEmpty').classList.toggle('hidden', presets.length > 0);
  }
  function applyPreset(p) {
    const c = p.cfg;
    if (FILM.LOOKS.some((l) => l.id === c.look)) S.look = c.look;
    if (typeof c.strength === 'number') S.strengths = Object.assign({}, S.strengths, { [S.look]: c.strength });
    if (FILM.LENSES.some((l) => l.id === c.lens)) S.lens = c.lens;
    if (FRAME_LABEL[c.frame]) S.frame = c.frame;
    ['stampOn', 'leak', 'dust'].forEach((k) => { if (typeof c[k] === 'boolean') S[k] = c[k]; });
    if (COLOR_LABEL[c.stampColor]) S.stampColor = c.stampColor;
    if (['yy-mm-dd', 'mm-dd-yy', 'yyyy.mm.dd'].includes(c.stampFormat)) S.stampFormat = c.stampFormat;
    if ([0, 1, 2, 3].includes(c.grain)) S.grain = c.grain;
    if (ASPECTS[c.aspect] && c.aspect !== S.aspect) setAspect(c.aspect); // 하프 첫 칸, 겹쳐 찍기 정리도 함께
    save();
    syncUI();
    toast(`"${p.name}" 묶음을 불러왔어요`);
  }
  function addPreset() {
    const input = $('presetName');
    const name = input.value.trim().slice(0, 16);
    if (!name) { toast('묶음 이름을 적어 주세요'); input.focus(); return; }
    const cfg = currentCfg();
    const same = presets.find((p) => p.name === name);
    if (same) {
      if (!confirm(`"${name}" 묶음이 이미 있어요. 지금 설정으로 바꿀까요?`)) return;
      same.cfg = cfg;
    } else {
      if (presets.length >= PRESET_MAX) { toast(`묶음은 ${PRESET_MAX}개까지 저장돼요. 안 쓰는 묶음을 지워 주세요`); return; }
      presets.push({ id: Date.now().toString(36), name, cfg });
    }
    savePresets();
    input.value = '';
    input.blur();
    renderPresets();
    syncPresetState();
    toast(`"${name}" 묶음을 저장했어요`);
  }
  $('presetSave').addEventListener('click', addPreset);
  $('presetName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addPreset(); } });
  function openPresets() { renderPresets(); openSheet('presets'); }
  $('openPresets').addEventListener('click', openPresets);
  $('openPresets2').addEventListener('click', openPresets);

  // ---------- 촬영과 현상 ----------
  // 다시 뽑기용 원본은 이번에 켠 동안 찍은 최근 몇 장만 들고 있어요
  const sources = new Map(); // 앨범 id → { source, opts, seed }
  const KEEP_SOURCE = 6;
  // 큰 사진은 한 장이 50~90MB라, 장수 대신 픽셀 합으로 줄여요 (빠진 사진도 앨범에서 다시 불러와요)
  const SOURCE_PX_BUDGET = 26e6;
  function keepSource(id, entry) {
    sources.delete(id);
    sources.set(id, entry);
    let px = 0;
    sources.forEach((e) => { px += e.source.width * e.source.height; });
    while (sources.size > 1 && (sources.size > KEEP_SOURCE || px > SOURCE_PX_BUDGET)) {
      const [k, e] = sources.entries().next().value;
      px -= e.source.width * e.source.height;
      sources.delete(k);
    }
  }
  // 다시 현상용으로 남길 부분: 현상할 때와 똑같이 화면비대로 가운데를 잘라 사진 크기로 줄여요.
  // 좌우 반전과 밝기는 현상할 때 넣으니 여기서는 그대로 둬요
  const SRC_QUALITY = 0.9;
  function cropForKeep(src, opts) {
    const aspect = opts.aspect || 0.75;
    let cw = src.width, ch = src.width / aspect;
    if (ch > src.height) { ch = src.height; cw = src.height * aspect; }
    const k = Math.min(1, (opts.maxSide || 2048) / Math.max(cw, ch));
    const ow = Math.round(cw * k), oh = Math.round(ch * k);
    if (ow === src.width && oh === src.height) return src;
    const c = document.createElement('canvas');
    c.width = ow; c.height = oh;
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, (src.width - cw) / 2, (src.height - ch) / 2, cw, ch, 0, 0, ow, oh);
    return c;
  }
  // 긴 변이 cap보다 크면 줄인 사본, 아니면 그대로
  function fitCanvas(c, cap) {
    const k = cap / Math.max(c.width, c.height);
    if (k >= 1) return c;
    const o = document.createElement('canvas');
    o.width = Math.max(1, Math.round(c.width * k));
    o.height = Math.max(1, Math.round(c.height * k));
    const x = o.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(c, 0, 0, o.width, o.height);
    return o;
  }

  // 원본을 (줌만큼 가운데를 잘라) 저장 크기에 맞게 줄여서 들고 있기
  function snapshotSource(src, w, h, z, cap) {
    z = z || 1;
    const sw = w / z, sh = h / z, sx = (w - sw) / 2, sy = (h - sh) / 2;
    const k = Math.min(1, (cap || sourceCap()) / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.round(sw * k);
    c.height = Math.round(sh * k);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }

  // 필름 가장자리 프레임에 찍을 컷 번호. 한 롤 모드면 그 롤에서 몇 번째인지, 아니면 1~36을 돌아요
  function nextFrameNo(countRoll) {
    if (countRoll && S.roll) return Math.min(S.roll, roll.used + 1);
    let n = 0;
    try { n = Number(localStorage.getItem('komorebi.frameNo')) || 0; } catch (e) { n = 0; }
    n = (n % 36) + 1;
    try { localStorage.setItem('komorebi.frameNo', String(n)); } catch (e) { /* 그냥 둠 */ }
    return n;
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
          const raw = await toBlob(out, 0.95);
          const blob = await withPhotoDate(raw, photoDate);
          const k = 360 / Math.max(out.width, out.height);
          const t = document.createElement('canvas');
          t.width = Math.round(out.width * k);
          t.height = Math.round(out.height * k);
          const tctx = t.getContext('2d');
          tctx.imageSmoothingQuality = 'high';
          tctx.drawImage(out, 0, 0, t.width, t.height);
          const thumbBlob = await toBlob(t, 0.8);
          resolve({ blob, thumb: thumbBlob, w: out.width, h: out.height });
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
    if (NATIVE) {
      const when = rec.date || rec.created;
      (async () => {
        let ok = await nativeSave(rec.blob, rec.name, when);
        if (rec.original) ok = (await nativeSave(rec.original, rec.originalName, when)) && ok;
        if (!ok) toast('갤러리에 저장하지 못했어요. 앱 안 앨범에는 남아 있어요');
      })();
      return;
    }
    downloadBlob(rec.blob, rec.name);
    if (rec.original) setTimeout(() => downloadBlob(rec.original, rec.originalName), 400);
  }
  function downloadBlob(blob, name) {
    try {
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = name;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 15000);
    } catch (e) { /* 실패해도 앨범에는 남아 있어요 */ }
  }

  let busy = false;
  const UNSAVED_TEXT = '앨범에 자리가 없어서 이 사진은 앱을 닫으면 사라져요. 지금 저장해 두고, 앨범에서 안 쓰는 사진을 지워 주세요';
  // photoDate: 사진이 찍힌 때 (카메라는 지금, 불러온 사진은 그 사진의 날짜)
  // 효과를 입히기 전 원본 (앞 카메라는 화면에 보이던 대로 좌우를 뒤집어요)
  async function originalBlob(source, mirror, when) {
    let c = source;
    if (mirror) {
      c = document.createElement('canvas');
      c.width = source.width; c.height = source.height;
      const x = c.getContext('2d');
      x.translate(c.width, 0); x.scale(-1, 1);
      x.drawImage(source, 0, 0);
    }
    return withPhotoDate(await toBlob(c, 0.92), when);
  }

  async function takeFrom(src, w, h, { mirror = false, zoom: z = 1, bright = 1, photoDate = null, aspect = 0.75, seed = 0, withOriginal = false, countRoll = false, info = null } = {}) {
    busy = true;
    shutter.disabled = true;
    const when = photoDate || new Date();
    try {
      // 이미 알맞은 크기의 캔버스면 그대로 써요 (큰 사진을 한 번 더 복사하지 않도록)
      const source = (src instanceof HTMLCanvasElement && z <= 1.001 && src.width === w && src.height === h && Math.max(w, h) <= sourceCap())
        ? src : snapshotSource(src, w, h, z);
      const opts = {
        look: S.look, strength: strengthOf(S.look), grain: S.grain, leak: S.leak, dust: S.dust, frame: S.frame, lens: S.lens, aspect,
        mirror, bright, stamp: stampOpts(photoDate), maxSide: maxSide(), frameNo: nextFrameNo(countRoll)
      };
      seed = seed || newSeed();
      const dev = await develop(source, opts, seed, when);
      const name = fileName(when);
      const record = { name, created: Date.now(), date: when.getTime(), blob: dev.blob, thumb: dev.thumb, shot: Object.assign({ outW: dev.w, outH: dev.h }, info) };
      // 나중에 색감, 스탬프, 프레임을 바꿔 다시 현상할 수 있게 효과 넣기 전 사진도 앨범에 둬요.
      // 사진에 실제로 들어가는 부분만, 사진과 같은 크기로 잘라 두면 화질은 같고 용량은 절반쯤이에요
      let keep = source;
      try {
        keep = cropForKeep(source, opts);
        record.src = await toBlob(keep, SRC_QUALITY);
        record.dev = { opts, seed };
      } catch (e) { keep = source; /* 없어도 사진은 남아요 */ }
      if (withOriginal) {
        record.original = await originalBlob(source, mirror, when);
        record.originalName = name.replace(/\.jpg$/, '_original.jpg');
      }
      const rec = await Album.add(record);
      if (countRoll) useFrame();
      keepSource(rec.id, { source: keep, opts, seed });
      Album.askPersist();
      if (S.autoSave) downloadRec(rec);
      if (rec.unsaved && !Album.isMemoryOnly()) toast(UNSAVED_TEXT, 6000);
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

  // 한 장 현상하기: 앞 카메라 좌우 반전 설정과 휴대폰 방향을 반영해요
  function developShot(shot, seed) {
    const r = ASPECTS[S.aspect] || 0.75;
    const keepMirror = shot.mirrorShown && S.mirrorFront;
    if (!shot.rot) {
      return takeFrom(shot.frame, shot.frame.width, shot.frame.height, {
        mirror: keepMirror, bright: shot.bright, aspect: r, seed, withOriginal: S.saveOriginal, countRoll: true, info: shot.info
      });
    }
    const up = orient(shot.frame, shot.mirrorShown, shot.rot, shot.mirrorShown && !S.mirrorFront);
    const aspect = (shot.rot === 90 || shot.rot === 270) ? 1 / r : r;
    return takeFrom(up, up.width, up.height, { mirror: false, bright: shot.bright, aspect, seed, withOriginal: S.saveOriginal, countRoll: true, info: shot.info });
  }

  // 가운데를 잘라 한 칸 만들기
  function cropPanel(src, aspect, mirror) {
    let cw = src.width, ch = cw / aspect;
    if (ch > src.height) { ch = src.height; cw = ch * aspect; }
    const c = document.createElement('canvas');
    c.width = Math.round(cw); c.height = Math.round(ch);
    const x = c.getContext('2d');
    if (mirror) { x.translate(c.width, 0); x.scale(-1, 1); }
    x.drawImage(src, (src.width - cw) / 2, (src.height - ch) / 2, cw, ch, 0, 0, c.width, c.height);
    return c;
  }

  function brighten(src, b) {
    if (Math.abs(b - 1) < 0.001) return src;
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const x = c.getContext('2d');
    x.filter = `brightness(${b})`;
    x.drawImage(src, 0, 0);
    return c;
  }

  // 하프 프레임 두 칸을 나란히 붙이기
  function composeHalf(a, b, cap) {
    let H = Math.min(a.height, b.height);
    // 두 칸을 붙이면 가로가 세로의 1.5배쯤 돼요. 저장 크기보다 커지지 않게 줄여요
    const wide = ASPECTS.half * (2 + HALF_GAP);
    if (cap && H * Math.max(1, wide) > cap) H = Math.floor(cap / Math.max(1, wide));
    const pw = Math.round(H * ASPECTS.half);
    const gap = Math.round(pw * HALF_GAP);
    const c = document.createElement('canvas');
    c.width = pw * 2 + gap; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = '#0d0b09';
    x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high';
    x.drawImage(a, 0, 0, pw, H);
    x.drawImage(b, pw + gap, 0, pw, H);
    return c;
  }

  // ---------- 고화질 촬영 (폰 사진 모드) ----------
  // 화면 영상 대신 카메라의 사진 모드로 최대 해상도 사진을 받아요.
  // 폰마다 사진 방향, 좌우, 줌 반영이 달라서, 방금 떠 둔 화면(ref)과 가장 닮게 돌려 맞춰요.
  let hqFailures = 0;
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  let photoCaps = null;
  let lastTf = null; // 이 카메라에서 맞았던 사진 방향
  // 카메라마다 맞았던 사진 방향을 기억해 둬요 (플래시 사진이나 밋밋한 장면에서 써요)
  const tfKey = () => 'komorebi.tf.' + ((track && track.getSettings && track.getSettings().deviceId) || (isFront ? 'front' : 'back'));
  function loadTf() {
    try {
      const v = JSON.parse(localStorage.getItem(tfKey()) || 'null');
      if (v && [0, 90, 180, 270].includes(v.rot)) return { rot: v.rot, flip: !!v.flip };
    } catch (e) { /* 없음 */ }
    return null;
  }
  function saveTf(tf) {
    try { localStorage.setItem(tfKey(), JSON.stringify({ rot: tf.rot, flip: !!tf.flip })); } catch (e) { /* 그냥 둠 */ }
  }
  // 사진 모드 준비 (카메라마다 한 번). 쓸 수 없으면 false
  async function ensureImageCapture() {
    if (typeof window.ImageCapture !== 'function' || !track || hqFailures >= 3) return false;
    const t = track;
    if (!imageCapture || imageCapture.__track !== t) {
      imageCapture = new window.ImageCapture(t);
      imageCapture.__track = t;
      photoCaps = null;
      lastTf = loadTf();
      try { photoCaps = await withTimeout(imageCapture.getPhotoCapabilities(), 1500); } catch (e) { photoCaps = null; }
    }
    return t === track;
  }
  // 사진 모드에서 폰의 진짜 플래시를 터뜨릴 수 있는지
  async function photoFlashReady() {
    if (!(await ensureImageCapture())) return false;
    const fl = photoCaps && photoCaps.fillLightMode;
    return Array.isArray(fl) && fl.includes('flash');
  }
  // flash: 'flash'(진짜 플래시), 'torch'(손전등이 이미 켜져 있음), 'off'
  async function takeHiRes(ref, z, flash) {
    if (!(await ensureImageCapture())) return null;
    const t = track;
    const settings = {};
    const fl = photoCaps && photoCaps.fillLightMode;
    if (flash === 'flash') settings.fillLightMode = 'flash';
    // 플래시를 안 켰는데 폰이 알아서 터뜨리지 않도록
    else if (flash === 'off' && Array.isArray(fl) && fl.includes('off')) settings.fillLightMode = 'off';
    // 크기를 따로 말하지 않으면 브라우저가 폰의 사진 크기 목록에서 맨 앞 것을 골라요. 작은 크기가 맨 앞인 폰도 있어서 가장 큰 크기를 달라고 해요
    const big = {};
    const mw = photoCaps && photoCaps.imageWidth, mh = photoCaps && photoCaps.imageHeight;
    if (mw && mh && mw.max > 0 && mh.max > 0) { big.imageWidth = mw.max; big.imageHeight = mh.max; }
    const ic = imageCapture;
    let blob;
    try {
      const p = ic.takePhoto(Object.assign({}, big, settings));
      // 크기를 받아 주지 않는 폰이면 크기 없이 한 번 더
      blob = await withTimeout(big.imageWidth ? p.catch(() => ic.takePhoto(settings)) : p, 6000);
    } catch (e) {
      hqFailures++;
      imageCapture = null;
      return null;
    }
    if (t !== track || !blob) return null;
    let bmp;
    // 화면을 키워서 확대한 만큼은 더 크게 풀어야 잘라 낸 부분이 흐려지지 않아요 (메모리를 생각해 4608까지만)
    try { bmp = await decodeCapped(blob, Math.max(sourceCap(), Math.min(4608, sourceCap() * z))); } catch (e) { return null; }
    const hwZoom = caps.zoom && zoom > 1.05 ? zoom / Math.max(1, caps.zoom.min) : 1;
    // 플래시를 터뜨린 사진은 화면(플래시 없음)과 밝기 무늬가 달라서 덜 엄격하게 맞춰요
    const best = pickTransform(bmp, ref, z, hwZoom, flash === 'flash');
    if (!best) { bmp.close && bmp.close(); hqFailures++; return null; }
    hqFailures = 0;
    // 화면에 보이던 범위와 같게 잘라요 (영상과 사진의 가로세로 비율이 다른 폰이 있어요)
    const out = transformPhoto(bmp, best, z * best.scale, sourceCap(), ref.width / ref.height);
    const size = (await jpegSize(blob)) || { w: bmp.width, h: bmp.height };
    out.shotInfo = { via: 'photo', w: size.w, h: size.h };
    bmp.close && bmp.close();
    return out;
  }

  // JPEG 머리에서 가로세로 크기만 읽어요 (전체를 풀지 않고)
  async function jpegSize(blob) {
    try {
      const d = new Uint8Array(await blob.slice(0, 512 * 1024).arrayBuffer());
      if (d[0] !== 0xFF || d[1] !== 0xD8) return null;
      let i = 2;
      while (i + 9 < d.length) {
        if (d[i] !== 0xFF) { i++; continue; }
        const m = d[i + 1];
        if (m === 0xFF) { i++; continue; }
        if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { i += 2; continue; }
        if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
          return { h: (d[i + 5] << 8) | d[i + 6], w: (d[i + 7] << 8) | d[i + 8] };
        }
        i += 2 + ((d[i + 2] << 8) | d[i + 3]);
      }
    } catch (e) { /* 못 읽으면 그냥 풀어요 */ }
    return null;
  }
  // 5천만 화소처럼 아주 큰 사진은 풀 때부터 줄여서 메모리를 아껴요.
  // 짧은 변도 cap보다 클 때만 줄이니, 사진 방향이 어떻든 긴 변은 cap 이상으로 남아요
  async function decodeCapped(blob, cap) {
    const dim = await jpegSize(blob);
    if (dim && dim.w > 0 && dim.h > 0 && Math.min(dim.w, dim.h) > cap) {
      try { return await createImageBitmap(blob, { resizeWidth: Math.round(cap), resizeQuality: 'high' }); } catch (e) { /* 아래에서 그대로 */ }
    }
    return createImageBitmap(blob);
  }

  // 사진을 돌리고(0/90/180/270), 필요하면 뒤집고, 가운데를 잘라 aspect(가로/세로)에 맞춰요
  function transformPhoto(img, tf, z, cap, aspect) {
    const iw = img.width, ih = img.height;
    const swap = tf.rot === 90 || tf.rot === 270;
    const rw = swap ? ih : iw, rh = swap ? iw : ih;
    let cw = rw / z, ch = rh / z;
    if (aspect) { if (cw / ch > aspect) cw = ch * aspect; else ch = cw / aspect; }
    const k = Math.min(1, cap / Math.max(cw, ch));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(cw * k));
    c.height = Math.max(1, Math.round(ch * k));
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.translate(c.width / 2, c.height / 2);
    x.scale(k, k);
    if (tf.flip) x.scale(-1, 1);
    x.rotate(tf.rot * Math.PI / 180);
    x.drawImage(img, -iw / 2, -ih / 2);
    return c;
  }

  // 작은 흑백 그림으로 바꿔 밝기 무늬를 비교해요 (평균과 대비를 맞춘 뒤의 차이)
  function signature(c, n) {
    const t = document.createElement('canvas');
    t.width = n; t.height = n;
    const x = t.getContext('2d');
    x.drawImage(c, 0, 0, n, n);
    const d = x.getImageData(0, 0, n, n).data;
    const v = new Float32Array(n * n);
    let m = 0;
    for (let i = 0; i < v.length; i++) { v[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; m += v[i]; }
    m /= v.length;
    let sd = 0;
    for (let i = 0; i < v.length; i++) { v[i] -= m; sd += v[i] * v[i]; }
    sd = Math.sqrt(sd / v.length);
    v.raw = sd; // 원래 대비 (벽처럼 밋밋한 장면이면 작아요)
    for (let i = 0; i < v.length; i++) v[i] /= (sd || 1);
    return v;
  }
  function pickTransform(img, ref, z, hwZoom, lit) {
    const N = 32;
    const refAspect = ref.width / ref.height;
    const a = signature(ref, N);
    const small = transformPhoto(img, { rot: 0, flip: false }, 1, 256); // 작게 줄여 놓고 비교
    let best = null;
    const scales = hwZoom > 1.05 ? [1, hwZoom] : [1];
    // 세로 화면인데 가로 사진처럼 크게 어긋나는 방향은 건너뛰어요
    const fits = (rot) => {
      const swap = rot === 90 || rot === 270;
      const rAspect = swap ? small.height / small.width : small.width / small.height;
      return !((rAspect > 1.05 && refAspect < 0.95) || (rAspect < 0.95 && refAspect > 1.05));
    };
    // 지난번에 맞았던 방향. 처음이면 받은 그대로(0도)를 먼저 믿어요 (사진이 이미 세로로 서 있을 때만)
    const known = lastTf && fits(lastTf.rot) ? { rot: lastTf.rot, flip: lastTf.flip, scale: lastTf.scaled ? hwZoom : 1 } : null;
    const prefer = known || (fits(0) ? { rot: 0, flip: false, scale: 1 } : null);
    let preferred = null;
    for (const rot of [0, 90, 180, 270]) {
      if (!fits(rot)) continue;
      for (const flip of isFront ? [false, true] : [false]) {
        for (const scale of scales) {
          const cand = transformPhoto(small, { rot, flip }, z * scale, 256, refAspect);
          const b = signature(cand, N);
          let diff = 0;
          for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
          diff /= a.length;
          const c = { rot, flip, scale, diff };
          if (!best || diff < best.diff) best = c;
          if (prefer && rot === prefer.rot && flip === prefer.flip && (!preferred || diff < preferred.diff)) preferred = c;
        }
      }
    }
    // 위아래가 비슷한 장면에서 근소한 차이로 거꾸로 돌리지 않도록, 비슷하면 믿는 방향을 골라요
    if (preferred && preferred.diff - best.diff < 0.05) best = preferred;
    // 벽처럼 밋밋해서 비교가 안 되는 장면이면, 같은 카메라에서 맞았던 방향을 그대로 써요
    if (a.raw < 8) return prefer || best;
    // 전혀 닮지 않으면(다른 장면) 고화질 사진을 쓰지 않아요
    if (!best) return null;
    if (best.diff > 0.75) {
      // 플래시 사진: 앞에서 맞았던 방향이 있으면 그걸, 없으면 그나마 가장 닮은 방향을 써요
      if (lit) return prefer || (best.diff < 1.1 ? best : null);
      return null; // 전혀 닮지 않으면(다른 장면) 고화질 사진을 쓰지 않아요
    }
    lastTf = { rot: best.rot, flip: best.flip, scaled: best.scale > 1.05 };
    saveTf(lastTf);
    return best;
  }

  function screenFlash(on) { $('screenFlash').classList.toggle('on', on); }

  async function capture() {
    if (busy || !camLive()) return;
    busy = true;
    const wantLight = S.flash && caps.torch;
    // 고화질 촬영이면 손전등 대신 폰의 진짜 플래시를 터뜨려요 (안 되는 폰은 예전처럼 손전등)
    let realFlash = false;
    if (nat.on) realFlash = wantLight;
    else if (wantLight && S.hqCapture && !isFront) {
      try { realFlash = await photoFlashReady(); } catch (e) { realFlash = false; }
    }
    let useTorch = wantLight && !realFlash;
    const useScreen = S.flash && !caps.torch && isFront;
    let frame = null;
    let info = null;
    try {
      if (useTorch) { await applyTrack({ torch: true }); await sleep(450); }
      if (useScreen) { screenFlash(true); await sleep(280); }
      if (S.sound) Sound.shutter();
      if (!useScreen) {
        const f = $('flash');
        f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
      }
      if (navigator.vibrate) navigator.vibrate(25);
      if (nat.on) {
        const slow = setTimeout(() => toast('사진을 담는 중이에요…', 0), 700);
        const got = await shootNative(realFlash);
        clearTimeout(slow);
        hideToast();
        if (got) { frame = await decodeShot(got.blob, sourceCap()); info = got.info; }
      } else {
        // 이 순간의 화면을 바로 떠 둬요 (고화질 사진이 안 오면 이걸 써요)
        frame = snapshotSource(video, video.videoWidth, video.videoHeight, digitalZoom());
        info = { via: 'video', w: video.videoWidth, h: video.videoHeight };
      }
      if (!nat.on && S.hqCapture) {
        const slow = setTimeout(() => toast('고화질로 담는 중이에요…', 0), 500);
        const hi = await takeHiRes(frame, digitalZoom(), realFlash ? 'flash' : useTorch ? 'torch' : 'off').catch(() => null);
        clearTimeout(slow);
        hideToast();
        if (hi) { frame = hi; info = hi.shotInfo; }
        else if (realFlash && stream) {
          // 진짜 플래시 사진이 안 오면 손전등을 켜고 화면에서 떠요
          useTorch = true;
          await applyTrack({ torch: true });
          await sleep(450);
          frame = snapshotSource(video, video.videoWidth, video.videoHeight, digitalZoom());
        }
      }
    } catch (e) {
      frame = null;
    } finally {
      if (useTorch) applyTrack({ torch: false });
      if (useScreen) setTimeout(() => screenFlash(false), 120);
      busy = false;
    }
    if (!frame) { alert('사진을 찍지 못했어요. 다시 눌러 주세요.'); return; }
    const shot = { frame, mirrorShown: !!video.dataset.mirror, rot: holdRot, bright: swBright(), info };
    const seed = nextSeed;
    let rec;
    if (dxOn()) {
      if (!dxFirst) {
        // 기다리는 동안 메모리를 덜 쓰도록 저장 크기에 맞춰 줄여 둬요
        dxFirst = { frame: fitCanvas(frame, maxSide()), mirrorShown: shot.mirrorShown, bright: shot.bright };
        showDxGhost();
        syncUI();
        toast('첫 장을 찍었어요. 겹칠 장면을 비추고 한 번 더 찍어 주세요', 3200);
        return;
      }
      const a = dxFirst;
      let merged;
      try {
        // 두 장 모두 화면에 보이던 방향으로 맞춰서 겹쳐요
        merged = FILM.doubleExpose(a.frame, fitCanvas(frame, maxSide()), a.mirrorShown !== shot.mirrorShown);
      } catch (e) {
        alert('두 장을 겹치지 못했어요. 첫 장은 남아 있으니 다시 찍어 주세요.');
        return;
      }
      clearDx();
      rec = await developShot({ frame: merged, mirrorShown: a.mirrorShown, rot: shot.rot, bright: (a.bright + shot.bright) / 2, info: shot.info }, seed);
    } else if (S.aspect === 'half') {
      const panel = cropPanel(frame, ASPECTS.half, shot.mirrorShown && S.mirrorFront);
      if (!halfFirst) {
        // 첫 칸은 들고 있다가 두 번째 칸을 찍으면 한 장으로 합쳐요
        setHalf({ panel: fitCanvas(panel, sourceCap()), bright: shot.bright });
        syncUI();
        return;
      }
      const first = halfFirst;
      // 카메라를 바꾸면 밝기가 0으로 돌아가요. 두 칸의 밝기가 다르면 칸마다 따로 넣어요
      const same = Math.abs(first.bright - shot.bright) < 0.001;
      const both = same ? composeHalf(first.panel, panel, sourceCap())
        : composeHalf(brighten(first.panel, first.bright), brighten(panel, shot.bright), sourceCap());
      halfFirst = null;
      rec = await takeFrom(both, both.width, both.height, {
        mirror: false, bright: same ? shot.bright : 1, aspect: both.width / both.height, seed, withOriginal: S.saveOriginal, countRoll: true, info: shot.info
      });
      if (rec) HalfKeep.clear();
      else halfFirst = first; // 사진을 못 만들었으면 첫 칸은 남겨 둬요
    } else {
      rec = await developShot(shot, seed);
    }
    nextSeed = newSeed();
    syncUI();
    if (rec && !localStorage.getItem('komorebi.tipShown')) {
      localStorage.setItem('komorebi.tipShown', '1');
      openViewer([rec], 0);
    }
  }

  // ---------- 겹쳐 찍기 (이중 노출) ----------
  // 첫 장은 들고 있다가 화면에 옅게 보여 주고, 두 번째 장을 찍으면 한 장으로 겹쳐요.
  // 카메라를 바꾸거나 앱을 잠깐 나갔다 와도 첫 장은 남아 있어요.
  const dxGhost = $('dxGhost');
  let dxFirst = null;   // { frame, mirrorShown, bright }
  let dxGhostUrl = null;
  function dxOn() { return !!S.double && S.aspect !== 'half'; }
  function clearDx() {
    dxFirst = null;
    if (dxGhostUrl) { URL.revokeObjectURL(dxGhostUrl); dxGhostUrl = null; }
    dxGhost.removeAttribute('src');
    dxGhost.classList.add('hidden');
    updateDxBadge();
  }
  function showDxGhost() {
    if (!dxFirst) return;
    const f = dxFirst.frame;
    const k = Math.min(1, 1000 / Math.max(f.width, f.height));
    const c = document.createElement('canvas');
    c.width = Math.round(f.width * k); c.height = Math.round(f.height * k);
    c.getContext('2d').drawImage(f, 0, 0, c.width, c.height);
    const mine = dxFirst;
    c.toBlob((b) => {
      if (!b || dxFirst !== mine) return;
      if (dxGhostUrl) URL.revokeObjectURL(dxGhostUrl);
      dxGhostUrl = URL.createObjectURL(b);
      dxGhost.src = dxGhostUrl;
      // 화면에 보이던 그대로 (앞 카메라는 거울처럼)
      dxGhost.style.transform = mine.mirrorShown ? 'scaleX(-1)' : '';
      dxGhost.classList.remove('hidden');
    }, 'image/jpeg', 0.8);
  }
  function updateDxBadge() {
    const el = $('dxBadge');
    if (!el) return;
    el.classList.toggle('hidden', !dxOn() || !stream);
    el.textContent = dxFirst ? '겹쳐 찍기 2/2 · 누르면 취소' : '겹쳐 찍기 1/2';
    el.classList.toggle('on', !!dxFirst);
    dxGhost.classList.toggle('hidden', !dxFirst || !dxGhostUrl);
  }
  $('dxBtn').addEventListener('click', () => {
    if (S.aspect === 'half') { toast('하프 프레임에서는 겹쳐 찍기를 쓸 수 없어요'); return; }
    if (S.double && dxFirst) {
      if (!confirm('찍어 둔 첫 장을 버리고 겹쳐 찍기를 끌까요?')) return;
      clearDx();
    }
    S.double = !S.double;
    save();
    syncUI();
    toast(S.double ? '겹쳐 찍기를 켰어요. 두 번 찍으면 한 장에 겹쳐져요' : '겹쳐 찍기를 껐어요', 2800);
  });
  $('dxBadge').addEventListener('click', () => {
    if (!dxFirst) { toast('한 장 찍으면 화면에 옅게 남아요. 그 위에 겹칠 장면을 찍어 주세요', 3200); return; }
    if (confirm('겹쳐 찍기 첫 장을 버리고 처음부터 다시 찍을까요?')) { clearDx(); syncUI(); }
  });

  // ---------- 필름 한 롤 ----------
  // 카메라로 찍은 사진만 세요 (불러온 사진은 세지 않아요)
  let roll = { size: 0, used: 0 };
  try { roll = Object.assign(roll, JSON.parse(localStorage.getItem('komorebi.roll') || '{}')); } catch (e) { /* 처음 */ }
  function saveRoll() { localStorage.setItem('komorebi.roll', JSON.stringify(roll)); }
  if (roll.size !== S.roll) { roll = { size: S.roll, used: 0 }; saveRoll(); }
  function rollLeft() { return S.roll ? Math.max(0, S.roll - roll.used) : Infinity; }
  function useFrame() {
    if (!S.roll) return;
    roll.used = Math.min(S.roll, roll.used + 1);
    saveRoll();
    syncRoll();
    if (rollLeft() === 0) toast(`한 롤(${S.roll}장)을 다 찍었어요. 셔터를 누르면 새 필름을 넣어요`, 4000);
  }
  function newRoll() {
    roll = { size: S.roll, used: 0 };
    saveRoll();
    if (S.sound) Sound.shutter();
    syncRoll();
  }
  function askNewRoll(finished) {
    const msg = finished
      ? `필름 ${S.roll}장을 다 찍었어요. 새 필름을 넣을까요?`
      : `새 필름을 넣을까요? 지금 필름은 ${rollLeft()}장 남았어요.`;
    if (confirm(msg)) { newRoll(); toast(`새 필름 ${S.roll}장을 넣었어요`); }
  }
  function syncRoll() {
    const b = $('rollBtn');
    b.classList.toggle('hidden', !S.roll || !stream);
    if (!S.roll) return;
    const left = rollLeft();
    $('rollState').textContent = left > 0 ? `${left}장 남음` : '다 찍음';
    b.classList.toggle('on', left <= 3);
  }
  $('rollBtn').addEventListener('click', () => askNewRoll(rollLeft() === 0));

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

  // 셔터를 꾹 누르고 있으면 연속 촬영 (최대 BURST_MAX장)
  const BURST_MAX = 8;
  let holdTimer = 0;
  let burst = null;
  let skipClick = false;
  function canBurst() { return camLive() && !busy && !countdown && S.aspect !== 'half' && !dxOn() && !burstBusy && rollLeft() > 0; }
  let burstBusy = false;
  shutter.addEventListener('pointerdown', () => {
    clearTimeout(holdTimer);
    skipClick = false;
    if (!canBurst()) return;
    holdTimer = setTimeout(startBurst, 450);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => shutter.addEventListener(ev, () => {
    clearTimeout(holdTimer);
    if (burst) stopBurst();
  }));
  shutter.addEventListener('contextmenu', (e) => e.preventDefault());
  function startBurst() {
    if (!canBurst()) return;
    Sound.unlock();
    skipClick = true;
    burst = { shots: [], t: 0 };
    shutter.classList.add('counting');
    const grab = () => {
      if (!burst) return;
      if (!camLive()) { stopBurst(); return; } // 찍는 중에 카메라가 꺼졌어요
      if (burst.shots.length >= Math.min(BURST_MAX, rollLeft())) { stopBurst(); return; }
      if (S.sound) Sound.shutter();
      const f = $('flash');
      f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
      if (nat.on) {
        // 앱 카메라는 연속 촬영도 사진 모드로 찍어요. 메모리를 아끼려고 현상할 때 한 장씩 풀어요
        const b = burst;
        const meta = { mirrorShown: !!video.dataset.mirror, rot: holdRot, bright: swBright() };
        b.pending = shootNative(false).then((got) => {
          if (got) {
            b.shots.push(Object.assign({ blob: got.blob, info: got.info }, meta));
            if (burst === b) toast(`연속 촬영 ${b.shots.length}장`, 0);
          }
          if (burst !== b) return;
          if (!got) { stopBurst(); return; }
          b.t = setTimeout(grab, 60);
        });
        return;
      }
      // 메모리를 아끼려고 연속 촬영은 조금 작게 떠 둬요
      const frame = snapshotSource(video, video.videoWidth, video.videoHeight, digitalZoom());
      const k = Math.min(1, 2048 / Math.max(frame.width, frame.height));
      let small = frame;
      if (k < 1) {
        small = document.createElement('canvas');
        small.width = Math.round(frame.width * k); small.height = Math.round(frame.height * k);
        small.getContext('2d').drawImage(frame, 0, 0, small.width, small.height);
      }
      burst.shots.push({ frame: small, mirrorShown: !!video.dataset.mirror, rot: holdRot, bright: swBright(), info: { via: 'video', w: video.videoWidth, h: video.videoHeight } });
      toast(`연속 촬영 ${burst.shots.length}장`, 0);
      burst.t = setTimeout(grab, 330);
    };
    grab();
  }
  async function stopBurst() {
    const b = burst;
    burst = null;
    if (!b) return;
    clearTimeout(b.t);
    shutter.classList.remove('counting');
    burstBusy = true;
    let last = null;
    if (b.pending) await b.pending.catch(() => {}); // 손을 뗄 때 찍고 있던 한 장까지 담아요
    for (let i = 0; i < b.shots.length; i++) {
      toast(`현상 중 ${i + 1}/${b.shots.length}`, 0);
      if (b.shots[i].blob) {
        try { b.shots[i].frame = await decodeShot(b.shots[i].blob, Math.min(sourceCap(), 4096)); } catch (e) { continue; }
      }
      const rec = await developShot(b.shots[i], nextSeed);
      nextSeed = newSeed();
      b.shots[i] = null;
      if (rec) last = rec;
    }
    burstBusy = false;
    hideToast();
    skipClick = false; // 최대 장수까지 찍으면 손을 뗄 때 누름이 안 와서, 다음 한 번이 무시되지 않게
    if (last && last.unsaved && !Album.isMemoryOnly()) toast(UNSAVED_TEXT, 6000);
    else if (last) toast(`${b.shots.length}장을 찍었어요`);
    syncUI();
  }

  // 키보드(블루투스 리모컨 포함)로 찍기. 볼륨 버튼은 휴대폰이 웹에 넘겨줄 때만 돼요
  const SHUTTER_KEYS = ['Enter', ' ', 'AudioVolumeUp', 'AudioVolumeDown', 'VolumeUp', 'VolumeDown', 'Camera'];
  document.addEventListener('keydown', (e) => {
    if (!SHUTTER_KEYS.includes(e.key) || e.repeat) return;
    if (sheetStack.length || (e.target && e.target.closest && e.target.closest('input, textarea, select, button'))) return;
    e.preventDefault();
    shutter.click();
  });

  shutter.addEventListener('click', () => {
    Sound.unlock();
    if (skipClick) { skipClick = false; return; }
    if (burstBusy) return;
    if (countdown) { cancelCountdown(); return; }
    if (camLive() && rollLeft() <= 0 && !halfFirst && !dxFirst) { askNewRoll(true); return; }
    if (!camLive()) {
      $('captureInput').click();
      return;
    }
    if (busy) return;
    if (S.timer > 0) startCountdown(S.timer);
    else capture();
  });

  // 가로 사진은 세로로 자르지 않고, 고른 화면비를 눕혀서 가로로 남겨요 (세로 3:4면 가로 4:3)
  function importAspect(w, h) {
    const r = S.aspect === 'half' ? 0.75 : ASPECTS[S.aspect];
    return w > h && r < 1 ? 1 / r : r;
  }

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
      const rec = await takeFrom(img, img.naturalWidth, img.naturalHeight, {
        photoDate,
        aspect: importAspect(img.naturalWidth, img.naturalHeight),
        withOriginal: S.saveOriginal && !fromAlbum // 앨범 사진은 원본이 이미 휴대폰에 있어요
      });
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

  // 여러 장 고르기
  let albumRows = [];
  let selMode = false;
  const selected = new Set();

  async function renderAlbum() {
    const rows = await Album.list();
    clearGrid();
    albumRows = rows;
    const grid = $('albumGrid');
    $('albumEmpty').classList.toggle('hidden', rows.length > 0);
    $('albumCount').textContent = rows.length ? rows.length + '장' : '';
    const lost = Album.unsavedCount();
    $('albumMemNote').classList.toggle('hidden', !Album.isMemoryOnly() && !lost);
    if (!Album.isMemoryOnly() && lost) $('albumMemNote').textContent = `자리가 없어서 보관하지 못한 사진이 ${lost}장 있어요. 앱을 닫으면 사라지니 저장해 두고, 안 쓰는 사진을 지워 주세요.`;
    // 지워진 사진은 고른 목록에서도 빼요
    const ids = new Set(rows.map((r) => r.id));
    [...selected].forEach((id) => { if (!ids.has(id)) selected.delete(id); });
    rows.forEach((r, i) => {
      const b = document.createElement('button');
      b.className = 'cell' + (selected.has(r.id) ? ' sel' : '');
      const u = URL.createObjectURL(r.thumb || r.blob);
      gridUrls.push(u);
      b.style.backgroundImage = `url(${u})`;
      b.setAttribute('aria-label', '사진 ' + (i + 1));
      b.addEventListener('click', () => {
        if (cellHeld) { cellHeld = false; return; }
        if (selMode) toggleSel(r.id, b);
        else openViewer(rows, i);
      });
      // 꾹 누르면 고르기 시작
      let t = 0;
      const cancel = () => clearTimeout(t);
      b.addEventListener('pointerdown', () => {
        cellHeld = false; // 꾹 누른 뒤 누름 신호가 안 오는 폰에서 다음 누름이 무시되지 않게
        cancel();
        if (selMode) return;
        t = setTimeout(() => {
          cellHeld = true;
          setSelMode(true);
          toggleSel(r.id, b);
          if (navigator.vibrate) navigator.vibrate(15);
        }, 480);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => b.addEventListener(ev, cancel));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      grid.appendChild(b);
    });
    syncSel();
    return rows;
  }
  let cellHeld = false;

  function toggleSel(id, cell) {
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    if (cell) cell.classList.toggle('sel', selected.has(id));
    syncSel();
  }
  function setSelMode(on) {
    selMode = !!on;
    if (!selMode) {
      selected.clear();
      $('albumGrid').querySelectorAll('.cell.sel').forEach((c) => c.classList.remove('sel'));
    }
    syncSel();
  }
  function syncSel() {
    const n = selected.size;
    $('selectBtn').classList.toggle('hidden', albumRows.length === 0);
    $('selectBtn').textContent = selMode ? '고르기 끝' : '여러 장 고르기';
    $('albumGrid').classList.toggle('selecting', selMode);
    $('selBar').classList.toggle('hidden', !selMode);
    $('selCount').textContent = n ? `${n}장 골랐어요` : '사진을 눌러 골라 주세요';
    $('selAll').textContent = n && n === albumRows.length ? '모두 풀기' : '모두 고르기';
    $('selShare').classList.toggle('hidden', !(canShareFiles || NATIVE));
    $('selShare').disabled = n === 0;
    $('selSave').disabled = n === 0;
  }
  $('selectBtn').addEventListener('click', () => setSelMode(!selMode));
  $('selAll').addEventListener('click', () => {
    if (selected.size === albumRows.length) selected.clear();
    else albumRows.forEach((r) => selected.add(r.id));
    const cells = $('albumGrid').querySelectorAll('.cell');
    albumRows.forEach((r, i) => cells[i] && cells[i].classList.toggle('sel', selected.has(r.id)));
    syncSel();
  });
  const selectedRecs = () => albumRows.filter((r) => selected.has(r.id));

  // 고른 사진을 한꺼번에 저장 (앱은 갤러리, 브라우저는 Download 폴더)
  let selBusy = false;
  $('selSave').addEventListener('click', async () => {
    const recs = selectedRecs();
    if (!recs.length || selBusy) return;
    selBusy = true;
    $('selSave').disabled = true;
    try {
      if (NATIVE) {
        let ok = 0;
        for (let i = 0; i < recs.length; i++) {
          $('selCount').textContent = `저장 중 ${i + 1}/${recs.length}`;
          if (await nativeSave(recs[i].blob, recs[i].name, recs[i].date || recs[i].created)) ok++;
        }
        toast(ok === recs.length ? `${ok}장을 갤러리에 저장했어요` : `${ok}장을 저장했고, ${recs.length - ok}장은 저장하지 못했어요`, 3200);
      } else {
        for (let i = 0; i < recs.length; i++) {
          $('selCount').textContent = `내려받는 중 ${i + 1}/${recs.length}`;
          downloadBlob(recs[i].blob, recs[i].name);
          await sleep(450); // 한꺼번에 받으면 브라우저가 몇 장을 막을 수 있어요
        }
        toast(`${recs.length}장을 내려받았어요. Download 폴더와 갤러리에서 볼 수 있어요`, 3600);
      }
      setSelMode(false);
    } finally {
      selBusy = false;
      syncSel();
    }
  });

  // 고른 사진을 한꺼번에 공유
  const WEB_SHARE_MAX = 10; // Chrome은 한 번에 10장까지 보내요
  function uniqueFiles(recs) {
    const used = new Set();
    return recs.map((r) => {
      let name = r.name || 'komorebi.jpg';
      let k = 2;
      while (used.has(name)) name = (r.name || 'komorebi.jpg').replace(/\.jpg$/i, '') + '_' + (k++) + '.jpg';
      used.add(name);
      return { rec: r, name };
    });
  }
  $('selShare').addEventListener('click', async () => {
    const recs = selectedRecs();
    if (!recs.length || selBusy) return;
    const list = uniqueFiles(recs);
    if (NATIVE) {
      if (typeof NATIVE.shareBegin !== 'function' || typeof NATIVE.shareAdd !== 'function' || typeof NATIVE.shareSend !== 'function') {
        if (recs.length === 1) { try { NATIVE.share(await blobToBase64(recs[0].blob), recs[0].name); } catch (e) { /* 그냥 둠 */ } return; }
        alert('여러 장 한꺼번에 공유는 새 버전 앱에서 돼요. 저장소의 최신 APK를 위에 덮어 설치해 주세요. 저장은 지금 앱에서도 여러 장 돼요.');
        return;
      }
      selBusy = true;
      try {
        if (!NATIVE.shareBegin()) throw new Error('begin');
        for (let i = 0; i < list.length; i++) {
          $('selCount').textContent = `보낼 준비 ${i + 1}/${list.length}`;
          if (!NATIVE.shareAdd(await blobToBase64(list[i].rec.blob), list[i].name)) throw new Error('add');
        }
        if (!NATIVE.shareSend()) throw new Error('send');
      } catch (e) {
        alert('공유하지 못했어요. 장수를 줄여서 다시 해 보세요.');
      } finally {
        selBusy = false;
        syncSel();
      }
      return;
    }
    if (list.length > WEB_SHARE_MAX) {
      alert(`한 번에 ${WEB_SHARE_MAX}장까지 공유할 수 있어요. 지금 ${list.length}장을 골랐어요. 나눠서 보내거나, 저장한 뒤 갤러리에서 보내 주세요.`);
      return;
    }
    // 누른 직후에 바로 불러야 브라우저가 공유 창을 열어 줘요 (사진은 이미 메모리에 있어요)
    const files = list.map((f) => new File([f.rec.blob], f.name, { type: 'image/jpeg' }));
    if (!(navigator.canShare && navigator.canShare({ files }))) {
      alert('이 브라우저에서는 여러 장을 한 번에 공유할 수 없어요. 저장을 눌러 내려받은 뒤 갤러리에서 보내 주세요.');
      return;
    }
    try {
      await navigator.share({ files });
    } catch (e) {
      if (e && e.name !== 'AbortError') alert('공유하지 못했어요. 장수를 줄여서 다시 해 보세요.');
    }
  });

  thumb.addEventListener('click', async () => {
    openSheet('album');
    await renderAlbum();
  });

  // ---------- 사진 보기, 저장, 공유, 지우기 ----------
  const canShareFiles = (() => {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] })); }
    catch (e) { return false; }
  })();
  if (canShareFiles || NATIVE) $('shareBtn').classList.remove('hidden');

  let viewList = [];
  let viewIdx = -1;
  let viewUrl = null;
  let viewOrigUrl = null;

  function openViewer(list, i) {
    viewList = list;
    showAt(i);
    openSheet('result');
  }

  // 어떻게 찍혔는지 (화질 문제를 확인할 때 써요)
  const VIA_LABEL = { native: '폰 카메라로 찍음', screen: '사진 촬영이 안 돼서 화면을 저장함', photo: '웹 사진 모드로 찍음', video: '웹 영상 화면으로 찍음' };
  function shotText(s) {
    if (!s) return '';
    const mp = (s.w * s.h / 1e6);
    const from = s.via ? `${VIA_LABEL[s.via] || ''} ${s.w}×${s.h}${mp >= 1 ? ` (${mp.toFixed(1)}MP)` : ''}` : '';
    const out = s.outW ? `저장 ${s.outW}×${s.outH}` : '';
    return [from, out].filter(Boolean).join(' · ');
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
    const canRedev = sources.has(rec.id) || !!(rec.src && rec.dev);
    $('reroll').classList.toggle('hidden', !canRedev);
    $('redevBtn').classList.toggle('hidden', !canRedev);
    const ob = $('saveOrigBtn');
    if (viewOrigUrl) { URL.revokeObjectURL(viewOrigUrl); viewOrigUrl = null; }
    if (rec.original) {
      viewOrigUrl = URL.createObjectURL(rec.original);
      ob.href = viewOrigUrl;
      ob.download = rec.originalName || 'komorebi_original.jpg';
    }
    ob.classList.toggle('hidden', !rec.original);
    $('prevBtn').classList.toggle('hidden', viewList.length < 2 || i === 0);
    $('nextBtn').classList.toggle('hidden', viewList.length < 2 || i === viewList.length - 1);
    const d = new Date(rec.date || rec.created);
    $('resultTitle').textContent = viewList.length > 1 ? `${i + 1} / ${viewList.length}` : '찍은 사진';
    $('resultDate').textContent = `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
    $('shotInfo').textContent = shotText(rec.shot);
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

  // 앨범에 둔 효과 전 사진을 다시 불러와요
  async function loadSource(rec) {
    if (!rec) return null;
    if (sources.has(rec.id)) return sources.get(rec.id);
    if (!rec.src || !rec.dev) return null;
    const url = URL.createObjectURL(rec.src);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      const entry = { source: c, opts: Object.assign({}, rec.dev.opts), seed: rec.dev.seed };
      keepSource(rec.id, entry);
      return entry;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  $('reroll').addEventListener('click', async () => {
    const rec = viewList[viewIdx];
    const src = await loadSource(rec).catch(() => null);
    if (!src) return;
    const btn = $('reroll');
    btn.disabled = true;
    try {
      src.seed = (Math.random() * 2 ** 31) | 0;
      const dev = await develop(src.source, src.opts, src.seed, new Date(rec.date || rec.created));
      rec.blob = dev.blob;
      rec.thumb = dev.thumb;
      rec.shot = Object.assign({}, rec.shot, { outW: dev.w, outH: dev.h });
      if (rec.dev) rec.dev = { opts: src.opts, seed: src.seed };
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

  // ---------- 찍은 뒤 다시 현상 ----------
  // 원래 사진은 그대로 두고, 바꾼 설정으로 새 사진을 하나 더 만들어요
  let rd = null; // { rec, entry, opts, seed }
  const rdFilms = $('rdFilms');
  FILM.LOOKS.forEach((l) => {
    const b = document.createElement('button');
    b.dataset.v = l.id;
    b.textContent = `${l.name} ${l.jp}`;
    rdFilms.appendChild(b);
  });
  function syncRedev() {
    if (!rd) return;
    const o = rd.opts;
    setSeg('rdFilms', o.look);
    setSeg('rdStrength', typeof o.strength === 'number' ? o.strength : 1);
    setSeg('rdStampOn', o.stamp && o.stamp.on ? 'on' : 'off');
    setSeg('rdStampColor', o.stamp ? o.stamp.color : 'orange');
    $('rdStampColor').classList.toggle('disabled', !(o.stamp && o.stamp.on));
    setSeg('rdFrame', o.frame || 'none');
    setSeg('rdLens', o.lens || 'none');
  }
  let rdTimer = 0;
  let rdUrl = null;
  let rdToken = 0;
  function renderRedevPreview() {
    clearTimeout(rdTimer);
    rdTimer = setTimeout(async () => {
      if (!rd) return;
      const token = ++rdToken;
      const src = rd.entry.source;
      const out = FILM.render(src, src.width, src.height, Object.assign({}, rd.opts, { seed: rd.seed, maxSide: 1000 }));
      const blob = await toBlob(out, 0.85);
      if (!rd || token !== rdToken) return;
      if (rdUrl) URL.revokeObjectURL(rdUrl);
      rdUrl = URL.createObjectURL(blob);
      $('rdImg').src = rdUrl;
    }, 60);
  }
  $('redevBtn').addEventListener('click', async () => {
    const rec = viewList[viewIdx];
    let entry = null;
    try { entry = await loadSource(rec); } catch (e) { entry = null; }
    if (!entry) { alert('이 사진은 다시 현상할 수 없어요. 이번 업데이트 뒤에 찍은 사진부터 돼요.'); return; }
    const opts = Object.assign({}, entry.opts);
    opts.stamp = Object.assign({ on: false, color: 'orange', format: S.stampFormat, date: new Date(rec.date || rec.created) }, entry.opts.stamp || {});
    rd = { rec, entry, opts, seed: entry.seed };
    syncRedev();
    $('rdImg').removeAttribute('src');
    openSheet('redev');
    renderRedevPreview();
  });
  function rdSeg(id, apply) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !rd) return;
      apply(b.dataset.v);
      syncRedev();
      renderRedevPreview();
    });
  }
  rdSeg('rdFilms', (v) => { rd.opts.look = v; });
  rdSeg('rdStrength', (v) => { rd.opts.strength = Number(v); });
  rdSeg('rdStampOn', (v) => { rd.opts.stamp = Object.assign({}, rd.opts.stamp, { on: v === 'on' }); });
  rdSeg('rdStampColor', (v) => { rd.opts.stamp = Object.assign({}, rd.opts.stamp, { color: v }); });
  rdSeg('rdFrame', (v) => { rd.opts.frame = v; });
  rdSeg('rdLens', (v) => { rd.opts.lens = v; });
  $('rdLeak').addEventListener('click', () => {
    if (!rd) return;
    rd.seed = newSeed();
    renderRedevPreview();
  });
  $('rdSave').addEventListener('click', async () => {
    if (!rd) return;
    const { rec, entry, opts, seed } = rd;
    const btn = $('rdSave');
    btn.disabled = true;
    try {
      const when = new Date(rec.date || rec.created);
      const dev = await develop(entry.source, opts, seed, when);
      const record = {
        name: rec.name.replace(/(_re\d*)?\.jpg$/, '') + '_re.jpg',
        created: Date.now(), date: when.getTime(), blob: dev.blob, thumb: dev.thumb,
        shot: Object.assign({}, rec.shot, { outW: dev.w, outH: dev.h }),
        src: rec.src || await toBlob(cropForKeep(entry.source, opts), SRC_QUALITY), dev: { opts, seed }
      };
      const added = await Album.add(record);
      keepSource(added.id, { source: entry.source, opts, seed });
      if (S.autoSave) downloadRec(added);
      setThumb(await Album.latest());
      if (!$('album').classList.contains('hidden')) renderAlbum();
      rd = null;
      closeSheet('redev');
      viewList.unshift(added);
      showAt(0);
      if (added.unsaved && !Album.isMemoryOnly()) toast(UNSAVED_TEXT, 6000);
      else toast('새 사진으로 저장했어요. 원래 사진도 앨범에 그대로 있어요');
    } catch (e) {
      alert('다시 현상하지 못했어요.');
    } finally {
      btn.disabled = false;
    }
  });

  $('shareBtn').addEventListener('click', async () => {
    const rec = viewList[viewIdx];
    if (!rec) return;
    if (NATIVE) {
      try { NATIVE.share(await blobToBase64(rec.blob), rec.name); } catch (e) { /* 그냥 둠 */ }
      return;
    }
    try {
      await navigator.share({ files: [new File([rec.blob], rec.name, { type: 'image/jpeg' })] });
    } catch (e) { /* 사용자가 닫으면 그냥 둠 */ }
  });

  // 앱에서는 저장 버튼이 내려받기 대신 갤러리에 바로 넣어요
  if (NATIVE) {
    $('saveBtn').addEventListener('click', async (e) => {
      e.preventDefault();
      const rec = viewList[viewIdx];
      if (!rec) return;
      toast(await nativeSave(rec.blob, rec.name, rec.date || rec.created) ? '갤러리에 저장했어요' : '갤러리에 저장하지 못했어요');
    });
    $('saveOrigBtn').addEventListener('click', async (e) => {
      e.preventDefault();
      const rec = viewList[viewIdx];
      if (!rec || !rec.original) return;
      toast(await nativeSave(rec.original, rec.originalName || 'komorebi_original.jpg', rec.date || rec.created) ? '원본을 갤러리에 저장했어요' : '갤러리에 저장하지 못했어요');
    });
  }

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
  // 지난번에 찍다 만 하프 첫 칸이 있으면 이어서 찍을 수 있게 돌려놔요
  if (S.aspect === 'half') {
    HalfKeep.load().then((v) => {
      if (!v || halfFirst || S.aspect !== 'half') return;
      halfFirst = v;
      syncUI();
      toast('지난번에 찍은 하프 첫 칸이 남아 있어요. 한 번 더 찍으면 이어져요', 3600);
    }).catch(() => {});
  }
  startCamera();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
