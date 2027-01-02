// VPN4TV: what keeps the VPN from working though the app is well, over the main
// screen: a wrong date, another VPN, a network without the VPN, an error in the
// key. The main process looks for it (main/notices.ts), the words are here.

import { useEffect, useState } from "react";

import type { DesktopHost, VPN4TVNotice } from "../app/desktop";
import { showError } from "../app/errorStore";
import { useI18n } from "../app/i18n";
import { cx } from "../lib/cx";
import { Icon } from "./Icon";
import { Button, IconButton } from "./ui";
import styles from "./VPN4TVNoticeBar.module.css";

const PROXY_ADDRESS = "127.0.0.1:12334";

export function useNotice(host: DesktopHost | null): VPN4TVNotice | null {
  const [notice, setNotice] = useState<VPN4TVNotice | null>(null);
  useEffect(() => {
    if (host === null) {
      return;
    }
    let told = false;
    const unsubscribe = host.profiles.onVpn4tvNotice((found) => {
      told = true;
      setNotice(found);
    });
    host.profiles
      .vpn4tvNotice()
      .then((found) => {
        if (!told) {
          setNotice(found);
        }
      })
      .catch(() => {});
    return () => {
      told = true;
      unsubscribe();
    };
  }, [host]);
  return notice;
}

export function VPN4TVNoticeBar(props: { host: DesktopHost; onConnect: () => void }) {
  const { t, language } = useI18n();
  const notice = useNotice(props.host);
  if (notice === null) {
    return null;
  }
  const grave = notice.kind === "clock" || notice.kind === "other-vpn";
  const name = notice.names.join(", ");
  const text = {
    clock: () =>
      t("The date on this computer is wrong: {date}. Sites and apps will not open until it is corrected.", {
        // «2020 г.» ends with a point of its own.
        date: new Date()
          .toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric" })
          .replace(/\.$/u, ""),
      }),
    "other-vpn": () =>
      t("Another VPN is on: {name}. Two at once get in each other's way: turn one of them off.", { name }),
    "quiet-network": () => t("The VPN is off in the network «{name}», as you have set.", { name }),
    proxy: () =>
      t("Proxy mode: set 127.0.0.1:12334 (SOCKS5 or HTTP) in the programs that are to go through the server."),
    "left-out": () => t("One server of the key was left out: there is an error in it. The others work"),
  }[notice.kind]();

  return (
    <div className={cx(styles.bar, grave && styles.grave)} role="status">
      <Icon name={grave ? "warning_amber" : "info"} size={18} />
      <span className={styles.text}>{text}</span>
      {notice.settings && grave && (
        <Button onClick={() => props.host.profiles.vpn4tvNoticeSettings(notice.kind).catch(showError)}>
          {notice.kind === "clock" ? t("Date settings") : t("Network connections")}
        </Button>
      )}
      {notice.kind === "quiet-network" && <Button onClick={props.onConnect}>{t("Connect")}</Button>}
      {notice.kind === "proxy" && (
        <Button onClick={() => void navigator.clipboard.writeText(PROXY_ADDRESS).catch(showError)}>
          {t("Copy")}
        </Button>
      )}
      <IconButton
        aria-label={t("Close")}
        onClick={() => props.host.profiles.vpn4tvCloseNotice(notice.id).catch(showError)}
      >
        <Icon name="close" size={15} />
      </IconButton>
    </div>
  );
}
