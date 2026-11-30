// SERVER ONLY. Blog automation settings: one site_settings row (key 'blog_automation'), validated here.
// Automation is OFF by default and every draft needs the owner's approval: there is no setting that publishes
// automatically (AUTO_PUBLISH_ALLOWED is a constant, not a setting; enabling it later is a separate, approved change).
import { z } from "zod";
import type { D1DatabaseLike } from "@/lib/db/types";

export const AUTO_PUBLISH_ALLOWED = false as const;

export const BLOG_CATEGORIES = [
  { slug: "news-trends", label: "News & Trends" },
  { slug: "tool-comparisons", label: "Tool Comparisons" },
  { slug: "guides-tutorials", label: "Guides & Tutorials" },
  { slug: "use-cases", label: "Use Cases" },
  { slug: "new-tools-updates", label: "New Tools & Updates" },
] as const;
export type BlogCategory = (typeof BLOG_CATEGORIES)[number]["slug"];
export const CATEGORY_SLUGS = BLOG_CATEGORIES.map((c) => c.slug) as [
  BlogCategory,
  ...BlogCategory[],
];
export const SEARCH_INTENTS = [
  "informational",
  "commercial",
  "navigational",
  "transactional",
] as const;
export const AUTHOR = "TryAITools Editorial Team";
export const SITE = "https://tryaitools.io";

const validTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const queueItem = z
  .object({
    title: z.string().trim().min(10).max(160),
    urls: z.array(z.string().url().startsWith("https://")).max(6).default([]),
  })
  .strict();

export const settingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    // Only 'approval' exists during rollout; see AUTO_PUBLISH_ALLOWED.
    mode: z.literal("approval").default("approval"),
    /** ISO weekdays in `timezone`: 1 = Monday ... 7 = Sunday. Default Mon/Wed/Fri. */
    days: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .default([1, 3, 5])
      .transform((d) => [...new Set(d)].sort()),
    /** Local times, on the half hour (the cron ticks every 30 minutes). */
    times: z
      .array(z.string().regex(/^([01]\d|2[0-3]):(00|30)$/, "Use HH:00 or HH:30"))
      .min(1)
      .max(2)
      .default(["10:00"]),
    timezone: z.string().refine(validTimeZone, "Unknown time zone").default("Asia/Kolkata"),
    max_per_day: z.number().int().min(1).max(2).default(1),
    max_per_week: z.number().int().min(1).max(7).default(3),
    topic_queue: z.array(queueItem).max(20).default([]),
    /** Emergency stop: set by the Admin "Stop" button; blocks every run (manual included) until cleared by Enable. */
    stopped: z
      .object({ at: z.string(), by: z.string().max(200), reason: z.string().max(300) })
      .nullable()
      .default(null),
  })
  .strict();
export type Settings = z.infer<typeof settingsSchema>;
export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

const KEY = "blog_automation";

/** The stored settings. A missing or unreadable row means the defaults (automation OFF); never throws on bad JSON. */
export async function loadSettings(db: D1DatabaseLike): Promise<Settings> {
  const row = await db
    .prepare("SELECT value FROM site_settings WHERE key = ?")
    .bind(KEY)
    .first<{ value: string }>();
  if (!row) return DEFAULT_SETTINGS;
  try {
    const r = settingsSchema.safeParse(JSON.parse(row.value));
    // An invalid stored value must not switch automation on: fall back to OFF.
    return r.success ? r.data : { ...DEFAULT_SETTINGS, enabled: false };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const settingsUpsert = (s: Settings, now: string) => ({
  sql: "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  params: [KEY, JSON.stringify(settingsSchema.parse(s)), now],
});
