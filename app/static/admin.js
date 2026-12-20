// 관리자 페이지: 전체 트리를 보고, 크리스마스에 열릴 메시지 화면을 미리 본다.
// 서버가 관리자인지 확인하므로, 관리자가 아니면 아무 데이터도 받지 못한다.
import { api, auth, el, kindDot } from "/static/app.js";

const $ = (id) => document.getElementById(id);
const fmt = (iso) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });

async function openPreview(t) {
  const data = await api(`/api/admin/trees/${encodeURIComponent(t.slug)}/preview`);
  $("preview-title").textContent = `${t.owner_nickname}님의 "${t.title}"`;
  $("preview-note").textContent = data.real
    ? "내 트리라서 친구들이 남긴 진짜 메시지를 보여줘요. 다른 사람은 25일 전까지 볼 수 없어요."
    : "다른 사람의 트리라서 메시지 내용은 예시 문구로 바꿔 보여줘요. 이름과 불빛 모양은 실제 그대로예요.";
  $("messages").replaceChildren(
    ...(data.messages.length
      ? data.messages.map((m) =>
          el("article", { class: "message" }, kindDot(m.kind, 14),
            el("div", { style: "min-width:0" }, el("b", {}, m.author_name), el("p", {}, m.message))))
      : [el("p", { class: "muted" }, "아직 달린 불빛이 없어요.")]),
  );
  $("preview").hidden = false;
  $("preview").scrollIntoView({ behavior: "smooth", block: "start" });
}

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
          (() => {
            const b = el("button", { class: "btn btn-ghost btn-mini", type: "button" }, "🎁 미리보기");
            b.addEventListener("click", () => openPreview(t).catch((e) => { $("status").hidden = false; $("status").textContent = e.message; }));
            return b;
          })())),
    );
    if (!trees.length) $("trees").append(el("li", { class: "muted" }, "아직 트리가 없어요."));
    $("panel").hidden = false;
  } catch (err) {
    $("status").textContent = err.status === 403 ? "관리자만 볼 수 있는 페이지예요." : err.message;
  }
})();

$("preview-close").addEventListener("click", () => ($("preview").hidden = true));
