// A click on a link to the URL already shown must not reload the page (that reload restores the old scroll position
// after hydration, so the page jumps to the top and back); every other link navigates as before.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ignoreSameUrlClicks } from "@/lib/same-url-links";

let stop: () => void;
beforeEach(() => {
  history.replaceState(null, "", "/news?page=2");
  stop = ignoreSameUrlClicks();
});
afterEach(() => {
  stop();
  document.body.innerHTML = "";
});

/** Clicks a fresh link and reports whether navigation was cancelled. */
const click = (href: string, attrs: Record<string, string> = {}, init: MouseEventInit = {}) => {
  const a = document.createElement("a");
  a.href = href;
  for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
  a.innerHTML = "<span>label</span>";
  document.body.append(a);
  const e = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  a.firstElementChild!.dispatchEvent(e); // click on a child, as on an icon or text inside the link
  return e.defaultPrevented;
};

describe("links to the current URL", () => {
  it("do nothing, relative or absolute", () => {
    expect(click("/news?page=2")).toBe(true);
    expect(click(`${location.origin}/news?page=2`)).toBe(true);
  });

  it("navigate normally when the destination differs (path, query or hash)", () => {
    expect(click("/news")).toBe(false); // different query
    expect(click("/news?page=3")).toBe(false);
    expect(click("/about")).toBe(false);
    expect(click("/news?page=2#latest")).toBe(false); // anchor: the browser scrolls to it
    expect(click("#top")).toBe(false);
  });

  it("leave new-tab, modified, middle-button and download clicks to the browser", () => {
    expect(click("/news?page=2", { target: "_blank" })).toBe(false);
    expect(click("/news?page=2", { download: "" })).toBe(false);
    expect(click("/news?page=2", {}, { ctrlKey: true })).toBe(false);
    expect(click("/news?page=2", {}, { metaKey: true })).toBe(false);
    expect(click("/news?page=2", {}, { button: 1 })).toBe(false);
  });

  it("stops after cleanup", () => {
    stop();
    expect(click("/news?page=2")).toBe(false);
    stop = ignoreSameUrlClicks();
  });
});
