// PC 단축키의 키 → 음 대응 시험: node tests/shortcuts.test.cjs
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

// index.html에서 필요한 상수와 함수만 그대로 꺼내 쓴다
function cut(from, to) {
  const start = html.indexOf(from);
  const end = html.indexOf(to, start);
  assert(start >= 0 && end > start, `index.html에서 ${from}을 찾지 못했습니다.`);
  return html.slice(start, end + to.length);
}

const source = [
  cut("const PIPES = [", "];"),
  cut("const NOTE_KR = {", "};"),
  cut("const SEMITONE_RATIO", ";"),
  cut("function buildSemitoneData() {", "\n    }\n"),
  "const SEMITONES = buildSemitoneData();",
  cut("function pipeByNo(no) {", "\n    }\n"),
  cut("function shortcutNote(event) {", "\n    }\n"),
  "return shortcutNote;"
].join("\n");
const shortcutNote = new Function(source)();

const press = (digit, mods = "") => shortcutNote({
  code: typeof digit === "number" ? `Digit${digit}` : digit,
  ctrlKey: mods.includes("ctrl"),
  shiftKey: mods.includes("shift"),
  altKey: mods.includes("alt"),
  metaKey: mods.includes("meta")
});
const got = (digit, mods) => {
  const note = press(digit, mods);
  return note && !note.missing ? [note.no, note.semi] : note;
};

// Ctrl: C4~B4(1~7번 관), Shift: C5~B5(8~14번 관)
for (let degree = 1; degree <= 7; degree += 1) {
  assert.deepStrictEqual(got(degree, "ctrl"), [degree, false], `Ctrl+${degree}`);
  assert.deepStrictEqual(got(degree, "shift"), [degree + 7, false], `Shift+${degree}`);
}
assert.strictEqual(press(1, "ctrl").freq, 261.63);
assert.strictEqual(press(1, "shift").freq, 523.25);

// Alt: 도·레·파·솔·라의 반음. 한 칸 위 관을 기울인다
[[1, 2], [2, 3], [4, 5], [5, 6], [6, 7]].forEach(([degree, no]) => {
  assert.deepStrictEqual(got(degree, "alt"), [no, true], `Alt+${degree}`);
  assert.deepStrictEqual(got(degree, "alt shift"), [no + 7, true], `Alt+Shift+${degree}`);
});
assert.strictEqual(press(1, "alt").freq, Number((293.66 / 1.0594631).toFixed(2)), "C#4");
assert.deepStrictEqual(press(3, "alt"), { missing: "E" });
assert.deepStrictEqual(press(7, "alt shift"), { missing: "B" });

// 정하지 않은 조합은 브라우저에 그대로 둔다
["", "ctrl shift", "ctrl alt", "ctrl alt shift", "meta", "meta shift"].forEach(mods => {
  assert.strictEqual(press(1, mods), null, mods || "조합 키 없음");
});
["Digit0", "Digit8", "Digit9", "Numpad1", "KeyA"].forEach(code => {
  assert.strictEqual(press(code, "ctrl"), null, `Ctrl+${code}`);
});

console.log("통과: 단축키 대응(자연음 14개, 반음 10개, 비워 둔 조합)");
