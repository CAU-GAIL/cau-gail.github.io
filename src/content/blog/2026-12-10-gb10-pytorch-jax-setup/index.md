---
title: "GB10(aarch64, sm_121) 로봇 PC에 PyTorch·JAX 올리기"
summary: "x86 서버에서 돌던 정책 모델을 로봇 옆 GB10 으로 옮긴 날. 지원 범위 밖이라는 PyTorch 경고, JAX 의 LLVM 오류, protobuf 충돌, 그리고 슬레이브 CAN 을 못 찾은 문제."
date: 2026-12-10T20:00:00+09:00
tags: ["robotics", "gb10", "aarch64", "pytorch", "jax", "cuda"]
authors:
  - name: kimsuckhyun
    url: https://github.com/kimsuckhyun
  - name: Jinho Ju
    url: https://github.com/Wlsghdh
draft: false
---

[로봇 팔 데이터 수집 시리즈](/posts/2026-12-09-piper-teleop-can-bridge)에서 모은 데이터로 학습한 정책 모델을 이제 로봇 위에서 돌려야 한다. 학습은 x86 GPU 서버에서 했지만, 로봇 옆 PC 는 **NVIDIA GB10** 이다. 이 PC 의 조건은 이렇다.

| 항목 | 값 |
|---|---|
| CPU | aarch64 (ARM) |
| GPU | GB10, compute capability **12.1** (`sm_121`) |
| CUDA 드라이버 | 13 |
| 메모리 | CPU·GPU 공유 |

x86 + CUDA 12 에서 당연하던 것들이 여기서 하나씩 걸렸다. 이 글은 그날 걸린 것과 푼 방법을 정리한 기록이다.

## 환경을 셋으로 나눈다

정책 모델마다 요구하는 라이브러리 버전이 서로 부딪혔다. 그래서 하나의 환경에 다 넣지 않고 셋으로 나눴다.

![GB10 안의 파이썬 환경 구성](./envs.svg)

- **수집 환경**: 데이터 수집 때 쓰던 conda 환경을 그대로 쓴다. 로봇·카메라 코드를 다시 만들지 않기 위해서다.
- **정책 서버**: 모델별 uv 가상환경. 수집 환경과는 websocket + msgpack 으로만 이야기한다.

설치는 스크립트 하나로 하되, 단계마다 로그를 남기고 끝난 단계는 건너뛰게 했다. 실패한 단계만 다시 돌릴 수 있다.

```bash
bash setup_gb10.sh                 # 처음 한 번 (0~5단계)
STEP=4 FORCE=1 bash setup_gb10.sh  # 4단계만 다시
```

## PyTorch: "지원 범위 밖" 경고는 실패가 아니었다

aarch64 + CUDA 13 휠(`cu130`)을 받아 불러오자마자 경고가 나왔다.

```text
UserWarning: Found GPU0 NVIDIA GB10 which is of cuda capability 12.1.
    Minimum and Maximum cuda capability supported by this version of PyTorch is
    (8.0) - (12.0)
torch arch list ['sm_80', 'sm_90', 'sm_100', 'sm_110', 'sm_120', 'compute_120']
```

휠에는 `sm_120` 까지만 들어 있다. 하지만 경고만 보고 판단하지 않고, 실제로 쓰는 연산을 GPU 에서 한 번 돌려 봤다.

```python
x = torch.randn(2048, 2048, device="cuda", dtype=torch.bfloat16)
y = x @ x                                    # bf16 matmul
z = torch.nn.functional.conv2d(...)          # conv
print("bf16 matmul + conv ok", ...)          # → True
```

결과는 정상이었다. 같은 12.x 계열이라 `sm_120` 용 커널이 `sm_121` 에서 그대로 돈 것으로 보인다. 이후 모델 로드와 추론도 문제없었다. **경고는 남겨 두고, 설치 스크립트의 통과 기준은 이 연산 시험으로 잡았다.**

## protobuf: 같은 환경 안의 두 요구

같은 단계에서 import 시험이 실패했다.

```text
tensorflow_datasets: ImportError:
  cannot import name 'runtime_version' from 'google.protobuf'
```

이 환경에는 이미지 전처리용 TensorFlow 2.15(aarch64, CPU 전용)와 그 주변 패키지가 같이 들어 있다. 이 패키지들이 기대하는 protobuf 버전이 서로 엇갈렸다. 환경의 제약 파일에서 `protobuf<5` 로 고정하고 다시 설치해 import 를 통과시켰다 (최종 3.20.3).

```bash
pip install -c envs/torch/constraints.txt "protobuf<5" ...
# wandb ... requires protobuf>4.21.0, but you have 3.20.3
#   → 경고만. 추론에는 wandb 를 안 쓴다
```

어느 패키지가 `runtime_version` 을 찾았는지까지는 추적하지 않았다 (미확인). TensorFlow 는 CPU 에서만 돌고, 이 PC 에서 GPU 를 안 쓰는 것이 정상이다.

## JAX: `LLVM ERROR: Unsupported rounding mode`

JAX 환경은 jax 0.5.3 + CUDA 12 플러그인이다. CUDA 13 드라이버 위에서도 GPU 는 잡혔다. 그런데 bf16 행렬곱을 `jit` 으로 컴파일하자 프로세스가 죽었다.

```text
Unsupported conversion from bf16 to f16
LLVM ERROR: Unsupported rounding mode for conversion.
Aborted (core dumped)
```

두 가지를 바꿨다.

1. **`sm_121` 을 아는 ptxas**: `nvidia-cuda-nvcc-cu12` 를 12.9 이상으로 올렸다.
2. **XLA 의 Triton GEMM 끄기**: 오류는 XLA 가 행렬곱을 Triton 으로 생성하는 경로에서 났다. 이 경로를 끄면 행렬곱이 cuBLAS 로 간다.

```bash
XLA_FLAGS=--xla_gpu_enable_triton_gemm=false
XLA_PYTHON_CLIENT_MEM_FRACTION=0.3
```

두 번째 줄은 메모리 때문이다. JAX 는 기본으로 GPU 메모리의 75% 를 미리 잡는다. GB10 은 CPU 와 메모리를 같이 쓰므로, 그렇게 잡으면 수집 프로그램과 다른 프로세스가 쓸 몫이 줄어든다. 그래서 30% 로 낮췄다.

이 두 값은 정책 서버를 띄울 때 넘기는 환경변수로 설정 파일에 넣었다. 이후 JAX 서버도 로드와 추론을 통과했다. Triton GEMM 이 `sm_121` 에서 실패한 정확한 원인은 확인하지 않았다 (추정: 이 버전의 XLA/Triton 이 12.1 을 모름).

## 로봇 쪽: 슬레이브 CAN 을 못 찾는다

GPU 쪽이 풀리고 로봇 연결 점검을 돌리자 이번엔 로봇이 막혔다.

```text
RuntimeError: robot: 슬레이브 CAN 을 찾지 못했습니다 (--slave can1)
```

우리 장비는 [1편](/posts/2026-12-09-piper-teleop-can-bridge)에서 정리한 대로 마스터와 슬레이브가 **서로 다른 CAN 동글**에 붙어 있다. 수집 때는 PC 의 중계 프로그램이 두 버스를 잇는다. 하지만 정책이 팔을 움직일 때는 PC 가 **슬레이브에 직접** 명령을 보내야 한다.

- 슬레이브 쪽 인터페이스(`can1`)를 올린 상태인지 확인한다.
- 중계 프로그램이 돌고 있으면 먼저 끈다. 둘이 같은 버스에 명령을 보내면 안 된다.

다시 점검하자 연결은 통과했지만 경고가 하나 남았다.

```text
! 슬레이브 모터 중 꺼진 것이 있습니다 (enable bit 0) — 팔을 받치고 확인
```

[2편](/posts/2026-12-09-piper-home-gripper-safety)에서 쓴 대로 PiPER 는 브레이크가 없다. 꺼진 모터가 있는 채로 명령을 보내면 그 관절은 힘없이 따라오지 못한다. 그래서 점검 도구가 상태 프레임의 enable 비트를 읽어 미리 알려 준다. 팔을 손으로 받친 채 모터를 다시 켜고 넘어갔다.

## 움직이기 전에 확인하는 순서

GPU 와 로봇이 각각 따로 통과해도, 둘을 처음 이을 때가 가장 위험하다. 그래서 순서를 정했다.

1. **로봇 점검 (안 움직임)**: CAN, 카메라 두 대, 상태 읽기. 가만히 있을 때 상태 값이 1초 동안 변하지 않는지도 본다.
2. **모델 점검 (안 움직임)**: 정책 서버를 하나씩 띄워 가짜 입력을 넣고, 나온 행동을 로봇 단위(mm, °)로 바꿔 크기를 본다. 한 스텝이 25mm / 5° 를 넘으면 경고한다.
3. **조금만 움직이기**: 비상정지 버튼에 손을 둔 채 z 로 2mm 씩 세 번. 측정한 이동이 약 6mm 면 단위와 방향이 맞다.

```bash
python3 tools/check_robot_adapter.py          # 1
python3 tools/check_models.py                 # 2
python3 tools/check_robot_adapter.py --move   # 3
```

단위가 하나만 틀려도(m 와 mm, rad 와 °) 팔은 크게 움직인다. 2번에서 잡는 게 3번에서 잡는 것보다 훨씬 싸다.

## 정리

| 증상 | 원인 | 조치 |
|---|---|---|
| PyTorch "capability 12.1 지원 범위 밖" 경고 | 휠에 `sm_120` 까지만 있음 | 실제 연산 시험 통과 → 그대로 사용 |
| `cannot import name 'runtime_version'` | protobuf 요구 버전 충돌 | `protobuf<5` 고정 |
| JAX `LLVM ERROR: Unsupported rounding mode` | XLA Triton GEMM 경로 (추정) | nvcc 12.9 + `--xla_gpu_enable_triton_gemm=false` |
| GPU 메모리 부족 우려 | JAX 75% 선점, 메모리 공유 구조 | `XLA_PYTHON_CLIENT_MEM_FRACTION=0.3` |
| 슬레이브 CAN 못 찾음 | 동글 두 개 구조, 중계 실행 중 | `can1` 확인, 중계 끄고 직접 연결 |
| enable bit 0 경고 | 꺼진 슬레이브 모터 | 팔 받치고 다시 켜기 |
