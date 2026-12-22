// 팬플룻을 쥔 두 손.
// 손가락은 악기에 붙어 있으므로 쥔 모양을 미리 구워 둔 메시(assets/hands.json)를 쓴다. 움직이는 관절은 손목 하나뿐이다.
// 피부를 바꿀 때는 assets의 skin-color, skin-relief, skin-rough 그림 세 장만 바꾸면 된다.
import * as THREE from "./vendor/three.module.min.js";

const DEG = 180 / Math.PI;
const smooth = THREE.MathUtils.smoothstep;

/** hands.json의 숫자 묶음을 되돌린다. 채널마다 '앞 정점과의 차이'를 아래 바이트와 위 바이트로 나눠 적어 둔 것이다. */
function unpack(text, count, channels, ArrayType) {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const out = new ArrayType(count * channels);
  const twoBytes = bytes.length / count / channels === 2;
  for (let k = 0; k < channels; k += 1) {
    const at = k * count * (twoBytes ? 2 : 1);
    let value = 0;
    for (let i = 0; i < count; i += 1) {
      const z = twoBytes ? bytes[at + i] | (bytes[at + count + i] << 8) : bytes[at + i];
      value += z & 1 ? -(z + 1) / 2 : z / 2;
      out[i * channels + k] = value; // 정수 배열에 넣으면 한 바퀴 넘친 값도 제자리로 돌아온다
    }
  }
  return out;
}

/** 손 하나의 모양. shared: 두 손이 나눠 쓰는 자료, side: 이 손만의 자료 */
function handGeometry(shared, side) {
  const g = new THREE.BufferGeometry();
  const n = shared.count;

  const packed = unpack(side.pos, n, 3, Uint16Array);
  const position = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 1) {
    const a = i % 3;
    position[i] = side.lo[a] + (packed[i] / 16383) * (side.hi[a] - side.lo[a]);
  }
  const uv = Float32Array.from(unpack(shared.uv, n, 2, Uint16Array), (v) => v / 16383);
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(unpack(side.nor, n, 3, Int8Array), 3, true));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(unpack(shared.index, shared.tris * 3, 1, Uint16Array), 1));

  // 뼈는 팔뚝(0)과 손(1) 둘
  const arm = unpack(shared.arm, n, 1, Uint8Array);
  const skinIndex = new Uint8Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  for (let i = 0; i < n; i += 1) {
    skinIndex[i * 4 + 1] = 1;
    skinWeight[i * 4] = arm[i] / 255;
    skinWeight[i * 4 + 1] = 1 - skinWeight[i * 4];
  }
  g.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));

  // 정점 색: 그늘은 살빛에 물들어 붉게 지고, 팽팽해진 마디는 핏기가 빠지고, 눌려 모인 살은 붉어진다
  const shade = unpack(side.ao, n, 1, Uint8Array);
  const stretch = unpack(side.stretch, n, 1, Uint8Array);
  const color = new Float32Array(n * 3);
  const deep = [0.46, 0.22, 0.17];
  const pale = [1.05, 1.15, 1.13];
  const flush = [1, 0.9, 0.915];
  for (let i = 0; i < n; i += 1) {
    const light = Math.min(1, 0.2 + 0.88 * Math.pow(shade[i] / 255, 0.8));
    const s = stretch[i] / 127.5;
    const tight = smooth(s, 1.12, 1.75) * 0.8;
    const pressed = smooth(-s, -0.95, -0.62);
    for (let c = 0; c < 3; c += 1) {
      color[i * 3 + c] = (deep[c] + (1 - deep[c]) * light) * (1 + (pale[c] - 1) * tight) * (1 + (flush[c] - 1) * pressed);
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));

  // 손목이 꺾일 때 살이 접히고 펴지는 모양 네 가지
  const delta = (text, scale) => new THREE.BufferAttribute(Float32Array.from(unpack(text, n, 3, Int8Array), (v) => v * scale), 3);
  g.morphTargetsRelative = true;
  g.morphAttributes.position = shared.morphs.map((m) => delta(m.pos, m.scale / 127));
  g.morphAttributes.normal = shared.morphs.map((m) => delta(m.nor, 1 / 127));
  return g;
}

export function skinMaterial(tex) {
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(1.06, 1.0, 0.98),
    map: tex.color,
    normalMap: tex.relief,
    roughnessMap: tex.rough,
    aoMap: tex.rough,
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    specularIntensity: 0.6,
    sheen: 0.2,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color("#ff9d80"),
  });
  addSkinLook(material, tex.tile);
  return material;
}

/**
 * 표준 재질에 살 느낌을 보탠다.
 * - 요철 그림은 가로 기울기와 세로 기울기를 흑백 두 장(위, 아래)으로 담았다. 색 그림 한 장으로 줄이면 마디 주름이 절반 가까이 사라진다.
 * - 빛이 살에 스며 그늘 경계가 붉게 번진다. 가까이 보면 피부결이 보인다.
 */
function addSkinLook(material, tile) {
  const uniforms = { skinTile: { value: tile }, skinDetail: { value: 0.2 }, skinSoft: { value: 1 } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    // 빛이 스치는 살에 얼룩 그림자가 생기지 않도록 그림자를 조금 바깥에서 읽는다
    shader.vertexShader = shader.vertexShader.replace(
      "#include <shadowmap_vertex>",
      THREE.ShaderChunk.shadowmap_vertex.replace("directionalLightShadows[ i ].shadowNormalBias", "directionalLightShadows[ i ].shadowNormalBias * 4.5"),
    );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D skinTile; uniform float skinDetail; uniform float skinSoft;")
      .replace(
        "#include <normal_fragment_maps>",
        `#ifdef USE_NORMALMAP_TANGENTSPACE
  vec2 reliefAt = vec2( vNormalMapUv.x, vNormalMapUv.y * 0.5 );
  vec3 relief = vec3( texture2D( normalMap, reliefAt ).r, texture2D( normalMap, reliefAt + vec2( 0.0, 0.5 ) ).r, 0.0 ) * 2.0 - 1.0;
  relief.y = - relief.y;
  relief.z = sqrt( max( 0.05, 1.0 - dot( relief.xy, relief.xy ) ) );
  vec3 cell = texture2D( skinTile, vNormalMapUv * 21.0 ).xyz;
  float onSkin = smoothstep( 0.32, 0.44, texelRoughness.g );
  relief.xy += ( cell.xy * 2.0 - 1.0 ) * skinDetail * onSkin;
  diffuseColor.rgb *= 1.0 - 0.10 * cell.z * onSkin * skinDetail;
  normal = normalize( tbn * relief );
  vec3 eye = normalize( vViewPosition );
  normal = normalize( normal + eye * max( 0.0, 0.14 - dot( normal, eye ) ) );
#endif`,
      )
      .replace(
        "#include <lights_physical_pars_fragment>",
        THREE.ShaderChunk.lights_physical_pars_fragment.replace(
          "vec3 irradiance = dotNL * directLight.color;",
          `float rawNL = dot( geometryNormal, directLight.direction );
  vec3 wrap = vec3( 0.34, 0.12, 0.06 ) * skinSoft;
  vec3 irradiance = mix( vec3( dotNL ), clamp( ( vec3( rawNL ) + wrap ) / ( ( 1.0 + wrap ) * ( 1.0 + wrap ) ), 0.0, 1.0 ), skinSoft ) * directLight.color;`,
        ),
      );
  };
}

/** data: hands.json 전체, side: "right" | "left". 왼손은 거울에 비친 오른손 자세라 통째로 뒤집어 붙인다. */
export function buildHand(data, side, material) {
  const info = data[side];
  const link = new THREE.Matrix4().fromArray(data.forearmToWrist);
  const toWrist = new THREE.Vector3();
  const rest = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  link.decompose(toWrist, rest, scale);

  const arm = new THREE.Bone();
  const hand = new THREE.Bone();
  arm.name = "forearm";
  hand.name = "hand";
  hand.position.copy(toWrist);
  hand.quaternion.copy(rest);
  arm.add(hand);

  const mesh = new THREE.SkinnedMesh(handGeometry(data, info), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(new THREE.Skeleton([arm, hand], [link.clone(), new THREE.Matrix4()]), new THREE.Matrix4());
  mesh.morphTargetInfluences = data.morphs.map(() => 0);

  const root = new THREE.Group();
  root.add(arm, mesh);
  if (side === "left") root.scale.x = -1;

  // 손목이 악기에 붙어 있는 자리와 방향
  const wristAt = new THREE.Vector3();
  const wristTurn = new THREE.Quaternion();
  new THREE.Matrix4().fromArray(info.wrist).decompose(wristAt, wristTurn, scale);

  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  const back = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const armTurn = new THREE.Quaternion();
  const bendTurn = new THREE.Quaternion();
  // 팔뚝 뼈의 축을 '손목을 향한 쪽이 -Z'가 되게 맞추는 회전
  const axisFix = new THREE.Quaternion();
  z.copy(toWrist).normalize().negate();
  y.set(0, 1, 0).addScaledVector(z, -z.y).normalize();
  x.crossVectors(y, z);
  axisFix.setFromRotationMatrix(basis.makeBasis(x, y, z)).invert();
  const restInverse = rest.clone().invert();
  const ramp = (value, end) => Math.min(1.12, Math.max(0, value / end));

  /** 팔꿈치 자리(root 기준)를 받아 팔뚝을 돌린다. 손은 악기에 그대로 붙어 있고 손목만 꺾인다. */
  function aim(elbow) {
    z.copy(elbow).sub(wristAt).normalize();
    back.set(0, 1, 0).applyQuaternion(wristTurn);
    y.copy(back).addScaledVector(z, -back.dot(z)).normalize();
    x.crossVectors(y, z);
    armTurn.setFromRotationMatrix(basis.makeBasis(x, y, z)).multiply(axisFix);
    arm.quaternion.copy(armTurn);
    arm.position.copy(wristAt).sub(x.copy(toWrist).applyQuaternion(armTurn));
    hand.quaternion.copy(armTurn).invert().multiply(wristTurn);

    // 손목이 꺾인 각도(도)로 살이 접히는 모양을 섞는다
    bendTurn.copy(restInverse).multiply(hand.quaternion);
    if (bendTurn.w < 0) bendTurn.set(-bendTurn.x, -bendTurn.y, -bendTurn.z, -bendTurn.w);
    const length = Math.hypot(bendTurn.x, bendTurn.y, bendTurn.z);
    const toDegree = (length < 1e-7 ? 2 : (2 * Math.atan2(length, bendTurn.w)) / length) * DEG;
    const up = Math.max(0, bendTurn.x * toDegree);
    const aside = bendTurn.y * toDegree;
    const mix = mesh.morphTargetInfluences;
    mix[0] = up < 32.5 ? up / 32.5 : Math.max(0, 1 - (up - 32.5) / 32.5);
    mix[1] = up < 32.5 ? 0 : (up - 32.5) / 32.5;
    mix[2] = ramp(aside, 30);
    mix[3] = ramp(-aside, 30);
  }

  /** 화면에서 손을 가운데 둘 때 쓰는 점 */
  const center = (out) => out.set(0, -0.6, -8.2).applyMatrix4(hand.matrixWorld);
  return { root, mesh, arm, hand, aim, center };
}
