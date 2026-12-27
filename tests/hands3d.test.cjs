// '3D 두 손' 묶음 시험. 화면 없이 확인할 수 있는 것만 본다: node tests/hands3d.test.cjs
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const folder = path.join(root, "hands3d");
const load = name => import(pathToFileURL(path.join(folder, name)).href);

// index.html의 상수를 그대로 꺼내 쓴다
function constant(name) {
  const start = html.indexOf(`const ${name} = [`);
  assert(start >= 0, `index.html에 ${name}가 있어야 합니다.`);
  const end = html.indexOf("];", start) + 1;
  return new Function(`return ${html.slice(html.indexOf("[", start), end)}`)();
}

async function main() {
  // 1. 이 파일 하나만 있어도 앱이 동작해야 한다: 3D는 눌렀을 때만 불러오고, 실패하면 그림으로 돌아간다
  assert(!/<script[^>]+src=/.test(html), "index.html은 다른 스크립트 파일을 미리 불러오지 않아야 합니다.");
  assert.strictEqual(html.split("import(`./hands3d/chart3d.js").length, 2, "3D 묶음은 한 곳에서만, 보일 때 불러와야 합니다.");
  assert(html.includes('state.chartView = "3d"'), "처음 열면 3D 두 손이 기본이어야 합니다.");
assert(html.includes('window.location.protocol !== "file:"'), "파일로 열면 그림이 기본이어야 합니다.");
  assert(html.includes("3D 두 손은 인터넷 주소로 열었을 때 볼 수 있어요"), "파일로 바로 연 경우의 안내가 있어야 합니다.");
  assert(html.includes("이 기기에서는 3D를 켤 수 없어서"), "3D를 켤 수 없는 기기의 안내가 있어야 합니다.");

  // 2. 운지표 그림: 부는 구멍이 한 줄
  assert(/\.pipe-track \{[^}]*align-items: flex-start;/.test(html), "관의 위끝(부는 구멍)을 한 줄로 맞춰야 합니다.");

  // 3. 관 자료가 앱과 같아야 한다
  const { PIPES } = await load("panflute.js");
  const app = constant("PIPES");
  assert.strictEqual(PIPES.length, 22);
  PIPES.forEach((pipe, i) => {
    assert.deepStrictEqual([pipe.no, pipe.note, pipe.kr, pipe.freq], [app[i].no, app[i].note, app[i].kr, app[i].freq], `${i + 1}번 관 자료가 다릅니다.`);
  });
  assert(Math.abs(PIPES[0].len - 39) < 0.01 && Math.abs(PIPES[21].len - 7) < 0.01, "긴 쪽 39cm, 짧은 쪽 7cm");

  // 3-1. 3D 모형과도 같아야 한다: 37음이 모두 있고, 관의 자리와 굵기(mm)가 같다
  const glb = fs.readFileSync(path.join(folder, "assets", "PF_Player_App.glb"));
  const model = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8"));
  const notes = model.nodes.find(node => node.extras && node.extras.notes).extras.notes;
  assert.strictEqual(notes.length, 37, "모형의 음은 37개여야 합니다.");
  notes.filter(note => !note.semi).forEach(note => {
    const pipe = PIPES[note.pipe - 1];
    assert(Math.abs(pipe.s * 10 - note.s) < 0.05 && Math.abs(pipe.od * 10 - note.od) < 0.05, `${note.en}: 관의 자리나 굵기가 모형과 다릅니다.`);
  });

  // 4. 반음 15개: 한 칸 위 관을 기울여 낸다
  const plan = await load("plan.js");
  const lowered = PIPES.filter(pipe => plan.canTilt(pipe.no)).map(pipe => plan.tone(pipe.no, true));
  assert.strictEqual(lowered.length, 15, "반음은 15개여야 합니다.");
  assert.deepStrictEqual(plan.placeOf("C#4"), { no: 2, semi: true });
  assert.deepStrictEqual(plan.placeOf("F#5"), { no: 12, semi: true });
  assert.strictEqual(plan.tone(2, true).freq, Number((293.66 / 1.0594631).toFixed(2)));
  assert.strictEqual(plan.scaleNotes(1, 22, { semitones: true }).length, 37, "C4부터 C7까지 37음");
  assert.deepStrictEqual(plan.scaleNotes(1, 22, { semitones: true }), notes.map(note => note.en), "앱의 음 이름이 모형의 음 이름과 같아야 합니다.");

  // 5. 연주: 소리가 날 때 악기는 이미 그 음의 자리에 와 있어야 한다
  const lists = constant("SONGS").map(song => [song.title, song.notes, { bpm: song.bpm, ends: song.phraseEnds }]);
  lists.push(["도레미", plan.scaleNotes(1, 8, { back: true }), { bpm: 100 }], ["반음계", plan.scaleNotes(1, 22, { semitones: true }), { bpm: 88 }]);
  for (const [title, list, options] of lists) {
    for (const rate of [0.5, 1, 1.2]) {
      const { events } = plan.build(list, { ...options, rate });
      events.forEach(event => {
        const pose = plan.poseAt(events, event.t);
        const want = plan.tone(event.no, event.semi).note;
        assert((pose.u === 0 && pose.from === want) || (pose.u === 1 && pose.to === want), `${title} ${rate}배: ${event.index + 1}번째 음에 손이 늦습니다.`);
      });
    }
  }

  // 6. 필요한 파일이 모두 있고, 받는 크기가 너무 커지지 않아야 한다
  const used = new Set();
  for (const name of fs.readdirSync(folder).filter(file => file.endsWith(".js"))) {
    const code = fs.readFileSync(path.join(folder, name), "utf8");
    for (const [, file] of code.matchAll(/"(?:\.\/assets\/)?([\w-]+\.(?:glb|webp|json))"/g)) used.add(file);
  }
  assert(used.has("PF_Player_App.glb"), "모형 파일 이름을 찾지 못했습니다.");
  used.forEach(file => assert(fs.existsSync(path.join(folder, "assets", file)), `assets/${file}가 없습니다.`));
  fs.readdirSync(path.join(folder, "assets")).forEach(file => assert(used.has(file), `assets/${file}는 쓰이지 않습니다.`));
  // 진행률을 셈하는 파일 크기가 실제와 같아야 한다
  const declared = Number(fs.readFileSync(path.join(folder, "stage.js"), "utf8").match(/MODEL_BYTES = (\d+)/)[1]);
  assert.strictEqual(declared, glb.length, "stage.js의 MODEL_BYTES를 모형 파일 크기에 맞추세요.");
  const { gzipSync } = require("zlib");
  const sizeOf = file => (/\.(js|css|json)$/.test(file) ? gzipSync(fs.readFileSync(file)).length : fs.statSync(file).size);
  const files = ["", "assets", "vendor"].flatMap(sub => fs.readdirSync(path.join(folder, sub)).map(file => path.join(folder, sub, file)));
  const total = files.filter(file => /\.(js|css|json|glb|webp)$/.test(file) && !file.endsWith("package.json")).reduce((sum, file) => sum + sizeOf(file), 0);
  assert(total < 8e6, `받는 크기 ${(total / 1e6).toFixed(2)}MB가 8MB를 넘습니다.`);

  // 7. 사용 조건 문서가 함께 있어야 한다
  const licenses = fs.readFileSync(path.join(folder, "LICENSES.txt"), "utf8");
  ["Momentum Human Rig", "Microsoft Rocketbox", "three.js", "meshoptimizer", "Apache License"].forEach(name => assert(licenses.includes(name), `LICENSES.txt에 ${name}가 있어야 합니다.`));

  console.log(`통과: 관 22개, 모형의 음 37개, 연주 ${lists.length}종 x 빠르기 3가지, 받는 크기 ${(total / 1e6).toFixed(2)}MB`);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
