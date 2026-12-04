// SHA-256 of everything the quality gates judged. An owner approval is valid only while this is unchanged.
export type Fingerprinted = {
  slug: string;
  title: string;
  excerpt: string | null;
  body_md: string;
  seo_title: string | null;
  seo_description: string | null;
  category: string | null;
  main_keyword: string | null;
  search_intent: string | null;
};

export async function fingerprint(p: Fingerprinted): Promise<string> {
  const text = JSON.stringify([
    p.slug,
    p.title,
    p.excerpt,
    p.body_md,
    p.seo_title,
    p.seo_description,
    p.category,
    p.main_keyword,
    p.search_intent,
  ]);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
