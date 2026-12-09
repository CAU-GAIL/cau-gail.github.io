---
title: "[로봇 팔 데이터 수집 1] USB-CAN 동글 두 개로 원격조종 잇기"
description: "마스터와 슬레이브가 서로 다른 USB-CAN 동글에 붙어 원격조종이 안 됐다. PC 가 두 CAN 버스를 중계하게 만든 기록."
pubDatetime: 2026-12-09T10:00:00+09:00
tags: ["robotics", "piper", "can", "teleoperation"]
series: "Robot Arm Data Collection"
authors:
  - name: kimsuckhyun
    url: https://github.com/kimsuckhyun
  - name: Jinho Ju
    url: https://github.com/Wlsghdh
draft: false
---

AgileX PiPER 팔 두 대로 원격조종(teleoperation) 데이터 수집 환경을 만든 기록이다. 사람이 **마스터** 팔을 잡고 움직이면 **슬레이브** 팔이 따라 하고, PC 는 그 과정을 30Hz 로 기록한다.

![사람이 잡고 움직이는 마스터 팔](./master-handle.jpg)

## 문제: 마스터를 움직여도 슬레이브가 안 따라온다

PiPER 의 마스터-슬레이브 모드는 두 팔을 **CAN 버스 하나**로 묶는 것을 전제로 한다. 그런데 새 PC 에서는 두 팔이 **각자 다른 USB-CAN 동글**에 붙어 있었다. 버스가 떨어져 있으니 마스터의 명령이 슬레이브에 닿지 않는다.

![CAN 버스 구성 비교](./can-topology.svg)

선을 다시 묶는 대신 **PC 가 두 버스를 중계**하기로 했다. 덕분에 "언제 연결할지"를 PC 가 정할 수 있게 됐다.

## CAN 올리기와 역할 판별

동글을 꽂으면 인터페이스가 DOWN 상태로 생긴다. 다시 꽂을 때마다 올려 줘야 한다.

```bash
sudo ip link set can0 type can bitrate 1000000 && sudo ip link set can0 up
sudo ip link set can1 type can bitrate 1000000 && sudo ip link set can1 up
```

`can0`/`can1` 이름은 다시 꽂으면 바뀔 수 있다. 그래서 이름 대신 **0.5초 동안 들어서 보이는 CAN ID** 로 역할을 정한다. 마스터는 관절 목표 `0x155`, 슬레이브는 관절 피드백 `0x2A5` 를 보낸다.

```python
ids, err = listen(name, 0.5)              # 아무것도 보내지 않고 듣기만
has_m, has_s = 0x155 in ids, 0x2A5 in ids
if has_m and not has_s: master = name
elif has_s and not has_m: slave = name
```

## 중계: 프레임을 바꾸지 않고 넘기기

python-can 없이 표준 라이브러리 SocketCAN 으로 두 버스를 열고, 읽은 프레임을 반대편으로 **그대로** 보낸다.

```python
CAN_FRAME = struct.Struct("=IB3x8s")      # can_id, dlc, pad, data[8]

r, _, _ = select.select([sm, ss], [], [], 0.02)
for sock in r:
    raw = sock.recv(16)
    if linked:
        (ss if sock is sm else sm).send(raw)
```

양방향으로 넘기면 연결 중에는 마스터 쪽 버스 하나에 두 팔이 다 보인다. 그래서 버스 하나를 전제로 짠 기존 수집 코드를 고치지 않고 그대로 썼다.

중계 프로그램이 두 개 뜨면 프레임이 끝없이 복사된다. 그래서 `flock` 으로 하나만 돌게 했다.

## 자세가 맞을 때만 연결

그냥 이으면 연결 순간 슬레이브가 마스터 자세로 **'확' 돈다**. 그래서 순서를 정했다.

1. 마스터를 Home 으로 보낸다. 펌웨어 명령을 쓰고, 안 되면 손으로 맞춘다.
2. 슬레이브는 PC 가 초당 10° 로 천천히 Home 에 보낸다.
3. 두 팔의 관절 차이가 **5° 이내로 1초** 유지되면 연결한다.

슬레이브 모터를 켤 때는 **현재 자세를 목표로 먼저 보낸 뒤** 켠다. 그래야 켜지는 순간 이전 목표로 튀지 않는다.

연결은 백그라운드에서 계속 돌고, 상태는 JSON 파일로 확인한다.

```bash
python3 teleop_bridge.py start    # 마스터 Home → 슬레이브 Home → 자동 연결
python3 teleop_bridge.py status   # linked / waiting, 관절 차이, 초당 전달 수
python3 teleop_bridge.py stop     # 전달만 멈춤 (슬레이브는 자세 유지)
```

## 보내지 않는 프레임

- **`0x470` (역할 설정)**: 버스 전체에 방송된다. 한쪽에만 보낸다고 생각했다가 **마스터 설정까지 바뀐 적이 있다.**
- **`0x150` (비상정지)**: 모터가 꺼져 팔이 처진다. PiPER 는 브레이크가 없다. 자세한 이야기는 다음 글에서 한다.

## 요약

- 동글이 두 개면 펌웨어 마스터-슬레이브가 동작하지 않는다. PC 가 SocketCAN 으로 중계하면 된다.
- 인터페이스 이름 대신 CAN ID 로 역할을 판별한다.
- 연결은 두 팔 자세가 맞을 때만 한다.
