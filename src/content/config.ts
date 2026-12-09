import { defineCollection, z } from "astro:content"

// CAU-GAIL: 글은 blog 컬렉션 하나 (URL 은 /posts/<폴더>)
const blog = defineCollection({
  type: "content",
  schema: ({ image }) => z.object({
    title: z.string(),
    summary: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()),
    draft: z.boolean().optional(),
    series: z.string().optional(),
    authors: z.array(z.object({ name: z.string(), url: z.string().optional() })).optional(),
    cover: image().optional(),
  }),
})

export const collections = { blog }
