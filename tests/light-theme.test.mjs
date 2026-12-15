import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import postcss from "postcss";

const require = createRequire(import.meta.url);
const lightTheme = require("../postcss/light-theme.cjs");
const { lightColor, scopeSelector } = lightTheme;
const run = async (css) => (await postcss([lightTheme()]).process(css, { from: undefined })).css;
// WCAG relative luminance (linear-light).
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test("dark surfaces become light and light text becomes dark", () => {
  assert.ok(luminance(lightColor("#0c0f13")) > 0.85, "page background is light");
  assert.ok(luminance(lightColor("#f3f5f4", { text: true })) < 0.05, "text is dark");
  // Dark text on an accent button flips to light, so it stays readable on the darkened accent.
  assert.ok(luminance(lightColor("#16200b", { text: true })) > 0.7);
  assert.ok(luminance(lightColor("#c1ef76")) < 0.2, "lime accent deepens for a light page");
});

test("alpha is kept and dark shadows stay dark but softer", () => {
  assert.match(lightColor("#ffffff0c"), /^#[0-9a-f]{6}0c$/);
  const shadow = lightColor("#0009", { shadow: true });
  assert.ok(luminance(shadow.slice(0, 7)) < 0.05);
  assert.ok(parseInt(shadow.slice(7), 16) < 0x99, "shadow alpha is reduced");
});

test("copies keep specificity and skip dark islands", () => {
  assert.equal(scopeSelector(":root"), ':root:where([data-scheme="light"])');
  assert.equal(scopeSelector(":host"), "");
  const scoped = scopeSelector(".card > .title::before");
  assert.ok(scoped.startsWith(':where([data-scheme="light"]) .card > .title:not(:where('));
  assert.ok(scoped.endsWith("::before"), ":not() is placed before the pseudo-element");
});

test("light rules follow their originals and leave keyframes alone", async () => {
  const css = await run(
    ".a{color:#fff;width:1px}.a:hover{color:var(--x)}@keyframes k{to{color:#fff}}.b{color-scheme:dark}",
  );
  const original = css.indexOf(".a{"), copy = css.indexOf(':where([data-scheme="light"]) .a:not(');
  assert.ok(copy > original && copy < css.indexOf(".a:hover"), "copy sits right after the original");
  assert.ok(!/light"\]\) \.a[^{]*\{[^}]*width/.test(css), "only colour declarations are copied");
  assert.equal((css.match(/@keyframes k\{to\{color:#fff\}\}/g) ?? []).length, 1);
  assert.match(css, /\.b:not\([^{]*\{color-scheme:light\}/);
});

test("runtime game colours are darkened as text in light mode", async () => {
  const css = await run(".x{color:var(--game-color)}");
  assert.match(css, /color-mix\(in oklab, var\(--game-color\) 52%, rgb\(0 0 0\)\)/);
});
