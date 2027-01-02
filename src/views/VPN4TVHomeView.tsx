// VPN4TV: the single-screen home, matching the Android and Apple clients —
// the selected subscription with its expiry, one big connect button, the server
// picker with latency, session traffic, and the Telegram onboarding entry.
//
// The upstream card dashboard is still available under the other tabs; this is
// what a normal user sees first.

import { useEffect, useMemo, useRef, useState } from "react";

import { formatBytes } from "../api/format";
import { useStream } from "../api/stream";
import { useApi } from "../app/context";
import {
  useLocalDesktopHost,
  type DesktopProfile,
  type VPN4TVSubscriptionInfo,
} from "../app/desktop";
import { showError } from "../app/errorStore";
import { obeyAtHome, type HomeCommand } from "../app/homeCommands";
import { useI18n } from "../app/i18n";
import { measureServers, useMeasured } from "../app/measured";
import { useLatestRef } from "../app/useLatest";
import { Button, Select } from "../components/ui";
import { VPN4TVNoticeBar } from "../components/VPN4TVNoticeBar";
import { ServerDelay, useServerName, VPN4TVServersDialog } from "../components/VPN4TVServerList";
import { ServiceStatus_Type } from "../gen/daemon/started_service_pb";
import { VPN4TVOnboardingDialog } from "./VPN4TVOnboardingDialog";
import { VPN4TVProfilesDialog } from "./VPN4TVProfilesDialog";
import styles from "./VPN4TVHomeView.module.css";

export function VPN4TVHomeView() {
  const api = useApi();
  const { t, language } = useI18n();
  const host = useLocalDesktopHost();
  const serviceStatus = useStream(api.serviceStatus);
  const status = useStream(api.status);
  const groups = useStream(api.groups);

  const [profiles, setProfiles] = useState<DesktopProfile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [onboarding, setOnboarding] = useState(false);
  const [manageProfiles, setManageProfiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [subscription, setSubscription] = useState<VPN4TVSubscriptionInfo | null>(null);
  const [choosing, setChoosing] = useState(false);
  const { asking: testing } = useMeasured();
  const serverName = useServerName();
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const onboardingPrompted = useRef(false);

  const statusType = serviceStatus.data.status?.status;
  const started = statusType === ServiceStatus_Type.STARTED;
  // A start of ours from the press on: the app prepares it first, then the service has it.
  const [connecting, setConnecting] = useState(false);
  /** Each Connect has its number; a Cancel, or a later Connect, makes the earlier ones nobody's. */
  const turn = useRef(0);
  /** When Connect was pressed: the second click of a double one is neither a Cancel nor a Disconnect. */
  const pressedAt = useRef(0);
  const starting = !started && (connecting || statusType === ServiceStatus_Type.STARTING);
  const transitioning = starting || statusType === ServiceStatus_Type.STOPPING;

  useEffect(() => {
    if (host === null) {
      return;
    }
    const reload = () => {
      host.profiles
        .list()
        .then((state) => {
          setProfiles(state.profiles);
          setSelectedId(state.selectedId);
          setProfilesLoaded(true);
        })
        .catch(showError);
    };
    reload();
    return host.profiles.onChanged(reload);
  }, [host]);

  useEffect(() => {
    if (profilesLoaded && profiles.length === 0 && !onboardingPrompted.current) {
      onboardingPrompted.current = true;
      setOnboarding(true);
    }
  }, [profilesLoaded, profiles.length]);

  const selected = useMemo(
    () => profiles.find((profile) => profile.id === selectedId) ?? profiles[0] ?? null,
    [profiles, selectedId],
  );

  useEffect(() => {
    if (host === null || selected === null) {
      setSubscription(null);
      return;
    }
    let cancelled = false;
    host.profiles
      .vpn4tvSubscriptionInfo(selected.id)
      .then((info) => {
        if (!cancelled) {
          setSubscription(info);
        }
      })
      .catch(() => setSubscription(null));
    return () => {
      cancelled = true;
    };
  }, [host, selected, updating]);

  // The user-facing group is the selector; fall back to whatever is selectable.
  const serverGroup = useMemo(() => {
    const list = groups.data.groups;
    return list.find((group) => group.type === "selector" && group.selectable) ??
      list.find((group) => group.selectable) ??
      null;
  }, [groups.data.groups]);

  const selectedServer = serverGroup?.items.find((item) => item.tag === serverGroup.selected) ?? null;

  // "auto" is a group of its own: show which node it actually landed on,
  // otherwise the user cannot tell which country they are exiting through.
  const autoGroup = useMemo(
    () => groups.data.groups.find((group) => group.type === "urltest") ?? null,
    [groups.data.groups],
  );
  const effectiveServer =
    selectedServer !== null && autoGroup !== null && selectedServer.tag === autoGroup.tag
      ? autoGroup.selected
      : null;

  const testAll = () => {
    if (serverGroup === null) {
      return;
    }
    measureServers(api, serverGroup.tag).catch(showError);
  };

  // Right after connecting almost nothing has a measured delay yet, so the
  // picker is useless until the core gets around to it. Nudge it, as Android does.
  // Those that do not answer are known by it too.
  useEffect(() => {
    if (!started || serverGroup === null) {
      return;
    }
    const timer = setTimeout(() => {
      measureServers(api, serverGroup.tag, false).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);

  const toggle = () => {
    if (host === null) {
      return;
    }
    if ((started || starting) && Date.now() - pressedAt.current < 800) {
      return;
    }
    if (started || starting) {
      // A start that is under way ends here too: with a bad network it takes most of a minute. The screen does not
      // wait for what was being prepared.
      turn.current += 1;
      setConnecting(false);
      setBusy(true);
      host.service
        .stop()
        .catch(showError)
        .finally(() => setBusy(false));
      return;
    }
    const mine = ++turn.current;
    const wanted = () => turn.current === mine;
    pressedAt.current = Date.now();
    setConnecting(true);
    const start = async () => {
      // A renewed subscription still has the expired servers on disk; refresh
      // first or the user connects to nothing and blames the app.
      if (selected?.type === "remote" && expired(subscription)) {
        setUpdating(true);
        try {
          await host.profiles.updateRemote(selected.id);
        } catch {
          // Offline or the panel is down — try the servers we already have.
        } finally {
          setUpdating(false);
        }
      }
      if (wanted()) {
        await host.service.start();
      }
    };
    start()
      .catch((error: unknown) => {
        if (wanted()) {
          showError(error);
        }
      })
      .finally(() => {
        if (wanted()) {
          setConnecting(false);
        }
      });
  };

  const update = () => {
    if (host === null || selected === null) {
      return;
    }
    setUpdating(true);
    host.profiles
      .updateRemote(selected.id)
      .catch(showError)
      .finally(() => setUpdating(false));
  };

  const obey = useLatestRef((command: HomeCommand) => {
    switch (command) {
      case "home":
        setOnboarding(false);
        setManageProfiles(false);
        break;
      case "toggle":
        // The second press of a hasty one is no Cancel either: toggle() sees to that.
        if (!busy && statusType !== ServiceStatus_Type.STOPPING && (selected !== null || starting)) {
          toggle();
        }
        break;
      case "update":
        if (selected?.type === "remote" && !updating) {
          update();
        }
        break;
      case "add":
        setOnboarding(true);
        break;
      case "servers":
        if (started && serverGroup !== null) {
          setChoosing(true);
        }
        break;
    }
  });
  // The keys first: without them there is nothing to connect with yet.
  useEffect(
    () => (profilesLoaded ? obeyAtHome((command) => obey.current(command)) : undefined),
    [profilesLoaded, obey],
  );

  const statusLabel = started
    ? t("Connected")
    : starting
      ? t("Connecting")
      : statusType === ServiceStatus_Type.STOPPING
        ? t("Disconnecting")
        : t("Disconnected");

  return (
    <div className={styles.home}>
      <header className={styles.header}>
        <h1 className={styles.brand}>VPN4TV</h1>
        {selected?.type === "remote" && (
          <Button disabled={updating} onClick={update}>
            {updating ? t("Updating...") : t("Update")}
          </Button>
        )}
      </header>

      {host !== null && <VPN4TVNoticeBar host={host} onConnect={toggle} />}

      {selected !== null && (
        <div className={styles.profile}>
          {profiles.length > 1 ? (
            <Select<string>
              options={profiles.map((profile) => ({ value: profile.id, label: profile.name }))}
              value={selected.id}
              onChange={(id) => {
                setSelectedId(id);
                host?.profiles.select(id).catch(showError);
              }}
            />
          ) : (
            <span className={styles.profileName}>{selected.name}</span>
          )}
          {/* VPN4TV: renaming and deleting live on the card dashboard we
              replaced, so the home screen has to offer them. */}
          <Button onClick={() => setManageProfiles(true)}>{t("Manage")}</Button>
        </div>
      )}

      {subscription !== null && (
        <div className={styles.subscription}>
          {subscriptionExpiry(subscription, t, language)}
          {subscription.total !== undefined && subscription.total > 0 && (
            <span>
              {formatBytes((subscription.upload ?? 0) + (subscription.download ?? 0))} /{" "}
              {formatBytes(subscription.total)}
            </span>
          )}
        </div>
      )}

      <div className={styles.center}>
        {/* Announced to screen readers as it changes, as TalkBack does on Android. */}
        <p
          className={`${styles.status} ${started ? styles.statusOn : transitioning ? styles.statusBusy : ""}`}
          role="status"
          aria-live="polite"
        >
          {statusLabel}
        </p>
        <Button
          variant="primary"
          className={styles.connect}
          disabled={busy || statusType === ServiceStatus_Type.STOPPING || (selected === null && !starting)}
          onClick={toggle}
        >
          {started ? t("Disconnect") : starting ? t("Cancel") : t("Connect")}
        </Button>

        {started && serverGroup !== null && serverGroup.items.length > 0 && (
          <>
            <div className={styles.server}>
              <span className="secondary-text">{t("Server")}</span>
              <button
                type="button"
                className={`select ${styles.serverChoice}`}
                aria-haspopup="dialog"
                onClick={() => setChoosing(true)}
              >
                <span className="select-value">
                  {selectedServer === null ? serverGroup.selected : serverName(selectedServer)}
                </span>
              </button>
              {selectedServer !== null && <ServerDelay item={selectedServer} />}
              <Button disabled={testing} onClick={testAll}>
                {testing ? t("Testing...") : t("Test All")}
              </Button>
            </div>
            {effectiveServer !== null && effectiveServer !== "" && (
              <p className={styles.effectiveServer}>
                {t("Currently: {server}").replace("{server}", effectiveServer)}
              </p>
            )}
          </>
        )}

        {started && status.data.current !== null && (
          // Session totals only — a per-second rate reads as "broken" to users
          // when the tunnel is idle, and floods support.
          <div className={styles.traffic}>
            <span>↑ {formatBytes(Number(status.data.current.uplinkTotal))}</span>
            <span>↓ {formatBytes(Number(status.data.current.downlinkTotal))}</span>
          </div>
        )}
      </div>

      {profilesLoaded && profiles.length === 0 && (
        <p className={styles.empty}>{t("Add a key to get started.")}</p>
      )}

      <footer className={styles.footer}>
        <Button variant="primary" onClick={() => setOnboarding(true)}>
          {t("Add a key via Telegram")}
        </Button>
      </footer>

      {onboarding && host !== null && (
        <VPN4TVOnboardingDialog host={host} onClose={() => setOnboarding(false)} />
      )}

      {choosing && started && serverGroup !== null && (
        <VPN4TVServersDialog group={serverGroup} onClose={() => setChoosing(false)} />
      )}

      {manageProfiles && host !== null && (
        <VPN4TVProfilesDialog host={host} onClose={() => setManageProfiles(false)} />
      )}
    </div>
  );
}

function expired(info: VPN4TVSubscriptionInfo | null): boolean {
  return (
    info !== null &&
    info.expireEpochSec !== undefined &&
    info.expireEpochSec > 0 &&
    info.expireEpochSec * 1000 < Date.now()
  );
}

/** "Until 18 Mar 2027", or a red "Expired" once the date has passed. */
function subscriptionExpiry(
  info: VPN4TVSubscriptionInfo,
  t: (key: "Expired") => string,
  language: string,
) {
  if (info.expireEpochSec === undefined || info.expireEpochSec <= 0) {
    return null;
  }
  const date = new Date(info.expireEpochSec * 1000);
  if (date.getTime() < Date.now()) {
    return <span className={styles.expired}>{t("Expired")}</span>;
  }
  // In the interface's language, not the system's: an English window on a
  // Russian system showed "2 янв. 2027 г.".
  return <span>{date.toLocaleDateString(language, { day: "numeric", month: "short", year: "numeric" })}</span>;
}
