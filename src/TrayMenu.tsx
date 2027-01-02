import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent } from "react";

import { DaemonApi } from "./api/daemon";
import type { Server } from "./api/config";
import { urlTestDelayTone } from "./api/format";
import { useStream } from "./api/stream";
import {
  applyAccent,
  applyTheme,
  loadAccentPreference,
  loadThemePreference,
  watchSystemTheme,
} from "./app/context";
import { useDaemonConnection, useDesktopProfiles } from "./app/desktop";
import type { DesktopHost } from "./app/desktop";
import { dismissError, showError, useCurrentError } from "./app/errorStore";
import { I18nProvider, useI18n } from "./app/i18n";
import { Icon } from "./components/Icon";
import { Spinner, Switch } from "./components/ui";
import { ServiceStatus_Type } from "./gen/daemon/started_service_pb";
import type { Group, GroupItem } from "./gen/daemon/started_service_pb";
import { cx } from "./lib/cx";
import { byCountry, fastest, isAuto } from "./lib/serverCountry";
import { watchStoredValues } from "./lib/storage";
import styles from "./TrayMenu.module.css";

const TRAY_LOCAL_SERVER: Server = { id: "tray-local", name: "sing-box", url: "", secret: "" };

const HOVER_CLOSE_DELAY = 180;

const GROUPS_SUBMENU = "\0groups";
const COUNTRIES_SUBMENU = "\0countries";
const PROFILES_SUBMENU = "\0profiles";

/** VPN4TV: a line that opens into servers: a group of the core, or a country of a key. */
interface ServerChoice {
  key: string;
  label: string;
  /** The group of the core the servers are switched in. */
  group: string;
  items: GroupItem[];
  selected: string;
  /** A country has one; a group is measured instead. */
  fastest: GroupItem | null;
}

function groupChoice(group: Group): ServerChoice {
  return {
    key: group.tag,
    label: group.tag,
    group: group.tag,
    items: group.items,
    selected: group.selected,
    fastest: null,
  };
}

/** The countries of the group the servers of a key are in; empty when they name none. */
function countryChoices(group: Group | null, language: string, others: string): ServerChoice[] {
  if (group === null) {
    return [];
  }
  const found = byCountry(
    group.items.filter((item) => !isAuto(item)),
    (item) => item.tag,
    language,
  );
  const choice = (key: string, label: string, items: GroupItem[]): ServerChoice => ({
    key,
    label,
    group: group.tag,
    items,
    selected: items.some((item) => item.tag === group.selected) ? group.selected : "",
    fastest: fastest(items),
  });
  return found.countries.length === 0
    ? []
    : [
        ...found.countries.map(({ code, name, items }) => choice(code, name, items)),
        ...(found.others.length > 0 ? [choice("others", others, found.others)] : []),
      ];
}

function numericStyleValue(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function alignCascadeToParent(root: HTMLElement, level: string) {
  const parent = root.querySelector<HTMLElement>(
    `[data-tray-submenu-parent="${level}"][data-tray-submenu-active="true"]`,
  );
  const cascade = root.querySelector<HTMLElement>(`[data-tray-cascade-level="${level}"]`);
  if (parent === null || cascade === null) {
    return;
  }
  cascade.style.transform = "";
  const content = root.closest<HTMLElement>("[data-tray-content]");
  if (content === null) {
    return;
  }
  const contentBounds = content.getBoundingClientRect();
  const contentStyle = getComputedStyle(content);
  const minimumTop = contentBounds.top + numericStyleValue(contentStyle.paddingTop);
  const maximumBottom = contentBounds.bottom - numericStyleValue(contentStyle.paddingBottom);
  const cascadeBounds = cascade.getBoundingClientRect();
  const maximumTop = Math.max(minimumTop, maximumBottom - cascadeBounds.height);
  const targetTop = Math.min(
    Math.max(parent.getBoundingClientRect().top, minimumTop),
    maximumTop,
  );
  cascade.style.transform = `translateY(${Math.round(targetTop - cascadeBounds.top)}px)`;
}

export function TrayMenu(props: { desktop: DesktopHost }) {
  return (
    <I18nProvider>
      <TrayMenuContent host={props.desktop} />
    </I18nProvider>
  );
}

function useTrayTheme() {
  useEffect(() => {
    const apply = () => {
      applyTheme(loadThemePreference());
      applyAccent(loadAccentPreference());
    };
    apply();
    const unwatchSystem = watchSystemTheme(loadThemePreference);
    const unwatchStored = watchStoredValues(apply);
    return () => {
      unwatchSystem();
      unwatchStored();
    };
  }, []);
}

interface SubmenuController {
  activeKey: string | null;
  open: (key: string) => void;
  scheduleClose: () => void;
  cancelClose: () => void;
  close: () => void;
}

function useSubmenuController(): SubmenuController {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const closeTimer = useRef<number | null>(null);

  const cancelClose = () => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };
  const open = (key: string) => {
    cancelClose();
    setActiveKey(() => key);
  };
  const close = () => {
    cancelClose();
    setActiveKey(null);
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(close, HOVER_CLOSE_DELAY);
  };
  useEffect(() => cancelClose, []);
  return { activeKey, open, scheduleClose, cancelClose, close };
}

function useMenuKeyboard(controller: SubmenuController, closeMenu: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (controller.activeKey !== null) {
          controller.close();
        } else {
          closeMenu();
        }
        return;
      }
      if (event.key === "ArrowLeft" && controller.activeKey !== null) {
        controller.close();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      const focusables = [...document.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      if (focusables.length === 0) {
        return;
      }
      const index = focusables.indexOf(document.activeElement as HTMLElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      focusables[(index + step + focusables.length) % focusables.length].focus();
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controller, closeMenu]);
}

function TrayMenuContent(props: { host: DesktopHost }) {
  const host = props.host;
  const { t, language } = useI18n();
  const closeMenu = () => host.application.closeTrayMenu();
  useTrayTheme();
  const controller = useSubmenuController();
  useMenuKeyboard(controller, closeMenu);
  const api = useMemo(
    () => new DaemonApi(TRAY_LOCAL_SERVER, language, host.transport),
    [host, language],
  );
  const connection = useDaemonConnection(host);
  const serviceStatus = useStream(api.serviceStatus);
  const groups = useStream(api.groups);
  const { selectedId, profiles } = useDesktopProfiles(host);
  const errorMessage = useCurrentError();
  const [busy, setBusy] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (contentRef.current !== null) {
      alignCascadeToParent(contentRef.current, "1");
    }
  });

  const connected = connection.phase === "connected";
  const statusType = serviceStatus.data.status?.status ?? ServiceStatus_Type.IDLE;
  const started = statusType === ServiceStatus_Type.STARTED;
  // VPN4TV: a start of ours from the press on, before the service knows of it: the same switch ends it.
  const [starting, setStarting] = useState(false);
  const switchOn =
    starting ||
    started ||
    statusType === ServiceStatus_Type.STARTING ||
    statusType === ServiceStatus_Type.STOPPING;

  useEffect(() => {
    if (started) {
      api.groups.retryNow();
    }
  }, [started, api]);

  const cancelled = useRef(false);
  const toggleService = (value: boolean) => {
    cancelled.current = !value;
    setStarting(value);
    setBusy(!value);
    (value ? host.service.start() : host.service.stop())
      .catch((error: unknown) => {
        if (!value || !cancelled.current) {
          showError(error);
        }
      })
      .finally(() => {
        api.serviceStatus.reconnectNow();
        setBusy(false);
        setStarting(false);
      });
  };

  const selectableGroups = groups.data.groups.filter((group) => group.selectable);
  const serverGroup = selectableGroups.find((group) => group.type === "selector") ?? selectableGroups[0] ?? null;
  const countries = countryChoices(serverGroup, language, t("Others"));
  const chosenCountry = countries.find((country) => country.selected !== "");
  const running = connected && started;
  // VPN4TV: the countries are the one group of a key of ours; a configuration of one's own may have more.
  const showGroups = selectableGroups.length > (countries.length > 0 ? 1 : 0);
  const switchTo = (group: string, tag: string) => {
    if (groups.data.groups.find((known) => known.tag === group)?.selected !== tag) {
      api.switchServer(group, tag).catch(showError);
    }
  };

  const dismissOnBackground = (event: MouseEvent) => {
    if (event.target === event.currentTarget) {
      closeMenu();
    }
  };

  const cascade =
    controller.activeKey === null ? null : (
      controller.activeKey === PROFILES_SUBMENU ? (
        <div
          className={styles.submenu}
          data-tray-cascade-level="1"
          onMouseEnter={controller.cancelClose}
          onMouseLeave={controller.scheduleClose}
        >
          <ProfilesSubmenu
            profiles={profiles}
            selectedId={selectedId}
            onSelect={(id) => host.profiles.select(id).then(closeMenu).catch(showError)}
          />
        </div>
      ) : (
        <ServersCascade
          key={controller.activeKey}
          choices={controller.activeKey === COUNTRIES_SUBMENU ? countries : selectableGroups.map(groupChoice)}
          api={api}
          onSelect={switchTo}
          onMouseEnter={controller.cancelClose}
          onMouseLeave={controller.scheduleClose}
        />
      )
    );

  return (
    <div
      className={styles.viewport}
      role="presentation"
      onMouseLeave={controller.scheduleClose}
      onMouseDown={dismissOnBackground}
    >
      <div
        ref={contentRef}
        className={styles.content}
        role="presentation"
        data-tray-content
        onMouseDown={dismissOnBackground}
      >
        <div className={styles.panel} data-tray-panel>
          <div className={styles.header}>
            <span className={styles.title}>VPN4TV</span>
            {connected ? (
              <Switch
                label={t("Service")}
                value={switchOn}
                // VPN4TV: a start that is under way can be ended too.
                disabled={busy || statusType === ServiceStatus_Type.STOPPING || (!switchOn && profiles.length === 0)}
                onChange={toggleService}
              />
            ) : (
              <Spinner />
            )}
          </div>
          {errorMessage !== null && (
            <div className={styles.error}>
              <span className={styles.errorText}>{errorMessage}</span>
              <button type="button" className={styles.errorDismiss} aria-label={t("Ok")} onClick={dismissError}>
                <Icon name="close" size={14} />
              </button>
            </div>
          )}
          {running && countries.length > 0 && serverGroup !== null && (
            <div className={styles.section}>
              {serverGroup.items.filter(isAuto).map((item) => (
                <button
                  type="button"
                  key={item.tag}
                  className={styles.row}
                  onMouseEnter={controller.close}
                  onClick={() => switchTo(serverGroup.tag, item.tag)}
                >
                  <span className={styles.rowIcon}>
                    {item.tag === serverGroup.selected && <Icon name="check" size={16} />}
                  </span>
                  <span className={styles.rowLabel}>
                    {t("Auto — {server}", {
                      server: groups.data.groups.find((group) => group.tag === item.tag)?.selected ?? "",
                    })}
                  </span>
                  <Delay item={item} />
                </button>
              ))}
              <ParentRow
                menuKey={COUNTRIES_SUBMENU}
                label={chosenCountry?.label ?? t("Country")}
                detail={chosenCountry?.selected ?? ""}
                checked={chosenCountry !== undefined}
                controller={controller}
              />
            </div>
          )}
          {running && showGroups && (
            <div className={styles.section}>
              <ParentRow
                menuKey={GROUPS_SUBMENU}
                label={t("Groups")}
                detail=""
                controller={controller}
              />
            </div>
          )}
          <div className={styles.section}>
            <ParentRow
              menuKey={PROFILES_SUBMENU}
              label={t("Profiles")}
              detail={profiles.find((profile) => profile.id === selectedId)?.name ?? ""}
              controller={controller}
            />
          </div>
          <div className={styles.section}>
            <button
              type="button"
              className={styles.row}
              onMouseEnter={controller.close}
              onClick={() => {
                host.application.showMainWindow();
                closeMenu();
              }}
            >
              <span className={styles.rowIcon}>
                <Icon name="open_in_new" size={16} />
              </span>
              <span className={styles.rowLabel}>{t("Open")}</span>
            </button>
            <button
              type="button"
              className={styles.row}
              onMouseEnter={controller.close}
              onClick={host.application.quit}
            >
              <span className={styles.rowIcon}>
                <Icon name="power_settings_new" size={16} />
              </span>
              <span className={styles.rowLabel}>{t("Quit")}</span>
            </button>
          </div>
        </div>
        {cascade}
      </div>
    </div>
  );
}

function Delay(props: { item: GroupItem }) {
  return props.item.urlTestDelay > 0 ? (
    <span className={cx(styles.delay, styles[urlTestDelayTone(props.item.urlTestDelay)])}>
      {props.item.urlTestDelay}ms
    </span>
  ) : null;
}

function ParentRow(props: {
  menuKey: string;
  label: string;
  detail: string;
  /** VPN4TV: beside lines with a mark, it has the place for one too. */
  checked?: boolean;
  controller: SubmenuController;
}) {
  const { menuKey, label, detail, controller } = props;
  const active = controller.activeKey === menuKey;
  return (
    <button
      type="button"
      className={cx(styles.row, active && styles.rowActive)}
      aria-haspopup="menu"
      aria-expanded={active}
      data-tray-submenu-parent="1"
      data-tray-submenu-active={active}
      onMouseEnter={() => controller.open(menuKey)}
      onClick={() => controller.open(menuKey)}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "Enter") {
          event.preventDefault();
          controller.open(menuKey);
        }
      }}
    >
      {props.checked !== undefined && (
        <span className={styles.rowIcon}>{props.checked && <Icon name="check" size={16} />}</span>
      )}
      <span className={styles.rowLabel}>{label}</span>
      {detail !== "" && <span className={styles.rowDetail}>{detail}</span>}
      <Icon name="keyboard_arrow_right" size={16} />
    </button>
  );
}

function ServersCascade(props: {
  choices: ServerChoice[];
  api: DaemonApi;
  onSelect: (group: string, tag: string) => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const closeTimer = useRef<number | null>(null);
  const cascadeRef = useRef<HTMLDivElement>(null);
  const active = props.choices.find((choice) => choice.key === activeKey) ?? null;
  const largest = props.choices.reduce<ServerChoice | null>(
    (found, choice) => (found === null || choice.items.length > found.items.length ? choice : found),
    null,
  );

  const cancelClose = () => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };
  const close = () => {
    cancelClose();
    setActiveKey(null);
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(close, HOVER_CLOSE_DELAY);
  };
  const open = (key: string) => {
    cancelClose();
    setActiveKey(() => key);
  };

  useLayoutEffect(() => {
    if (cascadeRef.current !== null) {
      alignCascadeToParent(cascadeRef.current, "2");
    }
  });

  useEffect(() => cancelClose, []);
  return (
    <div
      ref={cascadeRef}
      className={styles.cascade}
      data-tray-cascade-level="1"
      onMouseEnter={props.onMouseEnter}
      onMouseLeave={props.onMouseLeave}
    >
      <div className={styles.submenu}>
        <ChoicesSubmenu
          choices={props.choices}
          api={props.api}
          activeKey={activeKey}
          onSelect={props.onSelect}
          onOpen={open}
          onClose={close}
        />
      </div>
      <div
        className={cx(styles.nodeSlot, active === null && styles.nodeSlotInactive)}
        onMouseEnter={cancelClose}
        onMouseLeave={scheduleClose}
      >
        {largest !== null && <ServersPlaceholder choice={largest} />}
        {active !== null && (
          <div className={styles.submenu} data-tray-cascade-level="2">
            <ChoiceServers choice={active} api={props.api} onSelect={props.onSelect} onClose={close} />
          </div>
        )}
      </div>
    </div>
  );
}

function ChoicesSubmenu(props: {
  choices: ServerChoice[];
  api: DaemonApi;
  activeKey: string | null;
  onSelect: (group: string, tag: string) => void;
  onOpen: (key: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [testingAll, setTestingAll] = useState(false);

  return (
    <>
      <button
        type="button"
        className={styles.row}
        disabled={testingAll}
        onMouseEnter={props.onClose}
        onClick={() => {
          setTestingAll(true);
          const groups = new Set(props.choices.map((choice) => choice.group));
          Promise.all([...groups].map((group) => props.api.urlTest(group)))
            .catch(showError)
            .finally(() => setTestingAll(false));
        }}
      >
        <span className={styles.rowIcon}>
          {testingAll ? <Spinner /> : <Icon name="speed" size={16} />}
        </span>
        <span className={styles.rowLabel}>{t("URLTest All")}</span>
      </button>
      <button
        type="button"
        className={styles.row}
        onMouseEnter={props.onClose}
        onClick={() => props.api.closeAllConnections().catch(showError)}
      >
        <span className={styles.rowIcon}>
          <Icon name="close" size={16} />
        </span>
        <span className={styles.rowLabel}>{t("Close All Connections")}</span>
      </button>
      <div className={styles.section}>
        {props.choices.map((choice) =>
          choice.fastest !== null && choice.items.length === 1 ? (
            <button
              type="button"
              key={choice.key}
              className={styles.row}
              onMouseEnter={props.onClose}
              onClick={() => props.onSelect(choice.group, choice.items[0].tag)}
            >
              <span className={styles.rowIcon}>
                {choice.selected !== "" && <Icon name="check" size={16} />}
              </span>
              <span className={styles.rowLabel}>{choice.label}</span>
              <Delay item={choice.items[0]} />
            </button>
          ) : (
            <button
              type="button"
              key={choice.key}
              className={cx(styles.row, props.activeKey === choice.key && styles.rowActive)}
              aria-haspopup="menu"
              aria-expanded={props.activeKey === choice.key}
              data-tray-submenu-parent="2"
              data-tray-submenu-active={props.activeKey === choice.key}
              onMouseEnter={() => props.onOpen(choice.key)}
              onClick={() => props.onOpen(choice.key)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "Enter") {
                  event.preventDefault();
                  props.onOpen(choice.key);
                }
              }}
            >
              {choice.fastest !== null && (
                <span className={styles.rowIcon}>
                  {choice.selected !== "" && <Icon name="check" size={16} />}
                </span>
              )}
              <span className={styles.rowLabel}>{choice.label}</span>
              {choice.selected !== "" && <span className={styles.rowDetail}>{choice.selected}</span>}
              <Icon name="keyboard_arrow_right" size={16} />
            </button>
          ),
        )}
      </div>
    </>
  );
}

function ChoiceServers(props: {
  choice: ServerChoice;
  api: DaemonApi;
  onSelect: (group: string, tag: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const choice = props.choice;
  const [testing, setTesting] = useState(false);

  const runURLTest = () => {
    setTesting(true);
    props.api
      .urlTest(choice.group)
      .catch(showError)
      .finally(() => setTesting(false));
  };

  return (
    <>
      <button
        type="button"
        className={styles.row}
        disabled={testing}
        onClick={
          choice.fastest === null ? runURLTest : () => props.onSelect(choice.group, fastest(choice.items).tag)
        }
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") {
            event.preventDefault();
            event.stopPropagation();
            props.onClose();
          }
        }}
      >
        <span className={styles.rowIcon}>
          {testing ? <Spinner /> : <Icon name="speed" size={16} />}
        </span>
        <span className={styles.rowLabel}>{choice.fastest === null ? t("URLTest") : t("The fastest")}</span>
        {choice.fastest !== null && <Delay item={choice.fastest} />}
      </button>
      <div className={styles.submenuList}>
        {choice.items.map((item) => (
          <button
            type="button"
            key={item.tag}
            className={styles.row}
            onClick={() => props.onSelect(choice.group, item.tag)}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                event.stopPropagation();
                props.onClose();
              }
            }}
          >
            <span className={styles.rowIcon}>
              {item.tag === choice.selected && <Icon name="check" size={16} />}
            </span>
            <span className={styles.rowLabel}>{item.tag}</span>
            <Delay item={item} />
          </button>
        ))}
      </div>
    </>
  );
}

function ServersPlaceholder(props: { choice: ServerChoice }) {
  return (
    <div className={cx(styles.submenu, styles.submenuPlaceholder)} aria-hidden="true">
      <div className={styles.row}>
        <span className={styles.rowIcon} />
        <span className={styles.rowLabel}>URLTest</span>
      </div>
      <div className={styles.submenuList}>
        {props.choice.items.map((item) => (
          <div key={item.tag} className={styles.row}>
            <span className={styles.rowIcon} />
            <span className={styles.rowLabel}>{item.tag}</span>
            {item.urlTestDelay > 0 && <span className={styles.delay}>{item.urlTestDelay}ms</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function ProfilesSubmenu(props: {
  profiles: { id: string; name: string }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  if (props.profiles.length === 0) {
    return <div className={styles.emptyRow}>{t("Empty profiles")}</div>;
  }
  return (
    <div className={styles.submenuList}>
      {props.profiles.map((profile) => (
        <button type="button" key={profile.id} className={styles.row} onClick={() => props.onSelect(profile.id)}>
          <span className={styles.rowIcon}>
            {profile.id === props.selectedId && <Icon name="check" size={16} />}
          </span>
          <span className={styles.rowLabel}>{profile.name}</span>
        </button>
      ))}
    </div>
  );
}
