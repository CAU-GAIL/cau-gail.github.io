---
title: "[로봇 팔 데이터 수집 4] 수집 도구 만들기: 번호 메뉴, 대기 구간 자르기, 물체 배치"
date: 2026-12-09T13:00:00+09:00
draft: false
author: ["kimsuckhyun", "Jinho Ju"]
categories: ["Robotics"]
tags: ["PiPER", "HDF5", "Data Collection", "Python", "Tooling"]
series: ["Robot Arm Data Collection"]
summary: "하드웨어가 준비된 뒤 실제로 에피소드를 수백 개 모으려면 도구가 필요하다. 사람이 실수하기 어려운 번호 메뉴, 녹화 앞뒤와 중간의 멈춘 구간 자르기, 물체 배치 관리, 장비 없이 돌리는 mock 모드까지 정리했다."
math: true
---

[1편](../2026-12-09-piper-teleop-can-bridge/)~[3편](../2026-12-09-usb-camera-setup/)에서 팔과 카메라를 준비했다.
이제 남은 일은 에피소드를 **많이, 일정한 품질로** 모으는 것이다. 한 사람이 하루에 수십 번 "준비 → 녹화 → 저장"을 반복하기 때문에,
작은 불편이나 실수 가능성이 그대로 데이터 품질로 이어진다. 이 글은 그걸 줄이려고 만든 수집 도구의 설계 기록이다.

## 원칙: 하나씩 수동으로, 익숙해지면 자동으로

처음 버전은 한 번 실행하면 카메라 확인부터 수집까지 쭉 진행했다. 써 보니 중간에 하나만 다시 하고 싶을 때가 많았고,
어디서 실패했는지도 잘 안 보였다. 그래서 **번호가 붙은 단계 메뉴**로 바꿨다.

```
1 카메라 준비   → 1 연결 확인 · 2 기준 사진 찍기 · 3 기준과 비교
2 텔레옵        → 1 시작 · 2 멈춤 · 3 상태
3 수집 목록     → 1 에피소드 보기·삭제·복구 · 2 목록 수정
4 로봇 확인       4-1 ~ 4-10 번호 점검, 모두 통과해야 수집
5 수집 시작
6 종료            연결 멈춤 → Home → 모터 끄기
```

- 처음 메뉴에는 제목만 있고, 번호로 들어가면 하위 단계가 나온다. 어디서든 `m` 을 누르면 처음 메뉴로 돌아간다.
- 오늘 통과한 단계와 시각을 기억해서, 다음에 할 단계를 ▶ 로 표시한다.
- 기본은 수동이다. 익숙해지면 `--auto` 로 1 → 2 → 4 → 5 를 차례로 돌리고, 하나라도 실패하면 멈춘다.
- `python3 pipeline.py 1-2` 처럼 한 단계만 바로 실행할 수도 있다.

각 단계는 별도 프로그램(자식 프로세스)으로 돌린다. 자식이 "처음 메뉴로" 를 요청할 때는 **종료 코드 10** 으로 알리고,
자식이 도는 동안 부모 메뉴는 `SIGINT` 를 무시한다. 그래야 녹화 중 Ctrl+C 가 메뉴까지 죽이지 않고, 자식이 저장을 마무리한 뒤 정상 종료할 수 있다.

### 로봇을 움직이지 않는 점검

`collect.py check` (메뉴 4) 는 **로봇을 움직이지 않는다.** 패키지, CAN 인터페이스, 두 팔 신호, 카메라 지원 형식과 실제 fps, 기준 사진 유무,
디스크 여유를 차례로 보고 PASS / WARN / FAIL 로 보여 준다. 처음에는 "마스터를 살짝 움직여 보세요" 같은 동작 확인도 넣었는데,
이미 Home 에 있는데 매번 움직이라고 하는 게 번거롭다는 피드백을 받고 뺐다.

## 한 에피소드 = Enter · Enter · s

수집 화면에서 작업자가 누르는 키는 세 번이다.

1. **Enter**: 물체 배치 완료 → 5초 카운트다운 → 녹화 시작
2. **Enter**: 녹화 완료 → 두 팔이 뒤에서 천천히 Home 으로
3. **s**: 저장 (`d` 버림, `f` 실패로 저장, `w` 메모와 함께 저장, `p` 재생)

저장하면 바로 다음 배치 화면이 나온다. 방금 저장한 걸 지우고 싶으면 `x` (누를 때마다 하나 앞 것), 그 전 것은 목록에서 번호로 지운다.
지운 것은 휴지통으로 가고 복구할 수 있다. 녹화 중 `Esc` 는 두 번 눌러야 버린다(화살표 키 입력도 `Esc` 로 시작하는 시퀀스라, 실수로 버려지지 않게 했다).

화면 윗줄에는 진행률, 이번 세션의 성공/실패 수, 시간당 개수, 남은 시간 추정을 띄운다.

## 녹화 앞뒤의 대기 구간 자르기

사람이 Enter 를 누르고 실제로 팔을 움직이기 시작하기까지, 그리고 동작을 끝내고 Enter 를 누르기까지 **가만히 있는 구간**이 생긴다.
이 구간은 의미 없는 데이터라 저장할 때 자동으로 잘라낸다.

기준은 **마스터의 명령 자세**(사람이 실제로 움직인 것)다.

- 시작: 첫 프레임 자세에서 위치 2mm, 회전 1°, 그리퍼 2mm 중 하나라도 넘게 벗어난 첫 프레임
- 끝: 마지막 프레임 자세와 위 기준 이상 다른 마지막 프레임
- 여유: 앞 3프레임(0.1초), 뒤 6프레임(0.2초)

```python
def find_trim(cmd_pos, cmd_R, cmd_grip, thr):
    T = len(cmd_pos)
    m0 = moved(*disp_from(cmd_pos, cmd_R, cmd_grip, 0), thr)       # 첫 프레임 대비 움직였나
    if not m0.any():
        return None                                                # 아무것도 안 움직임
    first = int(np.argmax(m0))
    m1 = moved(*disp_from(cmd_pos, cmd_R, cmd_grip, T - 1), thr)   # 마지막 프레임 대비
    last = int(T - 1 - np.argmax(m1[::-1])) if m1.any() else T - 1
    start = max(0, first - int(thr["pre_frames"]))
    end = min(T, last + 1 + int(thr["post_frames"]))
    return start, end
```

회전 차이는 오일러 각을 빼지 않고 **두 회전행렬 사이의 각도**로 잰다. 그리퍼가 아래를 향하는 자세에서는
오일러 각이 ±180° 근처에서 뒤집혀, 실제로는 거의 안 돌았는데 360° 가까이 돈 것처럼 보이기 때문이다.

$$
\theta(R_a, R_b) = \arccos\left(\frac{\operatorname{tr}(R_a^\top R_b) - 1}{2}\right)
$$

## 중간에 멈춘 구간 지우기

앞뒤만 자르면 끝이 아니었다. 작업 중간에 사람이 잠깐 멈칫하는 구간(물체를 잡기 전에 위치를 가늠하는 순간 등)도 있다.
데이터를 쓰는 쪽의 요구는 "**학습 데이터에는 멈춘 구간이 없어야 한다**"였다.

그래서 저장을 두 벌로 한다.

| 폴더 | 내용 |
|---|---|
| `raw/` | 앞뒤 대기만 자른 원본. 시간 간격이 일정하다 |
| `processed/` | + 중간 정지 구간 제거. 학습용 |

프레임 $i$ 가 "정지"라는 건, 이후 $w$ 프레임(0.2초) 동안 **마스터 명령과 슬레이브 측정 둘 다** 프레임 $i$ 의 자세에서 임계값 안에 머문다는 뜻이다.

$$
\text{still}(i) \iff \forall j \in [i, i+w],\ \forall s \in \{\text{cmd}, \text{obs}\}:\
\lVert p^s_j - p^s_i \rVert < 2\,\text{mm},\ \theta(R^s_i, R^s_j) < 1^\circ,\ |g^s_j - g^s_i| < 2\,\text{mm}
$$

```python
def still_mask(streams, thr, window):
    T = len(streams[0][0])
    still = np.ones(T, bool)
    for pos, R, grip in streams:                 # 마스터 명령, 슬레이브 측정
        for i in range(T):
            if not still[i]:
                continue
            j = min(T, i + window + 1)
            dp = np.linalg.norm(pos[i:j] - pos[i], axis=1) * 1000.0
            dr = rot_angle_deg(R[i][None], R[i:j])
            dg = np.abs(grip[i:j] - grip[i]) * 1000.0
            if (dp >= thr["pos_mm"]).any() or (dr >= thr["rot_deg"]).any() or (dg >= thr["grip_mm"]).any():
                still[i] = False
    return still
```

정지가 0.2초 이상 이어진 구간 $[a, b)$ 만 지운다. 이렇게 하면 지운 뒤 다음으로 남는 프레임 $b$ 의 자세가 $a$ 와 임계값 안에서 같으므로,
프레임 사이의 움직임이 갑자기 튀지 않는다.

두 가지를 주의했다.

- **그리퍼가 닫히는 순간은 지우지 않는다.** 팔은 멈춰 있어도 그리퍼 폭이 변하므로 위 조건에서 자연히 정지가 아니게 된다. 잡는 순간이 사라지면 안 된다.
- **슬레이브도 같이 본다.** 마스터는 멈췄는데 슬레이브가 아직 따라가는 중인 구간은 정지가 아니다.

`processed/` 는 프레임이 빠져 시간 간격이 벌어지므로, fps 나 카메라 동기화 점검은 `raw/` 로 해야 한다.
정지 기준을 바꾸면 `python3 collect.py post --task <작업>` 으로 `raw/` 에서 다시 만든다.

## 저장은 반쯤 쓴 파일이 남지 않게

HDF5 는 쓰다가 죽으면 깨진 파일이 남는다. 모든 저장은 `.part` 로 쓰고 다 쓴 다음에 `os.replace` 로 이름을 바꾼다.
같은 파일 시스템 안의 `rename` 은 원자적이라, 최종 이름의 파일은 항상 완전한 파일이다.

```python
tmp = path + ".part"
with h5py.File(tmp, "w") as f:
    ...                         # observations/, action, timestamps/, images/<cam>
os.replace(tmp, path)
```

함께 만드는 mp4 영상, 녹화 시작 순간 사진도 같은 방식으로 쓴다. 목록 화면은 남아 있는 `.part` 를 찾아 `!` 로 알려 준다.
저장이 실패하면(디스크, 권한) 빨간 경고를 띄우고, 작업자가 `e` 로 확인할 때까지 다음 녹화를 막는다. 모르고 계속 녹화하면 그만큼 날아가기 때문이다.

### 에피소드 번호는 다시 쓰지 않는다

`episode_0007` 을 지웠다가 다음 녹화가 다시 `0007` 이 되면, 휴지통에서 복구할 때 이름이 겹치고 로그와 파일이 어긋난다.
그래서 다음 번호는 **모든 폴더(raw, processed, rejected, trash)와 로그까지 보고** 가장 큰 번호 + 1 로 정한다.

```python
def next_episode_index(root, task):
    mx = -1
    for d in task_dirs(root, task).values():
        for p in glob.glob(os.path.join(d, "*episode_*.hdf5")):
            m = re.search(r"episode_(\d+)", os.path.basename(p))
            if m:
                mx = max(mx, int(m.group(1)))
    for ep in episode_status(root, task):        # 로그에만 남은 번호도
        mx = max(mx, int(ep))
    return mx + 1
```

같은 작업을 두 창에서 동시에 수집하면 번호가 겹치므로, 작업 폴더에 `flock` 잠금(`raw/<작업>/.lock`)을 건다.

## 수집 목록과 물체 배치

수집할 작업은 YAML 파일 하나로 관리한다. 작업 이름이 곧 데이터 폴더 이름이다.

```yaml
tasks:
  pick_cube:
    instruction: pick up the red cube
    target_episodes: 50
    objects: [object]
    layouts: []
    use_placement: true
```

- **지시문은 수집을 시작한 뒤에는 바꿀 수 없다.** 이미 모은 에피소드에는 옛 지시문이 저장돼 있어서, 바꾸면 같은 폴더 안에 지시문이 섞인다. 바꾸려면 새 작업으로 추가한다.
- 같은 지시문이지만 경로만 다른 변형(예: 왼쪽으로 돌아가기 / 오른쪽으로 돌아가기)은 폴더를 따로 만들어 모은다. 메모(note)가 수집 화면에 보여서 작업자가 헷갈리지 않는다.

### 배치: 어디에 물체를 놓을까

같은 자리에만 물체를 놓고 모으면 데이터가 한쪽으로 쏠린다. 그래서 작업마다 **배치(layout) 여러 개**를 정한다.
배치 하나 = 물체마다 자리 하나이고, 자리는 3인칭 기준 사진 위의 비율 좌표(0~1)로 저장한다.

수집 화면에는 3인칭 영상 위에 촘촘한 격자(24×18, 칸 이름 `A1`~`X18`)를 그리고, 이번 배치 자리는 물체 색의 큰 점, 다른 배치 자리는 작은 회색 점으로 보여 준다.
작업자는 화면의 점에 맞춰 물체를 놓고 Enter 를 누른다.

배치를 만드는 방법은 여러 가지를 열어 뒀다. 마우스로 찍기, 격자 자동 생성, 칸 이름 입력(`G7`), 그리고 무작위 흔들기다.

```bash
python3 placement.py jitter <작업> --base "0.50,0.40;0.50,0.60;0.50,0.85" \
    --mean-cm 3 --together cube,cup --fixed bowl
```

무작위 흔들기는 기준 자리에서 물체마다 1~5cm(평균 3cm) 무작위 방향으로 옮긴 배치를 에피소드 수만큼 만든다.

- 화면 좌표를 cm 로 바꾸는 비율은 물체 크기로 어림했다. 가로 10px/cm, 3인칭이 비스듬히 내려다보므로 세로는 ×0.7.
- `--together`: 같이 옮길 물체(같은 방향, 같은 거리). 두 물체 사이 거리를 유지해야 할 때.
- `--fixed`: 옮기지 않을 물체.
- 물체끼리 8cm 보다 가까워지거나 화면 밖으로 나가면 다시 뽑는다. 잘라서 맞추면 물체 사이 거리가 바뀌므로 자르지 않는다.

### 고르게 모으기

배치마다 목표 = 작업 목표 ÷ 배치 수다. 다음에 보여 줄 배치는 **로그 기준으로 가장 덜 모은 배치**다.
버림, 실패, 삭제한 에피소드는 세지 않으므로 같은 자리가 다시 나온다.

배치의 점을 옮기면 **새 배치 id** 를 준다. 예전 자리에서 모은 에피소드가 새 자리 것으로 잘못 세지지 않게 하기 위해서다.
같은 이유로 지운 배치의 id 도 다시 쓰지 않는다.

## 장비 없이 돌리기: mock 과 단위 테스트

이 도구는 대부분 장비 앞이 아닌 곳에서 만들었다. 그래서 처음부터 하드웨어 계층을 분리했다.

| 파일 | 내용 |
|---|---|
| `collect_core.py` | 하드웨어 없는 로직: 자르기, 정지 제거, 통계, HDF5 읽기/쓰기, 로그 |
| `collect_hw.py` | 로봇(실제 / mock), 카메라(V4L2 / mock) |

mock 로봇은 정해진 궤적으로 움직이는 척하고, mock 카메라는 로봇 자세에 따라 그림을 그린다. 덕분에 메뉴 전체 흐름을 장비 없이 돌려 볼 수 있다.

```bash
python3 tests/test_collect.py        # 하드웨어 없이 단위 테스트
python3 pipeline.py --mock           # 가짜 장비로 전체 흐름 (데이터는 data_mock/)
python3 pipeline.py --mock --auto    # 1 → 2 → 4 → 5 → 6 자동
python3 pipeline.py --test           # 실제 장비로 시험 수집 (데이터는 data_test/)
```

`--mock`, `--test` 는 데이터 폴더, 작업 목록, 기준 사진, 텔레옵 상태 파일을 모두 따로 쓴다. 시험 데이터가 실제 데이터에 섞이지 않게 하기 위해서다.

단위 테스트는 사고가 났거나 날 뻔한 규칙 위주로 만들었다.

```
test_trim_cuts_head_and_tail_exactly
test_pause_removed_but_motion_continuous
test_gripper_closing_is_not_a_pause
test_short_pause_kept
test_camcheck_measures_shift
test_layout_quota_balanced_and_refill
test_layout_ids_never_reused
test_instruction_locked_after_collect
test_episode_index_skips_trash_and_log
```

다만 mock 에서 통과한 것과 실제 장비에서 되는 것은 다르다. 이 시리즈에서 다룬 Home 위치, 그리퍼 행정, 카메라 노출, 원격 데스크톱 문제는
모두 mock 에서는 보이지 않았고 실제 장비 앞에서 처음 드러났다. 그래서 "mock/테스트 통과"와 "장비에서 확인"을 늘 구분해서 기록했다.

## 지금 상태와 다음 단계

- 실제 장비로 시험 수집(`--test`)을 해서 HDF5 저장, 앞뒤 자르기, 중간 정지 제거까지 확인했다.
- mp4 영상과 녹화 시작 사진 저장은 그 뒤에 추가한 기능이라 아직 실제 장비에서 확인하지 않았다.
- 다음은 파일럿 수집이다. 녹화 중 30fps 유지, 마스터 → 슬레이브 지연, 속도 경고를 확인한 뒤 본 수집에 들어간다.
- 아직 없는 기능: 저장한 궤적을 슬레이브로 다시 재생해 좌표계를 검증하는 `replay`. 마스터를 분리해야 해서 뒤로 미뤘다.

## 시리즈를 마치며

네 편에 걸쳐 PiPER 두 대로 원격조종 데이터 수집 환경을 만든 과정을 정리했다. 돌아보면 시간이 가장 많이 든 건 알고리즘이 아니라
**장비가 문서와 다르게 동작하는 순간들**이었다. 동글이 두 개라 펌웨어 마스터-슬레이브가 안 됐고, Home 은 0° 에 서지 않았고,
그리퍼는 덜 열렸고, 카메라는 노출을 바꾸자 굳어 버렸다. 이런 것들을 설정 파일 주석과 문서에 날짜와 함께 남겨 둔 것이
다음 사람(그리고 미래의 우리)에게 가장 쓸모 있는 기록이 될 것 같다.

---

작성: [kimsuckhyun](https://github.com/kimsuckhyun) · 공동 작성: [Jinho Ju (@Wlsghdh)](https://github.com/Wlsghdh)
