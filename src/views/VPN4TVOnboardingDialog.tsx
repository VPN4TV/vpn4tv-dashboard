// VPN4TV: the primary way a user gets a subscription — scan the QR (or press
// the button) to open our Telegram bot, and the bot pushes the config back.
// The main process owns the session and the poll; this dialog only renders it.

import { useEffect, useState } from "react";

import { useI18n } from "../app/i18n";
import type { DesktopHost, VPN4TVOnboardingSession } from "../app/desktop";
import { showError } from "../app/errorStore";
import { pasteKey } from "../app/windowInput";
import { Icon } from "../components/Icon";
import { Button, Dialog, IconButton, QRCode, Spinner } from "../components/ui";
import { VPN4TVManualImportDialog } from "./VPN4TVManualImportDialog";

export function VPN4TVOnboardingDialog(props: { host: DesktopHost; onClose: () => void }) {
  const { t } = useI18n();
  const [session, setSession] = useState<VPN4TVOnboardingSession | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [imported, setImported] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [expired, setExpired] = useState(false);
  const [manualImport, setManualImport] = useState(false);
  const [proxy, setProxy] = useState<string | null>(null);
  // The server has answered: the code works, and the key is waited for.
  const [online, setOnline] = useState(false);
  const [copied, setCopied] = useState(false);
  const [ownKey, setOwnKey] = useState<string | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [renewal, setRenewal] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    props.host.profiles
      .vpn4tvOwnKey()
      .then((id) => {
        if (!stale) {
          setOwnKey(id);
        }
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [props.host]);

  useEffect(() => {
    let cancelled = false;
    props.host.vpn4tvOnboarding
      .start()
      .then((started) => {
        if (!cancelled) {
          setSession(started);
          setProxy(started.proxyUrl);
        }
      })
      .catch(showError);
    const unsubscribe = props.host.vpn4tvOnboarding.onEvent((event) => {
      switch (event.type) {
        case "user":
          setUserName(event.name);
          break;
        case "imported":
          setImported(event.profileName);
          break;
        case "error":
          setFailure(event.message);
          break;
        case "proxy":
          setProxy(event.link);
          break;
        case "online":
          setOffline(false);
          setOnline(true);
          break;
        case "offline":
          setOffline(true);
          setOnline(false);
          break;
        case "expired":
          setExpired(true);
          break;
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
      void props.host.vpn4tvOnboarding.cancel().catch(() => {});
    };
  }, [props.host]);

  // Close shortly after the profile lands, so the user sees the confirmation.
  useEffect(() => {
    if (imported === null) {
      return;
    }
    const timer = setTimeout(props.onClose, 1500);
    return () => clearTimeout(timer);
  }, [imported, props.onClose]);

  const restart = () => {
    setExpired(false);
    setOffline(false);
    setOnline(false);
    setSession(null);
    setProxy(null);
    props.host.vpn4tvOnboarding.restart().then(setSession).catch(showError);
  };

  const open = (link: string) => {
    props.host.vpn4tvOnboarding.openExternal(link).catch(showError);
  };

  const copyCode = () => {
    if (session === null) {
      return;
    }
    navigator.clipboard
      .writeText(session.code)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(showError);
  };

  // Whoever comes back after paying needs no second key: the same link works again.
  const renew = async (id: string) => {
    setRenewing(true);
    setRenewal(null);
    try {
      await props.host.profiles.updateRemote(id);
      const info = await props.host.profiles.vpn4tvSubscriptionInfo(id);
      if (info?.expireEpochSec !== undefined && info.expireEpochSec > 0 && info.expireEpochSec * 1000 < Date.now()) {
        setRenewal(t("Expired"));
        return;
      }
      await props.host.profiles.select(id);
      props.onClose();
      props.host.service.start().catch(showError);
    } catch (error) {
      setRenewal(error instanceof Error ? error.message : String(error));
    } finally {
      setRenewing(false);
    }
  };

  return (
    <Dialog onClose={props.onClose}>
      <h3 data-takes-keys>{t("Add Key")}</h3>
      {ownKey !== null && imported === null && (
        <div className="vpn4tv-own-key">
          <span>{renewal ?? t("Your key is already here. After payment it refreshes by itself.")}</span>
          <Button disabled={renewing} onClick={() => void renew(ownKey)}>
            {renewing ? t("Updating...") : t("Refresh and connect")}
          </Button>
        </div>
      )}
      {imported !== null ? (
        <p className="vpn4tv-onboarding-ok">{t("Added: {name}").replace("{name}", imported)}</p>
      ) : (
        <>
          <p className="secondary-text">
            {t("Scan the QR in Telegram, or send the code to @VPN4TV_Bot.")}
          </p>
          {expired ? (
            <div className="row-actions">
              <Button variant="primary" onClick={restart}>
                {t("Refresh the code")}
              </Button>
            </div>
          ) : (
            session !== null && (
            <div className="vpn4tv-onboarding-body">
              <div className="vpn4tv-onboarding-qr">
                <QRCode value={session.qrLink} />
              </div>
              <div className="vpn4tv-onboarding-side">
                <span className="secondary-text">{t("Your code")}</span>
                <div className="vpn4tv-onboarding-digits">
                  {/* Read digit by digit: as one number a screen reader says "five billion…". */}
                  <div className="vpn4tv-onboarding-code" aria-hidden="true">{session.codeDisplay}</div>
                  <span className="visually-hidden">
                    {session.codeDisplay.replace(/\D/g, "").split("").join(" ")}
                  </span>
                  <IconButton title={t("Copy code")} aria-label={t("Copy code")} onClick={copyCode}>
                    <Icon name={copied ? "check" : "content_copy"} size={15} />
                  </IconButton>
                </div>
                <Button variant="primary" onClick={() => open(session.deepLink)}>
                  {t("Open Telegram")}
                </Button>
                {/* The server names the proxy some seconds after the dialog has opened: the place is kept, so that
                    nothing moves under the pointer. */}
                <div style={{ visibility: proxy === null ? "hidden" : "visible" }}>
                  <Button onClick={() => proxy !== null && open(proxy)}>
                    {t("Telegram won't open? Use our proxy")}
                  </Button>
                </div>
              </div>
            </div>
            )
          )}
          {expired && <p className="secondary-text">{t("The code has expired.")}</p>}
          {userName !== null ? (
            <p className="vpn4tv-onboarding-user" role="status" aria-live="polite">
              <Spinner /> {userName}
            </p>
          ) : (
            online &&
            !expired && (
              <p className="secondary-text" role="status" aria-live="polite">
                <Spinner /> {t("Connected. Waiting for the key")}
              </p>
            )
          )}
          {offline && (
            <p className="secondary-text">{t("Can't reach the server? Add the key link manually instead.")}</p>
          )}
          {failure !== null && <p className="error-text">{failure}</p>}
        </>
      )}
      <div className="row-actions dialog-actions">
        {imported === null && (
          <>
            <Button onClick={() => void pasteKey(props.host, () => setManualImport(true))}>{t("Paste key")}</Button>
            <Button onClick={() => setManualImport(true)}>{t("Manual Import")}</Button>
          </>
        )}
        <Button onClick={props.onClose}>{t("Close")}</Button>
      </div>
      {manualImport && (
        <VPN4TVManualImportDialog
          host={props.host}
          onClose={() => {
            setManualImport(false);
            props.onClose();
          }}
        />
      )}
    </Dialog>
  );
}
