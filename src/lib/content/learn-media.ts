// Images and videos for AI Books, AI Courses and AI Tutorials (migrations/0017).
// An entry may link an image on its official source: a book cover from Open Library, the image a course or guide page
// declares for link previews, or a YouTube thumbnail. Only the sources below are allowed (Admin validation enforces
// it and the Content-Security-Policy in src/lib/security-headers.ts lists the same sources), so a typo or a random
// host can never reach a page.

/** Allowed image URL prefixes (scheme + host + path prefix), as CSP source expressions. */
export const LEARN_IMAGE_SOURCES = [
  "https://i.ytimg.com/vi/",
  "https://covers.openlibrary.org/b/",
  "https://images2.penguinrandomhouse.com/",
  "https://home-wordpress.deeplearning.ai/wp-content/uploads/",
  "https://course.fast.ai/www/",
  "https://cdn-thumbnails.huggingface.co/social-thumbnails/",
  "https://repository-images.githubusercontent.com/",
  "https://import.cdn.thinkific.com/",
  "https://cs336.stanford.edu/assets/",
  "https://developers.openai.com/og/",
  "https://roadmap.sh/og/",
  "https://docs.github.com/assets/",
  "https://claude-code.mintlify.site/docs/_mintlify/api/og/",
  "https://docs.n8n.io/~gitbook/image",
  "https://adk.dev/assets/",
  "https://assets.claude.com/",
  "https://www.gstatic.com/marketing-cms/",
] as const;

/** Hosts an allowed image may redirect to (CSP checks every hop; Open Library covers redirect through archive.org
 *  to an Internet Archive server). Never stored on an entry, so they are not in LEARN_IMAGE_SOURCES. */
export const LEARN_IMAGE_REDIRECT_HOSTS = [
  "https://archive.org",
  "https://*.us.archive.org",
] as const;

/** The YouTube player, loaded only after the visitor presses Play on a tutorial page (privacy-enhanced mode). */
export const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";

/** True for an https URL under one of LEARN_IMAGE_SOURCES (a source ending in / is a path prefix, others an exact
 *  path, as in CSP). */
export function isAllowedLearnImage(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const at = u.origin + u.pathname;
  return LEARN_IMAGE_SOURCES.some((s) => (s.endsWith("/") ? at.startsWith(s) : at === s));
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
export const isYouTubeId = (v: unknown): v is string => typeof v === "string" && YT_ID.test(v);

/** The 11-character video ID in a YouTube watch / short / embed / youtu.be URL, or null. Playlists have none. */
export function youtubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
      id = m?.[1] ?? null;
    }
  }
  return isYouTubeId(id) ? id : null;
}

/** YouTube's own 480x360 thumbnail; it exists for every public video (larger sizes do not always). */
export const youtubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
export const youtubeEmbed = (id: string) =>
  `${YOUTUBE_EMBED_ORIGIN}/embed/${id}?autoplay=1&rel=0&modestbranding=1`;

/** Tutorial formats (tutorials.content_type). Labs only appear in filters once one exists. */
export const TUTORIAL_TYPES = {
  video: "YouTube videos",
  article: "Written guides",
  "hands-on": "Hands-on",
  lab: "Interactive labs",
} as const;
export type TutorialType = keyof typeof TUTORIAL_TYPES;
export const isTutorialType = (v: unknown): v is TutorialType =>
  typeof v === "string" && Object.hasOwn(TUTORIAL_TYPES, v);
