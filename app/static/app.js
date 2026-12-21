// 공통 유틸: API 호출, 토큰 보관, 오너먼트 표시
// 사용자 입력(닉네임, 메시지, 제목)은 항상 textContent로 넣어 XSS를 막는다.

import { KIND_COLORS } from "/static/led3d.js";

const TOKEN_KEY = "ornament_tree_token";
export const auth = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === "string" ? detail : detail?.message || "요청에 실패했어요");
    this.status = status;
    this.detail = detail;
  }
}

export async function api(path, { method, json, form, token = auth.get() } = {}) {
  // 보낼 본문이 있으면 따로 적지 않아도 POST로 보낸다 (GET에는 본문을 실을 수 없다)
  method ??= json !== undefined || form ? "POST" : "GET";
  const headers = {};
  let body;
  if (json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) {
    body = new URLSearchParams(form);
  }
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { method, headers, body });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let detail = data.detail;
    if (Array.isArray(detail)) detail = detail.map((d) => d.msg.replace(/^Value error, /, "")).join("\n");
    throw new ApiError(res.status, detail);
  }
  return data;
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c != null) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// ---------- 오너먼트 ----------

export const KINDS = { ball: "볼", star: "별", bell: "종", candy: "캔디", gift: "선물", snowflake: "눈송이" };
export const THEMES = { warm: "따뜻한 전구", rainbow: "무지개 전구", ice: "얼음 전구" };

/** 오너먼트 종류를 빛나는 점으로 보여준다(종류 선택, 메시지 카드에 쓴다). */
export function kindDot(kind, size = 18) {
  const [c] = KIND_COLORS[kind] || KIND_COLORS.ball;
  return el("span", {
    class: "kind-dot",
    "aria-hidden": "true",
    style: `width:${size}px;height:${size}px;background:${c};box-shadow:0 0 ${size * 0.6}px ${size * 0.18}px ${c}aa`,
  });
}

export function kakaoLogo() {
  const span = document.createElement("span");
  span.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c-5 0-9 3.1-9 7 0 2.5 1.7 4.7 4.2 5.9l-1 3.6c-.1.3.3.6.6.4l4.2-2.8c.3 0 .7.1 1 .1 5 0 9-3.1 9-7s-4-7.2-9-7.2z" fill="#000"/></svg>';
  return span.firstChild;
}

/** 글자를 클립보드에 복사한다. 카카오톡 안 브라우저처럼 Clipboard API가 막힌 곳에서도 되도록 예전 방식으로 한 번 더 시도한다. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.append(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

/** 링크 모양 아이콘 (고정 SVG) */
export const LINK_ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/></svg>';
