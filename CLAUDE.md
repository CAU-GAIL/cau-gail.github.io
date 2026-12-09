# CAU-GAIL 기술 블로그

Hugo + PaperMod(git submodule `themes/PaperMod`). `main` 에 push 하면 `.github/workflows/hugo.yml` 이 GitHub Pages(source = GitHub Actions)로 배포한다.
작업 범위는 이 레포 하나. 다른 레포·조직 설정·이슈 템플릿은 건드리지 않는다.

## 로컬 미리보기 / 빌드
```bash
hugo server -D        # 초안 포함 미리보기
hugo --gc --minify    # 배포와 같은 빌드 (초안 제외), 에러 없어야 push
```
Hugo 버전은 워크플로의 `HUGO_VERSION` 과 맞춘다 (extended).

## 글 위치
- `content/posts/<YYYY-MM-DD>-<slug>/index.md` (page bundle). slug 는 영문 소문자·하이픈.
- 이미지·다이어그램은 같은 폴더에 두고 상대경로로: `![설명](diagram.png)`.

## frontmatter
```yaml
---
title: "제목"
date: 2026-12-09
draft: true                     # 검토·승인 전까지 true
author: ["kimsuckhyun", "Jinho Ju"]
categories: ["Robotics"]
tags: ["PiPER", "CAN"]
series: ["Robot Arm Data Collection"]   # 시리즈 글만
summary: "목록에 보일 한두 문장"
math: false                     # 수식 쓰는 글만 true (KaTeX)
---
```
글 끝에는 작성자 줄을 둔다: `작성: [kimsuckhyun](https://github.com/kimsuckhyun) · 공동 작성: [Jinho Ju (@Wlsghdh)](https://github.com/Wlsghdh)`

## 톤
- 한국어, 기술 블로그체(~했다/~한다). 실험 기록: 무엇을 했고, 왜 그렇게 했고, 무엇이 안 됐고, 어떻게 풀었는지.
- 실제 명령어·설정·에러 메시지를 넣는다. 코드는 실제 파일에서 핵심만 발췌 (수십 줄 이내).
- 추측은 추측이라고 쓴다. 장비에서 확인 못 한 것은 "미확인"으로 구분한다.

## 금지 사항
- 토큰·비밀번호·API 키, 내부 IP/호스트명, 사용자 계정명, 장비 이름, 절대경로(`/home/...`), 카메라 시리얼, 작업자 이름.
  경로는 `~/datacollection/...` 대신 레포 기준 상대경로(`collect.py`, `config/...`)로.
- 연구 내용: 과제명·국가과제 정보, 모델 이름·구조, 학습 설계, 미발표 실험 결과/수치.
  블로그는 "우리 로봇 팔을 어떻게 세팅하고 다뤘는가" 의 기록만 다룬다.
- 수집 데이터 원본(카메라 이미지·영상·HDF5)과 그것으로 만든 그림. 그림이 필요하면 직접 그린 다이어그램만.
- 애매하면 쓰기 전에 사람에게 묻는다.

## push 전 점검
```bash
git diff --cached | grep -nEi 'token|passw|secret|api[_-]?key|/home/|192\.168\.|10\.[0-9]+\.|by-path/platform|@[a-z0-9.-]+\.(ai|com|kr)'
```
결과를 확인하고 문제 없을 때만 push.
