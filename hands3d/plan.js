// 연주 계획: 음 목록 -> 시각표 -> 그 순간에 어느 음에서 어느 음으로 얼마나 옮겼는지.
// 연주자 모형이나 화면을 모르는 층이라, 모형을 바꿔도 이 파일은 그대로 쓴다.
import { PIPES } from "./panflute.js";

const SEMITONE_RATIO = 1.0594631;
// 기울이면 반음 아래 소리가 나는 관. 도와 파 관은 반음 아래에 시와 미 관이 따로 있어 기울이지 않는다.
const LOWERED = {
  D: { kr: "도#", en: "C#" },
  E: { kr: "레#", en: "D#" },
  G: { kr: "파#", en: "F#" },
  A: { kr: "솔#", en: "G#" },
  B: { kr: "라#", en: "A#" },
};
const NATURAL_ABOVE = { C: "D", D: "E", F: "G", G: "A", A: "B" };

export const pipeOf = (no) => PIPES[no - 1];
export const canTilt = (no) => pipeOf(no).note[0] in LOWERED;

/** 관 번호와 기울임 여부로 소리 나는 음을 구한다 */
export function tone(no, semi = false) {
  const pipe = pipeOf(no);
  if (!semi || !canTilt(no)) return { kr: pipe.kr, note: pipe.note, freq: pipe.freq };
  const name = LOWERED[pipe.note[0]];
  return { kr: name.kr, note: name.en + pipe.note.at(-1), freq: Number((pipe.freq / SEMITONE_RATIO).toFixed(2)) };
}

/** "C#4" -> { no: 2, semi: true } */
export function placeOf(note) {
  const semi = note.includes("#");
  const natural = semi ? NATURAL_ABOVE[note[0]] + note.at(-1) : note;
  return { no: PIPES.find((pipe) => pipe.note === natural).no, semi };
}

/** from번 관부터 to번 관까지의 음. 올라간 뒤 다시 내려오려면 back, 반음도 넣으려면 semitones */
export function scaleNotes(from, to, { back = false, semitones = false } = {}) {
  const up = [];
  for (let no = from; no <= to; no += 1) {
    if (semitones && no > from && canTilt(no)) up.push(tone(no, true).note);
    up.push(pipeOf(no).note);
  }
  return back ? [...up, ...up.slice(0, -1).reverse()] : up;
}

/** 앱의 박자 규칙: 모든 음 1박, 구절 끝(ends)만 2박, 구절 사이에 반 박 쉼 */
export function build(notes, { bpm = 92, ends = [notes.length - 1], rate = 1 } = {}) {
  const beat = 60 / bpm / rate;
  let time = 0;
  const events = notes.map((note, index) => {
    const last = ends.includes(index);
    const length = last ? beat * 2 : beat;
    const event = { ...placeOf(note), index, t: time, dur: Math.min(1.1, length * 0.9) };
    time += length + (last && index < notes.length - 1 ? beat * 0.5 : 0);
    return event;
  });
  return { events, end: time };
}

export const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * k * (k * (6 * k - 15) + 10));

/** 악기를 cm만큼 옮기는 데 드는 시간(초). 멀수록 조금 길고, 기울이거나 세울 때 조금 더 든다. */
export const travel = (cm, tilting) => 0.13 + 0.02 * cm + (tilting ? 0.12 : 0);
/** 두 음 사이를 옮기는 데 드는 시간(초). a, b: { no, semi } */
export const moveTime = (a, b) => travel(Math.abs(pipeOf(a.no).s - pipeOf(b.no).s), a.semi !== b.semi);

/**
 * 시각 t의 자세. 앞 음의 소리가 잦아드는 동안 옮기고, 다음 소리가 나기 0.02초 전에 도착한다.
 * from 음에서 to 음으로 u(0~1)만큼 옮긴 모습이다. 음 이름은 "C4", "C#4" …
 */
export function poseAt(events, t) {
  let i = 0;
  while (i < events.length - 1 && events[i + 1].t <= t) i += 1;
  const a = events[i];
  const b = events[i + 1];
  const from = tone(a.no, a.semi).note;
  const sounding = t >= a.t && t < a.t + a.dur;
  const glow = sounding ? (t < a.t + 0.12 ? 1 : 0.7) * Math.min(1, (a.t + a.dur - t) / 0.2) : 0;
  let to = from;
  let u = 0;
  if (b) {
    to = tone(b.no, b.semi).note;
    const time = Math.min(moveTime(a, b), (b.t - a.t) * 0.6);
    u = ease((t - (b.t - 0.02 - time)) / time);
  }
  return { from, to, u, now: u > 0.5 && b ? b : a, glow: glow > 0.02 ? { no: a.no, semi: a.semi, k: glow } : null };
}
