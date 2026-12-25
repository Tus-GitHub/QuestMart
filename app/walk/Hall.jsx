"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { ArrowUpRightIcon, HeartIcon, MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { catalog, genres } from "@/data/catalog.mjs";
import { money, readable } from "@/lib/client-api.mjs";
import { checkSession } from "@/redux/user/userSlice";
import { HALL_PATH, LAB_HOME, labAddress, PLACES, readArrival } from "@/lib/hall/plan.mjs";
import SellerEditor from "../components/SellerEditor";
import { openShelf } from "@/lib/hall/stock.mjs";
import { plainClick, whereTo } from "@/lib/hall/stay.mjs";
import { useUI } from "../components/UIProvider";
import useListingForm from "../components/useListingForm";
import ViewSwitch from "../components/ViewSwitch";
import { ARRIVAL_BLUR } from "./arrival-blur.mjs";
import PageWindow from "./PageWindow";

const MARKET = "Player market";
const SHELVES = [...genres, MARKET];
const featured = catalog.filter((game) => game.cover);
/** Where the buttons lead. Colours as TONES in lib/hall/world.mjs. */
const WAYS = [
  { place: "games", name: "Games", tone: "rgb(182 242 92)" },
  { place: "sell", name: "Sell a game", tone: "rgb(255 183 61)" },
  { place: "market", name: "Player market", tone: "rgb(83 208 232)" },
  { place: "lab", name: "TS Labs", tone: "rgb(134 247 196)" },
];
const DOORS = {
  lab: ["TS Labs", "Walk through to go back to the lab"],
  sell: ["Sell a game", "Step into the light and the form opens"],
  market: ["Player market", "Step into the light to put players’ copies on the wall"],
};

const first = {
  status: "loading", // loading, ready, flat
  touch: false,
  locked: false,
  sound: true,
  stock: { shelf: SHELVES[0], search: "", count: null, loading: true, message: "", failed: false, short: false },
  aimed: "",
  door: null,
  open: null,
  finding: false,
  leaving: false,
  looked: false, // has the visitor turned their head yet
  selling: false,
  form: null, // where on the window the sell screen is, or null when the form sits below it
};

/** Whether this device can draw the world. Asking leaves nothing behind. */
function can3D() {
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(gl);
}

export default function Hall() {
  const router = useRouter();
  const { saved, toggleSaved, notify } = useUI();
  const [state, tell] = useReducer((before, change) => ({ ...before, ...change }), first);
  const [picture, setPicture] = useState(false);
  /** The page of the shop shown over the world: where it was opened, and where it is now. */
  const [page, setPage] = useState(null);
  const dispatch = useDispatch();
  const canvas = useRef(null);
  const pad = useRef(null);
  const compass = useRef(null);
  const hall = useRef(null);
  const lab = useRef(LAB_HOME);
  const tools = useRef(null);
  tools.current = { router, notify };

  useEffect(() => {
    let gone = false;
    let rescue = 0;
    const arrival = readArrival(window.location.search);
    lab.current = labAddress(document.referrer, window.location.hostname);
    setPicture(arrival.picture);
    const asked = whereTo(arrival.page || "/", window.location.origin);
    if (asked.kind === "page") setPage({ src: asked.at, at: asked.at });
    if (arrival.fromLab) {
      // Coming in from TS Labs happens once; a reload or a shared link should not repeat it.
      window.history.replaceState(window.history.state, "", HALL_PATH);
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off";
    function go(to) {
      if (to !== "lab") {
        tools.current.router.push(to);
        return;
      }
      window.location.assign(lab.current);
      // If the lab never answers, do not strand anyone in front of a blank page.
      rescue = window.setTimeout(() => {
        hall.current?.comeBack();
        tools.current.notify("TS Labs did not answer. Try again in a moment.");
      }, 12000);
    }
    const stopRescue = () => window.clearTimeout(rescue);
    window.addEventListener("pagehide", stopRescue);
    router.prefetch("/");
    // The first games and their covers come down alongside the 3D code, not after it.
    const early = can3D() ? openShelf(genres[0]) : undefined;
    let taken = false;
    import("@/lib/hall/hall.mjs")
      .then(({ openHall }) => {
        if (gone) return null;
        taken = true;
        return openHall({
          early,
          canvas: canvas.current,
          pad: pad.current,
          compass: compass.current,
          shelves: genres,
          featured,
          arrival,
          still,
          tell: (change) => !gone && tell(change),
          go,
        });
      })
      .then(async (opened) => {
        if (!opened) return;
        // The picture stays up until the wall behind it is stocked, so one turns into the other.
        if (!gone) {
          hall.current = opened;
          await opened.ready;
        }
        if (gone) {
          opened.dispose();
          return;
        }
        tell({ status: "ready" });
        opened.begin();
      })
      .catch((error) => {
        console.error(error);
        early?.stock.dispose();
        early?.pictures.dispose();
        if (!gone) tell({ status: "flat" });
      });
    return () => {
      gone = true;
      if (!taken) {
        early?.stock.dispose();
        early?.pictures.dispose();
      }
      stopRescue();
      window.removeEventListener("pagehide", stopRescue);
      hall.current?.dispose();
      hall.current = null;
    };
  }, [router]);

  const close = useCallback(() => hall.current?.close(), []);
  const closeForm = useCallback(() => hall.current?.closeForm(), []);
  const { status, touch, locked, stock, door, open, finding, leaving, looked, selling, form } = state;
  const live = status === "ready" && !leaving && !picture;
  const covered = Boolean(page) && !leaving;

  /* ---- The shop's own pages, in a window over the world ---- */
  useEffect(() => {
    if (status === "ready") hall.current?.rest(covered);
  }, [covered, status]);
  const closePage = useCallback(() => {
    setPage(null);
    void dispatch(checkSession()); // signing in or out may have happened there
  }, [dispatch]);
  const movePage = useCallback(
    (to) => {
      const { kind, at } = whereTo(to, window.location.origin);
      if (kind === "page") setPage((now) => (now && now.at !== at ? { ...now, at } : now));
      else if (kind === "staff") window.location.assign(at);
      else {
        closePage();
        if (kind === "games") hall.current?.visit("games");
      }
    },
    [closePage],
  );
  // Every link of the world, and of the sign-in box over it, that leads to a page opens it in the window.
  useEffect(() => {
    function follow(e) {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!link || link.target || !plainClick(e) || link.closest(".view-switch, .hall-flat")) return;
      const { kind, at } = whereTo(link.href, window.location.origin);
      if (kind !== "page") return;
      e.preventDefault();
      setPage({ src: at, at });
    }
    document.addEventListener("click", follow, true);
    return () => document.removeEventListener("click", follow, true);
  }, []);
  // The Back button closes the window before it leaves the world, and a reload opens the same page again.
  const shown = page?.at ?? "";
  useEffect(() => {
    if (status === "loading" || picture || leaving) return;
    const address = shown ? `${HALL_PATH}?page=${encodeURIComponent(shown)}` : HALL_PATH;
    if (shown && !window.history.state?.hallOpen) window.history.pushState({ hallOpen: true }, "", address);
    else if (window.location.pathname + window.location.search !== address) window.history.replaceState({ hallOpen: Boolean(window.history.state?.hallOpen) }, "", address);
  }, [shown, status, picture, leaving]);
  useEffect(() => {
    if (!shown) return;
    const back = () => window.history.state?.hallOpen || closePage();
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [shown, closePage]);

  function toNormal(e) {
    if (!plainClick(e) || status !== "ready") return;
    e.preventDefault();
    hall.current?.leave({ to: "/" });
  }
  function toLab(e) {
    e.currentTarget.href = lab.current;
    if (!plainClick(e) || status !== "ready") return;
    e.preventDefault();
    hall.current?.leave({ to: "lab" });
  }

  return (
    <div
      className="hall"
      data-scheme="dark"
      data-status={status}
      data-touch={touch || undefined}
      data-locked={locked || undefined}
      data-open={open ? "" : undefined}
      data-selling={selling || undefined}
      data-leaving={leaving || undefined}
      data-picture={picture || undefined}
      data-page={covered || undefined}
    >
      <canvas ref={canvas} aria-label="An island you can walk around on, with games on a great curved wall. The buttons below lead to every place. Browse lists the same games as an ordinary page." />
      {/* The picture TS Labs flies into on the way here. The hall starts from exactly this spot. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="hall-poster" src="/hall/arrival.webp" alt="" fetchPriority="high" style={{ backgroundImage: `url(${ARRIVAL_BLUR})` }} />

      <header className="hall-top">
        <div className="hall-name">
          <a href={LAB_HOME} onClick={toLab}>
            TS Labs
          </a>
          <h1>QuestMart</h1>
        </div>
        <div className="hall-tools">
          <button type="button" className="hall-text" disabled={!live} onClick={() => hall.current?.find()}>
            Search
          </button>
          <button type="button" className="hall-text" disabled={!live} aria-pressed={state.sound} onClick={() => hall.current?.setSound(!state.sound)}>
            {state.sound ? "Sound on" : "Sound off"}
          </button>
          <ViewSwitch hifi onNormal={toNormal} />
        </div>
      </header>

      <i className="hall-sight" aria-hidden="true" />

      <div className="hall-status">
        <p role="status">{status === "loading" ? "Opening the world" : stock.message || (stock.loading && stock.count === null ? "Stocking the shelves" : shelfLine(stock))}</p>
        {stock.failed && live ? (
          <button type="button" className="hall-text" onClick={() => hall.current?.retry()}>
            Try again
          </button>
        ) : null}
      </div>

      <div className={"hall-door" + (live && !open && !selling && (door || !looked) ? " on" : "")}>
        {door ? (
          <>
            <strong>{DOORS[door][0]}</strong>
            <span>{DOORS[door][1]}</span>
          </>
        ) : (
          <>
            <strong>Look around</strong>
            <span>{touch ? "Drag anywhere, or hold the arrows at the sides" : "Drag with the mouse, or press the left and right arrow keys"}</span>
          </>
        )}
      </div>

      <Look way={-1} label="Turn left" hall={hall} />
      <Look way={1} label="Turn right" hall={hall} />

      <nav className="hall-ways" ref={compass} aria-label="Places">
        {WAYS.map(({ place, name, tone }) => (
          <button type="button" key={place} disabled={!live} style={{ "--tone": tone }} onClick={() => hall.current?.visit(place)}>
            <svg viewBox="0 0 24 24" aria-hidden="true" data-x={PLACES[place].mark.x} data-z={PLACES[place].mark.z}>
              <path d="M12 3l7 17-7-4-7 4z" />
            </svg>
            {name}
          </button>
        ))}
        <button type="button" className="hall-about-turn" disabled={!live} onClick={() => hall.current?.about()}>
          Turn around
        </button>
      </nav>

      <Keys touch={touch} />

      <div className="hall-turn">
        <Turn label="Earlier games" by={-1} hall={hall} />
        <span aria-hidden="true">wall</span>
        <Turn label="More games" by={1} hall={hall} />
      </div>
      <div className="hall-pad" ref={pad} aria-hidden="true">
        <svg className="hall-ring" viewBox="0 0 128 128">
          <circle cx="64" cy="64" r="63" />
          <path className="up" d="M57 17l7-7 7 7" />
          <path d="M57 111l7 7 7-7M17 57l-7 7 7 7M111 57l7 7-7 7" />
        </svg>
        <svg className="knob" viewBox="0 0 56 56">
          <path d="M28 4l20.8 12v24L28 52 7.2 40V16z" />
        </svg>
      </div>

      {open ? <Details tile={open} saved={open.game && saved.includes(open.game.id)} onSave={toggleSaved} onClose={close} /> : null}
      <Seller open={selling && live} spot={form} hall={hall} onClose={closeForm} />
      {finding && live ? (
        <Finder
          stock={stock}
          onShow={(shelf, search) => hall.current?.show(shelf, search)}
          onClose={() => {
            tell({ finding: false });
            canvas.current?.focus();
          }}
        />
      ) : null}

      {covered ? <PageWindow key={page.src} src={page.src} at={page.at} onClose={closePage} onMove={movePage} /> : null}

      {status === "flat" ? (
        <div className="hall-flat" role="alert">
          <h2>You can’t walk in on this device</h2>
          <p>It could not draw the 3D view. You can browse the same games instead.</p>
          <Link className="hall-go" href="/">
            Browse the games
          </Link>
        </div>
      ) : null}
      <noscript>
        <div className="hall-flat">
          <h2>Walking in needs JavaScript</h2>
          <Link className="hall-go" href="/">
            Browse the games
          </Link>
        </div>
      </noscript>
    </div>
  );
}

function shelfLine({ shelf, search, count }) {
  if (shelf === MARKET) return "Copies sold by other players";
  if (count === null) return "";
  const games = `${count.toLocaleString("en-IN")} ${count === 1 ? "game" : "games"}`;
  return search ? `${games} for “${search}”` : `${games} from Steam`;
}

function Keys({ touch }) {
  const rows = touch
    ? [[["joystick"], "walk"], [["drag"], "look"], [["tap a game"], "take it"]]
    : [[["W", "A", "S", "D"], "walk"], [["←", "→"], "turn your head"], [["drag"], "look"], [["R"], "turn around"], [["scroll"], "move the wall"], [["click a game"], "take it"], [["click the ground"], "mouse look"], [["shift"], "run"], [["space"], "fly"]];
  return (
    <ul className="hall-keys">
      {rows.map(([keys, does]) => (
        <li key={does}>
          {keys.map((key) => (
            <kbd key={key}>{key}</kbd>
          ))}
          {does}
        </li>
      ))}
    </ul>
  );
}

/** Turns the visitor's head for as long as it is held. */
function Look({ way, label, hall }) {
  const turn = (on) => hall.current?.turn(on ? way : 0);
  return (
    <button
      type="button"
      className={"hall-look " + (way < 0 ? "left" : "right")}
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        turn(true);
      }}
      onPointerUp={() => turn(false)}
      onPointerCancel={() => turn(false)}
      onLostPointerCapture={() => turn(false)}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && turn(true)}
      onKeyUp={() => turn(false)}
      onBlur={() => turn(false)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={way < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
      </svg>
    </button>
  );
}

/** Turns the wall for as long as it is held. */
function Turn({ label, by, hall }) {
  const timer = useRef(0);
  const stop = () => window.clearInterval(timer.current);
  useEffect(() => () => window.clearInterval(timer.current), []);
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={() => {
        stop();
        hall.current?.push(by * 2);
        timer.current = window.setInterval(() => hall.current?.push(by * 0.9), 110);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && hall.current?.push(by * 2)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={by < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
      </svg>
    </button>
  );
}

/** Keeps Tab inside a panel, closes it with Esc and hands the keyboard back afterwards. */
function usePanel(onClose, focusFirst) {
  const panel = useRef(null);
  useEffect(() => {
    const element = panel.current;
    const before = document.activeElement;
    (focusFirst ? element.querySelector(focusFirst) : element).focus({ preventScroll: true });
    function key(e) {
      // A dialog of the site on top of the panel, or an open list inside it, takes its keys first.
      if (document.querySelector("dialog[open], .hall-window")) return;
      if (e.key === "Escape" && e.target.getAttribute?.("aria-expanded") === "true") return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Tab") {
        const stops = [...element.querySelectorAll("a[href], button, input, select, textarea")].filter((stop) => !stop.matches(":disabled") && stop.offsetParent);
        const at = stops.indexOf(document.activeElement);
        const to = e.shiftKey ? (at <= 0 ? stops.length - 1 : -1) : at === stops.length - 1 ? 0 : -1;
        if (to >= 0) {
          e.preventDefault();
          stops[to].focus();
        }
      }
    }
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [onClose, focusFirst]);
  return panel;
}

function Details({ tile, saved, onSave, onClose }) {
  const panel = usePanel(onClose);
  const { game, item } = tile;
  return (
    <>
      <button type="button" className="hall-back" tabIndex={-1} aria-hidden="true" onClick={onClose} />
      <section className="hall-details" ref={panel} role="dialog" aria-modal="true" aria-label={tile.name} tabIndex={-1} style={{ "--tone": tile.tone }}>
        <h2>{tile.name}</h2>
        <p className="hall-line">{game ? tile.line : `${item.platform}, sold by @${item.seller_name}`}</p>
        <p className="hall-about">{game ? game.description : item.description}</p>
        <dl>
          {game ? (
            <div>
              <dt>Plays on</dt>
              <dd>{game.platforms.join(", ")}</dd>
            </div>
          ) : (
            <>
              <div>
                <dt>Condition</dt>
                <dd>{readable(item.condition)}</dd>
              </div>
              <div>
                <dt>Format</dt>
                <dd>{readable(item.format)}</dd>
              </div>
            </>
          )}
        </dl>
        <p className="hall-price">{tile.price || "See price on Steam"}</p>
        <div className="hall-actions">
          {game ? (
            <a className="hall-go" href={game.sourceUrl} target="_blank" rel="noreferrer">
              Buy on Steam
              <ArrowUpRightIcon />
            </a>
          ) : (
            <Link className="hall-go" href={`/listings/${item.id}`}>
              View listing
            </Link>
          )}
          {game ? (
            <button type="button" className="hall-save" aria-pressed={Boolean(saved)} onClick={() => onSave(game.id)}>
              <HeartIcon />
              {saved ? "Saved" : "Save"}
            </button>
          ) : null}
          <button type="button" className="hall-text" onClick={onClose}>
            Put it back
          </button>
        </div>
        <p className="hall-small">
          {game ? "Steam sells and delivers new games, and confirms the final price." : "A physical copy from another player. Check the photos and details before you buy."}
        </p>
      </section>
    </>
  );
}

/**
 * The listing form on the sell screen. What is typed stays while the visitor walks around, and shows
 * on the copy that floats beside the screen.
 */
function Seller({ open, spot, hall, onClose }) {
  const user = useSelector((state) => state.user.currentUser);
  const { editor } = useListingForm(() => hall.current?.sold());
  const { title, cover, platform, condition, price } = editor.form;
  useEffect(() => {
    if (!open) return;
    const amount = /^\d+(\.\d{1,2})?$/.test(price) && Number(price) >= 1 ? money(Math.round(Number(price) * 100)) : "";
    hall.current?.draft(title ? { key: `draft-${cover}`, name: title, line: `${platform}, ${readable(condition).toLowerCase()}`, price: amount, art: cover ? [cover] : [] } : amount ? { price: amount } : null);
  }, [open, hall, title, cover, platform, condition, price]);
  return open ? <SellScreen user={user} editor={editor} spot={spot} onClose={onClose} /> : null;
}

function SellScreen({ user, editor, spot, onClose }) {
  const panel = usePanel(onClose);
  const checked = useSelector((state) => state.user.sessionChecked);
  const { openAuth } = useUI();
  return (
    <section className="hall-sell" data-below={spot ? undefined : ""} style={spot ?? undefined} ref={panel} role="dialog" aria-modal="true" aria-label="Sell a game" tabIndex={-1}>
      <header>
        <h2>Sell a game</h2>
        <button type="button" className="hall-text" onClick={onClose}>
          Back to the world
        </button>
      </header>
      {user ? (
        <SellerEditor {...editor} username={user.username} />
      ) : (
        <div className="hall-signin">
          <p>{checked ? "Sign in and the form opens right here. List a disc or cartridge you own, set your price, and it goes up on the player market." : "Checking your session"}</p>
          {checked ? (
            <button type="button" className="hall-go" onClick={() => openAuth()}>
              Sign in to sell
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}

function Finder({ stock, onShow, onClose }) {
  const panel = usePanel(onClose, "input");
  const [text, setText] = useState(stock.search);
  const show = useRef(onShow);
  show.current = onShow;
  const shelf = stock.shelf;
  useEffect(() => {
    const timer = window.setTimeout(() => show.current(shelf, text), 380);
    return () => window.clearTimeout(timer);
  }, [text, shelf]);
  return (
    <>
      <button type="button" className="hall-back" tabIndex={-1} aria-hidden="true" onClick={onClose} />
      <form
        className="hall-finder"
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Search the hall"
        onSubmit={(e) => {
          e.preventDefault();
          show.current(shelf, text);
          onClose();
        }}
      >
        <label>
          <MagnifyingGlassIcon />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Find a game" aria-label="Find a game" maxLength={100} enterKeyHint="search" autoComplete="off" />
        </label>
        <button type="button" className="hall-close" aria-label="Close search" onClick={onClose}>
          <XMarkIcon />
        </button>
        <div className="hall-shelves" role="group" aria-label="Shelf">
          {SHELVES.map((name) => (
            <button type="button" key={name} aria-pressed={name === shelf} onClick={() => onShow(name, text)}>
              {name}
            </button>
          ))}
        </div>
      </form>
    </>
  );
}
