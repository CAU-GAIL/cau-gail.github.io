import { defineAstroPaperConfig } from "./src/types/config";

export default defineAstroPaperConfig({
  site: {
    url: "https://cau-gail.github.io/",
    title: "CAU-GAIL Tech Blog",
    description: "중앙대학교 GAIL 연구실 기술 블로그. 로봇·AI 실험 과정에서 배운 것들을 기록합니다.",
    author: "CAU-GAIL",
    profile: "https://github.com/CAU-GAIL",
    ogImage: "default-og.jpg",
    lang: "ko",
    timezone: "Asia/Seoul",
    dir: "ltr",
  },
  posts: {
    perPage: 8,
    perIndex: 6,
  },
  features: {
    lightAndDarkMode: true,
    dynamicOgImage: false,
    showArchives: true,
    showBackButton: true,
    editPost: { enabled: false },
    search: "pagefind",
    toc: true,
  },
  socials: [{ name: "github", url: "https://github.com/CAU-GAIL" }],
  shareLinks: [],
});
