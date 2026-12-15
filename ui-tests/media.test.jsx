import { act } from "react";
import { createRoot } from "react-dom/client";
import { test, expect, vi } from "vitest";
import Media from "../app/components/Media";

vi.mock("next/image", () => ({
  // A plain element lets this test dispatch an image error without Next's loader.
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ fill, priority, unoptimized, alt, ...props }) => <img alt={alt} {...props} />,
}));

test("an image failure does not hide a replacement source", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Media src="broken.jpg" alt="Game" />));
    await act(async () => host.querySelector("img").dispatchEvent(new Event("error")));
    expect(host.querySelector("img").getAttribute("src")).toBe("/games/placeholder.svg");
    await act(async () => root.render(<Media src="working.jpg" alt="Game" />));
    expect(host.querySelector("img").getAttribute("src")).toBe("working.jpg");
    await act(async () => root.render(<Media src="broken.jpg" alt="Game" />));
    expect(host.querySelector("img").getAttribute("src")).toBe("broken.jpg");
  } finally {
    await act(async () => root.unmount());
  }
});
