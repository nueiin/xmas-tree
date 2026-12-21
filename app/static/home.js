import { api, auth, copyText, el, LINK_ICON, kakaoLogo } from "/static/app.js";
import { LedTree3D } from "/static/led3d.js";
import { mountCarolButton } from "/static/carol-button.js";

const $ = (id) => document.getElementById(id);
mountCarolButton();

// 카카오 콜백은 /#token=... 으로 돌아온다
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get("token")) {
  auth.set(hash.get("token"));
  history.replaceState(null, "", "/");
}
const loginError = new URLSearchParams(location.search).get("login_error");

// 첫 화면의 3D 트리(장식용 예시 오너먼트)
new LedTree3D($("hero-tree"), {
  palette: "warm",
  ornaments: [
    ["ball", 0.62, 20], ["star", 0.45, 150], ["bell", 0.3, 260], ["snowflake", 0.2, 40],
    ["candy", 0.5, 300], ["gift", 0.15, 190], ["ball", 0.35, 100], ["star", 0.72, 220],
  ].map(([kind, height, angle], id) => ({ id, kind, height, angle, author_name: "" })),
});

async function showGuest() {
  $("guest").hidden = false;
  const providers = await api("/api/auth/providers", { token: null }).catch(() => ({ kakao: false }));
  if (providers.kakao) {
    $("kakao-btn").hidden = $("kakao-divider").hidden = false;
    $("kakao-btn").prepend(kakaoLogo());
  }
  if (loginError) $("auth-error").textContent = "카카오 로그인을 완료하지 못했어요. 다시 시도해 주세요.";

  let signup = false;
  $("switch-mode").addEventListener("click", (e) => {
    e.preventDefault();
    signup = !signup;
    $("nickname-field").hidden = !signup;
    $("nickname-field").querySelector("input").required = signup;
    $("auth-submit").textContent = signup ? "이메일로 가입하기" : "이메일로 로그인";
    $("switch-text").textContent = signup ? "이미 계정이 있나요?" : "처음이신가요?";
    $("switch-mode").textContent = signup ? "로그인하기" : "이메일로 가입하기";
  });

  $("auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = $("auth-submit");
    btn.disabled = true;
    $("auth-error").textContent = "";
    try {
      if (signup) {
        await api("/api/auth/signup", {
          method: "POST",
          json: { email: f.get("email"), password: f.get("password"), nickname: f.get("nickname") },
          token: null,
        });
      }
      const { access_token } = await api("/api/auth/login", {
        form: { username: f.get("email"), password: f.get("password") },
        token: null,
      });
      auth.set(access_token);
      location.reload();
    } catch (err) {
      $("auth-error").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
}

// 내 트리 한 줄: 링크 + 삭제. 삭제는 실수 방지를 위해 한 번 더 확인한다.
function treeItem(t, onRemoved) {
  const li = el("li", { class: "tree-item" });
  const link = el("a", { href: `/t/${encodeURIComponent(t.slug)}` },
    el("span", {}, t.title), el("span", { class: "muted" }, `불빛 ${t.ornament_count}개`));
  const copy = el("button", { type: "button", class: "icon-btn copy-btn", "aria-label": `${t.title} 공유 링크 복사` });
  copy.textContent = LINK_ICON;
  copy.addEventListener("click", async () => {
    const ok = await copyText(`${location.origin}/t/${encodeURIComponent(t.slug)}`);
    copy.textContent = ok ? "복사됨" : "복사 실패";
    copy.classList.add("done");
    setTimeout(() => { copy.textContent = LINK_ICON; copy.classList.remove("done"); }, 1500);
  });
  const del = el("button", { type: "button", class: "icon-btn", "aria-label": `${t.title} 삭제` }, "삭제");
  const confirmRow = el("div", { class: "confirm", hidden: true, role: "group", "aria-label": "삭제 확인" },
    el("span", {}, "트리와 달린 불빛, 메시지가 모두 지워져요."),
    el("button", { type: "button", class: "btn-mini danger" }, "삭제"),
    el("button", { type: "button", class: "btn-mini" }, "취소"));
  const [yes, no] = confirmRow.querySelectorAll("button");
  const error = el("p", { class: "error", role: "alert" });
  del.addEventListener("click", () => { confirmRow.hidden = false; del.hidden = true; no.focus(); });
  no.addEventListener("click", () => { confirmRow.hidden = true; del.hidden = false; del.focus(); });
  yes.addEventListener("click", async () => {
    yes.disabled = true;
    try {
      await api(`/api/trees/${encodeURIComponent(t.slug)}`, { method: "DELETE" });
      li.remove();
      onRemoved();
    } catch (err) {
      error.textContent = err.message;
      yes.disabled = false;
    }
  });
  li.append(el("div", { class: "tree-row" }, link, copy, del), confirmRow, error);
  return li;
}

async function showMember(me) {
  $("member").hidden = false;
  $("hello").textContent = `${me.nickname}님, 메리 크리스마스`;
  if (me.is_admin) $("admin-link").hidden = false;
  $("create-form").elements.title.placeholder = `예: ${me.nickname}의 트리`;
  const trees = await api("/api/trees/me");
  const list = $("my-trees");
  // 트리는 한 사람당 하나만 만들 수 있다. 트리가 있으면 만들기 칸을 숨기고, 지우면 다시 보여준다.
  const empty = () => {
    const has = !!list.querySelector(".tree-item");
    $("create-form").hidden = has;
    if (!has) {
      list.replaceChildren(el("li", { class: "muted" }, "아직 트리가 없어요. 첫 트리를 만들어 보세요."));
    }
  };
  for (const t of trees) list.append(treeItem(t, empty));
  empty();
  $("create-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const tree = await api("/api/trees", { method: "POST", json: { title: f.get("title"), theme: f.get("theme"), carol: f.get("carol") } });
      location.href = `/t/${encodeURIComponent(tree.slug)}`;
    } catch (err) {
      $("create-error").textContent = err.message;
    }
  });
  $("logout").addEventListener("click", () => { auth.clear(); location.reload(); });
}

(async () => {
  if (auth.get()) {
    try {
      return await showMember(await api("/api/auth/me"));
    } catch {
      auth.clear();
    }
  }
  showGuest();
})();
