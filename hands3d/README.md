# 3D 두 손 (운지표)

운지표에서 ‘3D 두 손’을 처음 눌렀을 때만 불러오는 묶음입니다. 이 폴더가 없어도 `index.html` 하나로 앱은 그대로 동작하고, 3D를 켤 수 없으면 그림 운지표로 돌아갑니다. 브라우저 규칙 때문에 3D는 인터넷 주소(http, https)로 열었을 때만 보입니다.

| 파일 | 하는 일 |
|---|---|
| `chart3d.js`, `chart3d.css` | 운지표 안의 화면: 계이름 단추, 시점, 연주, 반음 |
| `plan.js` | 연주 계산: 음 목록 → 시각마다 악기의 자리와 기울기 |
| `stage.js` | 3D 무대: 조명, 입, 소매, 카메라 |
| `panflute.js` | 22관 팬플룻 모형. 치수가 여기 있습니다 |
| `hand.js` | 두 손과 피부 |
| `assets/` | 손 모양, 피부 그림, 무늬, 조명 |
| `vendor/` | three.js |

## 고칠 때

- **반음을 낼 때 기울이는 각도**: `chart3d.js`의 `TILT`(지금 30°, 아래쪽을 몸에서 먼 쪽으로).
- **보는 방향**: `stage.js`의 `VIEWS`.
- **피부**: `assets/skin-color.webp`(색), `skin-relief.webp`(요철. 위 절반이 가로 기울기, 아래 절반이 세로 기울기인 흑백 그림), `skin-rough.webp`(빨강 그늘, 초록 거칠기, 파랑 투과). 같은 그림 자리(UV)를 지키면 코드는 고칠 필요가 없습니다. 색 그림과 노멀 그림(glTF 규격)이 있으면 아래처럼 만듭니다.

  ```python
  import numpy as np
  from PIL import Image
  Image.open("color.jpg").save("skin-color.webp", quality=84, method=6)
  normal = np.asarray(Image.open("normal.jpg").convert("RGB"))
  relief = np.concatenate([normal[..., 0], normal[..., 1]])
  Image.fromarray(relief).convert("RGB").save("skin-relief.webp", quality=81, method=6)
  ```

- **잡는 자세**: `assets/hands.json`에 구워져 있습니다. 다시 만드는 스크립트의 위치는 Claude 프로젝트 문서 `panflute-3d-hands-concept.md`에 적어 두었습니다.

## 시험

```
node tests/panflute-ui.test.cjs
node tests/hands3d.test.cjs
```

자료의 출처와 사용 조건은 `LICENSES.txt`에 있습니다. 배포할 때 함께 올려야 합니다.
