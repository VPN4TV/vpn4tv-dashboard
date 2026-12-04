import { useEffect, useState } from "react";

import type { Server, ServersState } from "../api/config";
import { serverDisplayName } from "../api/config";
import type { DaemonConnectionState, DesktopHost } from "../app/desktop";
import { useI18n } from "../app/i18n";
import { Icon } from "../components/Icon";
import { Brand, Button, Dialog, Spinner } from "../components/ui";
import styles from "./ConnectionErrorView.module.css";
import { SendToSupportDialog } from "./SendToSupportDialog";

export function DesktopSetupView(props: {
  host: DesktopHost;
  state: DaemonConnectionState;
  serversState: ServersState;
  onSelectServer: (server: Server) => void;
}) {
  const { t } = useI18n();
  const host = props.host;
  const state = props.state;
  const connecting = state.phase === "connecting";
  const packageServiceMissing = state.phase === "not-installed" && host.platform === "linux";
  const [repairing, setRepairing] = useState(false);
  const [repairError, setRepairError] = useState<string | null>(null);
  const [confirmingTakeOver, setConfirmingTakeOver] = useState(false);
  // VPN4TV: install the service as soon as we know it is missing, instead of
  // leaving the user to find the button. On Windows the UAC prompt is the
  // expected way to install a service, so it goes straight there; on macOS an
  // administrator password out of nowhere needs a word of explanation first.
  const [confirmingInstall, setConfirmingInstall] = useState(false);
  const [installOffered, setInstallOffered] = useState(false);
  // VPN4TV: «Send to support» here too: whoever cannot reach the service needs it most.
  const [supportOpen, setSupportOpen] = useState(false);
  // An outdated service is as blocking as a missing one, and it also carries an
  // outdated service definition — the descriptor limit shipped in 1.0.0-beta.7
  // only lands when the service is reinstalled. Leaving it behind a button meant
  // a user could sit on the old, broken definition indefinitely.
  const installMissing =
    (state.phase === "not-installed" || state.phase === "version-mismatch") && !packageServiceMissing;


  const runRepair = (repair: () => Promise<unknown>, onSuccess?: () => void) => {
    setRepairing(true);
    setRepairError(null);
    repair()
      .then(onSuccess)
      .catch((error: unknown) => {
        setRepairError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => setRepairing(false));
  };

  useEffect(() => {
    if (!installMissing || installOffered) {
      return;
    }
    setInstallOffered(true);
    if (host.platform === "win32") {
      runRepair(host.setup.repairInstall);
      return;
    }
    setConfirmingInstall(true);
    // The flag above is what makes this run once.
  }, [installMissing, installOffered, host]);

  let title: string;
  switch (state.phase) {
    case "connecting":
      title = t("Connecting...");
      break;
    case "not-installed":
      title = t("The VPN4TV service is not installed");
      break;
    case "not-running":
      title = t("The VPN4TV service is not running");
      break;
    case "owned-by-other-user":
      title = t("VPN4TV is being used by another user");
      break;
    case "version-mismatch":
      title = t("Incompatible service version");
      break;
    default:
      title = t("Cannot connect to the VPN4TV service");
      break;
  }

  return (
    <>
      <div className="setup">
        <div className="setup-panel">
          <Brand product={null} />
          <div className={styles.connectionErrorHeader}>
            <span className={styles.connectionErrorIcon}>
              {connecting ? <Spinner /> : <Icon name="cloud_off" size={22} />}
            </span>
            <div>
              <h1>{title}</h1>
              {state.daemonVersion !== undefined && (
                <div className={styles.connectionErrorServer}>
                  {state.bundledDaemonVersion !== undefined
                    ? `${state.daemonVersion} → ${state.bundledDaemonVersion}`
                    : state.daemonVersion}
                </div>
              )}
            </div>
          </div>
          {(repairError ?? state.errorMessage) !== undefined && (
            <div className="banner error">
              <Icon name="warning_amber" />
              <div>{repairError ?? state.errorMessage}</div>
            </div>
          )}
          {state.phase === "owned-by-other-user" && (
            <div className="banner">
              <Icon name="info" />
              <div>{t("You can take control, which will stop the other user's VPN4TV service.")}</div>
            </div>
          )}
          {packageServiceMissing && (
            <div className="banner error">
              <Icon name="warning_amber" />
              <div>{t("Reinstall VPN4TV to restore the system service.")}</div>
            </div>
          )}
          {!packageServiceMissing && (
            <div className="row-actions" style={{ marginTop: 14 }}>
              {state.phase === "owned-by-other-user" ? (
                <Button variant="danger" disabled={repairing} onClick={() => setConfirmingTakeOver(true)}>
                  {t("Take Over")}
                </Button>
              ) : state.phase === "not-installed" ? (
                <Button
                  variant="primary"
                  disabled={repairing}
                  onClick={() => runRepair(host.setup.repairInstall)}
                >
                  {repairing && <Spinner />}
                  {t("Install")}
                </Button>
              ) : state.phase === "version-mismatch" ? (
                <Button
                  variant="primary"
                  disabled={repairing}
                  onClick={() => runRepair(host.setup.repairInstall)}
                >
                  {repairing && <Spinner />}
                  {t("Upgrade")}
                </Button>
              ) : state.phase === "not-running" ? (
                <Button
                  variant="primary"
                  disabled={repairing}
                  onClick={() => runRepair(host.setup.repairStart)}
                >
                  {repairing && <Spinner />}
                  {t("Start")}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  disabled={connecting}
                  onClick={() => host.daemon.retryConnection()}
                >
                  {connecting && <Spinner />}
                  {connecting ? t("Connecting...") : t("Retry")}
                </Button>
              )}
            </div>
          )}
          <div className="row-actions" style={{ marginTop: 8 }}>
            <Button onClick={() => setSupportOpen(true)}>{t("Send to support")}</Button>
          </div>
          {supportOpen && (
            <SendToSupportDialog host={host} logLines={() => []} onClose={() => setSupportOpen(false)} />
          )}
          {props.serversState.servers.length > 0 && (
            <div className={styles.connectionErrorSwitch}>
              <div className={styles.connectionErrorSwitchTitle}>{t("Connect to a remote server")}</div>
              {props.serversState.servers.map((server) => (
                <button
                  type="button"
                  key={server.id}
                  className={styles.connectionErrorSwitchItem}
                  onClick={() => props.onSelectServer(server)}
                >
                  <Icon name="dns" size={14} />
                  <span className="server-row-name">{serverDisplayName(server)}</span>
                  <span className="server-row-url">{server.url}</span>
                  <span className="settings-row-chevron">
                    <Icon name="keyboard_arrow_right" size={14} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {confirmingInstall && (
        <Dialog onClose={() => (repairing ? undefined : setConfirmingInstall(false))}>
          <h3>
            {state.phase === "version-mismatch"
              ? t("Update the system service?")
              : t("Install the system service?")}
          </h3>
          <p className="dialog-message">
            {state.phase === "version-mismatch"
              ? t("This version of VPN4TV needs a newer system service. Updating asks for your administrator password.")
              : t(
                  "VPN4TV needs a system service to create the tunnel. It is installed once and asks for your administrator password.",
                )}
          </p>
          <div className="row-actions dialog-actions">
            <Button disabled={repairing} onClick={() => setConfirmingInstall(false)}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={repairing}
              onClick={() => {
                setConfirmingInstall(false);
                runRepair(host.setup.repairInstall);
              }}
            >
              {repairing && <Spinner />}
              {state.phase === "version-mismatch" ? t("Upgrade") : t("Install")}
            </Button>
          </div>
        </Dialog>
      )}
      {confirmingTakeOver && (
        <Dialog onClose={() => (repairing ? undefined : setConfirmingTakeOver(false))}>
          <h3>{t("Take Over VPN4TV?")}</h3>
          <p className="dialog-message">
            {t("The other user's VPN4TV service will stop.")}
          </p>
          <div className="row-actions dialog-actions">
            <Button onClick={() => setConfirmingTakeOver(false)} disabled={repairing}>
              {t("Cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={repairing}
              onClick={() =>
                runRepair(host.service.takeOver, () => setConfirmingTakeOver(false))
              }
            >
              {repairing ? <Spinner /> : t("Stop and Take Over")}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
