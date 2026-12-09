---
title: "[로봇 팔 데이터 수집 3] USB 카메라 두 대: 같은 시리얼, 15fps, 죽는 원격 데스크톱"
description: "시리얼이 같아 구분이 안 되는 카메라, 어두우면 15fps 로 떨어지는 자동 노출, OpenCV 창이 죽이는 원격 데스크톱까지."
pubDatetime: 2026-12-09T12:00:00+09:00
tags: ["robotics", "camera", "v4l2", "opencv"]
series: "Robot Arm Data Collection"
authors:
  - name: kimsuckhyun
    url: https://github.com/kimsuckhyun
  - name: Jinho Ju
    url: https://github.com/Wlsghdh
draft: false
---

카메라는 두 대를 쓴다. 작업대 전체를 보는 **3인칭 카메라**(스탠드)와 그리퍼 위의 **손목 카메라**다. 목표는 둘 다 MJPG 640×480 **30fps** 로, 매번 같은 구도로 찍는 것이다.

![3인칭 카메라(스탠드)와 손목 카메라(그리퍼 위)](./cameras.jpg)

## 1. `/dev/videoN` 대신 by-path

`/dev/video0` 같은 번호는 재부팅하거나 다시 꽂으면 바뀐다. 그러면 3인칭과 손목 카메라가 **조용히 뒤바뀐다.**

보통은 `/dev/v4l/by-id/` 를 쓰지만, 우리 카메라 두 대는 **시리얼이 같아서** 구분이 안 됐다. 그래서 USB 포트 위치로 정해지는 `/dev/v4l/by-path/` 를 쓴다. 대신 카메라를 다른 포트로 옮기면 안 된다.

```yaml
cameras:
  - name: cam_high
    device: /dev/v4l/by-path/platform-<컨트롤러>-usb-0:1:1.0-video-index0
```

일부 OpenCV 빌드는 링크 경로를 못 연다. 그래서 `realpath` 로 실제 번호를 찾아서 연다. FOURCC 는 꼭 MJPG 로 지정한다. 무압축 YUYV 로 열리면 두 대를 30fps 로 받기에 USB 대역폭이 빠듯하다.

```python
real = os.path.realpath(dev)                       # → /dev/videoN
cap = cv2.VideoCapture(int(real[10:]), cv2.CAP_V4L2)
cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
```

수집 전 점검에서는 두 대를 **동시에** 열고 5초 동안 실제 fps 를 잰다. 한 대씩 재면 대역폭 문제가 안 보인다.

## 2. 불을 끄면 15fps

어두우면 자동 노출이 셔터를 늘린다. 셔터가 1/30초보다 길어지면 30fps 가 안 나온다.

노출을 수동으로 고정해 봤다.

```bash
v4l2-ctl -d <장치> -c auto_exposure=1,exposure_time_absolute=150
```

결과는 최악이었다. 이 카메라는 노출값을 무시하고 **하얗게 날아간 채 15fps 로 굳었다.** 자동으로 되돌리는 명령도 거부해서, USB 를 **같은 포트에** 다시 꽂아야 복구됐다.

결국 **조명을 켜서** 해결했다. 설정 파일에는 "이 카메라는 노출을 고정하지 말 것"이라는 경고를 남겼다.

## 3. 그룹에 넣었는데 권한이 없다

카메라는 `video` 그룹 권한이다. 사용자를 그룹에 넣어도 **이미 떠 있던 셸과 tmux 는 옛 권한**을 그대로 갖고 있다.

```bash
sg video -c "python3 pipeline.py"   # 재부팅 없이 그룹 권한 붙여 실행
```

## 4. 같은 구도인가: ORB 로 점검

처음에 기준 사진을 찍어 두고, 수집 전과 10 에피소드마다 지금 화면과 비교한다. ORB 특징점을 매칭하고, RANSAC 으로 **닮음변환**(이동, 회전, 배율)을 추정한다.

```python
M, inl = cv2.estimateAffinePartial2D(p0, p1, method=cv2.RANSAC, ransacReprojThreshold=2.0)
shift = M @ c - c[:2]                       # 화면 중심 이동 (px)
rot = math.degrees(math.atan2(M[1, 0], M[0, 0]))
```

3인칭 카메라는 5px, 0.5° 를 넘으면 수집을 막는다. 손목 카메라는 Home 이 매번 2~3° 다르게 서서 화면도 10~20px 흔들린다. 그래서 기준을 40px, 5° 로 느슨하게 하고 경고만 한다.

## 5. OpenCV 창이 원격 데스크톱을 죽인다

수집 PC 에는 모니터가 없어서 노트북으로 원격 접속해 쓴다. 그런데 미리보기 창(`cv2.imshow`)을 띄우면 **원격 접속이 통째로 끊겼다.**

원인은 Ubuntu 24.04 의 Wayland 세션이었다. OpenCV 의 Qt(xcb) 창이 gnome-shell 을 죽였다.

![작업 공간을 위에서 본 모습. 앞쪽이 마스터, 칸막이 너머가 슬레이브](./top-view.jpg)

해결은 창을 아예 띄우지 않는 것이었다. 수집 화면을 `/dev/shm` 의 JPEG 파일로 그리고, 작은 HTTP 서버가 그걸 브라우저로 스트리밍한다.

![화면을 파일로 그리고 브라우저로 보는 구조](./web-view.svg)

```python
self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=f")
while True:
    if os.stat(path).st_mtime != last:
        data, last = read()
        self.wfile.write(b"--f\r\nContent-Type: image/jpeg\r\n\r\n" + data + b"\r\n")
    time.sleep(0.03)
```

이 서버는 **카메라를 직접 열지 않는다.** 그래서 수집과 동시에 써도 장치가 충돌하지 않는다.

## 요약

| 문제 | 해결 |
|---|---|
| 카메라 번호가 바뀜, 시리얼도 같음 | by-path |
| 어두우면 15fps, 노출 고정 실패 | 조명 |
| 그룹 추가 후에도 권한 없음 | `sg video -c` |
| 구도 변화 | ORB + 닮음변환 비교 |
| OpenCV 창이 원격 세션을 죽임 | `/dev/shm` + 브라우저 스트림 |
