import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";

export async function prepareNativeShell() {
  if (!Capacitor.isNativePlatform()) return;
  try { await SplashScreen.hide(); } catch { /* Web preview has no splash plugin. */ }
  try { await StatusBar.setStyle({ style: Style.Dark }); } catch { /* Status bar is unavailable on some emulators. */ }
}
