// 3D LED 크리스마스 트리 렌더러 (의존성 없음, Canvas 2D + 직접 만든 원근 투영)
//
// 좌표계: 트리 밑동 중심이 원점, 위쪽이 +y. 높이 h는 0(밑) ~ 1(꼭대기),
// 각도 angle은 0~360도(정면이 0). 오너먼트는 원뿔 표면의 (height, angle)로 저장한다.
// 같은 상수를 백엔드 검증(app/schemas.py)이 쓴다.

export const CONE = { minHeight: 0.06, maxHeight: 0.9, baseRadius: 0.42 };

export const KIND_COLORS = {
  ball: ["#ff5a6e", "#ff9aa8"],
  star: ["#ffd25a", "#fff0b8"],
  bell: ["#f0b43c", "#ffe29a"],
  candy: ["#ff7aa8", "#ffffff"],
  gift: ["#5b8ff0", "#b8d2ff"],
  snowflake: ["#bfe6ff", "#ffffff"],
};
export const PALETTES = {
  warm: ["#fff1c9", "#ffd98a", "#ffe9b0", "#ffc870"],
  rainbow: ["#ffd98a", "#ff9fb5", "#9fd8ff", "#b8f5a6", "#fff1c9"],
  ice: ["#e6f4ff", "#b9e1ff", "#ffffff", "#cfe9ff"],
};

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const radiusAt = (h) => CONE.baseRadius * (1 - h / 0.98);

export function surfacePoint(height, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  const r = radiusAt(height);
  return { x: Math.sin(a) * r, y: height, z: Math.cos(a) * r };
}

// 미리 그린 빛망울 스프라이트 (색마다 한 번)
const spriteCache = new Map();
function glowSprite(color, size = 64) {
  const key = color + size;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, "#ffffff");
  grd.addColorStop(0.12, color);
  grd.addColorStop(0.35, color + "88");
  grd.addColorStop(1, color + "00");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  spriteCache.set(key, c);
  return c;
}

// 공개 연출 시간표(초): 빈 트리가 돌다가 WAVE_START부터 WAVE_LEN초 동안 전구와 불빛이 아래부터 하나씩 켜지고, 이어서 별이 켜진다
const WAVE_START = 0.8, WAVE_LEN = 4.4, STAR_AT = WAVE_START + WAVE_LEN + 0.3;
// 높이 y(0~0.92)를 켜지는 시각으로: 아래에 있는 것부터 하나씩 차례로 켜진다
// 트리는 연출 동안 천천히 딱 한 바퀴 돌고(SPIN_END에 멈춤), 그 뒤에 선물 상자가 하나씩 놓인다
const SPIN_END = STAR_AT + 1, GIFT_GAP = 0.25, GIFT_MS = 500;
const onTime = (y) => WAVE_START + Math.min(1, y / 0.92) * WAVE_LEN;

/**
 * 산타 썰매 실루엣을 (0,0) 근처, 오른쪽을 향해 그린다. 길이 약 100, 높이 약 30.
 * 루돌프는 날아가는 자세(앞다리는 앞으로, 뒷다리는 뒤로 쭉)로 살짝 출렁인다.
 */
function drawSleighShape(g, time) {
  // 썰매 날: 뒤에서 앞으로 길게 뻗어 앞에서 동그랗게 말린다
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(-22, 9);
  g.lineTo(6, 9);
  g.bezierCurveTo(13, 9, 15, 4, 12, 1.5);
  g.bezierCurveTo(10, 0, 8.5, 2.5, 10.5, 3.5);
  g.stroke();
  g.lineWidth = 1;
  for (const sx of [-15, -2]) { g.beginPath(); g.moveTo(sx, 4); g.lineTo(sx - 1, 9); g.stroke(); }
  // 썰매 몸통: 뒤가 높게 말려 올라간 곡선
  g.beginPath();
  g.moveTo(-20, 4.5);
  g.bezierCurveTo(-25, 2, -26, -7, -21, -9);
  g.bezierCurveTo(-19, -10, -18, -8, -19, -6);
  g.bezierCurveTo(-18, -2, -10, -1, 0, -1.5);
  g.bezierCurveTo(4, -1.5, 6, 0, 7, 3);
  g.bezierCurveTo(6, 5, 2, 5, -20, 4.5);
  g.fill();
  // 선물 자루
  g.beginPath();
  g.moveTo(-18, -1.5);
  g.bezierCurveTo(-20, -6, -17, -10, -14, -9.5);
  g.bezierCurveTo(-12.5, -11, -11, -10.5, -11.5, -9);
  g.bezierCurveTo(-9.5, -7, -10, -3.5, -11, -1.5);
  g.fill();
  // 산타: 몸, 머리, 끝이 늘어진 모자와 방울, 고삐 쥔 팔
  g.beginPath(); g.ellipse(-4, -5, 4.6, 4.4, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(-3.2, -11.5, 2.6, 0, Math.PI * 2); g.fill();
  g.beginPath();
  g.moveTo(-6, -12.5);
  g.bezierCurveTo(-5, -17, -1, -17, 0.5, -13);
  g.lineTo(-6, -12.5);
  g.fill();
  g.beginPath(); g.moveTo(-5.5, -15.5); g.quadraticCurveTo(-9, -16, -9.5, -13); g.lineWidth = 1.6; g.stroke();
  g.beginPath(); g.arc(-9.6, -12.4, 1.2, 0, Math.PI * 2); g.fill();
  g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(-2, -6); g.lineTo(3, -5); g.stroke();

  // 고삐: 산타 손에서 맨 앞 루돌프까지 살짝 늘어진다
  g.lineWidth = 0.6;
  g.beginPath();
  g.moveTo(3, -5);
  g.quadraticCurveTo(25, -1, 47, -7);
  g.quadraticCurveTo(62, -9, 76, -9);
  g.stroke();

  // 루돌프 두 쌍(뒤 쌍은 조금 작게), 앞쪽 루돌프는 빨간 코
  const deer = [[28, 0, 0.92], [52, 1.3, 0.96], [76, 2.6, 1]];
  for (const [rx, ph, k] of deer) {
    const bob = Math.sin(time * 5 + ph) * 1.2;
    const swing = Math.sin(time * 5 + ph) * 0.1; // 다리를 살짝 모았다 뻗는다
    g.save();
    g.translate(rx, -6 + bob);
    g.scale(k, k);
    // 몸통
    g.beginPath();
    g.moveTo(-8, 0);
    g.bezierCurveTo(-9, -3.5, -3, -4.2, 3, -3.6);
    g.bezierCurveTo(6, -3.4, 7.5, -2, 7, 0.5);
    g.bezierCurveTo(6, 2.6, -5, 3, -8, 0);
    g.fill();
    // 꼬리
    g.beginPath(); g.moveTo(-8, -1); g.lineTo(-10.5, -2.6); g.lineTo(-8.5, 0.5); g.fill();
    // 목과 머리
    g.beginPath();
    g.moveTo(4, -2.5);
    g.bezierCurveTo(5.5, -5, 7, -7.5, 8, -9);
    g.lineTo(10.5, -8.5);
    g.bezierCurveTo(9, -6, 8, -3, 7, -0.5);
    g.fill();
    g.beginPath(); g.ellipse(10.2, -9.4, 2.6, 1.5, 0.35, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(8.3, -10.2); g.lineTo(7, -11.6); g.lineTo(8.9, -10.8); g.fill(); // 귀
    // 뿔: 뒤로 휘며 갈라진다
    g.lineWidth = 0.75;
    g.beginPath();
    g.moveTo(9.2, -10.6); g.quadraticCurveTo(8.5, -14, 5.8, -15.5);
    g.moveTo(8.7, -12.8); g.lineTo(10.6, -14.6);
    g.moveTo(7.4, -14.6); g.lineTo(8, -16.6);
    g.stroke();
    // 다리: 앞다리는 앞으로, 뒷다리는 뒤로 뻗은 비행 자세
    g.lineWidth = 1.1;
    const leg = (pts) => {
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      g.lineTo(pts[2], pts[3]);
      g.lineTo(pts[4], pts[5]);
      g.stroke();
    };
    const w = swing * 10;
    leg([5, 1, 9 + w, 3, 13 + w, 3.5]); // 앞으로 쭉 뻗은 앞다리
    leg([4, 1.5, 7.5 + w, 4.5, 6 + w, 7]); // 접은 앞다리
    leg([-6, 1, -10 - w, 3.5, -14 - w, 4]); // 뒤로 쭉 뻗은 뒷다리
    leg([-5, 1.5, -8 - w, 5, -10.5 - w, 6.5]); // 접은 뒷다리
    g.restore();
    if (k === 1) {
      // 맨 앞 루돌프의 빨간 코
      g.save();
      g.globalCompositeOperation = "lighter";
      g.drawImage(glowSprite("#ff5a6e", 32), rx + 10.4, -6 + bob - 11.6, 6, 6);
      g.restore();
    }
  }
}

export { drawSleighShape };

export class LedTree3D {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{palette?: string, ornaments?: Array, autoRotate?: boolean, background?: string,
   *          onOrnamentClick?: Function, pickMode?: boolean, onPick?: Function}} opts
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.opts = { palette: "warm", autoRotate: true, background: "#0a0f1f", ...opts };
    this.ornaments = opts.ornaments || [];
    this.yaw = 0.35;
    this.pitch = -0.18;
    this.vel = 0;
    this.pick = null; // 선택한 위치 {height, angle}
    this.highlight = null; // 말풍선을 띄울 오너먼트 id
    // 크리스마스 꾸밈을 보일지. 25일 0시 이후(또는 관리자 미리보기)에만 켠다.
    this.festive = !!opts.festive;
    // 트리 정보를 불러오는 동안에는 전구 없는 어두운 트리만 돌린다(로딩 화면). ready()로 불을 켠다.
    this.loading = !!opts.loading;
    this.readyAt = null;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.buildLights();
    this.bindInput();
    this.resize();
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas);
    this._raf = requestAnimationFrame((t) => this.frame(t));
  }

  destroy() {
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
  }

  /**
   * 크리스마스 공개 연출 (약 7초).
   * 전구도 불빛도 없는 빈 트리가 돌다가, 전구와 친구들의 불빛이 아래에서부터 하나씩 차례로 켜진다 →
   * 꼭대기 별 점화와 빛 폭발, 금빛 불꽃이 쏟아진다 → 회전이 서서히 멈춘다.
   * @returns {Promise<void>} 연출이 끝나면 풀린다
   */
  reveal() {
    if (this.reduced) return Promise.resolve();
    const now = performance.now();
    this._reveal = { start: now };
    // 트리가 도는 동안 전구가 아래에서 위로 켜지고, 친구들의 불빛도 그 높이에 물결이 닿을 때 함께 켜진다.
    // 친구들 불빛도 전구와 같은 차례로, 자기 높이에 닿을 때 켜진다
    for (const o of this.ornaments) {
      o._popAt = now + onTime(o.height) * 1000;
      o._born = null;
      o._landed = false;
    }
    this._particles = [];
    const total = (SPIN_END + this.gifts.length * GIFT_GAP) * 1000 + GIFT_MS;
    this._reveal.spun = 0; // 지금까지 돈 비율(0~1)
    this.revealMs = total;
    return new Promise((r) => setTimeout(() => { this._reveal = null; r(); }, total + 2000));
  }

  /** 공개 연출 경과 시간(초). 연출 중이 아니면 null */
  _rt() { return this._reveal ? (performance.now() - this._reveal.start) / 1000 : null; }

  _burst(x, y, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random());
      this._particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.4, life: 1,
        decay: 0.006 + Math.random() * 0.01, color: ["#ffd98a", "#fff3cf", "#ff9aa8", "#9ad7ff"][i % 4], size: 1 + Math.random() * 2 });
    }
  }

  /** 불러오기가 끝나면 호출: 팔레트를 정하고, reveal을 하지 않을 때는 전구를 0.5초 동안 켠다 */
  ready({ palette, festive } = {}) {
    if (palette && palette !== this.opts.palette) {
      this.opts.palette = palette;
      this.buildLights();
    }
    if (festive !== undefined) this.festive = festive;
    this.loading = false;
    this.readyAt = performance.now();
  }

  setOrnaments(list) { this.ornaments = list; }
  addOrnament(o) { this.ornaments = [...this.ornaments.filter((x) => x.id !== o.id), o]; o._born = performance.now(); }
  removeOrnament(id) { this.ornaments = this.ornaments.filter((o) => o.id !== id); }
  setPickMode(on) { this.opts.pickMode = on; if (!on) this.pick = null; }

  /** 지금 화면 정면에 보이는 자리를 고른다(키보드 사용자도 바로 달 수 있게). */
  pickFront(height = 0.45) {
    let best = null;
    for (let a = 0; a < 360; a += 3) {
      const p = this.project(surfacePoint(height, a));
      if (!best || p.z > best.z) best = { z: p.z, angle: a };
    }
    this.pick = { height, angle: best.angle };
    this.opts.onPick?.(this.pick);
    return this.pick;
  }

  buildLights() {
    const rnd = mulberry32(2026);
    const cols = PALETTES[this.opts.palette] || PALETTES.warm;
    const lights = [];
    // 나선형 전구 줄 3가닥
    for (let s = 0; s < 3; s++) {
      const n = 96;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const h = 0.04 + t * 0.86;
        const ang = (t * 5.5 + s / 3) * 360;
        // chase: 전구 줄을 따라 위로 흐르는 밝은 물결의 위치(0~1)
        lights.push({ ...surfacePoint(h, ang), r: 1.03, color: cols[(i + s) % cols.length], phase: rnd() * 6.28, speed: 1.5 + rnd() * 2, chase: t });
      }
    }
    // 금빛 가랜드: 전구 줄과 반대로 감기는 반짝이 줄 2가닥
    const tinsel = [];
    for (let s = 0; s < 2; s++) {
      for (let i = 0; i <= 260; i++) {
        const t = i / 260;
        const h = 0.06 + t * 0.8;
        const ang = -(t * 3.2 + s / 2) * 360;
        const p = surfacePoint(h, ang);
        tinsel.push({ x: p.x * 1.02, y: p.y - Math.sin(t * 60) * 0.006, z: p.z * 1.02, glint: rnd() });
      }
    }
    this.tinsel = tinsel;
    // 장식 볼: 친구들이 다는 불빛보다 작고, 금속처럼 반짝인다
    const baubleCols = [["#d8283c", "#ff8a96"], ["#d9a032", "#fff0b0"], ["#b8c2d0", "#ffffff"], ["#2f62c8", "#a8c6ff"]];
    this.baubles = Array.from({ length: 26 }, (_, i) => {
      const h = 0.1 + Math.pow(rnd(), 0.9) * 0.72;
      const p = surfacePoint(h, rnd() * 360);
      const [c1, c2] = baubleCols[i % baubleCols.length];
      return { x: p.x * 0.98, y: p.y, z: p.z * 0.98, c1, c2, phase: rnd() * 6.28 };
    });
    // 트리 아래 선물 상자 [각도(정면 0), 거리, 크기, 상자색, 리본색]
    this.gifts = [
      [-72, 0.36, 0.08, "#f0f0f4", "#d63a54"],
      [-40, 0.33, 0.095, "#c8323f", "#ffd98a"],
      [-112, 0.34, 0.065, "#e8b84a", "#c8323f"],
      [34, 0.32, 0.09, "#2e9e6a", "#ffe9b0"],
      [66, 0.37, 0.07, "#2f6fd0", "#ffffff"],
    ].map(([ang, r, size, box, ribbon]) => {
      const a = (ang * Math.PI) / 180;
      return { x: Math.sin(a) * r, y: -0.07, z: Math.cos(a) * r, size, box, ribbon };
    });
    // 배경에 내리는 눈
    this.snow = Array.from({ length: 70 }, () => ({ x: rnd(), y: rnd(), r: 0.6 + rnd() * 1.8, v: 0.02 + rnd() * 0.05, drift: rnd() * 6.28 }));
    // 가지 사이사이 흩뿌린 전구
    for (let i = 0; i < 150; i++) {
      const h = Math.sqrt(rnd()) * 0.88;
      const ang = rnd() * 360;
      const p = surfacePoint(h, ang);
      const inset = 0.75 + rnd() * 0.25;
      lights.push({ x: p.x * inset, y: p.y, z: p.z * inset, r: 1, color: cols[i % cols.length], phase: rnd() * 6.28, speed: 1 + rnd() * 3 });
    }
    // 잎(어두운 초록 점): 원뿔의 부피감을 만든다
    const needles = [];
    for (let i = 0; i < 1400; i++) {
      const h = Math.pow(rnd(), 0.8) * 0.92;
      const ang = rnd() * 360;
      const p = surfacePoint(h, ang);
      const inset = 0.55 + rnd() * 0.5;
      needles.push({ x: p.x * inset, y: p.y - rnd() * 0.03, z: p.z * inset, shade: rnd() });
    }
    this.lights = lights;
    this.needles = needles;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, width);
    this.h = Math.max(1, height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.scale = Math.min(this.w * 0.92, this.h * 0.76);
  }

  project(p) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    let x = p.x * cy + p.z * sy;
    let z = -p.x * sy + p.z * cy;
    let y = p.y - 0.44;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const y2 = y * cp - z * sp;
    const z2 = y * sp + z * cp;
    const cam = 2.6;
    const f = cam / (cam - z2);
    return { sx: this.w / 2 + x * f * this.scale, sy: this.h * 0.55 - y2 * f * this.scale, z: z2, f };
  }

  bindInput() {
    const c = this.canvas;
    let dragging = false, lastX = 0, moved = 0;
    c.style.touchAction = "pan-y";
    c.addEventListener("pointerdown", (e) => {
      dragging = true; lastX = e.clientX; moved = 0; this.vel = 0;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX; moved += Math.abs(dx);
      this.yaw += dx * 0.01;
      this.vel = dx * 0.01;
      this.lastInteract = performance.now();
    });
    c.addEventListener("pointerup", (e) => {
      dragging = false;
      if (moved < 6) this.handleTap(e);
    });
    c.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") this.yaw -= 0.2;
      if (e.key === "ArrowRight") this.yaw += 0.2;
      this.lastInteract = performance.now();
    });
  }

  handleTap(e) {
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    if (this.opts.pickMode) {
      // 원뿔 앞면을 촘촘히 훑어 화면 좌표가 가장 가까운 (높이, 각도)를 찾는다
      let best = null;
      for (let h = CONE.minHeight; h <= CONE.maxHeight; h += 0.01) {
        for (let a = 0; a < 360; a += 3) {
          const p = this.project(surfacePoint(h, a));
          if (p.z < 0) continue;
          const d = (p.sx - mx) ** 2 + (p.sy - my) ** 2;
          if (!best || d < best.d) best = { d, height: +h.toFixed(3), angle: a };
        }
      }
      if (best && best.d < 30 ** 2) {
        this.pick = { height: best.height, angle: best.angle };
        this.opts.onPick?.(this.pick);
      } else {
        this.opts.onPickMiss?.();
      }
      return;
    }
    let hit = null;
    for (const o of this.ornaments) {
      const p = this.project(surfacePoint(o.height, o.angle));
      const rad = 10 * p.f + 6;
      const d = (p.sx - mx) ** 2 + (p.sy - my) ** 2;
      if (d < rad * rad && (!hit || p.z > hit.z)) hit = { o, z: p.z };
    }
    if (hit) {
      this.highlight = { id: hit.o.id, until: performance.now() + 2500 };
      this.opts.onOrnamentClick?.(hit.o);
    }
  }

  frame(t) {
    this._raf = requestAnimationFrame((tt) => this.frame(tt));
    const lastT = this._lastT;
    const idle = !this.lastInteract || t - this.lastInteract > 2500;
    if (!this.reduced) {
      this.yaw += this.vel;
      // 공개 연출 동안 트리는 천천히 출발해 딱 한 바퀴 돌고 부드럽게 멈춘다 (끌어서 돌린 만큼은 그대로 더해진다)
      const rt = this._rt();
      if (rt !== null) {
        const x = Math.min(1, rt / SPIN_END);
        const spun = x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
        this.yaw += (spun - this._reveal.spun) * Math.PI * 2;
        this._reveal.spun = spun;
      }
      // 화면 주사율(60/120Hz)과 상관없이 같은 속도가 되도록 지난 프레임과의 시간 차로 계산한다
      const dt = Math.min(0.05, lastT ? (t - lastT) / 1000 : 1 / 60);
      this.vel *= 0.92 ** (dt * 60);
      if (this.opts.autoRotate && idle && rt === null && Math.abs(this.vel) < 0.001) this.yaw += 0.24 * dt;
    }
    this._lastT = t;
    this.draw(this.reduced ? 0 : t / 1000);
  }

  draw(time) {
    const g = this.ctx;
    g.globalCompositeOperation = "source-over";
    g.fillStyle = this.opts.background;
    g.fillRect(0, 0, this.w, this.h);

    // 트리 뒤로 은은하게 번지는 빛무리 (숨 쉬듯 밝아졌다 어두워진다)
    const mid = this.project({ x: 0, y: 0.42, z: 0 });
    const haloR = this.scale * (0.62 + 0.03 * Math.sin(time * 0.8));
    const halo = g.createRadialGradient(mid.sx, mid.sy, 0, mid.sx, mid.sy, haloR);
    halo.addColorStop(0, "rgba(255,200,120,.16)");
    halo.addColorStop(0.5, "rgba(255,170,90,.06)");
    halo.addColorStop(1, "rgba(255,170,90,0)");
    g.fillStyle = halo;
    g.fillRect(0, 0, this.w, this.h);

    // 내리는 눈
    g.fillStyle = "#ffffff";
    for (const f of this.snow) {
      const y = ((f.y + time * f.v) % 1) * this.h;
      const x = (f.x * this.w + Math.sin(time * 0.6 + f.drift) * 12 + this.w) % this.w;
      g.globalAlpha = 0.25 + 0.35 * (f.r / 2.4);
      g.beginPath();
      g.arc(x, y, f.r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;

    // 크리스마스 꾸밈(달과 썰매, 선물 상자, 장식 볼, 가랜드)은 25일부터만 보인다
    if (this.festive) {
    // 보름달 (썰매가 이 앞을 지나간다)
    const mr = Math.min(this.w, this.h) * 0.05;
    const mx = this.w * 0.8, my = this.h * 0.09;
    const moonGlow = g.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 3.5);
    moonGlow.addColorStop(0, "rgba(230,236,255,.18)");
    moonGlow.addColorStop(1, "rgba(230,236,255,0)");
    g.fillStyle = moonGlow;
    g.fillRect(mx - mr * 4, my - mr * 4, mr * 8, mr * 8);
    const moon = g.createRadialGradient(mx - mr * 0.3, my - mr * 0.3, mr * 0.1, mx, my, mr);
    moon.addColorStop(0, "#fffbea");
    moon.addColorStop(1, "#d9dcc8");
    g.fillStyle = moon;
    g.beginPath();
    g.arc(mx, my, mr, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(150,150,130,.18)";
    for (const [dx, dy, rr] of [[-0.3, 0.2, 0.22], [0.25, -0.2, 0.15], [0.3, 0.35, 0.12]]) {
      g.beginPath(); g.arc(mx + dx * mr, my + dy * mr, rr * mr, 0, Math.PI * 2); g.fill();
    }

    this.drawSleigh(time);
    }

    // 바닥 그림자
    const ground = this.project({ x: 0, y: -0.07, z: 0 });
    const sh = g.createRadialGradient(ground.sx, ground.sy, 0, ground.sx, ground.sy, this.scale * 0.48);
    sh.addColorStop(0, "rgba(0,0,0,.45)");
    sh.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = sh;
    g.save();
    g.translate(ground.sx, ground.sy);
    g.scale(1, 0.16);
    g.beginPath();
    g.arc(0, 0, this.scale * 0.48, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // 줄기: 가지 속 그늘에서 시작해 아래로 굵어지고, 땅에 닿는 곳은 뿌리처럼 살짝 퍼진다
    const tTop = this.project({ x: 0, y: 0.14, z: 0 });
    const tw0 = this.scale * 0.026, tw1 = this.scale * 0.034, flare = this.scale * 0.052;
    const tH = ground.sy - tTop.sy;
    g.save();
    g.beginPath();
    g.moveTo(tTop.sx - tw0, tTop.sy);
    g.lineTo(tTop.sx + tw0, tTop.sy);
    g.bezierCurveTo(ground.sx + tw1, ground.sy - tH * 0.4, ground.sx + tw1, ground.sy - tH * 0.12, ground.sx + flare, ground.sy);
    g.quadraticCurveTo(ground.sx, ground.sy + tw1 * 0.3, ground.sx - flare, ground.sy);
    g.bezierCurveTo(ground.sx - tw1, ground.sy - tH * 0.12, ground.sx - tw1, ground.sy - tH * 0.4, tTop.sx - tw0, tTop.sy);
    g.closePath();
    const bark = g.createLinearGradient(ground.sx - flare, 0, ground.sx + flare, 0);
    bark.addColorStop(0, "#140a05");
    bark.addColorStop(0.38, "#4a2f1c");
    bark.addColorStop(0.5, "#6b4528");
    bark.addColorStop(0.68, "#3a2414");
    bark.addColorStop(1, "#0f0804");
    g.fillStyle = bark;
    g.fill();
    g.clip();
    // 세로 나무결
    g.strokeStyle = "rgba(20,10,4,.55)";
    g.lineWidth = Math.max(0.8, this.scale * 0.003);
    for (const dx of [-0.5, -0.15, 0.25, 0.55]) {
      g.beginPath();
      g.moveTo(tTop.sx + dx * tw0, tTop.sy);
      g.quadraticCurveTo(ground.sx + dx * tw1 * 1.1, ground.sy - tH * 0.5, ground.sx + dx * flare, ground.sy);
      g.stroke();
    }
    // 위쪽은 가지 그늘에 잠기고, 아래쪽은 트리 불빛을 받아 살짝 따뜻해진다
    const shadeV = g.createLinearGradient(0, tTop.sy, 0, ground.sy);
    shadeV.addColorStop(0, "rgba(10,15,31,1)");
    shadeV.addColorStop(0.2, "rgba(10,15,31,.8)");
    shadeV.addColorStop(0.55, "rgba(5,8,16,.25)");
    shadeV.addColorStop(1, "rgba(255,190,110,.12)");
    g.fillStyle = shadeV;
    g.fillRect(ground.sx - flare, tTop.sy, flare * 2, tH + tw1);
    g.restore();

    // 선물 상자: 트리 뒤쪽은 잎보다 먼저, 앞쪽은 잎 다음에 그린다
    // 선물 상자는 바닥에 놓인 채로 두고, 트리가 돌아도 따라 돌지 않는다
    const yaw = this.yaw;
    this.yaw = 0;
    // 공개 연출 중에는 트리가 다 돈 뒤 선물 상자가 하나씩 위에서 톡 내려앉는다
    const grt = this._rt();
    const gifts = (this.festive ? this.gifts : []).map((b, i) => {
      const k = grt === null ? 1 : Math.max(0, Math.min(1, ((grt - SPIN_END - i * GIFT_GAP) * 1000) / GIFT_MS));
      return { b, p: this.project(b), k };
    }).filter((it) => it.k > 0).sort((a, b) => a.p.z - b.p.z);
    this.yaw = yaw;
    for (const it of gifts) if (it.p.z < 0) this.drawGift(it.b, it.p, it.k);

    // 잎: 뒤에서 앞으로
    const pts = this.needles.map((n) => ({ n, p: this.project(n) })).sort((a, b) => a.p.z - b.p.z);
    for (const { n, p } of pts) {
      const light = 0.35 + 0.65 * ((p.z + 0.45) / 0.9);
      const gch = Math.round((55 + n.shade * 60) * light);
      g.fillStyle = `rgb(${Math.round(gch * 0.35)},${gch},${Math.round(gch * 0.6)})`;
      const s = (2 + n.shade * 2.2) * p.f * (this.scale / 360);
      g.beginPath();
      g.arc(p.sx, p.sy, s, 0, Math.PI * 2);
      g.fill();
    }

    for (const it of gifts) if (it.p.z >= 0) this.drawGift(it.b, it.p, it.k);

    // 전구와 오너먼트를 깊이순으로 함께 그린다
    const items = [];
    if (this.festive) for (const b of this.baubles) items.push({ kind: "bauble", b, p: this.project(b) });
    for (const l of this.lights) items.push({ kind: "light", l, p: this.project(l) });
    if (this.festive) for (const t of this.tinsel) items.push({ kind: "tinsel", t, p: this.project(t) });
    const nowMs = performance.now();
    for (const o of this.ornaments) {
      if (o._popAt && !o._landed && nowMs < o._popAt) continue; // 아직 전구 물결이 닿지 않았다
      items.push({ kind: "orn", o, p: this.project(surfacePoint(o.height, o.angle)) });
    }
    items.sort((a, b) => a.p.z - b.p.z);

    const rt = this._rt();
    // 공개 연출: 전구, 가랜드, 장식 볼이 아래에서부터 하나씩 차례로 켜진다
    // 로딩 중엔 모두 꺼 두고, 불러온 직후엔 0.5초 동안 한꺼번에 켠다
    const fadeIn = this.loading ? 0 : this.readyAt ? Math.min(1, (performance.now() - this.readyAt) / 500) : 1;
    const lightOn = (y) => (rt === null ? fadeIn : Math.max(0, Math.min(1, (rt - onTime(y)) * 5)));
    for (const it of items) {
      const depth = (it.p.z + 0.45) / 0.9; // 0 뒤 ~ 1 앞
      if (it.kind === "bauble") {
        if (lightOn(it.b.y) <= 0) continue;
        this.drawBauble(it.b, it.p, depth, time);
        continue;
      }
      if (it.kind === "tinsel") {
        // 반짝이 가랜드: 앞쪽일수록 밝고, 가끔 하얗게 번쩍인다
        if (lightOn(it.t.y) <= 0) continue;
        const k = it.p.f * (this.scale / 360);
        const sparkle = Math.max(0, Math.sin(time * 3 + it.t.glint * 40)) ** 12;
        g.globalAlpha = (0.25 + 0.6 * depth) * (0.7 + 0.3 * sparkle);
        g.fillStyle = sparkle > 0.5 ? "#fff8e0" : "#e8b84a";
        g.beginPath();
        g.arc(it.p.sx, it.p.sy, (0.7 + 0.6 * depth + sparkle) * k, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
        continue;
      }
      if (it.kind === "light") {
        const on = lightOn(it.l.y);
        if (on <= 0) continue;
        // 막 켜진 전구는 잠깐 더 밝게 번쩍인다
        const flash = on < 1 ? 1.8 : 1;
        const tw = 0.55 + 0.45 * Math.sin(time * it.l.speed + it.l.phase);
        // 전구 줄을 따라 아래에서 위로 흐르는 밝은 물결 (3.5초마다)
        const wave = it.l.chase === undefined ? 0
          : Math.max(0, 1 - Math.abs(((time / 3.5 - it.l.chase) % 1 + 1) % 1 - 0.5) * 12);
        const a = Math.min(1, (0.15 + 0.85 * depth) * (0.35 + 0.65 * tw + wave) * on * flash);
        const k = it.p.f * (this.scale / 360);
        const size = (5 + 4 * depth) * k * (1 + 0.6 * wave);
        g.globalCompositeOperation = "lighter";
        g.globalAlpha = a * 0.7;
        g.drawImage(glowSprite(it.l.color), it.p.sx - size, it.p.sy - size, size * 2, size * 2);
        g.globalAlpha = a;
        g.fillStyle = it.l.color;
        g.beginPath();
        g.arc(it.p.sx, it.p.sy, (0.9 + 0.9 * depth) * k, 0, Math.PI * 2);
        g.fill();
        // 앞쪽 전구 몇 개가 번갈아 십자 모양으로 반짝인다
        const glint = depth > 0.6 ? Math.max(0, Math.sin(time * 0.9 + it.l.phase * 7)) ** 40 : 0;
        if (glint > 0.05) {
          const L = 14 * k * glint;
          g.globalAlpha = glint * a;
          g.strokeStyle = "#ffffff";
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(it.p.sx - L, it.p.sy); g.lineTo(it.p.sx + L, it.p.sy);
          g.moveTo(it.p.sx, it.p.sy - L); g.lineTo(it.p.sx, it.p.sy + L);
          g.stroke();
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = "source-over";
      } else {
        if (it.o._popAt && !it.o._landed) {
          // 물결이 닿는 순간 톡 튀어나오며 불꽃이 터진다
          it.o._landed = true;
          it.o._born = performance.now();
          this._burst(it.p.sx, it.p.sy, 18, 2.4);
        }
        this.drawOrnament(it.o, it.p, depth, time);
      }
    }

    // 꼭대기 별 (공개 연출에서는 STAR_AT초에 점화)
    const top = this.project({ x: 0, y: 0.98, z: 0 });
    // 공개 때 별은 불꽃 없이 1초 동안 서서히 밝아지며 켜진다
    const sk = rt === null ? fadeIn : Math.max(0, Math.min(1, (rt - STAR_AT) / 1));
    const starOn = 1 - (1 - sk) ** 3;
    if (starOn > 0) {
      // 별은 트리를 가리지 않도록 작고 은은하게: 작은 빛망울만 천천히 숨 쉰다
      g.globalCompositeOperation = "lighter";
      const pulse = 1 + 0.06 * Math.sin(time * 2);
      const ss = this.scale * 0.06 * pulse;
      g.globalAlpha = starOn * 0.7;
      g.drawImage(glowSprite("#ffd98a", 96), top.sx - ss, top.sy - ss, ss * 2, ss * 2);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = starOn;
      this.drawStar(top.sx, top.sy, this.scale * 0.034 * (0.85 + 0.15 * starOn), "#ffe9b0");
      g.globalAlpha = 1;
    }

    // 금빛 불꽃 입자 (중력으로 떨어지며 사라진다)
    if (this._particles?.length) {
      g.globalCompositeOperation = "lighter";
      for (const q of this._particles) {
        q.x += q.vx; q.y += q.vy; q.vy += 0.06; q.vx *= 0.99; q.life -= q.decay;
        g.globalAlpha = Math.max(0, q.life);
        g.fillStyle = q.color;
        g.beginPath();
        g.arc(q.x, q.y, q.size * (this.scale / 360), 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
      this._particles = this._particles.filter((q) => q.life > 0);
    }

    // 고른 위치 표시
    if (this.opts.pickMode && this.pick) {
      const p = this.project(surfacePoint(this.pick.height, this.pick.angle));
      g.strokeStyle = "#ffd98a";
      g.setLineDash([4, 4]);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(p.sx, p.sy, 14 * p.f, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }

    // 말풍선
    if (this.highlight && performance.now() < this.highlight.until) {
      const o = this.ornaments.find((x) => x.id === this.highlight.id);
      if (o) this.drawBubble(this.project(surfacePoint(o.height, o.angle)), `${o.author_name}님이 달았어요`);
    }
  }

  /**
   * 산타와 루돌프 썰매 실루엣. 18초마다 한 번, 7초 동안 하늘 위쪽을 왼쪽에서 오른쪽으로 날아간다.
   * 달빛을 받은 것처럼 옅은 푸른빛으로 칠하고, 뒤에 금빛 반짝이 꼬리를 남긴다.
   */
  drawSleigh(time) {
    const period = 18, dur = 7;
    const t = ((time - 3) % period + period) % period / dur;
    if (t > 1 || time < 3) return;
    const g = this.ctx;
    const u = Math.min(this.w, 520) / 390; // 화면 크기에 맞춘 단위
    const x = -120 * u + t * (this.w + 240 * u);
    const y = this.h * (0.13 - 0.04 * Math.sin(t * Math.PI)) + Math.sin(time * 3) * 2;
    const fade = Math.min(1, t * 6, (1 - t) * 6);
    const tilt = -0.12 * Math.cos(t * Math.PI);

    // 반짝이 꼬리
    g.globalCompositeOperation = "lighter";
    for (let i = 1; i <= 14; i++) {
      const tt = t - i * 0.012;
      if (tt < 0) break;
      const px = -120 * u + tt * (this.w + 240 * u) - 4 * u;
      const py = this.h * (0.13 - 0.04 * Math.sin(tt * Math.PI)) + 6 * u + Math.sin(i * 1.7 + time * 6) * 2;
      g.globalAlpha = fade * (1 - i / 15) * 0.8;
      g.fillStyle = i % 3 ? "#ffd98a" : "#ffffff";
      g.beginPath();
      g.arc(px, py, (1.6 - i * 0.08) * u, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = "source-over";

    g.save();
    g.translate(x, y);
    g.rotate(tilt);
    g.scale(u * 0.9, u * 0.9);
    // 밤하늘보다 한 톤 밝은 남색 실루엣. 달 앞을 지날 때는 검은 그림자처럼 또렷해진다.
    g.globalAlpha = fade;
    g.fillStyle = g.strokeStyle = "#1c2648";
    g.lineCap = g.lineJoin = "round";
    drawSleighShape(g, time);
    g.restore();
    g.globalAlpha = 1;
  }

  /** 작은 금속 장식 볼. 하이라이트가 반짝이고 가끔 십자 빛이 번진다. */
  drawBauble(b, p, depth, time) {
    const g = this.ctx;
    const k = p.f * (this.scale / 360);
    const r = (3.2 + 1.8 * depth) * k;
    g.globalAlpha = 0.45 + 0.55 * depth;
    const grd = g.createRadialGradient(p.sx - r * 0.4, p.sy - r * 0.4, r * 0.05, p.sx, p.sy, r);
    grd.addColorStop(0, "#ffffff");
    grd.addColorStop(0.25, b.c2);
    grd.addColorStop(0.7, b.c1);
    grd.addColorStop(1, "#00000099");
    g.fillStyle = grd;
    g.beginPath();
    g.arc(p.sx, p.sy, r, 0, Math.PI * 2);
    g.fill();
    // 고리
    g.fillStyle = "#d9b45a";
    g.fillRect(p.sx - r * 0.25, p.sy - r * 1.15, r * 0.5, r * 0.3);
    // 반짝임: 트리가 돌며 빛을 받는 순간처럼 하이라이트가 번쩍인다
    const sparkle = Math.max(0, Math.sin(time * 1.7 + b.phase * 5)) ** 16 * depth;
    if (sparkle > 0.03) {
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = sparkle;
      const s = r * 3.2;
      g.drawImage(glowSprite("#ffffff", 32), p.sx - r * 0.4 - s / 2, p.sy - r * 0.4 - s / 2, s, s);
      g.strokeStyle = "#ffffff";
      g.lineWidth = 1;
      const L = r * 3 * sparkle;
      g.beginPath();
      g.moveTo(p.sx - r * 0.4 - L, p.sy - r * 0.4); g.lineTo(p.sx - r * 0.4 + L, p.sy - r * 0.4);
      g.moveTo(p.sx - r * 0.4, p.sy - r * 0.4 - L); g.lineTo(p.sx - r * 0.4, p.sy - r * 0.4 + L);
      g.stroke();
      g.globalCompositeOperation = "source-over";
    }
    g.globalAlpha = 1;
  }

  /** 리본 묶은 선물 상자. 바닥 한가운데 점 p에 놓인다. */
  drawGift(b, p, k = 1) {
    const g = this.ctx;
    if (k < 1) {
      // 위에서 떨어져 살짝 튀며 놓인다
      const drop = (1 - k) ** 2 * b.size * p.f * this.scale * 2.5;
      const bounce = Math.sin(k * Math.PI) * 0.12;
      p = { ...p, sy: p.sy - drop - bounce * b.size * p.f * this.scale };
    }
    const s = b.size * p.f * this.scale;
    const x = p.sx - s / 2, y = p.sy - s * 0.8;
    const lid = s * 0.22;
    const shade = 0.6 + 0.4 * ((p.z + 0.45) / 0.9);
    g.save();
    g.globalAlpha = Math.min(1, k * 2);
    // 바닥 그림자
    g.fillStyle = "rgba(0,0,0,.45)";
    g.beginPath();
    g.ellipse(p.sx + s * 0.1, p.sy, s * 0.75, s * 0.12, 0, 0, Math.PI * 2);
    g.fill();
    // 앞면
    g.fillStyle = b.box;
    g.fillRect(x, y, s, s * 0.8);
    g.fillStyle = `rgba(0,0,0,${(1 - shade) * 0.8 + 0.08})`;
    g.fillRect(x, y, s, s * 0.8);
    // 윗면
    g.fillStyle = b.box;
    g.beginPath();
    g.moveTo(x, y); g.lineTo(x + s * 0.18, y - lid); g.lineTo(x + s * 1.18, y - lid); g.lineTo(x + s, y);
    g.closePath();
    g.fill();
    g.fillStyle = "rgba(255,255,255,.18)";
    g.fill();
    // 옆면
    g.fillStyle = "rgba(0,0,0,.35)";
    g.beginPath();
    g.moveTo(x + s, y); g.lineTo(x + s * 1.18, y - lid); g.lineTo(x + s * 1.18, y + s * 0.8 - lid); g.lineTo(x + s, y + s * 0.8);
    g.closePath();
    g.fillStyle = b.box;
    g.fill();
    g.fillStyle = "rgba(0,0,0,.4)";
    g.fill();
    // 리본
    g.fillStyle = b.ribbon;
    const rw = Math.max(1.5, s * 0.12);
    g.fillRect(x + s / 2 - rw / 2, y, rw, s * 0.8);
    g.beginPath();
    g.moveTo(x + s * 0.59 - rw / 2, y - lid); g.lineTo(x + s * 0.59 + rw / 2, y - lid);
    g.lineTo(x + s / 2 + rw / 2, y); g.lineTo(x + s / 2 - rw / 2, y);
    g.closePath();
    g.fill();
    // 나비 리본
    const bx = x + s * 0.55, by = y - lid / 2;
    g.beginPath();
    g.ellipse(bx - s * 0.11, by - s * 0.05, s * 0.12, s * 0.07, -0.5, 0, Math.PI * 2);
    g.ellipse(bx + s * 0.11, by - s * 0.05, s * 0.12, s * 0.07, 0.5, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  drawOrnament(o, p, depth, time) {
    const g = this.ctx;
    const [c1, c2] = KIND_COLORS[o.kind] || KIND_COLORS.ball;
    let r = (7 + 3 * depth) * p.f * (this.scale / 360);
    if (o._born) {
      const k = Math.min(1, (performance.now() - o._born) / 500);
      r *= k < 1 ? 1.4 * Math.sin(k * Math.PI * 0.75) + k * 0.3 : 1;
    }
    const dim = 0.45 + 0.55 * depth;
    g.globalAlpha = dim;
    g.globalCompositeOperation = "lighter";
    g.drawImage(glowSprite(c1), p.sx - r * 3, p.sy - r * 3, r * 6, r * 6);
    g.globalCompositeOperation = "source-over";
    if (o.kind === "star") {
      this.drawStar(p.sx, p.sy, r * 1.3, c2);
    } else {
      const grd = g.createRadialGradient(p.sx - r * 0.35, p.sy - r * 0.35, r * 0.1, p.sx, p.sy, r);
      grd.addColorStop(0, c2);
      grd.addColorStop(0.5, c1);
      grd.addColorStop(1, "#000000aa");
      g.fillStyle = grd;
      g.beginPath();
      g.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  drawStar(x, y, r, color) {
    const g = this.ctx;
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.45 : r;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  }

  drawBubble(p, text) {
    const g = this.ctx;
    g.font = "500 13px 'Noto Sans KR', sans-serif";
    const w = g.measureText(text).width + 24;
    const x = Math.min(Math.max(p.sx - w / 2, 8), this.w - w - 8);
    const y = p.sy - 46;
    g.fillStyle = "rgba(10,15,31,.85)";
    g.strokeStyle = "#ffd98a88";
    g.beginPath();
    g.roundRect(x, y, w, 30, 15);
    g.fill();
    g.stroke();
    g.fillStyle = "#fff1c9";
    g.fillText(text, x + 12, y + 20);
  }
}
