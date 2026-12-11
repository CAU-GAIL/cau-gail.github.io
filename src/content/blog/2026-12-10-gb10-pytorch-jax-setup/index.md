---
title: "[로봇 팔 데이터 수집 6] 로봇 옆 GB10 에서 모델을 처음 돌린 날"
summary: "모은 데이터로 학습한 정책 모델을 로봇 옆 PC(GB10, aarch64)에 올려 처음으로 팔을 움직였다. 환경 구성, 첫 동작, 그리고 하루 동안 고친 것들."
date: 2026-12-10T20:00:00+09:00
tags: ["robotics", "piper", "gb10", "pytorch", "jax"]
series: "Robot Arm Data Collection"
authors:
  - name: kimsuckhyun
    url: https://github.com/kimsuckhyun
  - name: Jinho Ju
    url: https://github.com/Wlsghdh
draft: false
---

[5편](/posts/2026-12-09-first-collection-day)에서 모은 데이터로 학습한 정책 모델을 로봇 옆 PC 에 올려, 처음으로 사람 손 없이 팔을 움직였다. 이 글은 그날의 현장 기록이다.

## 현장 구성

학습은 x86 GPU 서버에서 했지만, 로봇 옆 PC 는 **NVIDIA GB10** 이다.

| 항목 | 값 |
|---|---|
| CPU | aarch64 (ARM) |
| GPU | GB10, compute capability **12.1** (`sm_121`) |
| CUDA 드라이버 | 13 |
| 메모리 | CPU·GPU 공유 |

모델마다 요구하는 라이브러리 버전이 서로 부딪혀서, 파이썬 환경을 셋으로 나눴다.

![GB10 안의 파이썬 환경 구성](./envs.svg)

- **수집 환경**: 5편에서 쓰던 conda 환경 그대로. 로봇·카메라 코드를 다시 만들지 않는다.
- **정책 서버**: 모델별 uv 가상환경. 수집 환경과는 websocket + msgpack 으로만 이야기한다.

설치는 스크립트 하나로 하되, 단계마다 로그를 남기고 끝난 단계는 건너뛴다. 실패한 단계만 다시 돌릴 수 있다.

```bash
bash setup_gb10.sh                 # 처음 한 번
STEP=4 FORCE=1 bash setup_gb10.sh  # 4단계만 다시
```

## 모델이 처음 팔을 움직인 모습

3인칭 카메라 화면이다. 모델이 카메라 화면과 팔 상태를 보고 큐브를 집어, 컵을 피해 그릇에 넣는다. 사람은 시작 키만 눌렀다.

<video controls muted playsinline preload="metadata" poster="/media/2026-12-10-gb10-pytorch-jax-setup/policy-run-poster.jpg" style="width:100%;border-radius:8px">
  <source src="/media/2026-12-10-gb10-pytorch-jax-setup/policy-run.mp4" type="video/mp4" />
</video>

여기까지 오는 데 하루가 걸렸다.

## 오늘 고친 것들

### 1. PyTorch: "지원 범위 밖" 경고는 실패가 아니었다

aarch64 + CUDA 13 휠(`cu130`)을 불러오자마자 경고가 나왔다.

```text
UserWarning: Found GPU0 NVIDIA GB10 which is of cuda capability 12.1.
    Minimum and Maximum cuda capability supported by this version of PyTorch is
    (8.0) - (12.0)
```

휠에는 `sm_120` 까지만 들어 있다. 경고만 보고 판단하지 않고, 실제로 쓰는 연산(bf16 행렬곱, conv)을 GPU 에서 돌려 봤다. 결과는 정상이었다. 같은 12.x 계열이라 `sm_120` 커널이 그대로 돈 것으로 보인다. 설치 스크립트의 통과 기준을 경고 유무가 아니라 **이 연산 시험**으로 잡았다.

### 2. protobuf 충돌

같은 환경에서 import 시험이 실패했다.

```text
ImportError: cannot import name 'runtime_version' from 'google.protobuf'
```

이미지 전처리용 TensorFlow 2.15(aarch64, CPU 전용)와 주변 패키지가 기대하는 protobuf 버전이 엇갈렸다. 제약 파일에서 `protobuf<5` 로 고정해 통과시켰다. 어느 패키지가 `runtime_version` 을 찾았는지는 추적하지 않았다 (미확인).

### 3. JAX: `LLVM ERROR: Unsupported rounding mode`

JAX 환경(jax 0.5.3 + CUDA 12 플러그인)은 GPU 를 잡았지만, bf16 행렬곱을 `jit` 하자 프로세스가 죽었다.

```text
Unsupported conversion from bf16 to f16
LLVM ERROR: Unsupported rounding mode for conversion.
Aborted (core dumped)
```

두 가지를 바꿨다.

- `sm_121` 을 아는 ptxas 를 위해 `nvidia-cuda-nvcc-cu12` 를 12.9 로 올렸다.
- 오류가 난 XLA 의 Triton 행렬곱 경로를 껐다. 행렬곱이 cuBLAS 로 간다.

```bash
XLA_FLAGS=--xla_gpu_enable_triton_gemm=false
XLA_PYTHON_CLIENT_MEM_FRACTION=0.3
```

두 번째 줄은 메모리 때문이다. JAX 는 기본으로 GPU 메모리의 75% 를 미리 잡는다. GB10 은 CPU 와 메모리를 같이 쓰므로 30% 로 낮췄다. 두 값은 정책 서버를 띄울 때 넘기는 환경변수로 설정 파일에 넣었다. Triton 경로가 실패한 정확한 원인은 확인하지 않았다 (추정: 이 버전이 12.1 을 모름).

### 4. 슬레이브 CAN 을 못 찾는다

GPU 가 풀리자 이번엔 로봇이 막혔다.

```text
RuntimeError: robot: 슬레이브 CAN 을 찾지 못했습니다 (--slave can1)
```

[1편](/posts/2026-12-09-piper-teleop-can-bridge)의 구조 때문이다. 마스터와 슬레이브가 **서로 다른 CAN 동글**에 붙어 있고, 수집 때는 중계 프로그램이 두 버스를 잇는다. 모델이 팔을 움직일 때는 PC 가 **슬레이브에 직접** 명령을 보내야 한다.

- 슬레이브 인터페이스(`can1`)가 올라와 있는지 확인한다.
- 중계 프로그램이 돌고 있으면 먼저 끈다. 둘이 같은 버스에 명령을 보내면 안 된다.

### 5. 꺼진 모터

다시 점검하자 연결은 통과했지만 경고가 남았다.

```text
! 슬레이브 모터 중 꺼진 것이 있습니다 (enable bit 0) — 팔을 받치고 확인
```

[2편](/posts/2026-12-09-piper-home-gripper-safety)에서 쓴 대로 PiPER 는 브레이크가 없다. 꺼진 관절은 명령을 따라오지 못한다. 점검 도구가 상태 프레임의 enable 비트를 읽어 미리 알려 준다. 팔을 손으로 받친 채 모터를 다시 켜고 넘어갔다.

## 움직이기 전 점검 순서

GPU 와 로봇이 각각 통과해도, 둘을 처음 이을 때가 가장 위험하다.

1. **로봇 점검 (안 움직임)**: CAN, 카메라 두 대, 상태 읽기. 가만히 있을 때 상태 값이 1초 동안 변하지 않는지도 본다.
2. **모델 점검 (안 움직임)**: 정책 서버를 하나씩 띄워 가짜 입력을 넣고, 나온 행동을 mm·° 로 바꿔 크기를 본다. 한 스텝이 25mm / 5° 를 넘으면 경고한다.
3. **조금만 움직이기**: 비상정지 버튼에 손을 둔 채 z 로 2mm 씩 세 번. 측정한 이동이 약 6mm 면 단위와 방향이 맞다.

```bash
python3 tools/check_robot_adapter.py          # 1
python3 tools/check_models.py                 # 2
python3 tools/check_robot_adapter.py --move   # 3
```

단위가 하나만 틀려도(m 와 mm, rad 와 °) 팔은 크게 움직인다. 2번에서 잡는 게 3번에서 잡는 것보다 훨씬 싸다.

## 남은 것

- 모델이 움직이는 동안의 안전 장치(키 하나로 멈춤, 천천히 Home)를 따로 정리한다.
