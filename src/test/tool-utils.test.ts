import { describe, expect, it } from "vitest";
import { domainOf, logoOf } from "@/lib/tool-utils";

describe("domainOf", () => {
  it("shows an Awin deep link as its destination site", () => {
    const url =
      "https://www.awin1.com/cread.php?awinmid=131137&awinaffid=3164640&ued=https%3A%2F%2Fwww.shortcutchat.com%2F";
    expect(domainOf(url)).toBe("shortcutchat.com");
    expect(logoOf(url)).toContain("domain=shortcutchat.com");
  });
  it("falls back to awin1.com without a destination, and leaves other links alone", () => {
    expect(domainOf("https://www.awin1.com/cread.php?awinmid=1&awinaffid=2")).toBe("awin1.com");
    expect(domainOf("https://rytr.me/?via=tryaitools-io&ued=https://x.com")).toBe("rytr.me");
    expect(domainOf("not a url")).toBe("");
  });
  it("shows an icon-less affiliate host as the product's site", () => {
    expect(logoOf("https://try.elevenlabs.io/zhk5bv5pelco")).toContain("domain=elevenlabs.io");
    expect(domainOf("https://free-trial.adcreative.ai/m7uaqw3ezbzz")).toBe("adcreative.ai");
    expect(domainOf("https://app.neuronwriter.com/ar/b66598af")).toBe("neuronwriter.com");
    expect(domainOf("https://i.mtr.cool/tryaitools")).toBe("metricool.com");
  });
});
