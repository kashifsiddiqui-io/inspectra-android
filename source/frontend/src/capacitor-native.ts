import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";

export async function prepareNativeShell() {
  if (!Capacitor.isNativePlatform()) return;
  try { await SplashScreen.hide(); } catch { /* Web preview has no splash plugin. */ }
  try { await StatusBar.setStyle({ style: Style.Dark }); } catch { /* Status bar is unavailable on some emulators. */ }
}

export async function openAuthBrowser(url: string) {
  if (Capacitor.isNativePlatform()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  window.location.assign(url);
}

export async function closeAuthBrowser() {
  /* System browser closes itself when the Inspectra deep link returns. */
}

export function listenNativeAuthReturn(onUrl: (url: string) => void) {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  let removed = false;
  const pending = App.addListener("appUrlOpen", (event) => { if (event.url) onUrl(event.url); });
  return () => {
    if (removed) return;
    removed = true;
    void pending.then((handle) => handle.remove());
  };
}
