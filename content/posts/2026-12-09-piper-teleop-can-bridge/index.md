---
title: "[로봇 팔 데이터 수집 1] USB-CAN 동글 두 개로 PiPER 마스터-슬레이브 원격조종 잇기"
date: 2026-12-09T10:00:00+09:00
draft: false
author: ["kimsuckhyun", "Jinho Ju"]
categories: ["Robotics"]
tags: ["PiPER", "CAN", "SocketCAN", "Teleoperation", "Python"]
series: ["Robot Arm Data Collection"]
summary: "마스터 팔과 슬레이브 팔이 서로 다른 USB-CAN 동글에 붙어 있어서 원격조종이 안 됐다. PC가 두 CAN 버스 사이에서 프레임을 그대로 넘겨 주는 중계 프로그램을 만든 기록."
math: false
---

로봇 팔 데이터 수집 시리즈의 첫 글이다. 이 시리즈는 연구실에서 AgileX PiPER 팔 두 대로
**원격조종(teleoperation) 데이터 수집 환경**을 만들면서 실제로 해 본 것과 막혔던 것을 기록한다.

- 마스터(리더) 팔: 사람이 손으로 잡고 움직이는 팔
- 슬레이브(팔로워) 팔: 마스터를 그대로 따라 움직이는 팔
- PC: 두 팔의 상태와 카메라 영상을 30Hz 로 기록

첫 번째 관문은 의외로 "마스터를 움직이면 슬레이브가 따라온다"는 가장 기본적인 동작이었다.

## 원래 구조: CAN 버스 하나

PiPER 의 마스터-슬레이브 모드는 원래 **두 팔을 CAN 선 하나로 묶는 것**을 전제로 한다.
마스터가 관절 목표 프레임을 버스에 뿌리면 슬레이브가 그걸 받아서 따라간다. PC 쪽 USB-CAN 모듈도 하나면 충분하고,
PC 는 같은 버스를 듣기만 하면 두 팔의 상태를 모두 볼 수 있다.

```
[마스터] ──┐
           ├── CAN 버스 ── [USB-CAN] ── PC (듣기만)
[슬레이브] ─┘
```

예전 장비에서 쓰던 수집 스크립트도 이 구조를 전제로 했다.

## 새 장비에서 생긴 일: "로봇이 안 잡힌다"

새로 세팅한 ARM64 리눅스 PC 에서는 상황이 달랐다. 두 팔 전원을 켜고 마스터를 움직여도 슬레이브가 꿈쩍하지 않았다.
배선을 확인해 보니 **마스터와 슬레이브가 각자 다른 USB-CAN 동글**(gs_usb 드라이버)에 따로 연결돼 있었다.
PC 에는 `can0`, `can1` 두 인터페이스가 생기고, 두 버스는 물리적으로 떨어져 있다.

```
[마스터]  ── CAN A ── [동글 1] ── can0 ─┐
                                        PC
[슬레이브] ── CAN B ── [동글 2] ── can1 ─┘
```

이 상태에서는 마스터의 명령이 슬레이브에 닿을 길이 없다. 선택지는 두 가지였다.

- **A안**: 선을 다시 묶어 CAN 버스 하나로 만든다.
- **B안**: PC 가 두 버스 사이에서 프레임을 중계한다.

장비 배치를 바꾸기 어려운 상황이라 B안으로 갔다. 결과적으로 이 선택 덕분에 PC 가 "연결 시점"을 직접 통제할 수 있게 됐고,
뒤에서 설명할 안전 장치(자세가 맞을 때만 연결)를 넣을 수 있었다.

## CAN 인터페이스 올리기

동글을 꽂으면 인터페이스는 생기지만 DOWN 상태다. 동글을 다시 꽂을 때마다 DOWN 으로 돌아가므로 매번 올려 줘야 한다.

```bash
sudo ip link set can0 type can bitrate 1000000
sudo ip link set can0 up
sudo ip link set can1 type can bitrate 1000000
sudo ip link set can1 up
```

PiPER 는 1Mbps 를 쓴다. `ip -details link show can0` 로 `state ERROR-ACTIVE`, `bitrate 1000000` 이 보이면 정상이다.

## 어느 동글이 마스터인가: 듣고 판별하기

동글을 뽑았다 꽂으면 `can0`/`can1` 이름이 바뀔 수 있다. 설정 파일에 이름을 고정해 두면 어느 날 조용히 뒤바뀐다.
그래서 이름을 믿지 않고, **각 버스를 0.5초씩 듣고 어떤 CAN ID 가 보이는지로 역할을 판별**하게 했다.

- 마스터는 관절 목표 `0x155~0x157` 과 그리퍼 목표 `0x159` 를 보낸다.
- 슬레이브는 관절 피드백 `0x2A5~0x2A7`, 그리퍼 피드백 `0x2A8`, 모터 드라이버 상태 `0x261~0x266` 등을 보낸다.

```python
def find_roles(quiet=False):
    cands = sorted(n for n in os.listdir("/sys/class/net") if n.startswith("can"))
    master = slave = None
    for name in cands:
        ids, err = listen(name, 0.5)          # 아무것도 보내지 않고 듣기만
        if ids is None:
            continue                          # DOWN 이면 ip link 명령을 안내
        has_m, has_s = 0x155 in ids, 0x2A5 in ids
        if has_m and not has_s:
            master = master or name
        elif has_s and not has_m:
            slave = slave or name
    return master, slave
```

두 ID 가 한 버스에서 같이 보이면 "이미 연결 중"이고, 아무것도 안 보이면 전원이나 선 문제다.
이 판별은 아무 프레임도 보내지 않으므로 팔이 켜져 있을 때 언제 돌려도 안전하다.

python-can 없이 표준 라이브러리 `socket` 의 SocketCAN 을 바로 썼다. 프레임 하나가 16바이트 고정 구조라 다루기 쉽다.

```python
CAN_FRAME = struct.Struct("=IB3x8s")   # can_id, dlc, padding, data[8]

def open_can(name):
    s = socket.socket(socket.PF_CAN, socket.SOCK_RAW, socket.CAN_RAW)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1 << 20)
    s.bind((name,))
    s.setblocking(False)
    return s
```

관절값은 프레임 하나에 두 관절씩, big-endian int32, 단위 0.001° 로 들어 있다.

```python
a, b = struct.unpack(">ii", data[:8])
q[i], q[i + 1] = a / 1000.0, b / 1000.0
```

## 중계 루프: 프레임을 손대지 않고 넘기기

중계 자체는 단순하다. `select` 로 두 소켓을 기다렸다가, 읽은 프레임을 **해석은 하되 내용은 바꾸지 않고** 반대편으로 그대로 보낸다.
두 팔을 CAN 선으로 직접 묶은 것과 같은 효과를 내는 것이 목표라서, 특정 ID 만 골라 넘기지 않고 모든 프레임을 양방향으로 넘겼다.

```python
def pump(self, wait=0.02):
    r, _, _ = select.select([self.sm, self.ss], [], [], wait)
    for sock in r:
        from_master = sock is self.sm
        try:
            while True:
                raw = sock.recv(16)
                cid, _, data = CAN_FRAME.unpack(raw)
                (self.master if from_master else self.slave).feed(cid & 0x1FFFFFFF, data)
                if self.linked:
                    (self.ss if from_master else self.sm).send(raw)
        except BlockingIOError:
            pass
```

양방향으로 넘기면 덤으로 좋은 점이 있다. 연결 중에는 **마스터 쪽 버스 하나만 들어도 두 팔이 다 보인다.**
그래서 CAN 버스 하나를 전제로 짠 기존 수집 코드(`piper_sdk` 로 한 버스를 읽는 코드)를 고치지 않고 그대로 쓸 수 있었다.

주의할 점이 하나 있었다. 중계 프로그램이 **두 개** 뜨면 한 프레임이 양쪽에서 계속 복사돼 버스가 끝없이 차오른다.
그래서 상태 파일에 `flock` 을 걸어 하나만 돌게 했다.

```python
lock = open(state_path() + ".lock", "w")
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except OSError:
    print("다른 연결 프로그램이 이미 돌고 있습니다", file=sys.stderr)
    return 3
```

## 그냥 이으면 안 된다: 자세가 맞을 때만 연결

처음 중계를 켰을 때 가장 무서운 장면은 **연결하는 순간 슬레이브가 마스터 자세로 '확' 도는 것**이다.
두 팔 자세가 크게 다르면 슬레이브는 그 차이를 한 번에 따라가려 한다.

그래서 연결 절차를 세 단계로 나눴다.

1. **마스터 Home**: 펌웨어 명령(`0x191`)으로 마스터를 접힌 자세(Home)로 보낸다. 안 되면 화면에 관절별 남은 각도를 보여 주고 손으로 맞추게 한다.
2. **슬레이브 Home**: 아직 두 버스가 떨어져 있으므로 PC 가 슬레이브에 직접 관절 목표를 보내 천천히(초당 10°) Home 으로 보낸다.
3. **자동 연결**: 두 팔의 관절 차이가 모두 **5° 이내로 1초 동안 유지**되면 그때 중계를 켠다.

```python
if not b.linked:
    if d is not None and max(d) <= a.tol:      # d = 관절별 |마스터 - 슬레이브|
        stable = stable or now
        if now - stable > 1.0:
            b.linked = True
    else:
        stable = None
```

연결 도중 한쪽 신호가 끊기면(전원, 선) 바로 연결을 끊고, 다시 이을 때도 같은 조건을 만족해야 한다.

슬레이브를 PC 로 움직이기 전에 한 가지 요령이 필요했다. **모터를 켜기 전에 "지금 자세"를 목표로 먼저 보내야** 한다.
그렇지 않으면 모터가 켜지는 순간 이전에 남아 있던 목표로 튈 수 있다.

```python
# 지금 자세를 목표로 먼저 보내고 모터를 켠다 → 켜는 순간 튀지 않음
for _ in range(3):
    for f in f_joints(q0):
        self.send(self.ss, f)
    self.send(self.ss, f_motion(a.speed_pct))
    self.send(self.ss, F_ENABLE_ALL)          # 0x471
```

## 백그라운드로 돌리기

중계는 수집 내내 살아 있어야 하므로 `start` 가 Home 과 연결 준비를 마친 뒤 `serve` 를 백그라운드로 띄운다.
메뉴 프로그램을 닫아도 연결은 유지되고, 상태는 JSON 파일에 0.5초마다 기록한다.

```bash
python3 teleop_bridge.py start      # ① 마스터 Home → ② 슬레이브 Home → ③ 자동 연결
python3 teleop_bridge.py status     # linked / waiting, 관절 차이, 초당 전달 프레임 수
python3 teleop_bridge.py stop       # 전달만 멈춤 (슬레이브는 그 자세에서 힘 유지)
python3 teleop_bridge.py check      # 듣기만: 두 팔 신호와 관절 차이
```

상태 파일에는 연결 상태, 관절별 차이, 초당 전달 프레임 수, 전송 실패 수가 들어 있어서 "지금 연결이 살아 있나"를 바로 확인할 수 있다.

## 보내지 않기로 한 프레임

중계를 만들면서 **절대 보내지 않기로 한 프레임**도 정했다.

- `0x470` (마스터/슬레이브 역할 설정): 버스 전체에 방송되는 설정이라, 한쪽에 보낸다고 생각했는데 **마스터 설정까지 바뀐 적이 있다.**
  중계가 켜져 있으면 더더욱 반대편으로 넘어간다.
- `0x150` (비상정지): 이름과 달리 모터가 꺼지면서 팔이 처진다. PiPER 는 브레이크가 없어서 이게 더 위험하다.
  이 이야기는 [다음 글](../2026-12-09-piper-home-gripper-safety/)에서 자세히 다룬다.

## 정리

- 두 팔이 서로 다른 USB-CAN 동글에 붙어 있으면 펌웨어 마스터-슬레이브가 동작하지 않는다.
- PC 가 SocketCAN 으로 두 버스를 열고 프레임을 그대로 양방향 전달하면 선으로 묶은 것과 같은 효과를 낸다.
- 인터페이스 이름은 믿지 말고, 듣고 보이는 CAN ID 로 역할을 판별한다.
- 연결은 두 팔 자세가 맞을 때만 한다. 모터를 켤 때는 현재 자세를 목표로 먼저 보낸다.

다음 글에서는 Home 이 2~3° 앞에서 멈추는 문제, 끝까지 안 열리는 그리퍼, 브레이크 없는 팔의 모터를 안전하게 끄는 방법을 다룬다.

---

작성: [kimsuckhyun](https://github.com/kimsuckhyun) · 공동 작성: [Jinho Ju (@Wlsghdh)](https://github.com/Wlsghdh)
