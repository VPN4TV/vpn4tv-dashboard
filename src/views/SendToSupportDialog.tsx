import { useState } from "react";

import type { DesktopHost, VPN4TVSupportReportResult } from "../app/desktop";
import { useI18n } from "../app/i18n";
import { Button, CopyValue, Dialog, Spinner } from "../components/ui";

/**
 * VPN4TV: «Send to support» (Android's PhoneSendToSupportDialog): what goes, then the code to give
 * to support. The log goes with every level the screen has, unfiltered, as on Android. Also on the
 * service's error screen (DesktopSetupView): whoever cannot connect needs it most; the log is empty there.
 */
export function SendToSupportDialog(props: {
  host: DesktopHost;
  /** Null where no log is on the screen: the app reads it itself. */
  logLines: (() => string[]) | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<"ask" | "sending" | VPN4TVSupportReportResult>("ask");
  const send = () => {
    setPhase("sending");
    props.host.profiles
      .vpn4tvSendSupportReport(props.logLines?.() ?? null)
      .then(setPhase)
      .catch(() => setPhase({ code: "", outcome: "failed" }));
  };
  if (phase === "ask" || phase === "sending") {
    return (
      <Dialog onClose={phase === "sending" ? () => {} : props.onClose}>
        <h3>{t("Send to support")}</h3>
        {phase === "sending" ? (
          <p>
            <Spinner /> {t("Sending…")}
          </p>
        ) : (
          <p>
            {t(
              "Sends the log and the state of the network on this device to VPN4TV support, without keys or the installation ID, and shows a code to give to @vpn4tv_support.",
            )}
          </p>
        )}
        <div className="row-actions dialog-actions">
          <Button onClick={props.onClose} disabled={phase === "sending"}>
            {t("Cancel")}
          </Button>
          <Button variant="primary" onClick={send} disabled={phase === "sending"}>
            {t("Send")}
          </Button>
        </div>
      </Dialog>
    );
  }
  const title =
    phase.outcome === "sent" ? t("Sent to support") : phase.outcome === "saved" ? t("Saved, not sent yet") : t("Couldn't send");
  const text =
    phase.outcome === "sent"
      ? t("Your code: {code}. Give it to @vpn4tv_support in Telegram.", { code: phase.code })
      : phase.outcome === "saved"
        ? t(
            "There is no connection to support right now. The report will go by itself once there is one: turn the VPN off or wait. Your code: {code}. Give it to @vpn4tv_support in Telegram.",
            { code: phase.code },
          )
        : t("Check the internet connection and try again.");
  return (
    <Dialog onClose={props.onClose}>
      <h3>{title}</h3>
      <p>{text}</p>
      {phase.outcome !== "failed" && <CopyValue value={phase.code} />}
      <div className="row-actions dialog-actions">
        <Button onClick={props.onClose}>{t("Close")}</Button>
        {phase.outcome !== "failed" && (
          <Button variant="primary" href="https://t.me/vpn4tv_support" target="_blank" rel="noreferrer">
            {t("Open support")}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
