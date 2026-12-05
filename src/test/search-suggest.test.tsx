import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DirectorySearch } from "@/components/site/DirectoryKit";
import { bestFirst, hits, type Suggestion } from "@/components/site/SearchSuggest";

const ROWS = ["Midjourney", "Jasper", "Copy.ai", "Jasper Chat"].map((name): Suggestion => ({
  id: name,
  label: name,
  href: `/tools/${name.toLowerCase()}`,
}));

function Box() {
  const [q, setQ] = useState("");
  return (
    <DirectorySearch
      id="s"
      label="Search tools"
      placeholder="Search"
      value={q}
      onChange={setQ}
      suggest={(s) =>
        bestFirst(
          ROWS.filter((r) => hits(s, r.label)),
          s,
          (r) => r.label,
        )
      }
    />
  );
}

const type = (input: HTMLElement, value: string) =>
  act(() => {
    fireEvent.focus(input);
    fireEvent.input(input, { target: { value } });
    fireEvent.change(input, { target: { value } });
  });

describe("search suggestions", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {}; // jsdom has no layout
  });
  it("lists matches as a combobox and highlights the typed text", () => {
    render(<Box />);
    const input = screen.getByRole("combobox");
    expect(input).toHaveAttribute("aria-expanded", "false");
    type(input, "jas");
    expect(input).toHaveAttribute("aria-expanded", "true");
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Jasper", "Jasper Chat"]);
    expect(options[0]!.querySelector("mark")?.textContent).toBe("Jas");
    expect(options[0]).toHaveAttribute("href", "/tools/jasper");
  });

  it("moves with the arrow keys, wraps back to the input, and Escape closes", () => {
    render(<Box />);
    const input = screen.getByRole("combobox");
    type(input, "a");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const first = screen.getAllByRole("option")[0]!;
    expect(input).toHaveAttribute("aria-activedescendant", first.id);
    expect(first).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowUp" }); // back to the typed text
    expect(input).not.toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(input, { key: "ArrowUp" }); // wraps to the last option
    const all = screen.getAllByRole("option");
    expect(input).toHaveAttribute("aria-activedescendant", all[all.length - 1]!.id);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("Enter opens the highlighted suggestion; with none highlighted it leaves the search alone", () => {
    render(<Box />);
    const input = screen.getByRole("combobox");
    type(input, "mid");
    const clicked = vi.fn((e: Event) => e.preventDefault());
    screen.getByRole("option").addEventListener("click", clicked);
    const plain = fireEvent.keyDown(input, { key: "Enter" });
    expect(plain).toBe(true); // not prevented: the form submits as before
    expect(clicked).not.toHaveBeenCalled();
    type(input, "mid");
    screen.getByRole("option").addEventListener("click", clicked);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("closes when focus leaves and shows nothing for no matches", () => {
    render(<Box />);
    const input = screen.getByRole("combobox");
    type(input, "zzz");
    expect(screen.queryByRole("listbox")).toBeNull();
    type(input, "copy");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.blur(input);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("search boxes without suggestions stay plain inputs", () => {
    render(<DirectorySearch id="p" label="Plain" placeholder="" value="" onChange={() => {}} />);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
  });
});
