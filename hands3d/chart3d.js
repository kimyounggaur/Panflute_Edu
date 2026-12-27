// 운지표의 '3D 두 손' 보기.
// index.html에서 '3D 두 손'을 처음 눌렀을 때만 이 폴더를 불러온다. 불러오지 못하면 index.html이 그림 운지표를 그대로 보여 준다.
import { createStage, VIEWS } from "./stage.js";
import { build, canTilt, ease, pipeOf, poseAt, scaleNotes, tone, travel } from "./plan.js";
import { lid, nextBlink } from "./pf_move.js";

const GREEN = "#1f6f5b";
const TERRA = "#c2622c";

const VIEW_NAMES = { front: "앞에서", player: "내 시점", side: "옆에서", right: "오른손", left: "왼손", lips: "입술" };
const VIEW_NOTES = {
  front: "마주 앉은 사람이 보는 방향이에요.",
  player: "연주하는 내가 내려다보는 방향이에요.",
  side: "반음을 낼 때 기울이는 각도가 잘 보여요.",
  right: "긴 관 아래를 악수하듯 쥐고 엄지로 받쳐요.",
  left: "짧은 관 끝을 엄지와 손끝으로 가볍게 받쳐요.",
  lips: "관은 아랫입술 아래, 숨은 건너편 가장자리로.",
};
const OCTAVES = { 1: "낮은 도", 8: "도", 15: "높은 도", 22: "아주 높은 도" };
const SPANS = { low: [1, 7], mid: [8, 14], high: [15, 22] };
const rangeOf = (no) => (no <= 7 ? "low" : no <= 14 ? "mid" : "high");

function loadStyle() {
  return new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./chart3d.css", import.meta.url).href;
    link.onload = resolve;
    link.onerror = () => reject(new Error("chart3d.css"));
    document.head.append(link);
  });
}

/**
 * app: index.html이 넘겨주는 것
 *   state          앱 상태(labelMode, mirrored, chartRange, selectedPipeNo)
 *   rangeLabels    구간 이름
 *   pipeLabelHtml  관 번호, 음명, 계이름 세 줄
 *   playTone(freq, 길이, 음량, 시작 시각), stopAllAudio()
 *   wakeAudio()    소리를 켠다. 켜졌으면 true
 *   clock()        소리가 켜져 있으면 오디오 시계(초), 아니면 null
 *   onChange(no, semi, playing)  고른 음이 바뀌었을 때
 *   onLost()       그래픽 장치가 3D 화면을 거둬 갔을 때
 */
export async function createChart3d(app, onProgress) {
  const [stage] = await Promise.all([createStage({ onProgress }), loadStyle()]);
  const { state } = app;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const root = document.createElement("div");
  root.className = "h3";
  root.innerHTML = `
    <div class="h3-stage" tabindex="0" role="img">
      <canvas class="h3-ink" aria-hidden="true"></canvas>
      <div class="h3-over" aria-hidden="true"></div>
    </div>
    <div class="h3-views segmented" role="group" aria-label="보는 방향">
      ${Object.entries(VIEW_NAMES).map(([id, name]) => `<button type="button" data-view="${id}">${name}</button>`).join("")}
    </div>
    <p class="h3-say" aria-live="polite"></p>
    <div class="h3-ranges segmented" role="group" aria-label="관 구간 선택"></div>
    <div class="h3-keys" role="group" aria-label="계이름 누르기"></div>
    <div class="h3-actions">
      <button class="action-button primary" type="button" data-play="scale"></button>
      <button class="action-button" type="button" data-play="chroma"></button>
      <button class="action-button terra-line" type="button" data-tilt><span><span class="h3-long">기울여 </span>반음 내리기</span></button>
    </div>
  `;
  const find = (selector) => root.querySelector(selector);
  const box = find(".h3-stage");
  const ink = find(".h3-ink"); // 3D 그림 위에 선을 긋는 얇은 종이
  box.prepend(stage.canvas);
  const over = find(".h3-over");
  const say = find(".h3-say");

  /* ---------- 지금 상태 ---------- */
  const nameFor = (no, semi) => tone(no, semi).note; // "C4", "C#4" …
  // from 음에서 to 음으로 u(0~1)만큼 옮긴 모습
  const cur = { no: state.selectedPipeNo, semi: false, from: "", to: "", u: 0, glow: null };
  /** 옮기지 않고 지금 음에 가만히 있는 모습 */
  const rest = () => Object.assign(cur, { from: nameFor(cur.no, cur.semi), to: nameFor(cur.no, cur.semi), u: 0 });
  rest();
  let view = "front";
  let camera = { ...VIEWS.front };
  let cameraMove = null; // 시점을 옮기는 중
  let returnView = null; // 반음을 보여 주려고 잠시 옆모습으로 바꾼 경우, 돌아갈 시점
  let move = null; // 음 하나를 고른 뒤 옮기는 중
  let ring = null; // 소리 나는 관의 빛
  let plan = null; // 도레미, 반음계 연주
  let wink = null; // 눈 깜박임
  let drawn = null; // 마지막으로 그린 화면(3D 점의 자리를 찾는 데 쓴다)
  let onScreen = true;
  let running = false;
  let last = 0;
  let quality = 0; // 0 그대로, 1 움직일 때 해상도를 낮춤, 2 그림자도 끔
  let slow = 0;

  const now = () => app.clock() ?? performance.now() / 1000;
  const busy = () => !!(move || ring || plan || cameraMove || wink);

  /* ---------- 화면 위 글자 ---------- */
  const label = (className) => {
    const span = document.createElement("span");
    span.className = className;
    over.append(span);
    return span;
  };
  const chip = label("h3-chip");
  const octaves = [1, 8, 15, 22].map((no) => ({ no, span: label("h3-do") }));
  const lipMark = label("h3-mark");
  lipMark.textContent = "▲ 입술 자리";
  let taken = []; // 이번 화면에 이미 놓은 글자의 자리
  /** 글자를 놓는다. 다른 글자와 겹치면 숨긴다. */
  function put(span, at, dy = 0) {
    span.hidden = false;
    const spot = { x: at.x, y: at.y + dy, w: span.offsetWidth / 2 + 3, h: span.offsetHeight / 2 };
    spot.y = Math.max(spot.y, spot.h + 6); // 위쪽 끝에서 잘리지 않게
    span.hidden = taken.some((other) => Math.abs(other.x - spot.x) < other.w + spot.w && Math.abs(other.y - spot.y) < other.h + spot.h);
    if (span.hidden) return;
    taken.push(spot);
    span.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px) translate(-50%, -50%)`;
  }
  const nameOf = (sound) => (state.labelMode === "abc" ? sound.note : state.labelMode === "kr" ? sound.kr : `${sound.kr} ${sound.note}`);

  function placeLabels() {
    const whole = !camera.on && !camera.onePipe;
    const fromBehind = view === "player";
    taken = [];
    // 지금 음의 이름은 얼굴을 가리지 않게 왼쪽 위에 둔다. 내 시점에서는 부는 관 위에 둔다.
    chip.textContent = nameOf(tone(cur.no, cur.semi));
    chip.classList.toggle("is-terra", cur.semi);
    chip.hidden = !whole;
    if (whole) {
      const at = fromBehind ? drawn.project(stage.rim(cur.no, 0, 0.012)) : { x: chip.offsetWidth / 2 + 12, y: 0 };
      put(chip, at, fromBehind ? -22 : 0);
    }
    lipMark.hidden = !fromBehind;
    if (fromBehind) put(lipMark, drawn.project(stage.mouth()), 26);
    // '도' 관 네 개는 구멍 위에 이름표를 달아 어디쯤인지 알려 준다. 얼굴과 겹치는 가까운 관은 뺀다.
    octaves.forEach(({ no, span }) => {
      span.hidden = !(whole && view !== "side" && Math.abs(pipeOf(no).s - pipeOf(cur.no).s) > 10);
      if (span.hidden) return;
      span.textContent = state.labelMode === "abc" ? pipeOf(no).note : OCTAVES[no];
      put(span, drawn.project(stage.rim(no, 0, 0.004)), -14);
    });
  }

  /** '입술' 시점: 숨이 지나는 길과 악기가 기운 각도를 그린다 */
  function drawBreath(w, h) {
    const scale = Math.min(2, window.devicePixelRatio || 1);
    ink.hidden = !camera.onePipe;
    if (ink.hidden) return;
    if (ink.width !== Math.round(w * scale) || ink.height !== Math.round(h * scale)) {
      ink.width = Math.round(w * scale);
      ink.height = Math.round(h * scale);
    }
    const context = ink.getContext("2d");
    context.clearRect(0, 0, ink.width, ink.height);
    const at = (point) => {
      const p = drawn.project(point);
      return [p.x * scale, p.y * scale];
    };
    context.lineCap = "round";
    if (cur.glow) {
      // 입술 틈에서 나온 숨이 관의 건너편 가장자리에 닿는다
      context.strokeStyle = "#3f86b5";
      context.lineWidth = 4 * scale;
      context.setLineDash([9 * scale, 9 * scale]);
      context.lineDashOffset = (-performance.now() / 18) * scale;
      context.globalAlpha = 0.35 + 0.6 * cur.glow.k;
      context.beginPath();
      context.moveTo(...at(stage.mouth()));
      context.lineTo(...at(stage.rim(cur.no, 0.92, 0.0006)));
      context.stroke();
      context.setLineDash([]);
      context.globalAlpha = 1;
    }
    // 곧게 내린 선과 관이 이루는 각도. 자연음도 몸에서 조금 기울고, 반음은 더 기운다.
    const center = at(stage.rim(cur.no, 0));
    const tip = at(stage.rim(cur.no, 0, -0.06));
    const down = Math.PI / 2;
    const along = Math.atan2(tip[1] - center[1], tip[0] - center[0]);
    const radius = Math.min(w, h) * 0.27 * scale;
    const color = cur.semi ? TERRA : GREEN;
    const lineTo = (angle, length) => {
      context.beginPath();
      context.moveTo(...center);
      context.lineTo(center[0] + Math.cos(angle) * length, center[1] + Math.sin(angle) * length);
      context.stroke();
    };
    context.strokeStyle = "#17211b";
    context.lineWidth = 2 * scale;
    context.setLineDash([5 * scale, 5 * scale]);
    lineTo(down, radius * 1.3);
    context.strokeStyle = color;
    lineTo(along, radius * 1.3);
    context.setLineDash([]);
    context.lineWidth = 4 * scale;
    context.beginPath();
    context.arc(center[0], center[1], radius, down, along, along < down);
    context.stroke();
    const side = tip[0] > center[0] ? 1 : -1;
    const text = `${Math.round(stage.tilt())}°`;
    context.font = `800 ${20 * scale}px Pretendard, "Malgun Gothic", sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    const wide = context.measureText(text).width + 18 * scale;
    const spot = [center[0] + side * (radius * 0.55 + wide / 2), center[1] + radius * 1.12];
    spot[0] = Math.max(wide / 2 + 4 * scale, Math.min(ink.width - wide / 2 - 4 * scale, spot[0]));
    spot[1] = Math.min(ink.height - 18 * scale, spot[1]);
    context.fillStyle = color;
    context.beginPath();
    context.roundRect?.(spot[0] - wide / 2, spot[1] - 15 * scale, wide, 30 * scale, 15 * scale);
    context.fill();
    context.fillStyle = "#fff";
    context.fillText(text, spot[0], spot[1] + scale);
  }

  const DETAIL = [1, 0.7, 0.45];
  function draw() {
    if (!onScreen || !root.isConnected) return;
    const glow = cur.glow ?? { no: cur.no, semi: cur.semi, k: 0.35 };
    Object.assign(stage.pose, {
      from: cur.from,
      to: cur.to,
      u: cur.u,
      mirror: state.mirrored,
      focus: cur.no,
      light: quality > 1 && busy(),
      glow: { no: glow.no, k: glow.k, color: glow.semi ? TERRA : GREEN },
    });
    stage.apply();
    const dpr = Math.max(1.4, Math.min(2, window.devicePixelRatio || 1)) * (busy() ? DETAIL[quality] : 1);
    const w = box.clientWidth;
    const h = box.clientHeight;
    drawn = stage.render(camera, { w, h, dpr });
    if (!drawn) return;
    drawBreath(w, h);
    placeLabels();
  }

  /* ---------- 움직임 ---------- */
  function step(ms) {
    const gap = (ms - last) / 1000;
    const dt = Math.min(0.1, Math.max(0.001, gap));
    last = ms;
    // 화면이 자꾸 늦으면 움직이는 동안만 가볍게 그린다
    slow = gap > 0.042 ? slow + (gap > 0.12 ? 4 : 1) : Math.max(0, slow - 1);
    if (slow > 8 && quality < 2) {
      quality += 1;
      slow = 0;
    }
    if (plan) stepPlan();
    else if (move) stepMove(dt);
    if (ring && !plan) {
      ring.t += dt;
      cur.glow = ring.t < 0.9 ? { ...ring.of, k: ring.t < 0.12 ? 1 : 0.7 * Math.min(1, (0.9 - ring.t) / 0.2) } : null;
      if (!cur.glow) ring = null;
    }
    if (wink) {
      wink.t += dt;
      stage.blink(lid(wink.t));
      if (wink.t >= 0.25) wink = null;
    }
    if (cameraMove) {
      cameraMove.t += dt;
      const u = ease(cameraMove.t / 0.55);
      camera = mixView(cameraMove.from, cameraMove.to, u);
      if (u >= 1) cameraMove = null;
    }
    draw();
    if (busy() && onScreen && root.isConnected) {
      // 아주 느린 기기에서는 단추가 먹도록 틈을 준다
      if (quality > 1) window.setTimeout(() => requestAnimationFrame(step), 40);
      else requestAnimationFrame(step);
    } else {
      running = false;
      if (quality) draw(); // 멈춘 뒤에는 또렷하게 한 번 더
    }
  }
  function wake() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(step);
  }

  function stepMove(dt) {
    move.t += dt;
    const k = move.time ? Math.min(1, move.t / move.time) : 1;
    cur.u = ease(k);
    if (k < 1) return;
    move = null;
    rest();
    // 관이 입술에 닿은 뒤에 소리를 낸다
    app.playTone(tone(cur.no, cur.semi).freq);
    ring = { t: 0, of: { no: cur.no, semi: cur.semi } };
  }

  function stepPlan() {
    const t = now() - plan.start;
    // 소리는 0.25초 앞까지 미리 예약해 두고, 손은 같은 시계를 보고 움직인다
    while (plan.audible && plan.next < plan.events.length && plan.events[plan.next].t < t + 0.25) {
      const event = plan.events[plan.next];
      plan.next += 1;
      if (event.t > t - 0.05) app.playTone(tone(event.no, event.semi).freq, event.dur, undefined, plan.start + event.t);
    }
    if (t < 0) {
      // 첫 음의 자리로 옮기는 준비 동작
      const first = plan.events[0];
      Object.assign(cur, { from: plan.from, to: nameFor(first.no, first.semi), u: ease(1 + (t + 0.05) / (plan.lead - 0.05)) });
      return;
    }
    const pose = poseAt(plan.events, t);
    Object.assign(cur, { from: pose.from, to: pose.to, u: pose.u, glow: pose.glow });
    if (pose.now !== plan.shown) {
      plan.shown = pose.now;
      cur.no = pose.now.no;
      cur.semi = pose.now.semi;
      changed();
    }
    if (t >= plan.end) stop();
  }

  /** 음 하나: 두 손이 그 관을 입술로 옮긴 뒤에 소리를 낸다 */
  function select(no, semi = false) {
    const before = cur.no;
    const wasPlaying = !!plan;
    const here = stage.hold(cur.from, cur.to, cur.u); // 옮기던 중이었으면 거기서부터 이어서 옮긴다
    stop();
    cur.no = no;
    cur.semi = semi && canTilt(no);
    const to = nameFor(cur.no, cur.semi);
    const a = stage.spot(here);
    const b = stage.spot(to);
    const time = travel(Math.abs(a.s - b.s), Math.abs(a.tilt - b.tilt) > 5) * 1.1;
    move = { t: 0, time: calm || here === to ? 0 : Math.min(0.5, Math.max(0.18, time)) };
    Object.assign(cur, { from: here, to, u: 0 });
    // 기울기는 앞에서 잘 보이지 않으므로 반음을 보는 동안만 옆모습으로 바꾼다
    if (cur.semi && !["side", "lips"].includes(view)) {
      returnView = view;
      look("side", true);
    } else if (!cur.semi && returnView) {
      look(returnView, true);
      returnView = null;
    }
    changed();
    tell(wasPlaying ? "" : howToMove(before, no, cur.semi));
    wake();
  }

  async function play(id) {
    if (plan?.id === id) {
      stop();
      return;
    }
    const here = stage.hold(cur.from, cur.to, cur.u);
    stop();
    Object.assign(cur, { from: here, to: here, u: 0 });
    const audible = await app.wakeAudio();
    const semitones = id === "chroma";
    const all = state.chartRange === "all";
    const [from, to] = all ? [1, 22] : SPANS[state.chartRange];
    // 구간을 고르면 '도레미파솔라시도'를 올라갔다 내려오고, 전체면 1번부터 22번까지 올라간다
    const notes = scaleNotes(from, Math.min(22, all ? to : from + 7), { semitones, back: !all && !semitones });
    const lead = calm ? 0.1 : 0.55;
    plan = { id, ...build(notes, { bpm: semitones ? 88 : 100 }), lead, start: now() + lead, next: 0, audible, shown: null, from: here };
    tell(semitones ? "흰건반 음은 옮기고, 검은건반 음은 기울여요." : "입술은 거의 그대로이고 두 손이 악기를 옮겨요.");
    paintActions();
    wake();
  }

  function stop() {
    const midway = !!(plan || move);
    plan = null;
    move = null;
    ring = null;
    cur.glow = null;
    app.stopAllAudio();
    if (!midway) return;
    // 옮기던 중에 멈췄으면 지금 음의 자리에 맞춘다
    rest();
    paintActions();
    draw();
  }

  /* ---------- 시점 ---------- */
  function mixView(a, b, u) {
    const out = { ...b };
    for (const key of ["el", "dist", "w", "h", "follow"]) out[key] = (a[key] ?? b[key]) + ((b[key] ?? 0) - (a[key] ?? b[key] ?? 0)) * u;
    out.az = a.az + ((((b.az - a.az + 540) % 360) + 360) % 360 - 180) * u;
    out.at = b.at.map((v, i) => a.at[i] + (v - a.at[i]) * u);
    return u >= 1 ? { ...b } : out;
  }
  function look(name, auto = false) {
    if (!auto) returnView = null;
    view = name;
    const to = { ...VIEWS[name] };
    const jump = calm || !to.at || !camera.at || to.onePipe || camera.onePipe;
    if (jump) {
      camera = to;
      cameraMove = null;
      draw();
    } else {
      cameraMove = { t: 0, from: { ...camera }, to };
      wake();
    }
    root.querySelectorAll("[data-view]").forEach((button) => {
      const on = button.dataset.view === name;
      button.classList.toggle("is-active", on);
      button.setAttribute("aria-pressed", String(on));
    });
  }

  /* ---------- 글과 단추 ---------- */
  const tell = (text) => {
    // 좌우 반전 악기는 두 손의 일이 서로 바뀐다
    const name = state.mirrored ? { right: "left", left: "right" }[view] ?? view : view;
    say.textContent = text || VIEW_NOTES[name];
  };
  function howToMove(before, no, semi) {
    if (semi) return "위쪽은 입술에 두고 아래쪽을 앞으로 내밀어요.";
    const cm = Math.abs(pipeOf(no).s - pipeOf(before).s);
    if (no === before) return "같은 관이라 두 손은 그대로 있어요.";
    const higher = no > before;
    const toRight = higher !== state.mirrored;
    return `${higher ? "높은" : "낮은"} 쪽 ${Math.abs(no - before)}칸: 악기를 내 ${toRight ? "오른쪽" : "왼쪽"}으로 ${cm.toFixed(1)}cm`;
  }

  function paintKeys() {
    const whole = state.chartRange === "all";
    const groups = whole ? Object.keys(SPANS) : [state.chartRange];
    const ordered = state.mirrored ? [...groups].reverse() : groups;
    const keys = find(".h3-keys");
    keys.classList.toggle("is-whole", whole);
    keys.style.setProperty("--groups", state.mirrored ? "8fr 7fr 7fr" : "7fr 7fr 8fr");
    keys.innerHTML = ordered
      .map((id) => {
        const [from, to] = SPANS[id];
        const list = Array.from({ length: to - from + 1 }, (_, i) => pipeOf(from + i));
        if (state.mirrored) list.reverse();
        const buttons = list.map((pipe) => `<button class="h3-key" type="button" data-no="${pipe.no}" aria-label="${pipe.no}번 관, ${pipe.kr}, ${pipe.note}">${app.pipeLabelHtml(pipe)}</button>`);
        return `<div class="h3-group" style="--count:${list.length}">${buttons.join("")}</div>`;
      })
      .join("");
    find(".h3-ranges").innerHTML = Object.entries(app.rangeLabels)
      .map(([id, name]) => `<button type="button" class="${state.chartRange === id ? "is-active" : ""}" data-range="${id}" aria-pressed="${state.chartRange === id}">${name}</button>`)
      .join("");
    markKey();
  }
  function markKey() {
    root.querySelectorAll(".h3-key").forEach((key) => {
      const on = Number(key.dataset.no) === cur.no;
      key.classList.toggle("is-on", on && !cur.semi);
      key.classList.toggle("is-terra", on && cur.semi);
      key.setAttribute("aria-pressed", String(on));
    });
  }
  function paintActions() {
    const names = { scale: "도레미", chroma: "반음계" };
    root.querySelectorAll("[data-play]").forEach((button) => {
      const on = plan?.id === button.dataset.play;
      button.innerHTML = on ? "■ 멈추기" : `<span>▶ ${names[button.dataset.play]}<span class="h3-long"> 연주</span></span>`;
      button.setAttribute("aria-pressed", String(on));
    });
    const tilt = find("[data-tilt]");
    tilt.classList.toggle("is-on", cur.semi);
    tilt.setAttribute("aria-pressed", String(cur.semi));
    tilt.setAttribute("aria-disabled", String(!canTilt(cur.no)));
  }
  /** 고른 음이 바뀌었을 때: 단추, 정보 카드, 화면 읽기 설명을 함께 바꾼다 */
  function changed() {
    markKey();
    paintActions();
    const sound = tone(cur.no, cur.semi);
    box.setAttribute("aria-label", `두 손으로 쥔 팬플룻. ${cur.no}번 관을 입술에 ${cur.semi ? "대고 기울여" : "대고"} ${sound.kr} 소리를 내는 자세. 화살표 키로 돌려 볼 수 있어요.`);
    app.onChange(cur.no, cur.semi, !!plan);
  }

  /* ---------- 누르기 ---------- */
  find(".h3-keys").addEventListener("click", (event) => {
    const key = event.target.closest(".h3-key");
    if (key) select(Number(key.dataset.no));
  });
  find(".h3-ranges").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    state.chartRange = button.dataset.range;
    paintKeys();
  });
  find(".h3-views").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    look(button.dataset.view);
    tell("");
  });
  find(".h3-actions").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.play) play(button.dataset.play);
    else if (canTilt(cur.no)) select(cur.no, !cur.semi);
    else tell("도와 파는 바로 아래 관이 반음이라 기울이지 않아요.");
  });

  // 무대: 옆으로 끌면 돌아가고, 관을 누르면 그 음을 낸다
  let press = null;
  box.addEventListener("pointerdown", (event) => {
    press = { x: event.clientX, y: event.clientY, moved: 0 };
  });
  box.addEventListener("pointermove", (event) => {
    if (!press) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    press.moved += Math.abs(dx) + Math.abs(dy);
    if (press.moved < 7) return;
    press.x = event.clientX;
    press.y = event.clientY;
    box.setPointerCapture?.(event.pointerId);
    rotate(-dx * 0.4, dy * 0.3);
  });
  box.addEventListener("pointerup", (event) => {
    if (press && press.moved < 7 && drawn) {
      const area = box.getBoundingClientRect();
      const no = drawn.pick(event.clientX - area.left, event.clientY - area.top);
      if (no) {
        if (state.chartRange !== "all" && rangeOf(no) !== state.chartRange) {
          state.chartRange = rangeOf(no);
          paintKeys();
        }
        select(no);
      }
    }
    press = null;
  });
  box.addEventListener("pointercancel", () => {
    press = null;
  });
  box.addEventListener("keydown", (event) => {
    const by = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] }[event.key];
    if (!by) return;
    event.preventDefault();
    rotate(...by);
  });
  function rotate(az, el) {
    cameraMove = null;
    camera = { ...camera, az: camera.az + az * (state.mirrored ? -1 : 1), el: Math.max(-12, Math.min(80, camera.el + el)) };
    if (!running) draw();
  }

  const resized = new ResizeObserver(() => {
    if (!running) draw();
  });
  resized.observe(box);
  const seen = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (!onScreen) return;
    if (busy()) wake();
    else draw();
  });
  seen.observe(box);
  const whenHidden = () => {
    if (document.hidden && plan) stop();
  };
  document.addEventListener("visibilitychange", whenHidden);
  // 3D 화면이 꺼지면 앱이 새로 만듭니다. 이 화면이 붙들고 있던 것은 놓아 줍니다.
  let gone = false;
  stage.canvas.addEventListener("webglcontextlost", () => {
    gone = true;
    stop();
    resized.disconnect();
    seen.disconnect();
    document.removeEventListener("visibilitychange", whenHidden);
    app.onLost();
  });

  /** 앱 설정(표기, 좌우 반전, 구간)이 바뀌었거나 화면에 다시 붙였을 때 */
  function sync() {
    if (state.selectedPipeNo !== cur.no && !plan) {
      // 그림 운지표에서 다른 관을 고르고 돌아온 경우: 소리 없이 그 자리로
      move = null;
      Object.assign(cur, { no: state.selectedPipeNo, semi: false });
      rest();
    }
    paintKeys();
    changed();
    tell("");
    if (!running) draw();
  }

  look("front", true);
  // 가만히 있을 때도 이따금 눈을 깜박인다(느린 기기와 '동작 줄이기'에서는 하지 않는다)
  function blinkLater() {
    window.setTimeout(() => {
      if (gone) return;
      if (quality === 0 && onScreen && root.isConnected && !document.hidden && !camera.on && !camera.noFace) {
        wink = { t: 0 };
        wake();
      }
      blinkLater();
    }, nextBlink() * 1000);
  }
  if (!calm) blinkLater();
  // 첫 화면을 그리는 데 오래 걸리는 기기는 처음부터 가볍게 움직인다
  function measure() {
    const start = performance.now();
    draw();
    const cost = performance.now() - start;
    quality = cost > 90 ? 2 : cost > 40 ? 1 : 0;
  }
  return {
    element: root,
    sync,
    stop,
    measure,
    select,
    play,
    look,
    stage,
    /** 시험할 때 들여다보는 지금 상태 */
    peek: () => ({ ...cur, view, quality, playing: plan?.id ?? null, moving: busy() }),
  };
}
