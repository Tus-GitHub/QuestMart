/**
 * Build-time light theme.
 *
 * QuestMart's stylesheets are written for a dark interface with ~850 literal colours. Rather than
 * hand-maintaining a second palette, this PostCSS plugin reads every rule that sets a colour and
 * inserts a light-theme copy directly after it, scoped to `<html data-theme="light">`.
 *
 * - The copy holds only the colour declarations, with each colour's OKLCH lightness remapped
 *   (dark surfaces become light, light text becomes dark, hue is kept, chroma is gamut-clipped).
 * - `:where()` keeps the copy at the same specificity as the original, and it sits immediately
 *   after the original, so the cascade (hover, active, media queries…) behaves exactly as in dark.
 * - Shadows stay shadows: dark shadow colours remain dark and are softened instead of inverted.
 * - The dark theme output is unchanged.
 */

const LIGHT = '[data-scheme="light"]';
const COLOR = /#[0-9a-fA-F]{3,8}\b|oklch\([^)]*\)|\b(?:white|black)\b/g;
const SHADOW_PROPS = /(^|-)shadow$|^filter$|^backdrop-filter$/;
const TEXT_PROPS = /^(color|-webkit-text-fill-color|caret-color)$/;
// Colours supplied at runtime through inline custom properties (per-game tints, tuned for dark).
// As text on a light page they are darkened in the browser with color-mix().
const RUNTIME_TEXT = /var\(--game-color(?:,[^)]*)?\)/g;

// Monotone lightness map (input → output), tuned so the dark palette lands on a calm light one:
// page #0c0f13 → near-white, panels → soft greys, text → near-black, accents → deep saturated.
const CURVE = [
  [0, 0.99], [0.15, 0.975], [0.2, 0.955], [0.25, 0.93], [0.35, 0.87], [0.5, 0.7],
  [0.65, 0.53], [0.75, 0.45], [0.85, 0.38], [0.92, 0.32], [1, 0.22],
];

function mapLightness(l) {
  for (let i = 1; i < CURVE.length; i++) {
    const [x1, y1] = CURVE[i], [x0, y0] = CURVE[i - 1];
    if (l <= x1) return y0 + ((l - x0) / (x1 - x0)) * (y1 - y0);
  }
  return CURVE[CURVE.length - 1][1];
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function srgbToOklch(r, g, b) {
  [r, g, b] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180) / Math.PI];
}

function oklchToSrgb(L, C, H) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(fromLinear);
}

const inGamut = (rgb) => rgb.every((v) => v >= -0.001 && v <= 1.001);

function clipChroma(L, C, H) {
  if (inGamut(oklchToSrgb(L, C, H))) return C;
  let lo = 0, hi = C;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklchToSrgb(L, mid, H))) lo = mid; else hi = mid;
  }
  return lo;
}

const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0");

function parse(token) {
  const lower = token.toLowerCase();
  if (lower === "white") return { rgb: [1, 1, 1], alpha: 1 };
  if (lower === "black") return { rgb: [0, 0, 0], alpha: 1 };
  if (lower.startsWith("oklch(")) {
    const m = lower.match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+)(%?))?\s*\)/);
    if (!m) return null;
    const L = m[2] ? Number(m[1]) / 100 : Number(m[1]);
    const alpha = m[5] === undefined ? 1 : m[6] ? Number(m[5]) / 100 : Number(m[5]);
    return { lch: [L, Number(m[3]), Number(m[4])], alpha };
  }
  let h = lower.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  if (h.length !== 6 && h.length !== 8) return null;
  const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
  return { rgb: [n(0), n(2), n(4)], alpha: h.length === 8 ? n(6) : 1 };
}

function lightColor(token, { shadow = false, text = false } = {}) {
  const parsed = parse(token);
  if (!parsed) return token;
  let [L, C, H] = parsed.lch ?? srgbToOklch(...parsed.rgb);
  const sourceL = L;
  let alpha = parsed.alpha;
  if (shadow && L < 0.35) {
    // A dark shadow stays a dark shadow, just lighter, so raised surfaces still read as raised.
    L = 0.3; C = Math.min(C, 0.03); alpha *= 0.42;
  } else {
    const vivid = C > 0.08;
    L = Math.min(0.99, mapLightness(L) + (vivid ? 0.1 : 0));
    if (vivid) C *= 1.12; // light surfaces wash colour out; give accents a little more punch
    else if (C < 0.03) C *= 0.45; // near-greys stay neutral instead of turning into pastel tints
    // Light text becomes dark text; keep it dark enough to read on a light page. (Text that was
    // already dark — e.g. on an accent button — flips to light and is left alone.)
    if (text && sourceL >= 0.35) L = Math.min(L, 0.56);
    if (shadow) alpha *= 0.8;
  }
  C = clipChroma(L, C, H);
  const rgb = oklchToSrgb(L, C, H);
  return "#" + rgb.map(hex2).join("") + (alpha < 0.999 ? hex2(alpha) : "");
}

function convertValue(value, prop) {
  const shadow = SHADOW_PROPS.test(prop);
  const text = TEXT_PROPS.test(prop);
  if (text) value = value.replace(RUNTIME_TEXT, (token) => `color-mix(in oklab, ${token} 52%, rgb(0 0 0))`);
  // Leave url(...) contents alone.
  return value.replace(/url\([^)]*\)|#[0-9a-fA-F]{3,8}\b|oklch\([^)]*\)|\b(?:white|black)\b/g, (token) =>
    token.startsWith("url(") ? token : lightColor(token, { shadow, text }),
  );
}

// Sections marked `data-scheme="dark"` (3D scenes, cinematic artwork) keep their dark styling
// even when the page is light. `:where()` adds no specificity.
const NOT_ISLAND = ':not(:where([data-scheme="dark"], [data-scheme="dark"] *))';

// Split at top-level commas / find the subject compound, ignoring (...) and [...].
function topLevelSplit(text, test) {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && test(c, i)) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}

function excludeIslands(selector) {
  // Index where the subject compound starts (after the last top-level combinator).
  let depth = 0, subject = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(c)) subject = i + 1;
  }
  const compound = selector.slice(subject);
  // :not() must come before any pseudo-element.
  const pseudo = compound.search(/::|:(?:before|after|first-line|first-letter)\b/);
  const at = subject + (pseudo === -1 ? compound.length : pseudo);
  return selector.slice(0, at) + NOT_ISLAND + selector.slice(at);
}

function scopeSelector(selector) {
  return topLevelSplit(selector, (c) => c === ",")
    .map((part) => {
      const s = part.trim();
      if (!s) return s;
      // Selectors that target the root element get the attribute on that same element.
      const root = s.match(/^(:root|html)(?=$|[\s.:[>+~])/);
      if (root) {
        const rest = s.slice(root[1].length);
        const scoped = `${root[1]}:where(${LIGHT})`;
        return rest.trim() ? scoped + excludeIslands(rest) : scoped;
      }
      if (s.startsWith(":host")) return ""; // shadow-root hosts are not themed
      return `:where(${LIGHT}) ${excludeIslands(s)}`;
    })
    .filter(Boolean)
    .join(", ");
}

function insideKeyframes(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === "atrule" && /keyframes$/i.test(p.name)) return true;
  }
  return false;
}

const plugin = () => ({
  postcssPlugin: "questmart-light-theme",
  OnceExit(root) {
    const rules = [];
    root.walkRules((rule) => {
      if (insideKeyframes(rule) || rule.selector.includes(LIGHT)) return;
      const decls = rule.nodes?.filter(
        (node) =>
          node.type === "decl" &&
          (node.prop === "color-scheme" && /\bdark\b/.test(node.value)) ||
          node.type === "decl" &&
          ((node.value.match(COLOR) ?? []).length ||
            (TEXT_PROPS.test(node.prop) && node.value.includes("var(--game-color"))),
      );
      if (decls?.length) rules.push([rule, decls]);
    });
    for (const [rule, decls] of rules) {
      const selector = scopeSelector(rule.selector);
      if (!selector) continue;
      const copy = rule.clone({ selector, nodes: [] });
      for (const decl of decls) {
        const value =
          decl.prop === "color-scheme"
            ? decl.value.replace(/\bdark\b/, "light")
            : convertValue(decl.value, decl.prop);
        if (value !== decl.value) copy.append(decl.clone({ value }));
      }
      if (copy.nodes.length) rule.after(copy);
    }
    // A dark island re-declares the original (dark) custom properties so var() lookups inside it
    // resolve to the dark palette, and resets inherited text colour.
    const islandVars = [];
    for (const [rule, decls] of rules) {
      if (!/^(:root|html)(\s*,\s*:host)?$/.test(rule.selector.trim()) || rule.parent?.type !== "root") continue;
      for (const decl of decls) if (decl.prop.startsWith("--")) islandVars.push(`${decl.prop}: ${decl.value}`);
    }
    root.append(
      `:where(:where(${LIGHT}) [data-scheme="dark"]) { ${islandVars.join("; ")}${islandVars.length ? ";" : ""} color: var(--text); color-scheme: dark; }`,
    );
    // Native form controls, scrollbars and autofill follow the active theme.
    root.append(`:root:where(${LIGHT}) { color-scheme: light; }`);
  },
});
plugin.postcss = true;
module.exports = plugin;
module.exports.lightColor = lightColor;
module.exports.scopeSelector = scopeSelector;
