// Small display helpers with no data imports, so browser code can use them without bundling tools.json.

// Affiliate link hosts shown as the product's own site (they have no icon of their own).
const SITE_OF: Record<string, string> = {
  "try.elevenlabs.io": "elevenlabs.io",
  "free-trial.adcreative.ai": "adcreative.ai",
  "app.neuronwriter.com": "neuronwriter.com",
  "i.mtr.cool": "metricool.com",
};

/** The tool's own site: an Awin tracking link (awin1.com/cread.php?...&ued=<site>) is shown as its `ued` destination. */
export const domainOf = (url: string) => {
  try {
    const u = new URL(url);
    const ued = /(^|\.)awin1\.com$/.test(u.hostname) ? u.searchParams.get("ued") : null;
    const host = new URL(ued || url).hostname.replace(/^www\./, "");
    return SITE_OF[host] ?? host;
  } catch {
    return "";
  }
};
export const logoOf = (url: string, size = 64) => {
  const d = domainOf(url);
  return d ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=${size}` : "";
};
export const shortName = (c: string) => c.replace(/^AI /, "").replace(/ Tools$/, "");
/** A category or subcategory name as shown to visitors: without the leading "AI" ("AI Writing Assistants" -> "Writing Assistants"). */
export const dropAI = (c: string) => c.replace(/^AI /, "");
