// 팬플룻 연주자를 음 a에서 음 b로 t(0~1)만큼 옮긴 순간의 악기 자리와 고개.
// 쓰는 법(three.js): PF_Player_App.glb(또는 PF_Player_stage4.glb)를 불러와 PF_Player 노드의 userData.notes에서 두 음을 고른다.
//   1) 두 음의 동작을 AnimationMixer로 겹쳐 t만큼 섞는다. 입술, 고개, 두 손은 이것으로 맞는다.
//   2) InstrumentMount의 자리만 아래 값으로 바꾼다. 악기가 휜 줄을 따라 미끄러지고, 가운데에서 앞쪽 아래로 조금 내려갔다가 돌아온다.
//      const p = movePose(notes[i], notes[j], t); mount.position.copy(p.position); mount.quaternion.copy(p.quaternion);
//   3) 눈을 깜박이려면 Head의 모프 '깜박임'에 lid(깜박임을 시작한 뒤 흐른 초)를 넣는다. 0이면 내리깐 눈, 1이면 감은 눈이다.
//      head.morphTargetInfluences[head.morphTargetDictionary['깜박임']] = lid(now - blinkStart); 다음 깜박임까지 nextBlink()초 쉰다.
//   손은 InstrumentMount 밑에 있어 함께 따라온다. 이웃한 음은 0.26초쯤, t는 천천히 시작해 천천히 끝나게(t*t*(3-2*t)) 넣는다.
import { Matrix4, Quaternion, Vector3 } from './vendor/three.module.min.js';
const RAD = Math.PI / 180, R = 286, NOD = 2.5, C0 = new Vector3(0, -44, 95), NP = new Vector3(0, -80, 2), O = new Vector3(0, 4.4, 3.8); // mm. R: 관 줄이 휜 반지름, NOD: 고개 숙임(도), NP: 고개가 도는 목 자리
const rx = (d) => new Matrix4().makeRotationX(d * RAD), ry = (d) => new Matrix4().makeRotationY(d * RAD), tr = (x, y, z) => new Matrix4().makeTranslation(x, y, z), mix = (a, b, t) => a + (b - a) * t, clamp01 = (v) => Math.min(1, Math.max(0, v));
/** 옮기는 동안 악기를 앞쪽 아래로 내리는 양(mm). 이웃 관 2.0, 멀리 뛸수록 5.4까지, 기울기가 35° 바뀌면 3.4.
 *  섞인 입술이 관을 파고들 만큼을 메우는 값이라, 입술과 관이 실제로 벌어지는 틈은 이웃한 음에서 1mm 안팎(최대 1.4), 멀리 뛰면 최대 5mm다 */
export function moveLift(a, b, t) {
  const ds = Math.abs(a.s - b.s), far = clamp01((ds - 20) / 120), L = Math.max(2.0 * Math.min(1, ds / 12) + 3.4 * far, 3.4 * Math.abs(a.tilt - b.tilt) / 35);
  return L * (1 - Math.abs(1 - 2 * t) ** (5 + 8 * far));
}
/** 고개 자리와 방향: 얼굴 좌표(원점 = 부는 관의 앞 테)에서 세계로(mm) */
export function faceMatrix(off, yaw) {
  const v = C0.clone().sub(NP).applyMatrix4(rx(NOD)).applyMatrix4(ry(-yaw)).add(NP).sub(C0).add(O);
  return tr(v.x, v.y, v.z).multiply(ry(-yaw)).multiply(tr(0, -off[0], -off[1]));
}
/** a, b: notes의 칸(s, od: mm, tilt, yaw: 도, off: mm). 준비 자세는 down, fwd(mm)도 가진다 */
export function movePose(a, b, t) {
  const k = (q) => mix(a[q] ?? 0, b[q] ?? 0, t), lift = moveLift(a, b, t), tilt = k('tilt'), yaw = k('yaw'), face = faceMatrix([mix(a.off[0], b.off[0], t), mix(a.off[1], b.off[1], t)], yaw);
  const away = new Vector3(0, -(lift * 0.6 + k('down')), 0).applyMatrix4(rx(-tilt)), inst = rx(-tilt).multiply(tr(0, 0, k('od') / 2 - R)).multiply(ry(-k('s') / R / RAD)).multiply(tr(0, 0, R));
  const m = face.clone().multiply(tr(away.x, away.y, away.z + lift * 0.8 + k('fwd'))).multiply(inst);
  return { position: new Vector3().setFromMatrixPosition(m).multiplyScalar(0.001), quaternion: new Quaternion().setFromRotationMatrix(m), head: new Quaternion().setFromRotationMatrix(ry(-yaw).multiply(rx(NOD))), face, lift };
}
/** 눈꺼풀: 0.07초에 감고 0.03초 머문 뒤 0.15초에 뜬다. s는 깜박임을 시작한 뒤 흐른 초 */
export function lid(s) {
  if (s <= 0 || s >= 0.25) return 0;
  const e = (v) => v * v * (3 - 2 * v);
  return s < 0.07 ? e(s / 0.07) : s < 0.1 ? 1 : 1 - e((s - 0.1) / 0.15);
}
/** 다음 깜박임까지 쉬는 시간(초). 고르지 않게 3~6초 */
export const nextBlink = () => 3 + 3 * Math.random();
