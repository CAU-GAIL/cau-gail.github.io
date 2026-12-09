import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDate(date: Date) {
  return Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Seoul",
  }).format(date)
}

export function readingTime(html: string) {
  // CAU-GAIL: 한글은 글자 수 기준 (분당 약 500자)
  const textOnly = html.replace(/<[^>]+>/g, "").replace(/```[\s\S]*?```/g, "")
  const chars = textOnly.replace(/\s+/g, "").length
  return `${Math.max(1, Math.round(chars / 500))}분 분량`
}


export function truncateText(str: string, maxLength: number): string {
  const ellipsis = '…';

  if (str.length <= maxLength) return str;

  const trimmed = str.trimEnd();
  if (trimmed.length <= maxLength) return trimmed;

  const cutoff = maxLength - ellipsis.length;
  let sliced = str.slice(0, cutoff).trimEnd();

  return sliced + ellipsis;
}