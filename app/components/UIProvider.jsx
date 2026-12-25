"use client";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import { CheckCircleIcon } from "@heroicons/react/24/outline";
import { AnimatePresence, LazyMotion, MotionConfig, m } from "motion/react";
import AuthModal from "./AuthModal";

const UIContext = createContext(null);
// Motion (motiondivision/motion) powers the interface micro-animations. `m` components render at
// once and animate when the feature bundle (loaded separately, after hydration) arrives. The site's
// motion toggle and the system reduced-motion setting both switch them off.
const loadMotionFeatures = () => import("./motion-features").then((module) => module.default);
function readSaved(text) {
  try {
    const ids = JSON.parse(text || "[]");
    return Array.isArray(ids) ? ids.filter(Number.isSafeInteger).slice(0, 120) : [];
  } catch {
    return [];
  }
}
export function useUI() {
  return useContext(UIContext);
}
export default function UIProvider({ children }) {
  const [auth, setAuth] = useState(null);
  const [toast, setToast] = useState("");
  const [saved, setSaved] = useState([]);
  const [motionPaused, setMotionPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [motionReady, setMotionReady] = useState(false);
  const motionDisabled = !motionReady || motionPaused || reducedMotion;
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => setReducedMotion(preference.matches);
    const syncStorage = (event) => {
      if (event.key === "questmart:motion-paused:v1")
        setMotionPaused(event.newValue === "true");
      // Saved in another tab, or on a page in the window of the walk-in world.
      if (event.key === "questmart:saved:v1") setSaved(readSaved(event.newValue));
    };
    syncPreference();
    try {
      setMotionPaused(
        localStorage.getItem("questmart:motion-paused:v1") === "true",
      );
    } catch {}
    setMotionReady(true);
    preference.addEventListener("change", syncPreference);
    window.addEventListener("storage", syncStorage);
    return () => {
      preference.removeEventListener("change", syncPreference);
      window.removeEventListener("storage", syncStorage);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.motion = motionDisabled ? "off" : "on";
  }, [motionDisabled]);
  const toggleMotion = useCallback(() => {
    setMotionPaused((previous) => {
      try {
        localStorage.setItem("questmart:motion-paused:v1", String(!previous));
      } catch {}
      return !previous;
    });
  }, []);
  useEffect(() => {
    try {
      setSaved(readSaved(localStorage.getItem("questmart:saved:v1")));
    } catch {}
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  const toggleSaved = useCallback((id) => {
    setSaved((previous) => {
      const next = previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id];
      try {
        localStorage.setItem("questmart:saved:v1", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  return (
    <UIContext.Provider
      value={{
        openAuth: (mode = "signin") => setAuth(mode),
        notify: setToast,
        saved,
        toggleSaved,
        motionDisabled,
        motionReady,
        reducedMotion,
        toggleMotion,
      }}
    >
      <LazyMotion features={loadMotionFeatures} strict>
        <MotionConfig reducedMotion={motionDisabled ? "always" : "user"}>
      {children}
      {auth ? (
        <AuthModal
          initialMode={auth}
          onClose={() => setAuth(null)}
          motionDisabled={motionDisabled}
        />
      ) : null}
      <AnimatePresence>
        {toast ? (
          <m.div
            key={toast}
            className="toast"
            role="status"
            // x keeps the toast centred (Motion owns this element's transform).
            initial={{ opacity: 0, x: "-50%", y: 24, scale: 0.92 }}
            animate={{ opacity: 1, x: "-50%", y: 0, scale: 1 }}
            exit={{ opacity: 0, x: "-50%", y: 12, scale: 0.96, transition: { duration: 0.18 } }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
          >
            <CheckCircleIcon />
            {toast}
          </m.div>
        ) : null}
      </AnimatePresence>
        </MotionConfig>
      </LazyMotion>
    </UIContext.Provider>
  );
}
