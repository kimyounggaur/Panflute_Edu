// 22관 C장조 팬플룻의 관 자료. 3D 모형(assets/PF_Player_App.glb)의 치수와 같다(시험이 확인한다).
// no: 관 번호, od: 바깥 지름(cm), len: 바깥 길이(cm), s: 관 줄을 따라 잰 자리(cm, 가운데가 0)

const FREQ = [
  261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25, 587.33, 659.25, 698.46,
  783.99, 880, 987.77, 1046.5, 1174.66, 1318.51, 1396.91, 1567.98, 1760, 1975.53, 2093,
];
const KR = ["도", "레", "미", "파", "솔", "라", "시"];
const EN = ["C", "D", "E", "F", "G", "A", "B"];

export const PIPES = FREQ.map((freq, i) => {
  const od = 2.05 - (0.9 * i) / 21;
  const id = od - 0.38 + (0.1 * i) / 21;
  // 한쪽이 막힌 관의 안쪽 길이는 소리 파장의 1/4이다
  return { no: i + 1, freq, kr: KR[i % 7], note: EN[i % 7] + (4 + Math.floor(i / 7)), od, inner: 34500 / (4 * freq) - 0.42 * id };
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
  });
}
