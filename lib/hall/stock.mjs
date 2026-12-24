// What stands on the shelf: pages of the Steam catalog or of player listings, turned into tiles.
import { money, readable } from "../client-api.mjs";
import { COLUMNS, ROWS } from "./plan.mjs";

export const MARKET = "Player market";
const LIME = "#c1ef76";

export const gameTile = (game) => ({
  key: `game-${game.id}`,
  kind: "game",
  id: game.id,
  name: game.name,
  line: [game.genre, game.year].filter(Boolean).join(", "),
  price: game.price || "",
  tone: game.color || LIME,
  art: [game.image],
  game,
});
export const listingTile = (item) => ({
  key: `listing-${item.id}`,
  kind: "listing",
  id: item.id,
  name: item.title,
  line: `${item.platform}, ${readable(item.condition).toLowerCase()}`,
  price: money(item.price_paise),
  tone: LIME,
  art: item.photos.slice(0, 1),
  item,
});
const note = (kind, name, line) => ({ key: `note-${kind}`, kind, name, line, price: "", tone: LIME, art: [] });

/** Loads one shelf page by page. `onChange` runs whenever there is something new to show. */
export class Stock {
  shelf = "All games";
  search = "";
  tiles = [];
  count = null;
  more = true;
  loading = false;
  failed = false;
  message = "";
  /** Goes up whenever the shelf is replaced rather than extended. */
  edition = 0;
  #page = 0;
  #request = null;
  #seen = new Set();
  #onChange;

  constructor(onChange = () => {}) {
    this.#onChange = onChange;
  }
  /** Sends news somewhere else from now on. */
  listen(onChange) {
    this.#onChange = onChange;
  }
  /** Fetches the first `count` tiles and their pictures, before anything is drawn. */
  async fill(count, pictures) {
    const { edition } = this;
    let asked = 0;
    for (;;) {
      await this.settled;
      if (this.edition !== edition) return;
      for (const tile of this.tiles.slice(asked, count)) if (tile.art.length) void pictures.get(tile);
      asked = Math.min(this.tiles.length, count);
      // Still loading means that page was given up, or that the wall itself is asking for more by now.
      if (!this.more || this.failed || this.loading || this.tiles.length >= count) return;
      void this.load();
    }
  }
  get market() {
    return this.shelf === MARKET;
  }
  show(shelf, search = "") {
    this.#request?.abort();
    Object.assign(this, { shelf, search: search.trim(), tiles: [], count: null, more: true, loading: false, failed: false, message: "" });
    this.edition++;
    this.#page = 0;
    this.#seen.clear();
    void this.load();
  }
  retry() {
    if (!this.failed) return;
    // Featured picks stood in for the catalog, so start over; otherwise go on where it stopped.
    if (this.#page <= 1) return this.show(this.shelf, this.search);
    this.failed = false;
    this.message = "";
    this.tiles = this.tiles.filter((tile) => tile.kind !== "retry");
    void this.load();
  }
  /** Resolves when the page that is loading now has arrived, or has failed. */
  settled = Promise.resolve();
  load() {
    if (this.loading || !this.more || this.failed) return this.settled;
    return (this.settled = this.#load());
  }
  async #load() {
    this.loading = true;
    this.#onChange();
    const request = (this.#request = new AbortController());
    const page = this.#page + 1;
    try {
      const params = this.market
        ? new URLSearchParams({ q: this.search, page })
        : new URLSearchParams({ search: this.search, genre: this.shelf, page });
      const response = await fetch(`/api/${this.market ? "listings" : "games"}?${params}`, { signal: request.signal });
      const data = await response.json().catch(() => null);
      const rows = this.market ? data?.listings : data?.results;
      if (!response.ok || !Array.isArray(rows)) throw new Error("unavailable");
      if (request.signal.aborted) return;
      const tiles = rows.map(this.market ? listingTile : gameTile).filter((tile) => !this.#seen.has(tile.key) && this.#seen.add(tile.key));
      this.#page = page;
      this.count = this.market ? null : data.count;
      this.more = Boolean(data.hasMore);
      this.failed = Boolean(data.fallback);
      this.message = data.message || "";
      if (!this.market) this.#enlarge(tiles, request.signal);
      this.tiles.push(...tiles);
      this.#finish();
    } catch {
      if (request.signal.aborted) return;
      this.failed = true;
      this.message = this.market ? "The player market did not load." : "The game catalog did not load.";
      this.tiles.push(note("retry", "Try again", this.message));
    }
    this.loading = false;
    this.#onChange();
  }
  /** What stands at the end of a shelf, so that a short or empty one says why. */
  #finish() {
    if (this.failed) this.tiles.push(note("retry", "Load the full catalog", "Only featured picks are showing."));
    if (this.more || this.failed) return;
    const empty = !this.tiles.length;
    if (this.market) {
      if (empty && this.search) this.tiles.push(note("none", "No copies found", `No player is selling “${this.search}” yet.`));
      if (empty && !this.search) this.message = "No player listings yet";
      this.tiles.push(note("sell", "Sell a game", empty && !this.search ? "No player listings yet. Yours can be the first." : "Your copy could stand here."));
    } else if (empty) {
      this.tiles.push(note("none", "No games found", this.search ? `Nothing matches “${this.search}”.` : "Try another shelf."));
    }
  }
  /** Search results carry small pictures only; the large ones are looked up a page at a time. */
  #enlarge(tiles, signal) {
    if (!tiles.length) return;
    const wait = AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(7000)]) : signal;
    const lookup = fetch(`/api/games/art?ids=${tiles.map((tile) => tile.id).join(",")}`, { signal: wait })
      .then((response) => (response.ok ? response.json() : { art: {} }))
      .catch(() => ({ art: {} }));
    for (const tile of tiles) {
      tile.ready = lookup.then(({ art }) => {
        if (art?.[tile.id]) tile.art.unshift(art[tile.id]);
      });
    }
  }
  dispose() {
    this.#request?.abort();
  }
}

/** Addresses to try for a picture, best first. All of them allow drawing into a texture. */
export function pictureSources(url, width) {
  if (!url) return [];
  const resized = (w) => `/_next/image?url=${encodeURIComponent(url)}&w=${w}&q=75`;
  if (url.startsWith("/")) return url.endsWith(".svg") ? [url] : [resized(width)];
  return /^https:\/\/[^/]*\.steamstatic\.com\//.test(url) ? [url] : [url, resized(width)];
}

/** Loads pictures a few at a time and remembers the recent ones. */
export class Pictures {
  #kept = new Map();
  #waiting = [];
  #busy = 0;
  #width;
  constructor(width) {
    this.#width = width;
  }
  /** Resolves to an image, or null when none of the tile's pictures can be shown. */
  get(tile) {
    const known = this.#kept.get(tile.key);
    if (known) {
      this.#kept.delete(tile.key);
      this.#kept.set(tile.key, known);
      return known;
    }
    const picture = new Promise((resolve) => this.#waiting.push({ tile, resolve }));
    this.#kept.set(tile.key, picture);
    if (this.#kept.size > 260) this.#kept.delete(this.#kept.keys().next().value);
    this.#next();
    return picture;
  }
  #next() {
    while (this.#busy < 32 && this.#waiting.length) {
      const { tile, resolve } = this.#waiting.pop(); // newest first: it is the one in view
      this.#busy++;
      this.#load(tile).then(resolve, () => resolve(null)).finally(() => {
        this.#busy--;
        this.#next();
      });
    }
  }
  async #load(tile) {
    await tile.ready;
    for (const url of tile.art.flatMap((art) => pictureSources(art, this.#width))) {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = url;
      try {
        await image.decode();
        return image;
      } catch {
        /* Try the next address. */
      }
    }
    return null;
  }
  dispose() {
    this.#waiting = [];
    this.#kept.clear();
  }
}

/**
 * Starts on what the world opens with. It needs none of the 3D code, so the page calls it straight
 * away; the world takes over the same shelf and pictures when it arrives.
 */
export function openShelf(shelf) {
  const stock = new Stock();
  const pictures = new Pictures(640);
  stock.show(shelf);
  void stock.fill(COLUMNS * ROWS, pictures);
  return { stock, pictures };
}
