/* こもれび カメラ — 화면과 카메라 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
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
    facing: 'environment'
  };
  let S;
  try { S = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem('komorebi.settings') || '{}')); }
  catch (e) { S = Object.assign({}, DEFAULTS); }
  const save = () => { try { localStorage.setItem('komorebi.settings', JSON.stringify(S)); } catch (e) { /* 저장 못해도 계속 */ } };

  function stampDate() {
    if (S.stampDateMode === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(S.stampDate)) {
      const [y, m, d] = S.stampDate.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    return new Date();
  }
  const stampOpts = () => ({ on: S.stampOn, color: S.stampColor, format: S.stampFormat, date: stampDate() });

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
  let starting = false;

  function showCamMsg(text, canRetry) {
    camMsgText.textContent = text;
    retryCam.classList.toggle('hidden', !canRetry);
    camMsg.classList.remove('hidden');
  }
  function hideCamMsg() { camMsg.classList.add('hidden'); }

  function stopCamera() {
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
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
      const settings = stream.getVideoTracks()[0].getSettings ? stream.getVideoTracks()[0].getSettings() : {};
      const isFront = settings.facingMode ? settings.facingMode === 'user' : S.facing === 'user';
      video.classList.toggle('mirror', isFront);
      video.dataset.mirror = isFront ? '1' : '';
      hideCamMsg();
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
    } finally {
      starting = false;
    }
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
    video.style.filter = currentLook().css;
    finder.classList.toggle('square', S.frame === 'polaroid');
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
    applyPreview();
  }

  function openSheet(id) { $(id).classList.remove('hidden'); }
  function closeSheet(id) { $(id).classList.add('hidden'); }
  $('openSettings').addEventListener('click', () => openSheet('settings'));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeSheet(b.dataset.close)));
  document.querySelectorAll('.sheet').forEach(s => s.addEventListener('click', (e) => { if (e.target === s) closeSheet(s.id); }));

  // ---------- 촬영과 현상 ----------
  const roll = []; // 이번에 찍은 사진들 (앱을 닫으면 사라져요)
  let viewing = -1;
  const KEEP_SOURCE = 6; // 다시 뽑기용 원본은 최근 몇 장만 들고 있어요

  function snapshotSource(src, w, h) {
    // 원본을 긴 변 2400px로 줄여서 들고 있기
    const k = Math.min(1, 2400 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  function fileName(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `komorebi_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg`;
  }

  function develop(item) {
    return new Promise((resolve) => {
      // 셔터 애니메이션이 먼저 보이도록 한 박자 쉬고 처리
      setTimeout(() => {
        const out = FILM.render(item.source, item.source.width, item.source.height, Object.assign({}, item.opts, { seed: item.seed }));
        out.toBlob((blob) => {
          if (item.url) URL.revokeObjectURL(item.url);
          item.blob = blob;
          item.url = URL.createObjectURL(blob);
          resolve(item);
        }, 'image/jpeg', 0.92);
      }, 60);
    });
  }

  async function takeFrom(src, w, h, mirror) {
    shutter.disabled = true;
    const now = new Date();
    const item = {
      source: snapshotSource(src, w, h),
      seed: (Math.random() * 2 ** 31) | 0,
      name: fileName(now),
      opts: {
        look: S.look, grain: S.grain, leak: S.leak, dust: S.dust, frame: S.frame,
        mirror, stamp: stampOpts(), maxSide: 2048
      }
    };
    try {
      await develop(item);
      roll.push(item);
      if (roll.length > KEEP_SOURCE) roll[roll.length - 1 - KEEP_SOURCE].source = null;
      thumb.style.backgroundImage = `url(${item.url})`;
      thumb.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
      if (!localStorage.getItem('komorebi.tipShown')) {
        localStorage.setItem('komorebi.tipShown', '1');
        showResult(roll.length - 1);
      }
    } catch (e) {
      alert('사진을 만드는 중에 문제가 생겼어요. 다시 찍어 주세요.');
    } finally {
      shutter.disabled = false;
    }
  }

  shutter.addEventListener('click', () => {
    if (!stream || !video.videoWidth) {
      $('captureInput').click();
      return;
    }
    const f = $('flash');
    f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
    if (navigator.vibrate) navigator.vibrate(25);
    takeFrom(video, video.videoWidth, video.videoHeight, !!video.dataset.mirror);
  });

  async function fromFile(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      await takeFrom(img, img.naturalWidth, img.naturalHeight, false);
      showResult(roll.length - 1);
    } catch (e) {
      alert('사진을 불러오지 못했어요.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  $('captureInput').addEventListener('change', (e) => { fromFile(e.target.files[0]); e.target.value = ''; });
  $('pickInput').addEventListener('change', (e) => { fromFile(e.target.files[0]); e.target.value = ''; });

  // ---------- 결과 보기, 저장, 공유 ----------
  const canShareFiles = (() => {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] })); }
    catch (e) { return false; }
  })();
  if (canShareFiles) $('shareBtn').classList.remove('hidden');

  function showResult(i) {
    if (i < 0 || !roll[i]) return;
    viewing = i;
    const it = roll[i];
    $('resultImg').src = it.url;
    const a = $('saveBtn');
    a.href = it.url;
    a.download = it.name;
    $('reroll').classList.toggle('hidden', !it.source);
    openSheet('result');
  }

  thumb.addEventListener('click', () => showResult(roll.length - 1));

  $('reroll').addEventListener('click', async () => {
    const it = roll[viewing];
    if (!it || !it.source) return;
    const btn = $('reroll');
    btn.disabled = true;
    it.seed = (Math.random() * 2 ** 31) | 0;
    await develop(it);
    btn.disabled = false;
    showResult(viewing);
    if (viewing === roll.length - 1) thumb.style.backgroundImage = `url(${it.url})`;
  });

  $('shareBtn').addEventListener('click', async () => {
    const it = roll[viewing];
    if (!it) return;
    try {
      await navigator.share({ files: [new File([it.blob], it.name, { type: 'image/jpeg' })] });
    } catch (e) { /* 사용자가 닫으면 그냥 둠 */ }
  });

  // ---------- 시작 ----------
  $('captureInput').setAttribute('capture', S.facing === 'user' ? 'user' : 'environment');
  syncUI();
  startCamera();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
})();
