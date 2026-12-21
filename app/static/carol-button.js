// 화면 오른쪽 위에 캐롤 켜기/끄기 버튼을 붙인다.
// 캐롤은 기본으로 켜져 있다. 다만 브라우저는 사용자가 화면을 한 번 누르기 전에는 소리를 막으므로,
// 처음 누르거나 키를 칠 때 시작한다. 사용자가 끄면 그 선택을 기억해서 다음에도 켜지 않는다.
import { CarolPlayer } from "/static/carol.js";

const KO = { jingle: "징글벨", silent: "고요한 밤", wish: "We Wish You a Merry Christmas" };

export const CAROLS = KO;
const OFF_KEY = "carol_off";

// 첫 터치·클릭·키 입력 때 캐롤을 켠다. 캐롤 버튼을 누른 경우는 버튼이 직접 켜므로 건너뛴다.
function autoStart(player, btn) {
  const events = ["click", "touchend", "keydown"];
  const start = (e) => {
    events.forEach((t) => window.removeEventListener(t, start, true));
    if (btn.contains(e.target) || player.playing) return;
    player.play();
  };
  events.forEach((t) => window.addEventListener(t, start, true));
}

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
  btn.addEventListener("click", () => {
    player.toggle();
    // 끈 상태는 기억하고, 다시 켜면 지운다
    if (player.playing) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, "1");
  });
  player.onchange = (playing, song) => {
    btn.setAttribute("aria-pressed", String(playing));
    label.textContent = playing ? KO[song.id] : "캐롤 켜기";
    btn.setAttribute("aria-label", playing ? `캐롤 끄기 (지금: ${KO[song.id]})` : "캐롤 켜기");
  };
  document.body.append(btn);
  if (localStorage.getItem(OFF_KEY) !== "1") autoStart(player, btn);
  return player;
}
