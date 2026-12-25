/* こもれび カメラ — 앨범 보관, 소리, 사진 날짜(EXIF) */
(function (global) {
  'use strict';

  // ---------- 앨범: 브라우저 안(IndexedDB)에 사진 보관 ----------
  // 기록 한 개 = { id, name, created, date, blob, thumb }
  const Album = (() => {
    let dbp = null;
    let failed = false; // 앨범을 아예 열 수 없을 때만 (한 장을 못 넣은 것과는 달라요)
    const mem = []; // IndexedDB를 못 쓰는 환경(시크릿 창 등)이나 자리가 모자랄 때는 메모리에만
    let memId = 1;

    function open() {
      if (!dbp) {
        dbp = new Promise((res, rej) => {
          if (!global.indexedDB) { rej(new Error('no idb')); return; }
          const r = indexedDB.open('komorebi', 1);
          r.onupgradeneeded = () => {
            const st = r.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
            st.createIndex('created', 'created');
          };
          r.onsuccess = () => {
            const db = r.result;
            db.onclose = () => { dbp = null; }; // 폰이 연결을 끊으면 다음에 다시 열어요
            db.onversionchange = () => { db.close(); dbp = null; };
            res(db);
          };
          r.onerror = () => rej(r.error);
          r.onblocked = () => rej(new Error('blocked'));
        });
        dbp.catch(() => { failed = true; });
      }
      return dbp;
    }

    async function tx(mode, fn) {
      let t;
      try { t = (await open()).transaction('photos', mode); }
      catch (e) {
        if (failed) throw e;
        dbp = null; // 연결이 끊겨 있었으면 한 번 다시 열어요
        t = (await open()).transaction('photos', mode);
      }
      return new Promise((res, rej) => {
        const req = fn(t.objectStore('photos'));
        let out;
        if (req) req.onsuccess = () => { out = req.result; };
        t.oncomplete = () => res(out);
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error || new Error('abort'));
      });
    }

    async function add(rec) {
      if (!failed) {
        try { rec.id = await tx('readwrite', (st) => st.add(rec)); return rec; }
        catch (e) { /* 자리가 모자라는 등: 이 사진만 메모리에 두고, 앨범의 다른 사진은 그대로 보여요 */ }
      }
      rec.unsaved = true;
      rec.id = 'm' + (memId++);
      mem.push(rec);
      return rec;
    }

    async function put(rec) {
      if (typeof rec.id === 'string') return rec; // 메모리 기록은 이미 바뀜
      await tx('readwrite', (st) => st.put(rec));
      return rec;
    }

    async function remove(id) {
      if (typeof id === 'string') {
        const i = mem.findIndex((r) => r.id === id);
        if (i >= 0) mem.splice(i, 1);
        return;
      }
      await tx('readwrite', (st) => st.delete(id));
    }

    // 최신 사진부터
    async function list() {
      let rows = [];
      if (!failed) {
        try { rows = (await tx('readonly', (st) => st.getAll())) || []; }
        catch (e) { rows = []; }
      }
      rows = rows.concat(mem);
      rows.sort((a, b) => b.created - a.created);
      return rows;
    }

    // 가장 최근 사진 한 장만 (전부 읽지 않고 찍은 순서 목록의 끝에서 하나)
    async function latest() {
      let row = null;
      if (!failed) {
        try {
          row = await tx('readonly', (st) => {
            const req = st.index('created').openCursor(null, 'prev');
            req.onsuccess = () => { const c = req.result; if (c) row = c.value; };
            return null;
          }) || row;
        } catch (e) { row = null; }
      }
      const m = mem.reduce((a, b) => (!a || b.created > a.created ? b : a), null);
      if (m && (!row || m.created > row.created)) return m;
      return row || null;
    }

    // 브라우저가 공간이 모자랄 때 먼저 지우지 않도록 부탁
    function askPersist() {
      try {
        if (navigator.storage && navigator.storage.persist) {
          navigator.storage.persisted().then((p) => { if (!p) navigator.storage.persist(); }).catch(() => {});
        }
      } catch (e) { /* 없으면 그냥 둠 */ }
    }

    return { add, put, remove, list, latest, askPersist, isMemoryOnly: () => failed, unsavedCount: () => mem.length };
  })();

  // ---------- 하프 프레임 첫 칸 보관 ----------
  // 앨범과 섞이지 않게 따로 둬요. 저장이 안 되는 환경이면 조용히 메모리에만 남아요
  const HalfKeep = (() => {
    let queue = Promise.resolve(); // 저장과 지우기가 뒤바뀌지 않게 차례대로
    let turn = 0;
    function run(mode, fn) {
      return new Promise((res, rej) => {
        if (!global.indexedDB) { rej(new Error('no idb')); return; }
        const r = indexedDB.open('komorebi-half', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('half');
        r.onerror = () => rej(r.error);
        r.onsuccess = () => {
          const db = r.result;
          let req = null;
          const t = db.transaction('half', mode);
          req = fn(t.objectStore('half'));
          t.oncomplete = () => { db.close(); res(req.result); };
          t.onabort = () => { db.close(); rej(t.error || new Error('abort')); };
        };
      });
    }
    function save(makeBlob, bright) {
      const mine = ++turn;
      queue = queue.then(async () => {
        const blob = await makeBlob();
        if (!blob || mine !== turn) return;
        await run('readwrite', (st) => st.put({ blob, bright }, 'first'));
      }).catch(() => {});
      return queue;
    }
    function clear() {
      turn++;
      queue = queue.then(() => run('readwrite', (st) => st.delete('first'))).catch(() => {});
      return queue;
    }
    async function load() {
      const v = await run('readonly', (st) => st.get('first'));
      if (!v || !v.blob) return null;
      const bmp = await createImageBitmap(v.blob);
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0);
      bmp.close && bmp.close();
      return { panel: c, bright: Number(v.bright) || 1 };
    }
    return { save, clear, load };
  })();

  // ---------- 소리: 셔터, 필름 감기, 타이머 ----------
  const Sound = (() => {
    let ac = null;
    let noiseBuf = null;

    function ctx() {
      if (!ac) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        ac = new AC();
        const n = Math.floor(ac.sampleRate * 0.25);
        noiseBuf = ac.createBuffer(1, n, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    }

    // 짧은 "탁" 소리
    function click(t, freq, dur, gain, q) {
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q || 1.4;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(ac.destination);
      src.start(t, Math.random() * 0.1, dur + 0.01);
    }

    function thump(t, gain) {
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(180, t);
      o.frequency.exponentialRampToValueAtTime(60, t + 0.08);
      const g = ac.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + 0.12);
    }

    function shutter() {
      if (!ctx()) return;
      const t = ac.currentTime + 0.01;
      // 셔터 막이 열리고 닫히는 두 번의 소리
      click(t, 3400, 0.03, 0.9, 1.1);
      thump(t, 0.35);
      click(t + 0.075, 2000, 0.045, 0.7, 1.0);
      // 필름 감기: 톱니가 걸리는 작은 소리들
      const start = t + 0.34;
      for (let i = 0; i < 9; i++) {
        click(start + i * 0.048 + Math.random() * 0.008, 2400 + Math.random() * 900, 0.022, 0.32, 3);
      }
      click(start + 9 * 0.048 + 0.03, 1500, 0.05, 0.4, 1.5); // 끝까지 감기면 '턱'
    }

    function tick(last) {
      if (!ctx()) return;
      const t = ac.currentTime + 0.005;
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.value = last ? 1760 : 1320;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + 0.1);
    }

    // 첫 터치 때 깨워 두기 (브라우저가 소리를 막지 않도록)
    function unlock() { ctx(); }

    return { shutter, tick, unlock };
  })();

  // ---------- 사진 날짜(EXIF) 읽기 ----------
  function parseExifDateString(s) {
    const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s || '');
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (isNaN(d) || d.getFullYear() < 1980 || d.getFullYear() > 2100) return null;
    return d;
  }

  function readTiffDate(v, t) {
    const le = v.getUint16(t) === 0x4949;
    const u16 = (o) => v.getUint16(o, le);
    const u32 = (o) => v.getUint32(o, le);
    if (u16(t + 2) !== 42) return null;
    const find = (ifd, tag) => {
      const n = u16(ifd);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (u16(e) === tag) return e;
      }
      return -1;
    };
    const str = (e) => {
      const cnt = u32(e + 4);
      const o = cnt > 4 ? t + u32(e + 8) : e + 8;
      let s = '';
      for (let i = 0; i < Math.min(cnt, 25); i++) {
        const c = v.getUint8(o + i);
        if (!c) break;
        s += String.fromCharCode(c);
      }
      return s;
    };
    const ifd0 = t + u32(t + 4);
    const ptr = find(ifd0, 0x8769);
    if (ptr >= 0) {
      const exif = t + u32(ptr + 8);
      for (const tag of [0x9003, 0x9004]) { // 찍은 시각, 디지털화 시각
        const e = find(exif, tag);
        if (e >= 0) { const d = parseExifDateString(str(e)); if (d) return d; }
      }
    }
    const e = find(ifd0, 0x0132); // 파일 수정 시각
    return e >= 0 ? parseExifDateString(str(e)) : null;
  }

  // JPEG 파일에서 찍은 날짜를 찾아요. 못 찾으면 null.
  async function readPhotoDate(file) {
    try {
      const buf = await file.slice(0, 256 * 1024).arrayBuffer();
      const v = new DataView(buf);
      if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
      let off = 2;
      while (off + 4 <= v.byteLength) {
        const marker = v.getUint16(off);
        if ((marker & 0xFF00) !== 0xFF00) return null;
        if (marker === 0xFFDA || marker === 0xFFD9) return null;
        const len = v.getUint16(off + 2);
        if (marker === 0xFFE1 && off + 10 < v.byteLength && v.getUint32(off + 4) === 0x45786966) {
          return readTiffDate(v, off + 10);
        }
        off += 2 + len;
      }
    } catch (e) { /* 깨진 파일이면 그냥 날짜 없음 */ }
    return null;
  }

  // ---------- 사진 날짜(EXIF) 쓰기 ----------
  // 갤러리 앱이 '찍은 날짜'로 정렬하도록 만든 JPEG에 날짜를 넣어요.
  function exifStamp(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function buildExif(date) {
    const s = exifStamp(date); // 19자 + 끝 0 = 20바이트
    const TIFF = 128;
    const seg = new Uint8Array(4 + 6 + TIFF);
    const v = new DataView(seg.buffer);
    v.setUint16(0, 0xFFE1);
    v.setUint16(2, 2 + 6 + TIFF);
    seg.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); // "Exif\0\0"
    const t = 10;
    v.setUint16(t, 0x4D4D); // 빅 엔디언
    v.setUint16(t + 2, 42);
    v.setUint32(t + 4, 8);
    const entry = (at, tag, type, count, value) => {
      v.setUint16(t + at, tag); v.setUint16(t + at + 2, type);
      v.setUint32(t + at + 4, count); v.setUint32(t + at + 8, value);
    };
    const putStr = (at) => { for (let i = 0; i < 19; i++) seg[t + at + i] = s.charCodeAt(i); seg[t + at + 19] = 0; };
    // IFD0 (8): 항목 2개
    v.setUint16(t + 8, 2);
    entry(10, 0x0132, 2, 20, 38);   // DateTime
    entry(22, 0x8769, 4, 1, 58);    // Exif IFD 위치
    v.setUint32(t + 34, 0);
    putStr(38);
    // Exif IFD (58): 항목 2개
    v.setUint16(t + 58, 2);
    entry(60, 0x9003, 2, 20, 88);   // DateTimeOriginal
    entry(72, 0x9004, 2, 20, 108);  // DateTimeDigitized
    v.setUint32(t + 84, 0);
    putStr(88);
    putStr(108);
    return seg;
  }

  async function withPhotoDate(blob, date) {
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      if (buf[0] !== 0xFF || buf[1] !== 0xD8) return blob;
      let at = 2;
      // JFIF(APP0)가 있으면 그 뒤에 넣기
      if (buf[2] === 0xFF && buf[3] === 0xE0) at = 4 + ((buf[4] << 8) | buf[5]);
      const exif = buildExif(date);
      return new Blob([buf.subarray(0, at), exif, buf.subarray(at)], { type: 'image/jpeg' });
    } catch (e) {
      return blob;
    }
  }

  global.EXTRAS = { Album, HalfKeep, Sound, readPhotoDate, withPhotoDate, exifStamp };
})(window);
