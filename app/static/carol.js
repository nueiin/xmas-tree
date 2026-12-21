// 캐롤 플레이어 (의존성·음원 파일 없음, Web Audio로 직접 합성)
// 종소리 멜로디 + 현악 화음 + 저음 + 팀파니 + 콘서트홀 잔향으로 웅장하게 연주한다.
// 곡은 모두 저작권이 끝난(퍼블릭 도메인) 전통 캐롤이고, 악보를 코드로 옮겨 연주한다.
// 브라우저 자동재생 정책 때문에 사용자가 버튼을 누른 뒤에만 소리를 낸다.

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const freq = (n) => {
  const m = /^([A-G])(#?)(\d)$/.exec(n);
  const midi = 12 * (+m[3] + 1) + NOTE[m[1]] + (m[2] ? 1 : 0);
  return 440 * 2 ** ((midi - 69) / 12);
};
// "E5:1 G5:0.5" 형식 → [[음, 박자], ...]  (R = 쉼표)
const parse = (s) => s.trim().split(/\s+/).map((t) => { const [n, b] = t.split(":"); return [n, +b]; });

export const SONGS = [
  {
    id: "jingle", title: "Jingle Bells", bpm: 168, bar: 4, pickup: 0,
    chords: "C C C C F C D7 G7 C C C C F C G7 C",
    notes: parse(`
      E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:0.5 E5:4
      F5:1 F5:1 F5:1.5 F5:0.5 F5:1 E5:1 E5:1 E5:0.5 E5:0.5 E5:1 D5:1 D5:1 E5:1 D5:2 G5:2
      E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:0.5 E5:4
      F5:1 F5:1 F5:1.5 F5:0.5 F5:1 E5:1 E5:1 E5:0.5 E5:0.5 G5:1 G5:1 F5:1 D5:1 C5:4`),
  },
  {
    id: "silent", title: "Silent Night", bpm: 92, bar: 3, pickup: 0,
    chords: "C C C C G7 G7 C C F F C C F F C C G7 G7 C C C G7 C C",
    notes: parse(`
      G4:1.5 A4:0.5 G4:1 E4:3 G4:1.5 A4:0.5 G4:1 E4:3
      D5:2 D5:1 B4:3 C5:2 C5:1 G4:3
      A4:2 A4:1 C5:1.5 B4:0.5 A4:1 G4:1.5 A4:0.5 G4:1 E4:3
      A4:2 A4:1 C5:1.5 B4:0.5 A4:1 G4:1.5 A4:0.5 G4:1 E4:3
      D5:2 D5:1 F5:1.5 D5:0.5 B4:1 C5:3 E5:3
      C5:1 G4:1 E4:1 G4:1.5 F4:0.5 D4:1 C4:6`),
  },
  {
    id: "wish", title: "We Wish You a Merry Christmas", bpm: 150, bar: 3, pickup: 1,
    chords: "C F D7 G E7 Am G C",
    notes: parse(`
      G4:1 C5:1 C5:0.5 D5:0.5 C5:0.5 B4:0.5 A4:1 A4:1 A4:1
      D5:1 D5:0.5 E5:0.5 D5:0.5 C5:0.5 B4:1 G4:1 G4:1
      E5:1 E5:0.5 F5:0.5 E5:0.5 D5:0.5 C5:1 A4:1 G4:0.5 G4:0.5
      A4:1 D5:1 B4:1 C5:2`),
  },
];

// 화음 구성음 (웅장한 버전의 현악·저음 반주에 쓴다)
const CHORDS = {
  C: ["C", "E", "G"], F: ["F", "A", "C"], G7: ["G", "B", "D", "F"], G: ["G", "B", "D"],
  D7: ["D", "F#", "A", "C"], E7: ["E", "G#", "B", "D"], Am: ["A", "C", "E"],
};

export class CarolPlayer {
  constructor() {
    this.ctx = null;
    this.playing = false;
    this.index = 0;
    this.onchange = null; // (playing, song) => void
  }

  /**
   * 아이폰 무음 스위치를 켜 두면 Web Audio 소리가 나지 않는다.
   * 이 페이지 소리를 "음악 재생"으로 알려 무음 모드에서도 들리게 한다.
   * 반드시 사용자가 버튼을 누른 순간(play 안)에 불러야 한다.
   */
  _unmuteOnIOS() {
    // Safari 17+: 오디오 세션을 음악 재생용으로 바꾼다
    if (navigator.audioSession) {
      try { navigator.audioSession.type = "playback"; } catch {}
      return;
    }
    // 그보다 오래된 iOS: 조용한 <audio>를 함께 틀어 두면 재생 모드로 바뀐다
    if (!this._silent) {
      const rate = 8000, n = rate / 2; // 0.5초짜리 무음 WAV
      const buf = new ArrayBuffer(44 + n);
      const v = new DataView(buf);
      const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
      str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVEfmt ");
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
      str(36, "data"); v.setUint32(40, n, true);
      new Uint8Array(buf, 44).fill(128); // 8비트 무음
      this._silent = new Audio(URL.createObjectURL(new Blob([buf], { type: "audio/wav" })));
      this._silent.loop = true;
      this._silent.setAttribute("playsinline", "");
    }
    this._silent.play().catch(() => {});
  }

  _setup() {
    if (this.ctx) return;
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = 0.3;
    this.master.connect(ctx.destination);
    // 콘서트홀 잔향: 지수 감쇠하는 노이즈로 임펄스 응답을 만든다
    const len = ctx.sampleRate * 3;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    this.hall = ctx.createConvolver();
    this.hall.buffer = ir;
    this.hallIn = ctx.createGain();
    this.hallIn.gain.value = 0.9;
    this.master.connect(this.hallIn).connect(this.hall).connect(ctx.destination);
  }

  // 현악 패드: 살짝 어긋난 톱니파 두 개를 저역 통과 필터로 부드럽게
  _strings(f, t, len, amp) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1400;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + Math.min(0.25, len * 0.4));
    g.gain.setValueAtTime(amp, t + len * 0.85);
    g.gain.linearRampToValueAtTime(0.0001, t + len + 0.35);
    lp.connect(g).connect(this.bus);
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + len + 0.4);
    }
  }

  // 저음: 삼각파
  _bass(f, t, len) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.12, t + len);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.2);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + len + 0.25);
  }

  // 팀파니: 아래로 미끄러지는 사인파
  _timpani(f, t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f * 1.5, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.7, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + 1.3);
  }

  // 교회 종: 비정수 배음으로 금속성 울림
  _bell(f, t) {
    const ctx = this.ctx;
    for (const [mult, amp, dec] of [[1, 0.5, 2.5], [2.76, 0.25, 1.4], [5.4, 0.12, 0.8], [0.5, 0.2, 3]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
      o.connect(g).connect(this.bus);
      o.start(t);
      o.stop(t + dec + 0.05);
    }
  }

  _schedule() {
    const song = SONGS[this.index];
    const beat = 60 / (song.bpm * 0.82); // 원곡보다 조금 느리게
    const start = this.ctx.currentTime + 0.1;
    let t = start;
    for (const [n, b] of song.notes) {
      if (n !== "R") {
        this._bell(freq(n), t);
        this._strings(freq(n), t, b * beat, 0.05);
      }
      t += b * beat;
    }
    {
      // 마디마다 화음(현악), 근음(저음), 첫 박 팀파니
      const barLen = song.bar * beat;
      song.chords.split(" ").forEach((name, i) => {
        const bt = start + (song.pickup + i * song.bar) * beat;
        const tones = CHORDS[name];
        const last = i === song.chords.split(" ").length - 1;
        const len = last ? barLen * 2 : barLen;
        tones.forEach((tone) => this._strings(freq(`${tone}3`), bt, len, 0.035));
        this._strings(freq(`${tones[0]}4`), bt, len, 0.03);
        this._bass(freq(`${tones[0]}2`), bt, len);
        if (i % 2 === 0 || last) this._timpani(freq(`${tones[0]}2`), bt);
      });
    }
    const ms = (t - this.ctx.currentTime + 1.2) * 1000;
    this._timer = setTimeout(() => {
      if (!this.playing) return;
      // 곡이 정해져 있으면(트리 페이지) 같은 곡을 반복하고, 아니면 다음 곡으로 이어서
      if (!this.fixed) this.index = (this.index + 1) % SONGS.length;
      this._schedule();
      this.onchange?.(true, SONGS[this.index]);
    }, ms);
  }

  play(index = this.index) {
    this._unmuteOnIOS();
    this._setup();
    this.stop(false);
    this.ctx.resume();
    this.index = index;
    this.playing = true;
    // 재생할 때마다 새 버스를 만든다. 멈추면 이 버스만 끊어서, 미리 예약해 둔 음까지 확실히 사라진다.
    this.bus = this.ctx.createGain();
    this.bus.connect(this.master);
    this._schedule();
    this.onchange?.(true, SONGS[this.index]);
  }

  stop(notify = true) {
    clearTimeout(this._timer);
    this._silent?.pause();
    if (this.bus) {
      const bus = this.bus;
      const now = this.ctx.currentTime;
      bus.gain.setValueAtTime(bus.gain.value, now);
      bus.gain.linearRampToValueAtTime(0, now + 0.12);
      setTimeout(() => bus.disconnect(), 200);
      this.bus = null;
    }
    this.playing = false;
    if (notify) this.onchange?.(false, SONGS[this.index]);
  }

  /** 트리마다 고른 곡으로 고정한다. 모르는 id면 세 곡을 차례로 튼다. */
  useSong(id) {
    const i = SONGS.findIndex((s) => s.id === id);
    this.fixed = i >= 0;
    if (i >= 0 && i !== this.index) {
      this.index = i;
      if (this.playing) this.play(i);
    }
  }

  toggle() { this.playing ? this.stop() : this.play(); }
}
