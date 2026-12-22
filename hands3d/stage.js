// 3D 무대: 입은 그 자리에 있고, 두 손에 쥔 팬플룻이 원을 따라 옆으로 옮겨 와 그 음의 관을 입술에 댄다.
// 반음은 위쪽을 입술에 둔 채 악기 아래쪽을 앞(몸에서 먼 쪽)으로 기울인다.
// 세계 좌표의 원점은 아랫입술 바로 아래, 관 테가 가볍게 닿는 점이다. 관객 쪽이 +z, 연주자의 오른쪽이 -x, 단위는 cm.
import * as THREE from "./vendor/three.module.min.js";
import { buildPanflute, PIPES, R } from "./panflute.js";
import { buildHand, skinMaterial } from "./hand.js";

const RAD = Math.PI / 180;
const SLEEVE = "#2c5f52";
const smooth = THREE.MathUtils.smoothstep;

/**
 * 보는 방향. az: 옆으로 도는 각도(0 = 관객, 180 = 연주자), el: 올려다보는 높이, at: 바라보는 점, w와 h: 화면에 담을 크기(cm)
 * follow: 좁은 화면에서 악기를 따라가는 정도. 화면이 넓으면 얼굴을 가운데에 두고 악기만 움직인다.
 */
export const VIEWS = {
  front: { az: 0, el: 5, dist: 150, at: [0, -17.4, -2], w: 58, h: 51, follow: 0.62 },
  player: { az: 180, el: 44, dist: 120, at: [0, -19, 0], w: 53, h: 46, follow: 0.8, noFace: true },
  side: { az: 66, el: 6, dist: 130, at: [0, -15.6, 2], w: 53, h: 49, follow: 1 },
  right: { az: -24, el: 6, dist: 90, on: "right", w: 20, h: 20 },
  left: { az: 24, el: 8, dist: 90, on: "left", w: 21, h: 21 },
  lips: { az: 95, el: 11, dist: 60, at: [0, -0.4, 0.3], w: 12.4, h: 10.4, noHands: true, onePipe: true },
};

const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
function typed(text, ArrayType) {
  const b = bytes(text);
  return new ArrayType(b.buffer, 0, b.byteLength / ArrayType.BYTES_PER_ELEMENT);
}

/** 미리 구워 둔 주변 조명. 그림의 위 절반은 색, 아래 절반은 밝기(로그)다. */
async function loadLight(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const w = image.naturalWidth;
  const h = image.naturalHeight / 2;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h * 2;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const source = context.getImageData(0, 0, w, h * 2).data;
  const half = THREE.DataUtils.toHalfFloat;
  const out = new Uint16Array(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    const power = 2 ** ((source[(w * h + i) * 4] / 255) * 17 - 10);
    for (let k = 0; k < 3; k += 1) out[i * 4 + k] = half((source[i * 4 + k] / 255) ** 2 * power);
    out[i * 4 + 3] = half(1);
  }
  const texture = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType, THREE.CubeUVReflectionMapping);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** 얼굴은 입 둘레만 그린다. 입에서 멀어질수록 투명해져 누구의 얼굴도 되지 않는다. */
function buildMouth(data) {
  const g = new THREE.BufferGeometry();
  const n = data.count;
  const packed = typed(data.pos, Uint16Array);
  const lip = typed(data.lip, Uint8Array);
  const shade = typed(data.ao, Uint8Array);
  const position = new Float32Array(n * 3);
  const color = new Float32Array(n * 4);
  const skin = new THREE.Color("#e0ad90");
  const red = new THREE.Color("#b9695a");
  const deep = [0.46, 0.2, 0.16];
  const c = new THREE.Color();
  for (let i = 0; i < n; i += 1) {
    for (let a = 0; a < 3; a += 1) position[i * 3 + a] = data.lo[a] + (packed[i * 3 + a] / 65535) * (data.hi[a] - data.lo[a]);
    const [x, y, z] = position.subarray(i * 3);
    const light = Math.min(1, 0.12 + 0.95 * Math.pow(shade[i] / 255, 0.75));
    const away = Math.hypot(x / 1.12, (y - 0.7) / (y > 0.7 ? 0.8 : 1.05), Math.min(z, 0) * 0.55);
    c.copy(skin).lerp(red, smooth(lip[i] / 255, 0.2, 0.62) * 0.7);
    c.toArray().forEach((v, k) => (color[i * 4 + k] = v * (deep[k] + (1 - deep[k]) * light)));
    color[i * 4 + 3] = 1 - smooth(away, 3.5, 7);
  }
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(typed(data.nor, Int8Array), 3, true));
  g.setAttribute("color", new THREE.BufferAttribute(color, 4));
  g.setIndex(new THREE.BufferAttribute(typed(data.index, Uint16Array), 1));

  const face = new THREE.Mesh(
    g,
    new THREE.MeshPhysicalMaterial({
      vertexColors: true, transparent: true, roughness: 0.52, specularIntensity: 0.5,
      sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ff9d80"),
    }),
  );
  face.receiveShadow = true;
  face.renderOrder = 4;
  // 깊이만 먼저 그려 두면 겹친 면이 비쳐 보이지 않는다
  const depthOnly = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false }));
  depthOnly.renderOrder = 3;
  // 입안: 뒤집힌 면을 어둡게 칠한다
  const inside = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      vertexShader: `attribute vec4 color; varying float a;
        void main() {
          a = color.a * (1.0 - smoothstep(2.6, 4.0, distance(position, vec3(0.0, 0.7, -1.0))));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: "varying float a; void main() { gl_FragColor = vec4(0.13, 0.035, 0.028, a); }",
    }),
  );
  inside.renderOrder = 3.5;
  const root = new THREE.Group();
  root.add(depthOnly, inside, face);
  return root;
}

/** 소매: 손목 뒤를 덮고 팔꿈치 쪽으로 갈수록 사라진다. 소맷부리 안쪽은 어둡게 따로 칠한다. */
function addSleeve(hand, tint) {
  const around = 44;
  const rows = 60;
  const length = 25;
  const base = new THREE.Color(tint);
  const position = [];
  const color = [];
  const index = [];
  for (let i = 0; i <= rows; i += 1) {
    const t = i / rows;
    const d = t * length;
    const cuff = d < 2.2 ? 0.16 : 0.16 * Math.exp(-(d - 2.2) * 3);
    const loose = Math.min(1, Math.max(0, d - 2.4) / 2);
    const grow = Math.min(1, d / 8);
    const edge = i === 0 ? -0.12 : 0;
    const dark = i === 0 ? 0.5 : 1;
    for (let j = 0; j <= around; j += 1) {
      const a = (j / around) * Math.PI * 2;
      const fold = loose * (0.13 * Math.sin(-d * 0.82 + 1.5 * Math.sin(a + 0.7)) + 0.06 * Math.sin(-d * 1.9 - 1.1 * Math.cos(a * 2 + 0.4) + 2));
      const wide = 2.98 + 0.55 * grow + 0.9 * t + cuff + fold + edge;
      const thick = 2.36 + 0.85 * grow + 0.7 * t + cuff + fold + edge;
      position.push(Math.cos(a) * wide + 0.1 + 0.4 * grow, -d, Math.sin(a) * thick + 0.75 + 0.15 * grow);
      color.push(base.r * dark, base.g * dark, base.b * dark, 1 - smooth(t, 0.42, 0.96));
    }
  }
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < around; j += 1) {
      const a = i * (around + 1) + j;
      const b = a + around + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  const cuffOnly = g.clone();
  cuffOnly.setIndex(index.slice(0, around * 6 * 9));

  const cloth = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.92 }));
  const lining = new THREE.Mesh(cuffOnly, new THREE.MeshBasicMaterial({ color: "#3b4a42", vertexColors: true, transparent: true, side: THREE.BackSide }));
  cloth.receiveShadow = true;
  cloth.renderOrder = 2;
  lining.renderOrder = 1.9;
  const root = new THREE.Group();
  for (const mesh of [lining, cloth]) {
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  root.rotation.x = -Math.PI / 2; // 소매의 +y가 팔뚝의 손목 쪽(-z)을 향하게
  root.position.z = -8.3;
  hand.arm.add(root);
}

export async function createStage({ onProgress } = {}) {
  const base = new URL("./assets/", import.meta.url);
  const total = 11;
  let done = 0;
  const count = (value) => {
    done += 1;
    onProgress?.(done / total);
    return value;
  };
  const loader = new THREE.TextureLoader();
  const picture = async (name, { color = false, gray = false } = {}) => {
    const texture = await loader.loadAsync(new URL(name, base).href);
    texture.flipY = false;
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = 8;
    if (gray) texture.format = THREE.RedFormat; // 흑백 그림은 한 채널만 올려 그래픽 메모리를 1/4로 줄인다
    return count(texture);
  };
  const json = async (name) => {
    const response = await fetch(new URL(name, base));
    if (!response.ok) throw new Error(`${name} ${response.status}`);
    return count(await response.json());
  };
  const [light, handData, mouthData, color, relief, rough, tile, reed, weave] = await Promise.all([
    loadLight(new URL("env.webp", base).href).then(count),
    json("hands.json"),
    json("face.json"),
    picture("skin-color.webp", { color: true }),
    picture("skin-relief.webp", { gray: true }),
    picture("skin-rough.webp"),
    picture("skin-tile.webp"),
    picture("reed.webp", { color: true }),
    picture("weave.webp", { color: true }),
  ]);
  tile.wrapS = THREE.RepeatWrapping;
  tile.wrapT = THREE.RepeatWrapping;
  weave.wrapS = THREE.RepeatWrapping;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.94;
  renderer.setClearColor(0, 0);

  const scene = new THREE.Scene();
  scene.environment = light;
  scene.environmentIntensity = 0.62;
  const sun = new THREE.DirectionalLight("#fff0dc", 2.5);
  sun.position.set(-26, 44, 52);
  sun.target.position.set(0, -10, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 22, bottom: -48, near: 1, far: 150 });
  const behind = new THREE.DirectionalLight("#fff3e4", 1.5);
  behind.position.set(20, 40, -50);
  const fill = new THREE.DirectionalLight("#e6f0ff", 0.5);
  fill.position.set(40, 0, 30);
  scene.add(sun, sun.target, behind, fill);

  // 세계 -> 기울이기 -> 입술까지 밀기 -> 원을 따라 돌리기 -> 팬플룻과 손
  const panflute = buildPanflute({ reed, weave });
  const world = new THREE.Group();
  const tilt = new THREE.Group();
  const shift = new THREE.Group();
  const turn = new THREE.Group();
  scene.add(world);
  world.add(tilt);
  tilt.add(shift);
  shift.add(turn);
  turn.position.z = -R;
  panflute.root.position.z = R;
  turn.add(panflute.root);

  const skin = skinMaterial({ color, relief, rough, tile });
  const hands = {};
  const elbows = {};
  for (const side of ["right", "left"]) {
    const hand = buildHand(handData, side, skin);
    addSleeve(hand, SLEEVE);
    panflute.root.add(hand.root);
    hands[side] = hand;
    elbows[side] = new THREE.Vector3(...handData[side].elbow);
    if (side === "left") elbows[side].x *= -1;
  }
  const mouth = buildMouth(mouthData);
  world.add(mouth);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.085, 10, 48), new THREE.MeshStandardMaterial({ emissiveIntensity: 0.35, roughness: 0.4 }));
  ring.rotation.x = Math.PI / 2;
  panflute.root.add(ring);

  /**
   * 지금 자세. s: 입술에 온 자리(관 줄을 따라 잰 cm), tilt: 기울기(도), dip: 옮기는 동안 입술에서 떼는 정도(cm)
   * mirror: 긴 관을 왼손이 쥐는 악기, glow: { no, color, k } 테를 두를 관, light: 느린 기기에서 움직이는 동안 그림자를 끈다
   */
  const pose = { s: 0, tilt: 0, dip: 0, mirror: false, glow: null, light: false };
  const elbow = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);

  function diameterAt(s) {
    let i = 0;
    while (i < 20 && PIPES[i + 1].s < s) i += 1;
    const u = Math.max(0, Math.min(1, (s - PIPES[i].s) / (PIPES[i + 1].s - PIPES[i].s)));
    return PIPES[i].od + (PIPES[i + 1].od - PIPES[i].od) * u;
  }

  function apply() {
    const phi = pose.s / R;
    const gap = diameterAt(pose.s) / 2;
    world.scale.x = pose.mirror ? -1 : 1;
    turn.rotation.y = -phi;
    shift.position.set(0, -pose.dip, gap + pose.dip * 0.5);
    tilt.rotation.x = -pose.tilt * RAD;
    world.updateMatrixWorld(true);
    for (const side of ["right", "left"]) {
      // 팔꿈치는 악기보다 덜 움직인다. 그 차이만큼 손목이 꺾인다.
      elbow.copy(elbows[side]);
      elbow.z += R;
      elbow.applyAxisAngle(Y, -phi * 0.6);
      elbow.z += gap - R;
      elbow.applyAxisAngle(X, -pose.tilt * RAD * 0.5);
      matrix.copy(hands[side].root.matrixWorld).invert().multiply(world.matrixWorld);
      hands[side].aim(elbow.applyMatrix4(matrix));
    }
    const glow = pose.glow;
    ring.visible = !!glow && glow.k > 0.02;
    panflute.glow(glow?.no ?? 0, glow ? 0.2 * glow.k : 0);
    if (glow) {
      const pipe = PIPES[glow.no - 1];
      ring.position.set(pipe.x, -0.16, pipe.z);
      ring.scale.set(pipe.od / 2 + 0.03, pipe.od / 2 + 0.03, 1 + glow.k * 0.6);
      ring.material.color.set(glow.color);
      ring.material.emissive.set(glow.color);
    }
    scene.updateMatrixWorld(true);
    sun.shadow.intensity = pose.light ? 0 : 1;
    renderer.shadowMap.needsUpdate = !pose.light;
  }

  const point = new THREE.Vector3();
  function cameraFor(view, w, h) {
    const az = view.az * RAD * (pose.mirror ? -1 : 1);
    const el = view.el * RAD;
    const direction = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const target = new THREE.Vector3();
    if (view.on) {
      hands[view.on].center(target);
    } else {
      const room = Math.max(0, Math.min(1, (1.9 - w / h) / 0.7)); // 화면이 넓을수록 0: 카메라가 악기를 따라가지 않는다
      target.set(...view.at);
      panflute.root.localToWorld(point.set(0, 0, 0));
      target.x += point.x * (view.follow ?? 0) * room;
    }
    const need = Math.max(view.h, (view.w * h) / w);
    const camera = new THREE.PerspectiveCamera((2 * Math.atan(need / 2 / view.dist)) / RAD, w / h, 4, 400);
    camera.position.copy(target).addScaledVector(direction, view.dist);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return camera;
  }

  const nearest = () => PIPES.reduce((a, b) => (Math.abs(b.s - pose.s) < Math.abs(a.s - pose.s) ? b : a)).no;
  let size = "";

  /** view를 w x h 크기로 그린다. 돌려받은 project로 3D 점의 화면 자리를, pick으로 누른 관을 찾는다. */
  function render(view, { w, h, dpr = 1 }) {
    if (!w || !h) return null;
    if (size !== `${w} ${h} ${dpr}`) {
      size = `${w} ${h} ${dpr}`;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
    }
    const camera = cameraFor(view, w, h);
    mouth.visible = !view.noFace;
    hands.right.root.visible = !view.noHands;
    hands.left.root.visible = !view.noHands;
    panflute.only(view.onePipe ? nearest() : 0);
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
        return ray.intersectObjects(panflute.pipes, false)[0]?.object.userData.no ?? null;
      },
    };
  }

  /** no번 관에서 높이 y, 앞으로 front만큼 나온 점의 세계 좌표 */
  function pointOn(no, y = 0, front = 0) {
    const pipe = PIPES[no - 1];
    return panflute.root.localToWorld(new THREE.Vector3(pipe.x + Math.sin(pipe.phi) * front, y, pipe.z + Math.cos(pipe.phi) * front));
  }

  apply();
  await renderer.compileAsync(scene, cameraFor(VIEWS.front, 1, 1));
  count();
  count();
  return { THREE, canvas: renderer.domElement, pose, apply, render, pointOn };
}
