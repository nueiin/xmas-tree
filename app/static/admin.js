// 관리자 페이지: 전체 트리를 보고, 크리스마스에 열릴 메시지 화면을 미리 본다.
// 서버가 관리자인지 확인하므로, 관리자가 아니면 아무 데이터도 받지 못한다.
import { api, auth, el } from "/static/app.js";

const $ = (id) => document.getElementById(id);
const fmt = (iso) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });


// 카톡 알림 연결 후 카카오 콜백은 /admin#notify=...&token=... 으로 돌아온다
const hash = new URLSearchParams(location.hash.slice(1));
const notifyResult = hash.get("notify");
if (hash.get("token")) {
  auth.set(hash.get("token"));
  history.replaceState(null, "", location.pathname);
}

async function loadNotify() {
  const s = await api("/api/admin/notify");
  const status = $("notify-status");
  $("notify-connect").hidden = !s.kakao_enabled;
  $("notify-test").hidden = !s.connected;
  $("notify-connect").textContent = s.connected ? "다시 연결" : "카톡 알림 연결";
  status.textContent = s.connected
    ? "연결됐어요. 새 가입자, 새 트리, 새 불빛이 생기면 내 카톡으로 알려 드려요."
    : "연결하면 새 가입자, 새 트리, 새 불빛 소식을 내 카톡(나와의 채팅)으로 받아요. 카카오 계정으로 연결해야 해요.";
  if (notifyResult === "denied") status.textContent = "카톡 메시지 전송에 동의하지 않아서 연결하지 못했어요. 다시 연결해 주세요.";
}

$("notify-test").addEventListener("click", async () => {
  const b = $("notify-test");
  b.disabled = true;
  try {
    await api("/api/admin/notify/test", { method: "POST" });
    b.textContent = "보냈어요";
  } catch (err) {
    $("notify-status").textContent = err.message;
  } finally {
    setTimeout(() => { b.textContent = "테스트 알림"; b.disabled = false; }, 2000);
  }
});

(async () => {
  if (!auth.get()) {
    $("status").textContent = "로그인한 뒤에 볼 수 있어요.";
    return;
  }
  try {
    const [stats, trees] = await Promise.all([api("/api/admin/stats"), api("/api/admin/trees")]);
    $("status").hidden = true;
    $("stats").replaceChildren(
      ...[["가입자", stats.users], ["트리", stats.trees], ["불빛", stats.ornaments]].map(([k, v]) =>
        el("div", { class: "stat" }, el("b", {}, String(v)), el("small", {}, k))),
    );
    $("trees").replaceChildren(
      ...trees.map((t) =>
        el("li", { class: "admin-tree" },
          el("div", { style: "min-width:0" },
            el("a", { href: `/t/${encodeURIComponent(t.slug)}` }, t.title),
            el("small", {}, `${t.owner_nickname}${t.mine ? " (나)" : ""} · 불빛 ${t.ornament_count}개 · ${fmt(t.created_at)}`)),
          el("a", { class: "btn btn-ghost btn-mini preview-link", href: `/t/${encodeURIComponent(t.slug)}?preview=christmas` }, "🎁 미리보기"))),
    );
    if (!trees.length) $("trees").append(el("li", { class: "muted" }, "아직 트리가 없어요."));
    $("panel").hidden = false;
    loadNotify().catch((e) => ($("notify-status").textContent = e.message));
  } catch (err) {
    $("status").textContent = err.status === 403 ? "관리자만 볼 수 있는 페이지예요." : err.message;
  }
})();

