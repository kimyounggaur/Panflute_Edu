// 3D 무대: 연주자 모형(머리, 팬플룻, 두 손)을 불러와 조명과 카메라를 놓는다. 자세를 옮기는 계산은 pf_player.js와 pf_move.js가 한다.
// 몸통과 입의 자리는 그대로이고, 두 손에 쥔 팬플룻이 휜 줄을 따라 옮겨 와 그 음의 관을 입술에 댄다. 고개는 관 쪽으로 조금 돈다.
// 반음은 위쪽을 입술에 둔 채 악기 아래쪽을 앞(몸에서 먼 쪽)으로 기울인다. 각도는 관마다 다르고 모형에 들어 있다.
// 단위는 m, +x가 연주자의 왼쪽, +y가 위, +z가 관객 쪽.
import * as THREE from "./vendor/three.module.min.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";
import { loadPanflute } from "./pf_player.js";

const RAD = Math.PI / 180;
/** 받는 동안 진행률을 셈하는 데 쓰는 모형 파일 크기(byte). 시험이 실제 파일과 견준다. */
export const MODEL_BYTES = 6922456;
/** 옮기던 중에 다른 음을 고르면, 그 순간의 모습을 이 이름으로 잡아 두고 거기서 이어 간다 */
const HELD = "~";

/**
 * 보는 방향. az: 옆으로 도는 각도(0 = 관객, 180 = 연주자), el: 올려다보는 높이, at: 바라보는 점, w와 h: 화면에 담을 크기(m)
 * follow: 좁은 화면에서 악기를 따라가는 정도. 화면이 넓으면 얼굴을 가운데에 두고 악기만 움직인다.
 */
export const VIEWS = {
  front: { az: 0, el: 5, dist: 1.6, at: [0, -0.118, -0.02], w: 0.6, h: 0.67, follow: 0.62 },
  player: { az: 180, el: 44, dist: 1.2, at: [0, -0.19, 0], w: 0.53, h: 0.46, follow: 0.8, noFace: true },
  side: { az: 68, el: 6, dist: 1.5, at: [0, -0.115, 0.01], w: 0.55, h: 0.67, follow: 1 },
  right: { az: 6, el: 8, dist: 0.9, on: "right", w: 0.2, h: 0.2 },
  left: { az: -9, el: 12, dist: 0.9, on: "left", w: 0.21, h: 0.21 },
  lips: { az: 95, el: 11, dist: 0.6, on: "mouth", w: 0.124, h: 0.104, noHands: true, onePipe: true },
};

async function download(url, onRatio) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`PF_Player_App.glb ${response.status}`);
  if (!response.body?.getReader) return response.arrayBuffer();
  const reader = response.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onRatio(Math.min(1, got / MODEL_BYTES));
  }
  return new Blob(parts).arrayBuffer();
}

export async function createStage({ onProgress } = {}) {
  const buffer = await download(new URL("./assets/PF_Player_App.glb", import.meta.url), (ratio) => onProgress?.(ratio * 0.9));
  const player = await loadPanflute(buffer);
  player.autoBlink = false;
  onProgress?.(0.95);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.setClearColor(0, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
  scene.environmentIntensity = 0.42;
  pmrem.dispose();
  // 앞에서 비추는 큰 빛(그림자), 왼손 쪽을 밝히는 약한 빛, 머리 윤곽을 살리는 뒤쪽 빛
  const lamp = (color, power, x, y, z) => {
    const light = new THREE.DirectionalLight(color, power);
    light.position.set(x, y, z);
    scene.add(light, light.target);
    return light;
  };
  const sun = lamp("#fff1df", 2.4, -0.62, 0.55, 0.95);
  lamp("#dfeaff", 0.7, 0.85, 0.1, 0.5);
  lamp("#fff0e0", 0.95, 0.35, 0.5, -0.9);
  const small = Math.min(window.screen.width, window.screen.height) < 700;
  sun.target.position.set(0, -0.16, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.0014;
  Object.assign(sun.shadow.camera, { left: -0.46, right: 0.46, top: 0.34, bottom: -0.46, near: 0.3, far: 2.2 });

  const world = new THREE.Group(); // 좌우 반전은 이 묶음을 뒤집는다
  world.add(player.object);
  scene.add(world);

  /* ---------- 모형에서 자주 쓰는 마디 ---------- */
  const notes = player.info.notes;
  const keys = new Map(notes.map((note) => [note.en, note.kr])); // "C#4" -> "도#4"
  const key = (name) => keys.get(name) ?? name;
  const pipes = []; // 관 번호 - 1 -> { node, meshes, od(m) }
  const meshes = []; // 누른 관을 찾을 때 살피는 것
  for (const note of notes) {
    if (note.semi) continue;
    const node = player.pipe(note.kr);
    const parts = [];
    node.traverse((part) => {
      if (!part.isMesh) return;
      part.material = part.material.clone(); // 빛나게 할 관만 따로 칠할 수 있게
      part.userData.no = note.pipe;
      parts.push(part);
      meshes.push(part);
    });
    pipes[note.pipe - 1] = { node, meshes: parts, od: note.od / 1000 };
  }
  const band = player.object.getObjectByName("Band");
  const touches = { right: [], left: [] };
  const wrists = { right: player.object.getObjectByName("R_wrist"), left: player.object.getObjectByName("L_wrist") };
  for (const finger of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
    touches.right.push(player.object.getObjectByName(`Touch_R_${finger}`));
    touches.left.push(player.object.getObjectByName(`Touch_L_${finger}`));
  }
  const normalMaps = new Map(); // 좌우를 뒤집으면 요철의 위아래도 함께 뒤집어야 한다
  player.object.traverse((part) => {
    if (part.isMesh && part.material.normalMap) normalMaps.set(part.material, part.material.normalScale.y);
  });

  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.085, 10, 48), new THREE.MeshStandardMaterial({ emissiveIntensity: 0.35, roughness: 0.4 }));
  ring.rotation.x = Math.PI / 2;
  ring.visible = false;

  /**
   * 지금 자세. from 음에서 to 음으로 u(0~1)만큼 옮긴 모습이다. 음 이름은 "C4", "C#4" …
   * mirror: 긴 관을 왼손이 쥐는 악기, focus: 입술 시점에서 남길 관, glow: { no, color, k } 테를 두를 관,
   * light: 느린 기기에서 움직이는 동안 그림자를 끈다
   */
  const pose = { from: "C4", to: "C4", u: 0, mirror: false, focus: 1, glow: null, light: false };
  let posed = "";
  let lit = null; // 빛을 넣어 둔 관

  const noteOf = (name) => player.notes.get(key(name));
  const between = (field, index) => {
    const read = (note) => (index === undefined ? note[field] ?? 0 : note[field][index]);
    const a = read(noteOf(pose.from));
    return a + (read(noteOf(pose.to)) - a) * pose.u;
  };

  /** 지금 모습의 이름. 두 음 사이에 있으면 그 모습을 잡아 두고 임시 이름을 돌려준다. */
  function hold(from, to, u) {
    if (from === to || u <= 0) return from;
    if (u >= 1) return to;
    player.pose(key(from), key(to), u);
    const a = noteOf(from);
    const b = noteOf(to);
    const mix = (x, y) => (x ?? 0) + ((y ?? 0) - (x ?? 0)) * u;
    const held = { pipe: (u < 0.5 ? a : b).pipe, off: [mix(a.off[0], b.off[0]), mix(a.off[1], b.off[1])] };
    for (const field of ["s", "od", "tilt", "yaw", "down", "fwd"]) held[field] = mix(a[field], b[field]);
    player.notes.set(HELD, held);
    player.poses.set(HELD, player.targets.map(({ node, turn }) => (turn ? node.quaternion.clone() : Array.from(node.morphTargetInfluences))));
    posed = "";
    return HELD;
  }

  function setMirror() {
    const sign = pose.mirror ? -1 : 1;
    if (world.scale.x === sign) return;
    world.scale.x = sign;
    for (const [material, y] of normalMaps) material.normalScale.y = y * sign;
  }

  function paintGlow() {
    const glow = pose.glow && pose.glow.k > 0.02 ? pose.glow : null;
    const next = glow ? pipes[glow.no - 1] : null;
    if (lit && lit !== next) lit.meshes.forEach((mesh) => mesh.material.emissive.setScalar(0));
    lit = next;
    ring.visible = !!glow;
    if (!glow) return;
    if (ring.parent !== next.node) next.node.add(ring);
    ring.position.set(0, -0.0016, 0);
    const wide = next.od / 2 + 0.0003;
    ring.scale.set(wide, wide, 0.01 * (1 + glow.k * 0.6));
    ring.material.color.set(glow.color);
    ring.material.emissive.set(glow.color);
    next.meshes.forEach((mesh) => mesh.material.emissive.set(glow.color).multiplyScalar(0.2 * glow.k));
  }

  function apply() {
    setMirror();
    const now = `${pose.from} ${pose.to} ${pose.u} ${pose.mirror} ${pose.light}`;
    if (now !== posed) {
      posed = now;
      player.pose(key(pose.from), key(pose.to), pose.u);
      renderer.shadowMap.needsUpdate = !pose.light;
    }
    paintGlow();
    sun.shadow.intensity = pose.light ? 0 : 1;
    scene.updateMatrixWorld(true);
  }

  /** 숨이 나오는 입술 틈의 세계 좌표 */
  function mouth() {
    return new THREE.Vector3(0, between("off", 0) / 1000, between("off", 1) / 1000).applyMatrix4(player.faceMatrix).applyMatrix4(player.object.matrixWorld);
  }
  /** no번 관의 부는 구멍 위의 점. k = -1은 입술이 닿는 테, 0은 구멍 가운데, 1은 건너편 테 */
  function rim(no, k = 0, up = 0) {
    const pipe = pipes[no - 1];
    return pipe.node.localToWorld(new THREE.Vector3(0, up, (pipe.od / 2) * k));
  }
  /** 악기가 몸에서 기운 각도(도). 자연음은 10, 반음은 관마다 다르다. */
  const tilt = () => between("tilt");
  /** 음 이름("C4", "~" …)의 악기 자리(cm)와 기운 각도(도) */
  const spot = (name) => ({ s: noteOf(name).s / 10, tilt: noteOf(name).tilt });

  /** 손의 가운데: 악기를 누르는 다섯 점과 손목 사이 */
  function handCenter(side, out) {
    const point = new THREE.Vector3();
    out.set(0, 0, 0);
    for (const touch of touches[side]) out.add(touch.getWorldPosition(point));
    return out.multiplyScalar(0.2).lerp(wrists[side].getWorldPosition(point), 0.3);
  }

  function cameraFor(view, w, h) {
    let preset = view;
    let side = view.on;
    // 좌우를 뒤집으면 화면에서 오른손이던 것이 왼손이 된다. 단추 이름에 맞는 손을 비춘다.
    if (pose.mirror && (side === "right" || side === "left")) {
      const other = side === "right" ? "left" : "right";
      // 끌어서 돌린 만큼은 그대로 두고, 기본 방향만 다른 손의 것을 쓴다
      preset = { ...view, az: view.az - VIEWS[side].az + VIEWS[other].az, el: view.el - VIEWS[side].el + VIEWS[other].el };
      side = other;
    }
    const az = preset.az * RAD * (pose.mirror ? -1 : 1);
    const el = preset.el * RAD;
    const direction = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const target = new THREE.Vector3();
    if (side === "mouth") target.copy(mouth()).y -= 0.004;
    else if (side) handCenter(side, target);
    else {
      const room = Math.max(0, Math.min(1, (1.9 - w / h) / 0.7)); // 화면이 넓을수록 0: 카메라가 악기를 따라가지 않는다
      target.set(...view.at);
      target.x += player.mount.getWorldPosition(new THREE.Vector3()).x * (view.follow ?? 0) * room;
    }
    const need = Math.max(view.h, (view.w * h) / w);
    const camera = new THREE.PerspectiveCamera((2 * Math.atan(need / 2 / view.dist)) / RAD, w / h, 0.02, 6);
    camera.position.copy(target).addScaledVector(direction, view.dist);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return camera;
  }

  let parts = "";
  function show(view) {
    const next = `${!view.noFace} ${!view.noHands} ${view.onePipe ? pose.focus : 0}`;
    if (next === parts) return;
    parts = next;
    player.show("머리", !view.noFace);
    player.show("오른손", !view.noHands);
    player.show("왼손", !view.noHands);
    pipes.forEach((pipe, i) => {
      pipe.node.visible = !view.onePipe || i === pose.focus - 1;
    });
    band.visible = !view.onePipe;
    renderer.shadowMap.needsUpdate = !pose.light;
  }

  let size = "";
  /** view를 w x h 크기로 그린다. 돌려받은 project로 3D 점의 화면 자리를, pick으로 누른 관을 찾는다. */
  function render(view, { w, h, dpr = 1 }) {
    if (!w || !h) return null;
    if (size !== `${w} ${h} ${dpr}`) {
      size = `${w} ${h} ${dpr}`;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
    }
    show(view);
    const camera = cameraFor(view, w, h);
    renderer.render(scene, camera);

    const flat = new THREE.Vector3();
    const ray = new THREE.Raycaster();
    return {
      project(at) {
        flat.copy(at).project(camera);
        return { x: ((flat.x + 1) / 2) * w, y: ((1 - flat.y) / 2) * h };
      },
      pick(x, y) {
        ray.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), camera);
        return ray.intersectObjects(meshes.filter((mesh) => pipes[mesh.userData.no - 1].node.visible), false)[0]?.object.userData.no ?? null;
      },
    };
  }

  /** 눈꺼풀. 0 = 내리깐 눈, 1 = 감은 눈 */
  const blink = (k) => player.blink(k);

  apply();
  await renderer.compileAsync(scene, cameraFor(VIEWS.front, 1, 1));
  // 큰 그림들을 그래픽 장치에 미리 올려, 첫 화면을 그릴 때 걸리는 시간이 튀지 않게 한다
  render(VIEWS.front, { w: 64, h: 64, dpr: 1 });
  onProgress?.(1);
  return { THREE, canvas: renderer.domElement, pose, apply, render, hold, mouth, rim, tilt, spot, blink, player };
}
