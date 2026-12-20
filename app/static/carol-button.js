// 화면 오른쪽 위에 캐롤 켜기/끄기 버튼을 붙인다.
// 브라우저 자동재생 정책 때문에 사용자가 누를 때만 소리가 난다.
import { CarolPlayer } from "/static/carol.js";

const KO = { jingle: "징글벨", silent: "고요한 밤", wish: "We Wish You a Merry Christmas" };

export const CAROLS = KO;

// song을 주면 그 곡만 반복한다(트리 주인이 고른 캐롤). 없으면 세 곡을 차례로 튼다.
export function mountCarolButton({ song } = {}) {
  const player = new CarolPlayer();
  player.useSong(song);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "carol-btn";
  btn.setAttribute("aria-pressed", "false");
  const icon = document.createElement("span");
  icon.className = "carol-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "♪";
  const label = document.createElement("span");
  label.className = "carol-label";
  label.textContent = "캐롤 켜기";
  btn.append(icon, label);
  btn.addEventListener("click", () => player.toggle());
  player.onchange = (playing, song) => {
    btn.setAttribute("aria-pressed", String(playing));
    label.textContent = playing ? KO[song.id] : "캐롤 켜기";
    btn.setAttribute("aria-label", playing ? `캐롤 끄기 (지금: ${KO[song.id]})` : "캐롤 켜기");
  };
  document.body.append(btn);
  return player;
}
