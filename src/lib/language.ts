import { useSyncExternalStore } from "react";

export type Lang = "th" | "ja";

const STORAGE_KEY = "plathong.lang";
const CHANGE_EVENT = "plathong:language";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function getSnapshot(): Lang {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "ja" ? "ja" : "th";
  } catch {
    return "th";
  }
}

export function setLanguage(lang: Lang) {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Storage can be unavailable (private mode); the choice then isn't kept.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// Thai is the server-rendered default; a saved Japanese choice applies after
// hydration. English is always shown as the second language.
export function useLanguage(): Lang {
  return useSyncExternalStore(subscribe, getSnapshot, () => "th");
}
