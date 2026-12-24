import { api, auth, copyText, el, kindDot, KINDS } from "/static/app.js";
import { LedTree3D } from "/static/led3d.js";
import { mountCarolButton } from "/static/carol-button.js";

const $ = (id) => document.getElementById(id);
const carol = mountCarolButton({ song: "jingle" });
const slug = decodeURIComponent(location.pathname.split("/").pop());
let tree, led, kind = "ball", ornamentCount = 0, isOwner = false;
let countdownTimer;
let ownerChecked = false; // 로그인한 사람이 트리 주인인지 확인이 끝났는지
const known = new Set(); // 이미 그린 오너먼트 id (내 POST 응답과 WS 이벤트가 겹쳐도 한 번만)

// ---------- 렌더링 ----------
function renderCount() {
  $("count").textContent = `불빛 ${ornamentCount}개가 켜졌어요`;
}

function addOrnament(o, animate = false) {
  if (known.has(o.id)) return false;
  known.add(o.id);
  if (animate) led.addOrnament(o);
  else led.setOrnaments([...led.ornaments, o]);
  return true;
}

// ---------- 카운트다운 ----------
function startCountdown(seconds) {
  const end = Date.now() + seconds * 1000;
  const pad = (n) => String(n).padStart(2, "0");
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    $("cd-d").textContent = Math.floor(left / 86400);
    $("cd-h").textContent = pad(Math.floor((left % 86400) / 3600));
    $("cd-m").textContent = pad(Math.floor((left % 3600) / 60));
    $("cd-s").textContent = pad(left % 60);
    if (left === 0) {
      clearInterval(timer);
      if (tree.is_unlocked) markOpened();
      else waitForOpen();
    }
  };
  const timer = (countdownTimer = setInterval(tick, 1000));
  tick();
}

function markOpened() {
  $("countdown-label").textContent = "메리 크리스마스! 메시지가 열렸어요";
}

// 화면을 켜 둔 채 0시를 맞은 경우. 브라우저 카운트다운은 서버보다 1초쯤 먼저 끝날 수 있으므로,
// 서버가 열렸다고 답할 때까지 다시 물어본 뒤에 공개 연출과 메시지를 보여 준다.
async function waitForOpen() {
  $("countdown-label").textContent = "곧 열려요";
  for (let wait = 1000; ; wait = Math.min(wait * 1.5, 10000)) {
    const fresh = await api(`/api/trees/${encodeURIComponent(slug)}`, { token: null }).catch(() => null);
    if (fresh?.is_unlocked) break;
    await new Promise((r) => setTimeout(r, wait));
  }
  tree = { ...tree, is_unlocked: true };
  markOpened();
  led.festive = true;
  showReveal();
  if (isOwner) loadMessages();
  else renderOwnerHint();
}

// ---------- 실시간 ----------
function connect(attempt = 0) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}/ws/trees/${encodeURIComponent(slug)}`);
  let ping;
  ws.onopen = () => { attempt = 0; ping = setInterval(() => ws.send("ping"), 25000); };
  ws.onmessage = (e) => {
    const ev = JSON.parse(e.data);
    if (ev.type === "ornament_added") {
      if (addOrnament(ev.ornament, true)) { ornamentCount += 1; renderCount(); }
    } else if (ev.type === "ornament_removed") {
      known.delete(ev.id);
      led.removeOrnament(ev.id);
      ornamentCount = Math.max(0, ornamentCount - 1);
      renderCount();
    } else if (ev.type === "viewers") {
      $("viewers").hidden = false;
      $("viewers").textContent = `지금 ${ev.count}명이 보고 있어요`;
    }
  };
  ws.onclose = (e) => {
    clearInterval(ping);
    if (e.code === 1008) return; // 없는 트리
    setTimeout(() => connect(attempt + 1), Math.min(30000, 1000 * 2 ** attempt));
  };
}

// ---------- 불빛 달기 ----------
function openForm() {
  $("write").hidden = false;
  $("open-form").hidden = true;
  $("pick-hint").hidden = false;
  $("rotate-hint").hidden = true;
  led.setPickMode(true);
  led.pickFront(); // 정면에 기본 자리를 잡아 두고, 누르면 옮긴다
  document.body.classList.add("writing");
  if (matchMedia("(max-width: 860px)").matches) $("tree").scrollIntoView({ block: "start" });
  $("write").querySelector("input").focus({ preventScroll: true });
}

function closeForm() {
  $("write").hidden = true;
  $("open-form").hidden = false;
  $("pick-hint").hidden = true;
  $("rotate-hint").hidden = false;
  led.setPickMode(false);
  document.body.classList.remove("writing");
}

function renderKinds() {
  const box = $("kinds");
  box.replaceChildren();
  for (const [k, label] of Object.entries(KINDS)) {
    const b = el("button", { type: "button", role: "radio", "aria-checked": String(k === kind) }, kindDot(k), label);
    b.addEventListener("click", () => { kind = k; renderKinds(); });
    box.append(b);
  }
  $("submit").textContent = `${KINDS[kind]} 불빛 달기`;
}

$("write").message.addEventListener("input", (e) => { $("len").textContent = `${e.target.value.length}/500`; });
$("open-form").addEventListener("click", openForm);
$("cancel").addEventListener("click", closeForm);
$("write").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const pick = led.pick || led.pickFront();
  $("submit").disabled = true;
  try {
    const o = await api(`/api/trees/${encodeURIComponent(slug)}/ornaments`, {
      method: "POST",
      json: { kind, height: pick.height, angle: pick.angle, author_name: f.get("author_name"), message: f.get("message") },
      token: null,
    });
    if (addOrnament(o, true)) { ornamentCount += 1; renderCount(); }
    e.target.message.value = "";
    $("len").textContent = "0/500";
    closeForm();
  } catch (err) {
    $("write-error").textContent = err.status === 429 ? "조금 뒤에 다시 달아 주세요" : err.message;
  } finally {
    $("submit").disabled = false;
  }
});

// ---------- 주인 전용 ----------
// ---------- 관리자 크리스마스 미리보기 ----------
// /t/{slug}?preview=christmas 를 관리자가 열면, 25일 0시에 열리는 화면을 실제 메시지로 미리 보여준다.
// 서버가 관리자인지 확인하므로 다른 사람은 이 주소로 들어와도 평소 화면만 보인다.
const PREVIEW = new URLSearchParams(location.search).get("preview") === "christmas";

async function startAdminPreview() {
  const data = await api(`/api/admin/trees/${encodeURIComponent(slug)}/preview`);
  clearInterval(countdownTimer);
  for (const id of ["cd-d", "cd-h", "cd-m", "cd-s"]) $(id).textContent = id === "cd-d" ? "0" : "00";
  $("countdown-label").textContent = "메리 크리스마스! 메시지가 열렸어요";
  $("open-form").hidden = true;
  renderMessages(data.messages);
  $("preview-banner").hidden = false;
  window.scrollTo({ top: 0 });
  // 트리 연출을 먼저 보여 주고, 메시지가 떠오를 즈음 아래로 내려간다
  led.festive = true; // 미리보기에서는 25일 꾸밈까지 보여 준다
  showReveal().then(() => $("opened").scrollIntoView({ behavior: "smooth", block: "start" }));
}

// 트리 공개 연출을 틀고, 메시지 카드는 불빛이 다 달린 뒤에 떠오르게 한다
function showReveal() {
  const done = led.reveal();
  $("messages").style.setProperty("--reveal-delay", `${(led.revealMs || 0) / 1000}s`);
  return done;
}

function renderMessages(list) {
  $("messages").replaceChildren(...(list.length
    ? list.map((m, i) =>
        el("article", { class: "message", style: `--i:${Math.min(i, 20)}` }, kindDot(m.kind, 14),
          el("div", { style: "min-width:0" }, el("b", {}, m.author_name), el("p", {}, m.message))))
    : [el("p", { class: "muted" }, "아직 달린 불빛이 없어요.")]));
  $("opened").hidden = false;
}

async function loadMessages() {
  try {
    renderMessages(await api(`/api/trees/${encodeURIComponent(slug)}/messages`));
  } catch (err) {
    // 공개 직전 1초 안에 불러오면 아직 잠겨 있을 수 있다. 조용히 넘기지 않고 다시 불러온다.
    if (err.status === 423) setTimeout(loadMessages, 1000);
    else if (err.status === 401) { isOwner = false; renderOwnerHint(); } // 화면을 켜 둔 사이 로그인이 풀린 경우
    else console.warn(err);
  }
}

// 로그인은 24시간 뒤 풀리고 카카오톡 안 브라우저는 로그인을 따로 저장한다.
// 그래서 주인이어도 손님으로 보일 수 있으니, 공개된 뒤에는 로그인하면 볼 수 있다고 알려 준다.
function renderOwnerHint() {
  const hint = $("owner-hint"); // 배포 직후 예전 HTML이 캐시에 남아 있으면 없을 수 있다
  if (hint) hint.hidden = !(ownerChecked && tree.is_unlocked && !isOwner);
}

$("copy").addEventListener("click", async () => {
  const ok = await copyText($("share-url").value);
  $("copy").textContent = ok ? "복사했어요" : "복사 실패";
  setTimeout(() => ($("copy").textContent = "링크 복사"), 1500);
});

// ---------- 시작 ----------
// 트리 정보를 기다리는 동안에도 어두운 트리가 먼저 돌고, 글자 자리는 스켈레톤으로 보인다
led = new LedTree3D($("tree"), {
  loading: true,
  onPick: () => { $("write-error").textContent = ""; },
  onPickMiss: () => { $("write-error").textContent = "트리 위를 눌러 주세요"; },
});

function endSkeleton() {
  for (const n of document.querySelectorAll(".skeleton")) n.classList.remove("skeleton");
  document.querySelector("main.page").removeAttribute("aria-busy");
}

(async () => {
  try {
    tree = await api(`/api/trees/${encodeURIComponent(slug)}`, { token: null });
  } catch {
    endSkeleton();
    led.ready();
    $("title").textContent = "트리를 찾을 수 없어요";
    $("countdown").hidden = $("open-form").hidden = true;
    return;
  }
  document.title = `${tree.title} | 오너먼트 트리`;
  endSkeleton();
  $("title").textContent = tree.title;
  carol.useSong(tree.carol);
  led.ready({ palette: tree.theme, festive: tree.is_unlocked });
  tree.ornaments.forEach((o) => addOrnament(o));
  // 25일 0시 이후에는 누가 열든 트리가 화려하게 켜진다 (관리자 미리보기는 아래에서 따로 켠다)
  if (tree.is_unlocked) showReveal();
  ornamentCount = tree.ornament_count;
  renderCount();
  renderKinds();
  startCountdown(tree.seconds_until_unlock);
  connect();

  if (auth.get()) {
    const mine = await api("/api/trees/me").catch(() => []);
    isOwner = mine.some((t) => t.slug === slug);
  }
  ownerChecked = true;
  renderOwnerHint();
  if (isOwner) {
    $("share").hidden = false;
    $("carol-pick-wrap").hidden = false;
    $("share-url").value = location.href;
    const pick = $("carol-pick");
    pick.value = tree.carol;
    pick.addEventListener("change", async () => {
      const prev = tree.carol;
      try {
        tree = { ...tree, ...(await api(`/api/trees/${encodeURIComponent(slug)}`, { method: "PATCH", json: { carol: pick.value } })) };
        carol.useSong(tree.carol);
      } catch {
        pick.value = prev;
      }
    });
    if (tree.is_unlocked) loadMessages();
  }
  if (PREVIEW && auth.get()) startAdminPreview().catch(() => {}); // 관리자가 아니면 403이라 아무 일도 없다
})();
