// 팬플룻 합성음 시험. 소리를 듣지 않고 확인할 수 있는 것만 본다: node tests/sound.test.cjs
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

function cut(from, to) {
  const start = html.indexOf(from);
  const end = html.indexOf(to, start);
  assert(start >= 0 && end > start, `index.html에서 ${from}을 찾지 못했습니다.`);
  return html.slice(start, end + to.length);
}

// index.html의 합성음과 음 자료를 그대로 꺼내 쓴다
const createPanFlute = new Function(`${cut("function createPanFlute(ctx, options = {}) {", "// ---------- 팬플룻 합성음 끝")}\nreturn createPanFlute;`)();
const notes = new Function([
  cut("const PIPES = [", "];"),
  cut("const NOTE_KR = {", "};"),
  cut("const SEMITONE_RATIO", ";"),
  cut("function buildSemitoneData() {", "\n    }\n"),
  "return PIPES.map(pipe => ({ note: pipe.note, freq: pipe.freq, semi: false }))",
  "  .concat(buildSemitoneData().map(item => ({ note: item.note, freq: item.freq, semi: true })));"
].join("\n"))();
assert.strictEqual(notes.length, 37, "자연음 22개와 반음 15개");

// 브라우저의 소리 장치를 흉내 낸다: 무엇을 만들고, 어디에 잇고, 언제 값을 바꾸는지만 적어 둔다
class Param {
  constructor() {
    this.value = 0;
    this.events = [];
  }
  setValueAtTime(value, time) { this.events.push({ kind: "set", value, time }); }
  setTargetAtTime(value, time, tau) { this.events.push({ kind: "target", value, time, tau }); }
  linearRampToValueAtTime(value, time) { this.events.push({ kind: "ramp", value, time }); }
  cancelScheduledValues(time) { this.events = this.events.filter(event => event.time < time); }
}
class Node {
  constructor(ctx, kind, params) {
    this.kind = kind;
    this.outputs = [];
    params.forEach(name => { this[name] = new Param(); });
    ctx.nodes.push(this);
  }
  connect(target) {
    this.outputs.push(target);
    return target;
  }
  disconnect() { this.disconnected = true; }
  start(time, offset) { this.started = time; this.offset = offset; }
  stop(time) { this.stopped = time; }
  setPeriodicWave(wave) { this.wave = wave; }
}
function fakeContext(sampleRate = 48000) {
  const ctx = { sampleRate, currentTime: 0, nodes: [], destination: { kind: "destination" } };
  const make = (kind, ...params) => () => new Node(ctx, kind, params);
  ctx.createBuffer = (channels, length, rate) => {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, sampleRate: rate, numberOfChannels: channels, getChannelData: channel => data[channel] };
  };
  ctx.createGain = () => {
    const node = new Node(ctx, "gain", ["gain"]);
    node.gain.value = 1;
    return node;
  };
  ctx.createOscillator = make("oscillator", "frequency", "detune");
  ctx.createBufferSource = make("source", "playbackRate");
  ctx.createBiquadFilter = make("filter", "frequency", "Q");
  ctx.createDynamicsCompressor = make("limiter", "threshold", "knee", "ratio", "attack", "release");
  ctx.createConvolver = make("room");
  ctx.createPeriodicWave = (real, imag) => ({ real, imag });
  return ctx;
}
// 같은 순서의 무작위 수를 쓰면 결과가 늘 같다
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 음 하나를 불고, 그 음을 이루는 부품을 찾아 돌려준다 */
function blow(ctx, flute, freq, dur = 0.9, level = 0.8, when = 1) {
  const before = ctx.nodes.length;
  flute.play(freq, dur, level, when);
  // 첫 음 뒤에 만드는 공간 울림은 이 음의 부품이 아니다
  const all = ctx.nodes.slice(before);
  const made = all.some(node => node.kind === "room") ? all.slice(0, all.findIndex(node => node.kind === "room")) : all;
  const tones = made.filter(node => node.kind === "oscillator" && node.frequency.events.length);
  const body = tones.find(node => !node.wave);
  const edge = tones.find(node => node.wave);
  const bodyGain = body.outputs.find(node => node.gain && node.gain.events.length);
  const wind = made.find(node => node.kind === "source" && node.playbackRate.value !== 0);
  const windGain = wind.outputs[0].outputs[0];
  const gate = made.find(node => node.kind === "gain" && node.gain.events.some(event => event.kind === "ramp"));
  const edgeGain = edge.outputs[0].outputs[0];
  const vibrato = made.find(node => node.kind === "oscillator" && !node.frequency.events.length);
  const last = list => list[list.length - 1];
  return {
    made, tones, body, edge, bodyGain, wind, windGain, gate,
    bodyLevel: Math.max(...bodyGain.gain.events.map(event => event.value)),
    edgeLevel: edgeGain.gain.events[2].value,
    vibratoDepth: last(vibrato.outputs[0].gain.events).value,
    windLevel: windGain.gain.events.filter(event => event.kind === "target")[1].value,
    off: last(bodyGain.gain.events).time,
    end: last(gate.gain.events).time
  };
}

// 주파수 f 둘레(±1.5%)의 세기
function powerNear(data, sampleRate, freq) {
  let total = 0;
  for (let step = -4; step <= 4; step += 1) {
    const w = 2 * Math.PI * freq * (1 + step * 0.00375) / sampleRate;
    const coeff = 2 * Math.cos(w);
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < data.length; i += 1) {
      const s0 = data[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    total += s1 * s1 + s2 * s2 - coeff * s1 * s2;
  }
  return total;
}

// 1. 앱이 새 합성음을 쓰고, 예전 합성음은 남아 있지 않다
assert(html.includes("panFlute.play(freq, dur, vol, when)"), "playTone이 새 합성음으로 소리를 내야 합니다.");
assert(html.includes("panFlute?.stopAll()"), "stopAllAudio가 새 합성음을 멈춰야 합니다.");
assert(!html.includes("createNoiseBuffer") && !html.includes("activeVoices"), "예전 합성음 코드가 남아 있습니다.");

for (const sampleRate of [48000, 44100]) {
  const ctx = fakeContext(sampleRate);
  const flute = createPanFlute(ctx, { random: seeded(3) });
  const heard = notes.map(note => ({ ...note, ...blow(ctx, flute, note.freq) }));
  ctx.nodes.filter(node => node.kind === "oscillator" && node.onended).forEach(node => node.onended());

  // 2. 37음 모두 제 높이로 난다: 기본음과 배음이 같은 주파수에서 시작하고, 숨소리도 그 관의 길이에 맞는다
  heard.forEach(item => {
    assert.strictEqual(item.tones.length, 2, `${item.note}: 기본음과 배음`);
    item.tones.forEach(tone => assert.deepStrictEqual(tone.frequency.events[0], { kind: "set", value: item.freq, time: 1 }, `${item.note}의 주파수`));
    const rate = item.wind.playbackRate.value;
    assert(rate > 0.65 && rate < 1.5, `${item.note}: 숨소리 재생 속도 ${rate.toFixed(2)}가 너무 벗어났습니다.`);
    assert(item.wind.loop, `${item.note}: 숨소리는 되풀이되어야 합니다.`);
  });

  // 3. 숨소리는 막힌 관의 울림을 따른다: 홀수 배음 자리(f, 3f, 5f)가 짝수 배음 자리(2f, 4f)보다 훨씬 세다
  const winds = new Map();
  heard.forEach(item => winds.set(item.wind.buffer, item.freq / item.wind.playbackRate.value));
  assert.strictEqual(winds.size, 3, "숨소리 재료는 음역마다 하나씩 3개");
  winds.forEach((center, buffer) => {
    const data = buffer.getChannelData(0);
    const at = k => powerNear(data, sampleRate, center * k);
    const odd = (at(1) + at(3) + at(5)) / 3;
    const even = (at(2) + at(4)) / 2;
    assert(odd > even * 6, `${center.toFixed(0)}Hz 관: 홀수 배음 자리의 숨소리가 ${(10 * Math.log10(odd / even)).toFixed(1)}dB밖에 세지 않습니다.`);
    let power = 0;
    for (let i = 0; i < data.length; i += 1) power += data[i] * data[i];
    assert(Math.abs(power / data.length - 1) < 0.01, "숨소리 재료의 크기가 1로 맞춰져 있어야 합니다.");
    // 되풀이할 때 튀지 않는다: 끝에서 처음으로 넘어가는 걸음이 다른 곳의 걸음보다 크지 않다
    let step = 0;
    for (let i = 1; i < data.length; i += 1) step = Math.max(step, Math.abs(data[i] - data[i - 1]));
    assert(Math.abs(data[0] - data[data.length - 1]) <= step, "숨소리 재료의 처음과 끝이 이어져야 합니다.");
  });

  // 4. 배음: 홀수 배음이 짝수 배음보다 크다. C6까지는 10dB 넘게, 그 위의 짧은 관에서는 차이가 줄어든다.
  //    높은 관일수록 배음이 적다.
  heard.forEach(item => {
    const { imag } = item.edge.wave;
    const clear = item.freq < 1050 ? 3.16 : 1.8;
    assert(imag[3] > imag[2] * clear && imag[3] > imag[4] * clear, `${item.note}: 3배음이 2·4배음보다 뚜렷해야 합니다.`);
    assert(imag[3] < 0.3 && imag[3] > 0.07, `${item.note}: 3배음의 세기`);
  });
  const third = note => heard.find(item => item.note === note).edge.wave.imag[3];
  assert(third("C4") > third("C5") && third("C5") > third("C6") && third("C6") > third("C7"), "높은 관일수록 3배음이 약해야 합니다.");

  // 5. 기울여 내는 반음은 숨소리가 더 섞인다
  const airy = note => {
    const item = heard.find(entry => entry.note === note);
    return item.windLevel / item.bodyLevel;
  };
  [["C#4", "C4", "D4"], ["F#5", "F5", "G5"], ["A#6", "A6", "B6"]].forEach(([semi, below, above]) => {
    assert(airy(semi) > airy(below) * 1.3 && airy(semi) > airy(above) * 1.3, `${semi}: 반음은 숨소리가 더 많아야 합니다.`);
  });

  // 6. 길이와 크기: 0.9초짜리 음은 0.9초 안에 끊고 곧 닫는다. 크기는 음량에 비례하고 1을 넘지 않는다
  heard.forEach(item => {
    assert(item.off > 1.7 && item.off < 1.9, `${item.note}: 음을 끊는 때 ${item.off.toFixed(3)}`);
    assert(item.end > item.off && item.end < 2.1, `${item.note}: 소리를 닫는 때 ${item.end.toFixed(3)}`);
    assert(item.bodyLevel > 0.2 && item.bodyLevel < 0.45, `${item.note}: 크기 ${item.bodyLevel.toFixed(3)}`);
    item.made.filter(node => node.started !== undefined).forEach(node => assert(node.stopped >= item.end, `${item.note}: 닫은 뒤에 멈춰야 합니다.`));
  });
  const quiet = blow(ctx, flute, 440, 0.9, 0.4, 5);
  const loud = blow(ctx, flute, 523.25, 0.9, 0.8, 5);
  assert(Math.abs(quiet.bodyLevel / 0.4 - heard.find(item => item.note === "A4").bodyLevel / 0.8) < 1e-9, "크기는 음량에 비례해야 합니다.");
  assert.strictEqual(blow(ctx, flute, 440, 0.9, 0, 7).bodyLevel, 0, "음량 0이면 소리가 없어야 합니다.");
  assert(loud.bodyLevel > 0);
  assert(blow(ctx, flute, 440, 0.01, 0.8, 9).end - 9 > 0.15, "아주 짧게 눌러도 음이 들릴 만큼은 나야 합니다.");
}

// 7. 음 관리: 끝난 음은 치우고, 같은 관을 다시 불면 앞의 소리를 닫고, 멈추면 예약된 음까지 모두 닫는다
{
  const ctx = fakeContext();
  const flute = createPanFlute(ctx, { random: seeded(5) });
  assert.strictEqual(flute.active, 0);
  const first = blow(ctx, flute, 440, 0.9, 0.8, 1);
  assert.strictEqual(flute.active, 1);
  ctx.currentTime = 1.3;
  const again = blow(ctx, flute, 440, 0.9, 0.8, 0);
  const closed = first.gate.gain.events;
  assert.deepStrictEqual(closed.map(event => [event.kind, event.value]), [["set", 1], ["ramp", 0]], "같은 관을 다시 불면 앞의 소리를 닫습니다.");
  assert(Math.abs(closed[1].time - 1.35) < 1e-9, "앞의 소리는 0.05초에 걸쳐 닫습니다.");
  const other = blow(ctx, flute, 523.25, 0.9, 0.8, 0);
  assert.strictEqual(again.gate.gain.events[0].time > 2, true, "다른 관의 소리는 그대로 둡니다.");
  assert.strictEqual(flute.active, 3);
  first.body.onended();
  assert.strictEqual(flute.active, 2);
  assert(first.made.every(node => node.disconnected), "끝난 음의 부품은 모두 떼어야 합니다.");
  const later = blow(ctx, flute, 659.25, 0.9, 0.8, 4);
  ctx.currentTime = 1.5;
  flute.stopAll();
  [again, other].forEach(voice => assert(Math.abs(voice.gate.gain.events[1].time - 1.54) < 1e-9, "멈추면 0.04초에 걸쳐 닫습니다."));
  assert(later.made.every(node => node.disconnected), "아직 시작하지 않은 음은 바로 치웁니다.");
  assert.strictEqual(flute.active, 2);
  again.body.onended();
  other.body.onended();
  assert.strictEqual(flute.active, 0);
}

// 8. 듣는 사람이 고르는 값: 숨소리·밝기·떨림·울림
{
  const ctx = fakeContext();
  const flute = createPanFlute(ctx, { random: seeded(1), room: 0 });
  assert(!ctx.nodes.some(node => node.kind === "room"), "울림이 0이면 울림을 만들지 않습니다.");
  const base = blow(ctx, flute, 440, 0.9, 0.8, 1);
  assert.strictEqual(base.vibratoDepth, 1);
  flute.set({ air: 2, bright: 0.5, vibrato: 0 });
  const changed = blow(ctx, flute, 440, 0.9, 0.8, 3);
  assert(Math.abs(changed.windLevel / base.windLevel - 2) < 1e-9, "숨소리 2배");
  assert(Math.abs(changed.edgeLevel / base.edgeLevel - 0.5) < 1e-9, "밝기 절반");
  assert.strictEqual(changed.bodyLevel, base.bodyLevel, "기본음의 크기는 그대로");
  assert.strictEqual(changed.vibratoDepth, 0, "떨림 없음");
  flute.set({ air: -3, bright: NaN, vibrato: "많이" });
  const odd = blow(ctx, flute, 440, 0.9, 0.8, 5);
  assert.strictEqual(odd.windLevel, 0, "0보다 작은 값은 0으로 봅니다.");
  assert(Math.abs(odd.edgeLevel / base.edgeLevel - 0.5) < 1e-9, "수가 아닌 값은 무시합니다.");
  assert.strictEqual(odd.vibratoDepth, 0);

  // 울림은 만드는 데 시간이 걸려, 값을 준 뒤 첫 음을 내보내고 나서 만든다
  flute.set({ room: 0.2 });
  assert(!ctx.nodes.some(node => node.kind === "room"));
  const first = blow(ctx, flute, 440, 0.9, 0.8, 7);
  const room = ctx.nodes.find(node => node.kind === "room");
  assert(room && room.normalize === false && room.buffer.numberOfChannels === 2, "울림은 좌우 2채널입니다.");
  assert(ctx.nodes.indexOf(room) > ctx.nodes.indexOf(first.gate), "울림은 첫 음을 내보낸 뒤에 만듭니다.");
  const wet = room.outputs[0];
  assert.strictEqual(wet.gain.value, 0.2);
  assert.strictEqual(wet.outputs[0].kind, "limiter", "울림은 제한기 앞에 붙습니다.");
  flute.set({ room: 0.05 });
  assert.strictEqual(wet.gain.value, 0.05);
  assert.strictEqual(ctx.nodes.filter(node => node.kind === "room").length, 1, "울림은 하나만 만듭니다.");

  // 기본값: 울림 0.1. 낮은 음역에서 울림의 크기가 그 값과 같도록, 어둡게 거르기 전의 힘이 1이다
  const usual = fakeContext();
  createPanFlute(usual, { random: seeded(2) }).play(440);
  const usualRoom = usual.nodes.find(node => node.kind === "room");
  assert.strictEqual(usualRoom.outputs[0].gain.value, 0.1);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = usualRoom.buffer.getChannelData(channel);
    let energy = 0;
    for (let i = 0; i < data.length; i += 1) energy += data[i] * data[i];
    assert(energy > 0.05 && energy < 1, `울림의 힘 ${energy.toFixed(3)}: 거른 뒤에는 1보다 작아야 합니다.`);
    assert(data.slice(0, 500).every(value => value === 0), "울림은 0.012초 뒤에 시작합니다.");
  }
}

console.log("통과: 합성음 37음(높이, 배음, 숨소리, 반음, 길이)과 음 관리, 고르는 값, 표본화 주파수 2가지");
