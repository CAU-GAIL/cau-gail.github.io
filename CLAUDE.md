# CAU-GAIL 기술 블로그

Astro + [AstroPaper](https://github.com/satnaing/astro-paper) 템플릿(v7, MIT, `LICENSE`). `main` 에 push 하면
`.github/workflows/deploy.yml` 이 GitHub Pages(source = GitHub Actions)로 배포한다.
작업 범위는 이 레포 하나. 다른 레포·조직 설정·이슈 템플릿은 건드리지 않는다.

## 로컬 미리보기 / 빌드
Node 22.23+ 와 pnpm 10 이 필요하다 (이 장비: `~/.local/bin`).
```bash
pnpm install
pnpm dev                # 미리보기 http://localhost:4321
pnpm run build          # astro check + build + pagefind. 에러 0 이어야 push
pnpm preview            # dist/ 미리보기 (검색 포함)
```

## 사이트 설정
- `astro-paper.config.ts`: 제목, 언어(ko), 시간대(Asia/Seoul), 기능 켜기/끄기.
- `src/i18n/lang/ko.ts`: 화면 문구 (한국어).
- 우리가 바꾼 테마 코드 (업데이트할 때 다시 확인):
  - `src/content.config.ts`: frontmatter 에 `authors`, `series` 추가
  - `src/utils/getPostPaths.ts`: `<폴더>/index.md` 는 URL `/posts/<폴더>`
  - `src/custom/PostMeta.astro` + `src/pages/posts/[...slug]/index.astro`: 제목 아래 작성자·시리즈 목록
  - `src/custom/Head.astro`: KaTeX CSS, Pretendard 글꼴, `src/custom/korean.css`(한글 줄바꿈·코드 글꼴). `astro.config.ts`: `remark-math`, `rehype-katex`
  - `src/styles/theme.css`: `--font-app` 을 Pretendard 로. `src/components/Datetime.astro`: 날짜 `YYYY년 M월 D일`. `src/pages/index.astro`: 홈 소개 문구

## 글 위치
- `src/content/posts/<YYYY-MM-DD>-<slug>/index.md` (page bundle). slug 는 영문 소문자·하이픈. URL = `/posts/<YYYY-MM-DD>-<slug>`.
- 이미지·다이어그램(svg)은 같은 폴더에 두고 `![설명](./photo.jpg)`. 빌드 때 webp 로 바뀐다.
- 영상은 번들 안에서 처리되지 않으므로 `public/media/<글 폴더>/` 에 두고 `<video>` 태그로 `/media/...` 를 쓴다.

## frontmatter
```yaml
---
title: "[시리즈 이름 N] 제목"
description: "목록과 검색에 보일 한두 문장 (필수)"
pubDatetime: 2026-12-09T10:00:00+09:00
tags: ["robotics", "piper"]            # 소문자 영문
series: "Robot Arm Data Collection"    # 시리즈 글만. 같은 값끼리 묶여 목록이 뜬다
authors:
  - name: kimsuckhyun
    url: https://github.com/kimsuckhyun
  - name: Jinho Ju
    url: https://github.com/Wlsghdh
draft: true                            # 쓰는 중이면 true. 공개는 승인 후 false + push
---
```
수식은 `$...$`, `$$...$$` (KaTeX). 카테고리는 없고 태그로 분류한다.

## 톤과 길이
- 한국어, 기술 블로그체(~했다/~한다). 실험 기록: 무엇이 안 됐고, 왜 그렇게 했고, 어떻게 풀었는지.
- **간결하게.** 한 글에 문제 3~5개, 섹션마다 핵심 명령/코드 하나. 코드는 실제 파일에서 10줄 안팎으로 발췌.
- 추측은 추측이라고 쓴다. 장비에서 확인 못 한 것은 "미확인"으로 구분한다.

## 이미지 규칙
- 사람이 찍은 현장 사진(장비, 작업 모습)은 써도 된다. 올리기 전에:
  - EXIF 제거 (휴대폰 사진에는 GPS 위치가 들어 있다)
  - 긴 변 1600px 이하로 축소
  - 모니터·노트북 화면은 블러. 얼굴이 보이면 블러
- 로봇 카메라로 수집한 데이터(이미지·영상·HDF5)와 그것으로 만든 그림은 넣지 않는다.

## 금지 사항
- 토큰·비밀번호·API 키, 내부 IP/호스트명, 사용자 계정명, 장비 이름, 절대경로(`/home/...`), 카메라 시리얼, 작업자 이름, 서버 경로.
- 연구 내용: 과제명·국가과제 정보, 모델 이름·구조, 학습 설계, 실험 설계(조건 구분 등), 수집 개수·결과 수치.
  블로그는 "우리 로봇 팔을 어떻게 세팅하고 다뤘는가" 의 기록만 다룬다.
- 애매하면 쓰기 전에 사람에게 묻는다.

## push 전 점검
```bash
git diff --cached -- . ':!pnpm-lock.yaml' | grep -nEi 'token|passw|secret|api[_-]?key|/home/|192\.168\.|10\.[0-9]+\.[0-9]+\.|by-path/platform-[A-Z]|@[a-z0-9.-]+\.(ai|com|kr)'
```
이미지는 EXIF 가 없는지 확인한다. 결과를 확인하고 문제 없을 때만 push.
