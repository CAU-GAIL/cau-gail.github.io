---
title: "[로봇 팔 데이터 수집 3] USB 카메라 두 대 세팅기: 같은 시리얼, 15fps, 끊기는 원격 데스크톱"
date: 2026-12-09T12:00:00+09:00
draft: false
author: ["kimsuckhyun", "Jinho Ju"]
categories: ["Robotics"]
tags: ["V4L2", "OpenCV", "USB Camera", "Wayland", "Python"]
series: ["Robot Arm Data Collection"]
summary: "3인칭 카메라와 손목 카메라를 붙이면서 겪은 일들. 시리얼이 같아 구분이 안 되는 카메라, 어두우면 15fps 로 떨어지는 자동 노출, OpenCV 창을 띄우면 죽는 원격 데스크톱까지."
math: false
---

원격조종 데이터에는 로봇 상태와 함께 카메라 영상이 들어간다. 이번 세팅에서는 두 대를 쓴다.

- **3인칭 카메라** (`cam_high`): 작업 공간 전체를 위에서 비스듬히 본다.
- **손목 카메라** (`cam_wrist`): 그리퍼 근처에 붙어서 집게와 물체를 가까이 본다.

목표는 단순하다. 두 대 모두 MJPG 640×480 **30fps** 로, 녹화할 때마다 같은 화면 구도로 찍는다.
막상 해 보니 이 "단순한" 목표의 거의 모든 항목에서 한 번씩 막혔다.

## 1. `/dev/videoN` 을 쓰면 안 되는 이유

리눅스에서 USB 카메라를 꽂으면 `/dev/video0`, `/dev/video2` 같은 장치가 생긴다. 문제는 **이 번호가 부팅이나 재연결마다 바뀔 수 있다는 것**이다.
번호로 설정해 두면 어느 날 3인칭과 손목 카메라가 **조용히 뒤바뀐다.** 에러도 안 나고, 데이터만 엉망이 된다.

보통은 udev 가 만들어 주는 고정 링크를 쓴다.

```bash
ls -l /dev/v4l/by-id/     # 제조사_모델_시리얼 기준
ls -l /dev/v4l/by-path/   # USB 포트 위치 기준
```

그런데 우리 카메라 두 대는 **시리얼 번호가 같았다.** by-id 링크 이름이 같아서 둘을 구분할 수 없었다.
그래서 by-path 를 쓰기로 했다. by-path 는 "어느 USB 포트에 꽂혔는가"로 이름이 정해진다.

```yaml
cameras:
  - name: cam_high
    device: /dev/v4l/by-path/platform-<컨트롤러>-usb-0:1:1.0-video-index0   # 3인칭 포트
  - name: cam_wrist
    device: /dev/v4l/by-path/platform-<컨트롤러>-usb-0:1:1.0-video-index0   # 손목 포트 (컨트롤러 번호가 다름)
```

대신 **카메라를 다른 포트로 옮기면 경로가 바뀐다.** 포트에 라벨을 붙여 두고, 어느 쪽이 3인칭인지는 화면을 띄워 눈으로 확인한 뒤 설정에 적었다.
한 장치가 `video-index0`, `video-index1` 두 개를 만드는데, 영상은 `index0` 쪽이다.

### OpenCV 가 by-path 경로를 못 여는 경우

일부 OpenCV 빌드는 `/dev/v4l/by-path/...` 같은 문자열 경로로 `VideoCapture` 를 열지 못했다.
그래서 링크를 실제 장치로 풀어서 번호로 연다. 설정에는 고정 경로를 쓰고, 여는 순간에만 번호로 바꾸는 방식이다.

```python
real = os.path.realpath(self.dev)          # by-path 링크 → /dev/videoN
src = int(real[10:]) if real.startswith("/dev/video") and real[10:].isdigit() else self.dev
self.cap = cv2.VideoCapture(src, cv2.CAP_V4L2)
self.cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
self.cap.set(cv2.CAP_PROP_FPS, 30)
self.cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)   # 오래된 프레임이 쌓이지 않게
```

FOURCC 를 MJPG 로 꼭 지정해야 한다. 지정하지 않으면 YUYV(무압축)로 열리는 경우가 있는데,
무압축 YUYV 640×480 은 한 대에 초당 약 18MB 라, 두 대를 같은 USB 2.0 버스에서 30fps 로 받으면 대역폭이 빠듯해진다.

## 2. 지원 형식과 "실제" fps 를 따로 확인하기

카메라가 30fps 를 "지원한다"는 것과 실제로 30fps 가 "나온다"는 건 다르다. 수집 전 점검(`collect.py check`)에서 두 가지를 따로 본다.

**지원 형식**: `v4l2-ctl --list-formats-ext` 출력을 파싱해 `MJPG 640x480 @ 30` 이 목록에 있는지 본다.

```bash
v4l2-ctl -d <장치 경로> --list-formats-ext
v4l2-ctl -d <장치 경로> -L          # 노출/화이트밸런스/초점 컨트롤 이름과 현재 값
```

**실제 fps**: 두 대를 **동시에** 연 상태로 5초 동안 새로 들어온 프레임 수를 센다.
한 대씩 열면 괜찮다가 두 대를 같이 열 때 USB 대역폭이 모자라 떨어지는 경우가 있어서, 반드시 동시에 잰다.

```python
got = (c.latest()[3] - f0[n]) / el          # 프레임 번호 증가량 / 경과 시간
lvl = "PASS" if got >= 28 else ("WARN" if got >= 20 else "FAIL")
hint = "" if got >= 28 else "  → 자동 노출이 어두워서 셔터를 늘렸거나 USB 대역폭 부족(같은 허브?) 가능"
```

## 3. 불을 끄면 15fps

어느 날 저녁, 3인칭 카메라가 15fps 로 떨어져 있었다. 낮에는 30fps 였다.
원인은 **자동 노출**이었다. 어두우면 카메라가 밝게 찍으려고 셔터 시간을 늘리는데, 셔터가 1/30초보다 길어지면 30fps 를 낼 수 없다.

### 시도 1: 노출을 수동으로 고정 → 실패

정석적인 해결은 노출을 수동으로 고정하는 것이다.

```bash
v4l2-ctl -d <장치 경로> -c auto_exposure=1,exposure_time_absolute=150
```

그런데 이 카메라는 반응이 이상했다.

- 수동 노출(`auto_exposure=1`)로 바꾸자 **노출값을 무시하고 화면이 하얗게 날아갔다.**
- fps 는 여전히 15fps 로 **굳었다.**
- 자동으로 되돌리는 명령(`auto_exposure=0`)도 **거부했다.**

결국 USB 를 **같은 포트에** 다시 꽂아서야 원래대로 돌아왔다(다른 포트에 꽂으면 by-path 경로가 바뀐다).

### 시도 2: 조명 → 성공

카메라 설정으로 풀 수 없으니 환경을 바꿨다. **조명을 켜서 작업 공간을 충분히 밝게** 하니 자동 노출 상태에서도 30fps 가 유지됐다.
설정 파일에는 다음 사람을 위해 경고를 남겼다.

```yaml
# ! 이 카메라는 수동 노출(auto_exposure=1)로 바꾸면 노출값을 무시하고 하얗게 날아간 채 15fps 로 굳고,
#   자동으로 되돌리는 명령도 거부함 → USB 를 같은 포트에 다시 꽂아야 복구. 노출은 고정하지 말 것.
v4l2_controls: ""
```

교훈: 카메라 컨트롤은 모델마다 동작이 다르다. 고정값을 쓸 때는 **쓰고 나서 다시 읽어** 실제로 적용됐는지 확인해야 한다.
수집 코드도 컨트롤을 적용한 뒤 `v4l2-ctl -C` 로 다시 읽어 "설정값 / 읽은 값"을 점검 결과에 같이 보여 준다.

## 4. 권한: 그룹에 넣었는데도 안 열린다

카메라 장치는 `video` 그룹 권한이다. 사용자를 그룹에 추가했는데도 카메라가 열리지 않았다.
**그룹 변경은 새 로그인 세션부터 적용**되기 때문이다. 이미 떠 있던 셸이나 tmux 서버는 옛 권한을 그대로 갖고 있다.

```bash
sudo usermod -aG video $USER
# 이미 떠 있는 tmux 는 옛 권한 → tmux 서버를 새로 띄우거나
sg video -c "python3 collect.py check"
```

## 5. 매번 같은 구도인가: ORB 로 카메라 위치 점검

데이터를 며칠에 걸쳐 모으다 보면 누가 카메라를 건드려서 구도가 조금씩 바뀐다.
그래서 처음에 **기준 사진**을 찍어 두고, 수집 전과 10 에피소드마다 지금 화면과 비교한다.

방법은 고전적인 특징점 매칭이다.

1. 두 이미지에서 ORB 특징점 2000개를 뽑는다.
2. 해밍 거리로 매칭하고 좋은 것 600개만 남긴다.
3. RANSAC 으로 **닮음변환**(이동 + 회전 + 균일 배율)을 추정한다.
4. 화면 중심이 얼마나 옮겨졌는지, 회전각, 배율, 밝기 차이를 본다.

```python
orb = cv2.ORB_create(2000)
k0, d0 = orb.detectAndCompute(g0, None)
k1, d1 = orb.detectAndCompute(g1, None)
m = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True).match(d0, d1)
m = sorted(m, key=lambda x: x.distance)[:600]
p0 = np.float32([k0[x.queryIdx].pt for x in m])
p1 = np.float32([k1[x.trainIdx].pt for x in m])
M, inl = cv2.estimateAffinePartial2D(p0, p1, method=cv2.RANSAC, ransacReprojThreshold=2.0)

c = np.array([w / 2.0, h / 2.0, 1.0])
shift = M @ c - c[:2]                               # 화면 중심 이동 (px)
scale = math.hypot(M[0, 0], M[1, 0])
rot = math.degrees(math.atan2(M[1, 0], M[0, 0]))
```

호모그래피가 아니라 `estimateAffinePartial2D` 를 쓴 이유는, 고정된 카메라가 살짝 밀리거나 돌아가는 상황에는 자유도 4개(이동 2, 회전 1, 배율 1)면 충분하고
자유도가 적을수록 매칭이 조금 나빠도 추정이 안정적이기 때문이다.

3인칭 카메라 기준은 빡빡하게 잡았다.

```yaml
camera_check:
  max_shift_px: 5
  max_rot_deg: 0.5
  max_scale_diff: 0.01
  max_brightness_diff: 0.10
  min_inliers: 25
```

### 손목 카메라는 기준을 다르게

손목 카메라에 같은 기준을 적용했더니 **매번 실패**했다. 손목 카메라는 팔과 함께 움직이는데,
[지난 글](../2026-12-09-piper-home-gripper-safety/)에서 본 것처럼 펌웨어 Home 이 매번 0° 앞 2~3° 에서 멈춘다.
같은 Home 이라도 화면이 10~20px, 1~2° 씩 달라진다.

그래서 손목 카메라는 "카메라가 빠지거나 크게 돌아갔는지"만 보도록 기준을 느슨하게(40px, 5°) 하고, 실패해도 **수집을 막지 않고 경고만** 한다.
3인칭 카메라는 물체 배치 점의 기준이기도 해서 기준 밖이면 수집을 막는다.

기준 사진을 찍을 때도 순서가 있다. **손목 카메라 기준 사진은 팔을 Home 에 둔 상태에서** 찍어야 비교가 의미 있다.
비교할 때는 기준 사진과 현재 화면을 반투명하게 겹쳐 보여 줘서, 작업자가 화면을 보면서 카메라를 움직여 맞출 수 있게 했다.

## 6. OpenCV 창을 띄우면 원격 데스크톱이 죽는다

수집 화면은 처음에 OpenCV 창(`cv2.imshow`)으로 만들었다. 수집 PC 에는 모니터가 없어서 노트북에서 원격 데스크톱으로 접속해 썼는데,
**잘 실행됐다고 뜨다가 원격 접속이 통째로 끊기는** 일이 반복됐다.

원인은 Ubuntu 24.04 의 **Wayland 세션**이었다. OpenCV 의 Qt 백엔드가 xcb(X11) 창을 만들려다
gnome-shell 을 죽이고, 그 위에서 돌던 원격 데스크톱 세션도 같이 끊겼다.

### 해결: 화면을 파일로 그리고 브라우저로 보기

창을 아예 띄우지 않는 쪽으로 구조를 바꿨다.

1. 수집 프로그램은 그리던 화면을 **`/dev/shm` 의 JPEG 파일**로 초당 15장 쓴다(메모리 파일 시스템이라 디스크를 닳게 하지 않는다).
2. 작은 HTTP 서버(`web_view.py`)가 파일이 바뀔 때마다 `multipart/x-mixed-replace` (MJPEG 스트림)로 브라우저에 보낸다.
3. 키 입력은 그대로 터미널(SSH 도 됨)에서 받는다.

```python
def show(win, img, gui):
    snap = os.environ.get("COLLECT_SNAPSHOT")          # 예: /dev/shm/piper_view_<uid>.jpg
    every = float(os.environ.get("COLLECT_SNAPSHOT_EVERY", "0.3"))
    if snap and time.time() - _last_snap[0] > every:
        _last_snap[0] = time.time()
        root, ext = os.path.splitext(snap)
        tmp = f"{root}.{os.getpid()}.tmp{ext}"
        cv2.imwrite(tmp, img, [cv2.IMWRITE_JPEG_QUALITY, 80])
        os.replace(tmp, snap)                          # 반쯤 쓴 파일을 서버가 읽지 않게
    if gui:
        cv2.imshow(win, img)
```

```python
elif self.path == "/stream":
    self.send_response(200)
    self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=f")
    self.end_headers()
    while True:
        t = os.stat(a.file).st_mtime
        if t != last:
            data, last = read()
            self.wfile.write(b"--f\r\nContent-Type: image/jpeg\r\nContent-Length: "
                             + str(len(data)).encode() + b"\r\n\r\n" + data + b"\r\n")
        time.sleep(0.03)
```

브라우저에서는 `<img src="/stream">` 한 줄이면 실시간 영상처럼 보인다.

이 구조의 장점은 **서버가 카메라를 직접 열지 않는다**는 점이다. V4L2 카메라는 한 프로세스만 열 수 있어서,
카메라를 직접 여는 미리보기 도구(`cam_view.py`)는 수집 전에 반드시 꺼야 했다. 파일을 중계하는 방식은 수집과 동시에 써도 충돌이 없다.
OpenCV 창은 모니터를 직접 꽂았을 때만 `--window` 옵션으로 띄운다.

## 정리

| 문제 | 해결 |
|---|---|
| `/dev/videoN` 이 바뀌어 카메라가 뒤바뀜 | `/dev/v4l/by-path` (시리얼이 같아 by-id 불가) |
| OpenCV 가 링크 경로를 못 엶 | `realpath` 로 풀어 번호로 열기 |
| 두 대 동시 사용 시 fps 저하 가능성 | MJPG 강제, 두 대 동시에 실제 fps 측정 |
| 어두우면 15fps | 노출 고정은 이 카메라에서 실패 → 조명으로 해결 |
| 그룹 추가 후에도 권한 없음 | 새 세션 또는 `sg video -c` |
| 카메라 구도 변화 | ORB + 닮음변환으로 기준 사진과 비교, 손목은 느슨하게 |
| OpenCV 창이 원격 데스크톱을 죽임 | `/dev/shm` 스냅샷 + MJPEG 브라우저 보기 |

다음 글에서는 이 하드웨어 위에 올린 수집 도구, 즉 번호 메뉴, 녹화 앞뒤 대기 구간 자르기, 물체 배치 관리 이야기를 한다.

---

작성: [kimsuckhyun](https://github.com/kimsuckhyun) · 공동 작성: [Jinho Ju (@Wlsghdh)](https://github.com/Wlsghdh)
