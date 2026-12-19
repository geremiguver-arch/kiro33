/**
 * "How to install" (v5 stage 2): localized step-by-step instructions for
 * iPhone/iPad (Safari share sheet) and Android (Chrome menu), with the
 * platform-relevant block first (user-agent detection) and the other one
 * collapsed below it. When the browser delivered beforeinstallprompt, the
 * direct Install button renders above the instructions.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { canPromptInstall, installPlatform, onInstallPromptAvailable, promptInstall, type InstallPlatform } from "../install";
import { BackBar, BottomNav, Button } from "../components";

/** One platform's ordered step keys. */
const STEP_KEYS: Record<"ios" | "android", readonly [`install.ios.step1`, `install.ios.step2`, `install.ios.step3`, `install.ios.step4`] | [`install.android.step1`, `install.android.step2`, `install.android.step3`, `install.android.step4`]> = {
  ios: ["install.ios.step1", "install.ios.step2", "install.ios.step3", "install.ios.step4"],
  android: ["install.android.step1", "install.android.step2", "install.android.step3", "install.android.step4"],
};

function PlatformSteps({ platform }: { platform: "ios" | "android" }) {
  const title = platform === "ios" ? t("install.ios.title") : t("install.android.title");
  return (
    <div className="install-steps">
      <h2>{title}</h2>
      <ol>
        {STEP_KEYS[platform].map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
    </div>
  );
}

export function InstallScreen() {
  const [platform] = useState<InstallPlatform>(() => installPlatform());
  const [promptReady, setPromptReady] = useState(canPromptInstall());
  const [otherOpen, setOtherOpen] = useState(false);

  useEffect(() => onInstallPromptAvailable(() => setPromptReady(true)), []);

  const primary = platform === "ios" ? "ios" : platform === "android" ? "android" : null;
  const secondary = platform === "ios" ? "android" : "ios";

  return (
    <main className="app">
      <BackBar title={t("install.title")} backHref="#/settings" />
      <h1>{t("install.title")}</h1>
      <p className="muted">{t("install.hint")}</p>

      {promptReady && (
        <section>
          <Button onClick={() => void promptInstall()}>{t("install.button")}</Button>
          <p className="muted">{t("install.buttonHint")}</p>
        </section>
      )}
      {!promptReady && <p className="muted">{t("install.buttonAbsent")}</p>}

      {primary !== null && <PlatformSteps platform={primary} />}
      {secondary !== null && (
        <div className="why">
          <button type="button" className="why-toggle" onClick={() => setOtherOpen(!otherOpen)} aria-expanded={otherOpen}>
            {secondary === "ios" ? t("install.ios.title") : t("install.android.title")}
          </button>
          {otherOpen && <PlatformSteps platform={secondary} />}
        </div>
      )}
      {primary === null && (
        <>
          <PlatformSteps platform="ios" />
          <PlatformSteps platform="android" />
        </>
      )}

      <section>
        <h2>{t("install.otherTitle")}</h2>
        <p>{t("install.other")}</p>
      </section>

      <BottomNav current="settings" />
    </main>
  );
}
