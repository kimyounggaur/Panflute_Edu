// 22관 C장조 팬플룻 모형.
// 관 길이는 음높이에서 계산한다(한쪽이 막힌 관은 소리 파장의 1/4). 바깥 크기는 시판 22관 C조에 맞췄다: 폭 34cm, 긴 쪽 39cm, 짧은 쪽 7cm.
// 단위는 cm. 부는 구멍이 y = 0, 관객 쪽이 +z, 연주자의 오른쪽(긴 관)이 -x.
import * as THREE from "./vendor/three.module.min.js";

const FREQ = [
  261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25, 587.33, 659.25, 698.46,
  783.99, 880, 987.77, 1046.5, 1174.66, 1318.51, 1396.91, 1567.98, 1760, 1975.53, 2093,
];
const KR = ["도", "레", "미", "파", "솔", "라", "시"];
const EN = ["C", "D", "E", "F", "G", "A", "B"];

/** 관 줄이 휜 반지름 */
export const R = 28.6;

/** 관마다 od: 바깥 지름, id: 안지름, len: 바깥 길이, s: 관 줄을 따라 잰 자리(가운데가 0), phi: 휜 각도 */
export const PIPES = FREQ.map((freq, i) => {
  const od = 2.05 - (0.9 * i) / 21;
  const id = od - 0.38 + (0.1 * i) / 21;
  return { no: i + 1, freq, kr: KR[i % 7], note: EN[i % 7] + (4 + Math.floor(i / 7)), od, id, inner: 34500 / (4 * freq) - 0.42 * id };
});
{
  const longest = PIPES[0].inner;
  const shortest = PIPES[21].inner;
  let along = 0;
  PIPES.forEach((pipe, i) => {
    pipe.len = 7 + (32 * (pipe.inner - shortest)) / (longest - shortest);
    if (i) along += (PIPES[i - 1].od + pipe.od) / 2;
    pipe.s = along;
  });
  PIPES.forEach((pipe) => {
    pipe.s -= along / 2;
    pipe.phi = pipe.s / R;
    pipe.x = R * Math.sin(pipe.phi);
    pipe.z = R * Math.cos(pipe.phi) - R;
  });
}
const FIRST = PIPES[0].phi;
const LAST = PIPES[21].phi;

function diameterAt(phi) {
  const u = ((phi - FIRST) / (LAST - FIRST)) * 21;
  const i = Math.max(0, Math.min(20, Math.floor(u)));
  return PIPES[i].od + (PIPES[i + 1].od - PIPES[i].od) * (u - i);
}

/** 띠의 위 가장자리 높이와 폭. 긴 관 쪽은 낮고 넓게, 짧은 관 쪽은 높고 좁게. */
function belt(phi) {
  const u = Math.max(0, Math.min(1, (phi - FIRST) / (LAST - FIRST)));
  return [-(5.6 - 3.85 * u), 3.3 - 1.3 * u];
}

function pipeGeometry(pipe) {
  const outer = pipe.od / 2 - 0.012;
  const inner = pipe.id / 2;
  const L = pipe.len;
  const depth = Math.min(pipe.inner, 9);
  // [반지름, 높이, 밝기]: 안쪽 바닥에서 벽을 타고 올라와 테를 넘어 바깥 아래끝까지. 안쪽은 깊을수록 어둡다.
  const profile = [
    [0, -depth, 0.03], [inner, -depth, 0.03], [inner, -depth * 0.45, 0.07], [inner, -1.3, 0.2], [inner, -0.45, 0.5], [inner, -0.05, 0.86],
    [inner + 0.035, 0, 1.12], [(inner + outer) / 2, 0.012, 1.2], [outer - 0.05, 0, 1.14], [outer, -0.06, 1.04], [outer, -0.6, 1],
    [outer, -L * 0.5, 0.98], [outer, -L + 0.5, 0.94], [outer, -L + 0.1, 0.84], [outer - 0.09, -L, 0.72], [0, -L, 0.5],
  ].reverse(); // 겉이 바깥을 보도록 아래에서 위로 돌린다
  const n = profile.length;
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 36);
  const position = g.attributes.position;
  const uv = g.attributes.uv;
  const color = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    const k = i % n;
    const around = Math.floor(i / n) / 36;
    const light = profile[k][2];
    uv.setXY(i, (pipe.no - 1 + 0.02 + 0.96 * around) / 22, 1 + position.getY(i) / 40);
    color.set(k >= n - 6 ? [light, light * 0.86, light * 0.66] : [light, light, light], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  return g;
}

/** 관 줄을 따라 휘는 띠. shape(phi) -> { r0, r1, y0, y1 }: 안팎 반지름과 위아래 높이 */
function strip(shape, n = 90, start = FIRST - 0.026, end = LAST + 0.02) {
  const position = [];
  const uv = [];
  const index = [];
  const ring = 9;
  let along = 0;
  let before = null;
  for (let i = 0; i <= n; i += 1) {
    const phi = start + ((end - start) * i) / n;
    const { r0, r1, y0, y1 } = shape(phi);
    const bevel = Math.min(0.1, (y0 - y1) / 4);
    const section = [[r0, y0], [r1 - bevel, y0], [r1, y0 - bevel], [r1, (y0 + y1) / 2], [r1, y1 + bevel], [r1 - bevel, y1], [r0, y1], [r0, y0], [r0, y0]];
    const here = [Math.sin(phi) * r1, Math.cos(phi) * r1];
    if (before) along += Math.hypot(here[0] - before[0], here[1] - before[1]);
    before = here;
    section.forEach(([r, y], k) => {
      position.push(Math.sin(phi) * r, y, Math.cos(phi) * r - R);
      uv.push(along / 3.2, k <= 1 ? 1 : k >= 5 ? 0 : 1 - (k - 2) / 2);
    });
  }
  for (let i = 0; i < n; i += 1) {
    for (let k = 0; k < ring - 1; k += 1) {
      const a = i * ring + k;
      const b = a + ring;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  for (const i of [0, n]) {
    const o = i * ring;
    for (let k = 1; k < 6; k += 1) index.push(...(i ? [o, o + k, o + k + 1] : [o, o + k + 1, o + k]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return softenAlong(g.toNonIndexed());
}

/** 길이 방향은 매끈하게, 모서리는 각지게: 같은 자리에서 방향이 비슷한 법선끼리만 평균낸다 */
function softenAlong(g) {
  g.computeVertexNormals();
  const normal = g.attributes.normal;
  const position = g.attributes.position;
  const same = new Map();
  for (let i = 0; i < normal.count; i += 1) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.round(v * 200)).join();
    if (!same.has(key)) same.set(key, []);
    same.get(key).push(i);
  }
  const flat = normal.array.slice();
  const at = (i) => [flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]];
  for (const group of same.values()) {
    for (const i of group) {
      const mine = at(i);
      const sum = [0, 0, 0];
      for (const j of group) {
        const other = at(j);
        if (mine[0] * other[0] + mine[1] * other[1] + mine[2] * other[2] > 0.5) other.forEach((v, k) => (sum[k] += v));
      }
      const length = Math.hypot(...sum) || 1;
      normal.setXYZ(i, sum[0] / length, sum[1] / length, sum[2] / length);
    }
  }
  return g;
}

export function buildPanflute({ reed, weave }) {
  const root = new THREE.Group();
  const pipes = PIPES.map((pipe) => {
    const material = new THREE.MeshPhysicalMaterial({
      map: reed, bumpMap: reed, bumpScale: 0.6, vertexColors: true,
      roughness: 0.46, clearcoat: 0.32, clearcoatRoughness: 0.34, emissive: "#000000",
    });
    const mesh = new THREE.Mesh(pipeGeometry(pipe), material);
    mesh.position.set(pipe.x, 0, pipe.z);
    mesh.rotation.y = pipe.phi;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.no = pipe.no;
    root.add(mesh);
    return mesh;
  });

  const wood = new THREE.MeshStandardMaterial({ color: "#5a3a22", roughness: 0.55 });
  const cloth = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.72 });
  const bands = [];
  const addBand = (shape, material) => {
    const mesh = new THREE.Mesh(strip(shape), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    bands.push(mesh);
  };
  // 앞: 초록 띠와 위아래 테두리 나무
  addBand((phi) => {
    const [top, height] = belt(phi);
    const r = R + diameterAt(phi) / 2;
    return { r0: r - 0.12, r1: r + 0.26, y0: top - 0.28, y1: top - height + 0.28 };
  }, cloth);
  for (const lower of [false, true]) {
    addBand((phi) => {
      const [top, height] = belt(phi);
      const r = R + diameterAt(phi) / 2;
      const y = lower ? top - height + 0.36 : top;
      return { r0: r - 0.12, r1: r + 0.36, y0: y, y1: y - 0.36 };
    }, wood);
  }
  // 뒤: 관을 묶는 나무 판
  addBand((phi) => {
    const [top, height] = belt(phi);
    const r = R - diameterAt(phi) / 2;
    return { r0: r + 0.12, r1: r - 0.3, y0: top - 0.2, y1: top - height + 0.2 };
  }, Object.assign(wood.clone(), { side: THREE.DoubleSide }));

  return {
    root,
    pipes,
    /** no번 관만 남긴다. 0이면 모두 보인다. */
    only(no) {
      pipes.forEach((mesh) => (mesh.visible = !no || mesh.userData.no === no));
      bands.forEach((mesh) => (mesh.visible = !no));
    },
    glow(no, strength) {
      pipes.forEach((mesh) => {
        mesh.material.emissive.set("#ffb84a");
        mesh.material.emissiveIntensity = mesh.userData.no === no ? strength : 0;
      });
    },
  };
}
