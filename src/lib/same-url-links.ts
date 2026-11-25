// Site links are plain <a> (full page loads). Clicking one that points at the URL already shown makes Chrome reload the
// page into the same history entry, keeping its router scroll key, so the router restores the old scroll position after
// hydration: the page flashes to the top and slides back. A click on a link to the exact current URL therefore does
// nothing. Links with a #hash, a different query, a new tab or a download are left alone.
export function ignoreSameUrlClicks(doc: Document = document): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
      return;
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!(a instanceof HTMLAnchorElement) || a.hasAttribute("download")) return;
    if (a.target && a.target !== "_self") return;
    if (!a.hash && a.href === doc.location.href) e.preventDefault();
  };
  doc.addEventListener("click", onClick);
  return () => doc.removeEventListener("click", onClick);
}
