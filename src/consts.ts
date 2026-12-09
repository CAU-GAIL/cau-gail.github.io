import type { Site, Page, Links, Socials } from "@types"

// Global
export const SITE: Site = {
  TITLE: "CAU-GAIL",
  DESCRIPTION: "중앙대학교 GAIL 연구실 기술 블로그. 로봇·AI 실험 과정에서 배운 것들을 기록합니다.",
  AUTHOR: "CAU-GAIL",
}

// Blog Page
export const BLOG: Page = {
  TITLE: "글",
  DESCRIPTION: "실험하면서 막히고 풀었던 과정을 기록합니다.",
}

// Search Page
export const SEARCH: Page = {
  TITLE: "검색",
  DESCRIPTION: "제목, 요약, 태그로 글을 찾습니다.",
}

// Links
export const LINKS: Links = [
  { TEXT: "홈", HREF: "/" },
  { TEXT: "글", HREF: "/posts" },
]

// Socials
export const SOCIALS: Socials = [
  {
    NAME: "GitHub",
    ICON: "github",
    TEXT: "CAU-GAIL",
    HREF: "https://github.com/CAU-GAIL",
  },
]
