// 팬플룻 연주자(웹앱용)를 three.js에서 쓰는 모듈. PF_Player_App.glb, pf_move.js와 같은 폴더에 둔다.
//
//   import { loadPanflute } from './pf_player.js';
//   const player = await loadPanflute('PF_Player_App.glb');
//   scene.add(player.object);
//   player.note('도5');                        // 그 음의 자세로 바로 바꾼다
//   player.glide('레5');                       // 0.26초 동안 옮긴다(악기를 입술에서 살짝 뗐다가 댄다)
//   player.sequence(['도5', '레5', '미5'], { step: 0.6, onNote: (name) => 소리내기(name) });
//   매 화면: player.tick(지난 초);              // 옮기기, 이어 연주하기, 저절로 깜박이기
//
// 음 이름은 '도4' '도#4' … '도7'(37음)과 '준비'. player.names에 순서대로 들어 있다. 단위는 m, 앞(관객)이 +Z.
// player.pipe(이름)은 부는 관의 마디(Object3D), player.faceMatrix는 얼굴을 따라다니는 자리(카메라를 붙일 때 쓴다).
import { Matrix4, Object3D, PropertyBinding, Quaternion, ShaderChunk } from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';
import { lid, movePose, nextBlink } from './pf_move.js';

/** src: 주소(문자열)나 ArrayBuffer. soft: 살에 빛이 스미는 효과, shadow: 그림자를 드리우고 받을지 */
export async function loadPanflute(src, { loader = new GLTFLoader(), soft = true, shadow = true } = {}) {
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = typeof src === 'string' ? await loader.loadAsync(src) : await loader.parseAsync(src, '');
  return new PanflutePlayer(gltf, { soft, shadow });
}

const PARTS = { 머리: /^(Head|Head_Still|Eye\w*|Caruncle\w*|Brows|Hair_\w+)$/, 머리카락: /^Hair_/, 악기: /^PanFlute22_C$/, 오른손: /^RightHand_Mesh$/, 왼손: /^LeftHand_Mesh$/ };

export class PanflutePlayer {
  constructor(gltf, { soft = true, shadow = true } = {}) {
    this.object = gltf.scene; this.info = null; this.object.traverse((o) => { if (!this.info && o.userData.notes) this.info = o.userData; }); this.mount = this.object.getObjectByName('InstrumentMount'); this.head = this.object.getObjectByName('J_Head');
    this.notes = new Map(this.info.notes.map((n) => [n.kr, n])); this.notes.set('준비', { ...this.info.ready, semi: false }); this.names = this.info.notes.map((n) => n.kr); this.faceMatrix = new Matrix4(); this.autoBlink = true;
    // 음마다의 동작에서 첫 순간의 값만 꺼내 둔다: 입 모양(모프), 고개, 두 손과 손목의 회전
    const targets = new Map(); this.poses = new Map();
    for (const clip of gltf.animations) {
      if (!this.notes.has(clip.name)) continue; const row = [];
      for (const k of clip.tracks) {
        const { nodeName, propertyName } = PropertyBinding.parseTrackName(k.name), node = PropertyBinding.findNode(this.object, nodeName); if (!node || propertyName === 'position' || node === this.mount) continue;
        const id = node.uuid + propertyName; if (!targets.has(id)) targets.set(id, { node, turn: propertyName === 'quaternion', i: targets.size }); const v = Array.from(k.values.slice(0, k.getValueSize())); row[targets.get(id).i] = propertyName === 'quaternion' ? new Quaternion(...v) : v;
      }
      this.poses.set(clip.name, row);
    }
    this.targets = [...targets.values()]; this.lids = []; const seen = new Set();
    this.object.traverse((o) => {
      if (!o.isMesh) return; const m = o.material, clear = m.transparent; o.frustumCulled = false; o.castShadow = shadow && !clear && !/Hair_Fine|Lid/.test(m.name); o.receiveShadow = shadow; if (m.map) m.map.anisotropy = 4;
      const b = o.morphTargetDictionary?.['깜박임']; if (b !== undefined) this.lids.push([o, b]);
      if (soft && /Skin/.test(m.name) && !seen.has(m)) { softSkin(m); seen.add(m); }
    });
    this.state = { a: '도5', b: '도5', t: 0 }; this.move = null; this.list = null; this.wink = { at: -1, wait: 1.5, k: 0 }; this.note('도5');
  }
  /** 음 a와 b 사이, t(0~1)만큼 옮긴 순간의 모습 */
  pose(a, b = a, t = 0) {
    const A = this.poses.get(a), B = this.poses.get(b); if (!A || !B) throw new Error('없는 음: ' + (A ? b : a));
    for (const { node, turn, i } of this.targets) { if (turn) node.quaternion.copy(A[i]).slerp(B[i], t); else for (let k = 0, w = node.morphTargetInfluences; k < w.length; k++) w[k] = A[i][k] * (1 - t) + B[i][k] * t; }
    const p = movePose(this.notes.get(a), this.notes.get(b), t); this.mount.position.copy(p.position); this.mount.quaternion.copy(p.quaternion); this.head.quaternion.copy(p.head);
    const e = this.faceMatrix.copy(p.face).elements; e[12] *= 0.001; e[13] *= 0.001; e[14] *= 0.001; this.state = { a, b, t }; this.blink(this.wink.k); return this;
  }
  /** 바로 그 음으로 */
  note(name) { this.move = this.list = null; return this.pose(name); }
  /** 지금 음에서 name으로 sec초 동안 옮긴다. 멀리 뛸 때는 sec를 0.5쯤으로 늘린다 */
  glide(name, sec = 0.26) { const from = this.state.t < 0.5 ? this.state.a : this.state.b; this.list = null; if (from === name) return this.note(name); this.move = { from, to: name, sec, s: 0 }; return this; }
  /** 음 여러 개를 이어 연주한다. step: 한 음의 길이(초), move: 그 가운데 옮기는 시간 */
  sequence(list, { step = 0.6, move = 0.26, onNote, onEnd } = {}) { this.move = null; this.list = { list, step, move: Math.min(move, step * 0.8), onNote, onEnd, s: 0, i: -1, from: this.state.t < 0.5 ? this.state.a : this.state.b, lead: 0.4 }; return this; }
  stop() { if (this.move) this.pose(this.move.to); this.move = this.list = null; return this; }
  /** 눈꺼풀. 0 = 내리깐 눈, 1 = 감은 눈 */
  blink(k) { this.wink.k = k; for (const [o, i] of this.lids) o.morphTargetInfluences[i] = k; return this; }
  blinkNow() { this.wink.at = 0; return this; }
  /** 부위를 켜고 끈다. part: '머리' '머리카락' '악기' '오른손' '왼손' */
  show(part, on = true) { const re = PARTS[part]; if (!re) throw new Error('없는 부위: ' + part); this.object.traverse((o) => { if (re.test(o.name)) o.visible = on; }); return this; }
  pipe(name) { const n = this.notes.get(name), want = `Pipe_${String(n.pipe).padStart(2, '0')}_`; let o = null; this.mount.traverse((q) => { if (!o && q instanceof Object3D && q.name.startsWith(want)) o = q; }); return o; }
  get busy() { return !!(this.move || this.list || this.wink.at >= 0); }
  /** 지난 시간(초)만큼 흐르게 한다. 바뀐 것이 있으면 true */
  tick(dt) {
    let changed = false; const ease = (t) => t * t * (3 - 2 * t), w = this.wink;
    if (w.at >= 0) { w.at += dt; w.k = lid(w.at); if (w.at >= 0.25) { w.at = -1; w.k = 0; w.wait = nextBlink(); } this.blink(w.k); changed = true; } else if (this.autoBlink && (w.wait -= dt) <= 0) w.at = 0;
    if (this.move) { const m = this.move; m.s += dt; const t = Math.min(1, m.s / m.sec); if (t >= 1) { this.move = null; this.pose(m.to); } else this.pose(m.from, m.to, ease(t)); return true; }
    if (this.list) {
      const q = this.list; q.s += dt; const s = q.s - q.lead; if (s < 0) { this.pose(q.from, q.list[0], q.from === q.list[0] ? 0 : ease(q.s / q.lead)); return true; }
      const i = Math.floor(s / q.step); if (i !== q.i && i < q.list.length) { q.i = i; q.onNote?.(q.list[i], i); } if (i >= q.list.length) { const e = q.onEnd; this.list = null; this.pose(q.list.at(-1)); e?.(); return true; }
      const u = s - i * q.step, r = i < q.list.length - 1 ? Math.max(0, (u - (q.step - q.move)) / q.move) : 0; this.pose(q.list[i], q.list[Math.min(i + 1, q.list.length - 1)], ease(Math.min(1, r))); return true;
    }
    return changed;
  }
  dispose() { this.object.traverse((o) => { if (!o.isMesh) return; o.geometry.dispose(); for (const v of Object.values(o.material)) if (v?.isTexture) v.dispose(); o.material.dispose(); }); this.object.removeFromParent(); }
}

/** 살에 빛이 스며 그늘의 가장자리가 붉게 번지게 한다. three.js 판이 달라 끼울 자리를 못 찾으면 보통 재질로 남는다 */
export function softSkin(m) {
  const at = 'vec3 irradiance = dotNL * directLight.color;', src = ShaderChunk.lights_physical_pars_fragment; m.envMapIntensity = 0.9; if (!src.includes(at)) return m;
  const soft = src.replace(at, 'float rawNL = dot( geometryNormal, directLight.direction ); vec3 wrapC = vec3( 0.32, 0.12, 0.07 ); vec3 irradiance = clamp( ( vec3( rawNL ) + wrapC ) / ( ( 1.0 + wrapC ) * ( 1.0 + wrapC ) ), 0.0, 1.0 ) * directLight.color;');
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n vec3 eyeV = normalize( vViewPosition ); normal = normalize( normal + eyeV * max( 0.0, 0.2 - dot( normal, eyeV ) ) );').replace('#include <lights_physical_pars_fragment>', soft); }; m.customProgramCacheKey = () => 'panflute-soft-skin'; return m;
}
