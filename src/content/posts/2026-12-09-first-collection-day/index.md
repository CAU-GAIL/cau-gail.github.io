---
title: "[로봇 팔 데이터 수집 5] 실제 수집 첫날 현장 기록"
description: "도구를 다 만들고 처음으로 실제 데이터를 모은 날. 현장 세팅, 원격조종 모습, 그리고 하루 동안 고친 것들."
pubDatetime: 2026-12-09T20:00:00+09:00
tags: ["robotics", "piper", "teleoperation", "data-collection"]
series: "Robot Arm Data Collection"
authors:
  - name: kimsuckhyun
    url: https://github.com/kimsuckhyun
  - name: Jinho Ju
    url: https://github.com/Wlsghdh
draft: false
---

1~4편에서 만든 장비와 도구로 처음 실제 데이터를 모았다. 이 글은 그날의 현장 기록이다.

## 현장 세팅

![수집 현장 전경. 앞쪽 검은 책상에 마스터, 칸막이 너머 나무 책상에 슬레이브](./setup-overview.jpg)

- **앞쪽 검은 책상**: 마스터 팔과 작업자용 노트북. 노트북에서 SSH 로 수집 메뉴를 조작하고, 브라우저로 수집 화면을 본다.
- **칸막이 너머 나무 책상**: 슬레이브 팔, 3인칭 카메라(스탠드), 작업 물체(큐브, 종이컵, 그릇).
- **손목 카메라**: 슬레이브 그리퍼 위에 붙어 있다.

![작업대 쪽에서 본 슬레이브 팔과 물체들](./slave-side-2.jpg)

## 원격조종하는 모습

작업자가 마스터 손잡이를 잡고 움직이면, 칸막이 너머 슬레이브가 그대로 따라 한다.

<video controls muted playsinline preload="metadata" poster="/media/2026-12-09-first-collection-day/teleop-poster.jpg" style="width:100%;border-radius:8px">
  <source src="/media/2026-12-09-first-collection-day/teleop.mp4" type="video/mp4" />
</video>

## 오늘 고친 것들

### 1. 기준 사진은 물체를 놓은 직후에 다시

배치를 하나로 고정하고, 물체를 기준 자리에 둔 채 3인칭 기준 사진을 찍었다. 몇 분 뒤 다시 찍어 [3편](/posts/2026-12-09-usb-camera-setup)의 비교 도구로 맞춰 보니, **큐브만 약 1cm 옮겨져 있었다.**

그래서 배치 점을 새 사진에 맞춰 다시 찍었다. 기준 사진은 "물체를 놓은 직후, 수집 바로 전"에 찍어야 한다.

### 2. 카메라 권한 문제, 또

수집 메뉴가 카메라를 못 열었다. [3편](/posts/2026-12-09-usb-camera-setup)에서 본 것과 같은 원인이었다. 쓰던 tmux 서버가 `video` 그룹에 들어가기 **전에** 떠 있었다.

```bash
sg video -c "python3 pipeline.py"
```

수집은 꼭 tmux 안에서 돌린다. 원격 접속이 끊겨도 수집 프로그램은 살아 있고, 다시 접속해서 `tmux attach` 하면 된다.

### 3. 녹화 시작을 관절 기준으로

예전에는 마스터 끝점이 2mm 또는 1° 움직이면 녹화가 시작된 것으로 봤다. 그런데 손목만 살짝 돌리는 동작은 끝점 변화로는 아주 작게 잡혀서, 시작이 늦게 판정됐다.

그래서 **관절 하나라도 0.5° 넘게 움직이면** 시작으로 보는 조건을 더했다. 저장은 움직이기 직전 1프레임부터 한다. 이 프레임이 에피소드의 첫 자세가 된다.

### 4. 데이터 넘기기: tar + md5

모은 데이터는 학습 서버로 옮겼다.

- **압축하지 않은 tar**: HDF5 가 이미 gzip 으로 압축돼 있어서 다시 압축해도 거의 줄지 않는다.
- **검증 파일 두 개**: tar 전체의 md5, 그리고 안에 든 파일별 md5 목록(MANIFEST)을 같이 만든다.
- **보내기 전 확인**: 임시 폴더에 풀어서 파일별 md5 를 모두 대조했다.

수집 PC 에는 서버 접속 키가 없었다. 그래서 노트북을 거쳐 `scp -3` 으로 바로 복사했다.

```bash
scp -3 <수집PC>:export/data.tar* <서버Host>:<경로>/
ssh <서버Host> "cd <경로> && md5sum -c data.tar.md5"   # data.tar: OK
```

처음엔 바로 실패했다. Windows 에서 메시지가 깨져 나와서 원인을 알기 어려웠다.

```
ssh: Could not resolve hostname <서버host>: \276\313\267\301...
```

깨진 부분은 Windows 의 한글 메시지("알려진 호스트가 없습니다")였다. `~/.ssh/config` 의 `Host` 이름은 **대소문자를 구분**하는데, 소문자로 적어서 못 찾은 것이었다. config 에 적힌 이름 그대로 쓰니 복사가 됐다.

## 남은 것

- 저장된 궤적을 슬레이브로 다시 재생해 좌표계를 검증하는 기능을 만든다.

![위에서 본 작업 공간. 앞쪽 마스터, 칸막이 너머 슬레이브](./top-view.jpg)
