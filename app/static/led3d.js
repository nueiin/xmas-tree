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

const FLY_MS = 700; // 공개 연출에서 불빛 하나가 날아와 자리 잡는 시간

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
   * 크리스마스 공개 연출 (약 6초).
   * 꺼진 트리 → 아래에서 위로 전구가 차례로 켜짐 → 꼭대기 별 점화와 빛 폭발 →
   * 불빛(오너먼트)이 하나씩 톡톡 튀어나옴 → 금빛 불꽃이 쏟아짐. 트리는 그동안 한 바퀴 돈다.
   * @returns {Promise<void>} 연출이 끝나면 풀린다
   */
  reveal() {
    if (this.reduced) return Promise.resolve();
    const now = performance.now();
    this._reveal = { start: now };
    // 별이 켜진 뒤, 트리가 도는 동안 친구들의 불빛이 하나씩 날아와 달린다.
    // 간격은 0.45초, 불빛이 많으면 전체가 8초 안에 끝나도록 줄인다.
    const order = [...this.ornaments].sort((a, b) => a.height - b.height);
    const gap = Math.min(450, 8000 / Math.max(1, order.length));
    order.forEach((o, i) => { o._popAt = now + 3200 + i * gap; o._born = null; o._landed = false; });
    this._particles = [];
    const total = 3200 + order.length * gap + FLY_MS;
    this._reveal.spinUntil = total / 1000; // 이때까지 돌다가 서서히 멈춘다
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
    const idle = !this.lastInteract || t - this.lastInteract > 2500;
    if (!this.reduced) {
      this.yaw += this.vel;
      // 공개 연출 동안 트리가 빠르게 돌다가 서서히 멈춘다 (약 한 바퀴)
      const rt = this._rt();
      if (rt !== null) {
        const end = this._reveal.spinUntil;
        this.yaw += 0.03 * (rt < end ? 1 : Math.max(0, 1 - (rt - end) / 1.5));
      }
      this.vel *= 0.92;
      if (this.opts.autoRotate && idle && Math.abs(this.vel) < 0.001) this.yaw += 0.004;
    }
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
    const gifts = this.gifts.map((b) => ({ b, p: this.project(b) })).sort((a, b) => a.p.z - b.p.z);
    this.yaw = yaw;
    for (const it of gifts) if (it.p.z < 0) this.drawGift(it.b, it.p);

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

    for (const it of gifts) if (it.p.z >= 0) this.drawGift(it.b, it.p);

    // 전구와 오너먼트를 깊이순으로 함께 그린다
    const items = [];
    for (const b of this.baubles) items.push({ kind: "bauble", b, p: this.project(b) });
    for (const l of this.lights) items.push({ kind: "light", l, p: this.project(l) });
    for (const t of this.tinsel) items.push({ kind: "tinsel", t, p: this.project(t) });
    const nowMs = performance.now();
    for (const o of this.ornaments) {
      const s = surfacePoint(o.height, o.angle);
      let fly = 1;
      if (o._popAt && !o._landed) {
        if (nowMs < o._popAt) continue; // 아직 차례가 아니다
        fly = Math.min(1, (nowMs - o._popAt) / FLY_MS);
      }
      // 날아오는 중: 트리 바깥 위쪽에서 나선을 그리며 제자리로 내려앉는다
      const e = 1 - (1 - fly) ** 3;
      const out = 1 + 2.2 * (1 - e), spin = (1 - e) * 1.4;
      const pos = fly < 1
        ? { x: (s.x * Math.cos(spin) - s.z * Math.sin(spin)) * out, y: s.y + 0.35 * (1 - e), z: (s.x * Math.sin(spin) + s.z * Math.cos(spin)) * out }
        : s;
      items.push({ kind: "orn", o, p: this.project(pos), fly });
    }
    items.sort((a, b) => a.p.z - b.p.z);

    const rt = this._rt();
    // 공개 연출: 0.4~2.6초 동안 아래(y=0)에서 위(y=0.9)로 전구가 켜진다
    const lightOn = (y) => (rt === null ? 1 : Math.max(0, Math.min(1, ((rt - 0.4) / 2.2 - y / 0.9) * 8 + 1)));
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
          if (it.fly < 1) {
            // 날아오는 동안 금빛 꼬리를 남긴다
            if (Math.random() < 0.7) this._particles.push({ x: it.p.sx, y: it.p.sy, vx: (Math.random() - 0.5) * 0.6, vy: Math.random() * 0.4,
              life: 0.8, decay: 0.03, color: "#ffd98a", size: 1.2 });
            this.drawOrnament(it.o, it.p, Math.max(depth, 0.7), time);
            continue;
          }
          // 자리에 닿는 순간 톡 튀어나오며 불꽃이 터진다
          it.o._landed = true;
          it.o._born = performance.now();
          this._burst(it.p.sx, it.p.sy, 18, 2.4);
        }
        this.drawOrnament(it.o, it.p, depth, time);
      }
    }

    // 꼭대기 별 (공개 연출에서는 2.6초에 점화)
    const top = this.project({ x: 0, y: 0.98, z: 0 });
    const starOn = rt === null ? 1 : Math.max(0, Math.min(1, (rt - 2.6) / 0.3));
    if (rt !== null && rt >= 2.6 && !this._reveal.starBurst) {
      this._reveal.starBurst = true;
      this._burst(top.sx, top.sy, 120, 5);
    }
    if (starOn > 0) {
      g.globalCompositeOperation = "lighter";
      const pulse = 1 + 0.12 * Math.sin(time * 2);
      // 점화 직후 1초 동안 크게 번쩍이며 빛줄기가 퍼진다
      const boom = rt !== null && rt > 2.6 && rt < 3.8 ? 1 + 3 * Math.sin(((rt - 2.6) / 1.2) * Math.PI) : 1;
      const ss = this.scale * 0.1 * pulse * boom;
      g.globalAlpha = starOn;
      g.drawImage(glowSprite("#ffd98a", 96), top.sx - ss, top.sy - ss, ss * 2, ss * 2);
      // 별에서 뻗어 나가며 천천히 도는 빛줄기 (공개 순간엔 크게 번쩍인다)
      g.strokeStyle = "#ffe9b0";
      g.lineWidth = boom > 1 ? 2 : 1.2;
      g.globalAlpha = starOn * (boom > 1 ? (boom - 1) / 3 * 0.6 : 0.22);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + time * (boom > 1 ? 1 : 0.25);
        const len = ss * (i % 2 ? 1.1 : 1.6);
        g.beginPath();
        g.moveTo(top.sx, top.sy);
        g.lineTo(top.sx + Math.cos(a) * len, top.sy + Math.sin(a) * len);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
      this.drawStar(top.sx, top.sy, this.scale * 0.045 * (0.6 + 0.4 * starOn), "#fff3cf");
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
    g.scale(u, u);
    // 그림자처럼 어두운 실루엣에 달빛 테두리를 둘러, 달 앞에서도 밤하늘에서도 보이게 한다
    g.globalAlpha = fade * 0.9;
    g.fillStyle = g.strokeStyle = "#060a16";
    g.shadowColor = "rgba(170,195,240,.75)";
    g.shadowBlur = 4;
    g.lineWidth = 1;
    g.lineCap = "round";

    // 썰매: 바닥 날과 몸통
    g.beginPath();
    g.moveTo(-14, 8); g.lineTo(10, 8); g.quadraticCurveTo(16, 8, 15, 3);
    g.stroke();
    g.beginPath();
    g.moveTo(-14, 5); g.lineTo(8, 5); g.quadraticCurveTo(12, 0, 9, -3);
    g.lineTo(-9, -3); g.quadraticCurveTo(-14, -4, -15, -8); g.quadraticCurveTo(-16, 0, -14, 5);
    g.fill();
    g.fillRect(-8, 5, 1.2, 3); g.fillRect(5, 5, 1.2, 3);
    // 산타: 몸, 머리, 고깔모자, 선물 자루
    g.beginPath(); g.ellipse(-3, -6, 4.5, 4, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(-2, -12, 2.6, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(-4.5, -13); g.lineTo(0.5, -13); g.lineTo(-5, -18); g.closePath(); g.fill();
    g.beginPath(); g.arc(-10, -6, 3.6, 0, Math.PI * 2); g.fill();

    // 고삐
    g.beginPath();
    g.moveTo(1, -7); g.quadraticCurveTo(16, -4, 26, -6); g.lineTo(64, -6);
    g.stroke();

    // 루돌프와 친구들: 다리를 번갈아 차며 달린다
    for (let i = 0; i < 3; i++) {
      const rx = 30 + i * 17, ry = -7 + Math.sin(time * 9 + i) * 1.2;
      const leg = Math.sin(time * 12 + i * 1.3) * 3;
      g.beginPath(); g.ellipse(rx, ry, 6, 2.6, 0, 0, Math.PI * 2); g.fill(); // 몸
      g.beginPath(); g.moveTo(rx + 4, ry - 1); g.lineTo(rx + 7.5, ry - 6); g.stroke(); // 목
      g.beginPath(); g.ellipse(rx + 8.5, ry - 6.5, 2.4, 1.4, -0.3, 0, Math.PI * 2); g.fill(); // 머리
      g.beginPath(); // 뿔
      g.moveTo(rx + 7.5, ry - 7.5); g.lineTo(rx + 6, ry - 11); g.lineTo(rx + 4.5, ry - 12);
      g.moveTo(rx + 6.3, ry - 10); g.lineTo(rx + 8, ry - 12);
      g.stroke();
      g.beginPath(); // 다리
      g.moveTo(rx + 3.5, ry + 1.5); g.lineTo(rx + 5 + leg, ry + 6);
      g.moveTo(rx - 3.5, ry + 1.5); g.lineTo(rx - 5 - leg, ry + 6);
      g.stroke();
      if (i === 2) { // 맨 앞 루돌프의 빨간 코
        g.save();
        g.globalAlpha = fade;
        g.globalCompositeOperation = "lighter";
        g.drawImage(glowSprite("#ff5a6e", 32), rx + 7, ry - 10.5, 8, 8);
        g.restore();
      }
    }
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
  drawGift(b, p) {
    const g = this.ctx;
    const s = b.size * p.f * this.scale;
    const x = p.sx - s / 2, y = p.sy - s * 0.8;
    const lid = s * 0.22;
    const shade = 0.6 + 0.4 * ((p.z + 0.45) / 0.9);
    g.save();
    g.globalAlpha = 1;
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
