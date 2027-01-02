// VPN4TV: the servers of a key as a person looks for them: «auto» first, then
// country by country, with a box to find one in and the fastest first on wish.
// As the list of the Android and the Apple apps and the program for Windows.

import { useMemo, useState, type KeyboardEvent } from "react";

import { urlTestDelayTone } from "../api/format";
import { useApi } from "../app/context";
import { showError } from "../app/errorStore";
import { usePendingValue } from "../app/hooks";
import { useI18n } from "../app/i18n";
import { measureServers, useMeasured } from "../app/measured";
import type { Group, GroupItem } from "../gen/daemon/started_service_pb";
import { cx } from "../lib/cx";
import { isAuto, serverSections, type ServerSection } from "../lib/serverCountry";
import { loadStoredJson, saveStoredJson } from "../lib/storage";
import { Icon } from "./Icon";
import { Button, Dialog, SearchInput, Select } from "./ui";
import styles from "./VPN4TVServerList.module.css";

type Order = "name" | "fastest";

/** What is looked for and in which order, for every list of servers in the window. */
export function useServerSections(group: Group): {
  sections: ServerSection<GroupItem>[];
  query: string;
  setQuery: (query: string) => void;
  order: Order;
  setOrder: (order: Order) => void;
} {
  const { t, language } = useI18n();
  const { asking } = useMeasured();
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<Order>(() =>
    loadStoredJson("vpn4tv-fastest-first") === true ? "fastest" : "name",
  );
  const names = group.items.map((item) => item.tag).join("\n");
  const arranged = useMemo(
    () =>
      serverSections(group.items, {
        query,
        fastestFirst: order === "fastest",
        language,
        auto: t("Auto (the best)"),
        others: t("Others"),
      }),
    // Not at every new delay: rows that move about while they are measured can be neither read nor hit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [names, query, order, language, asking],
  );
  const now = new Map(group.items.map((item) => [item.tag, item]));
  return {
    sections: arranged.map((section) => ({
      ...section,
      items: section.items.map((item) => now.get(item.tag) ?? item),
    })),
    query,
    setQuery,
    order,
    setOrder: (next) => {
      setOrder(next);
      saveStoredJson("vpn4tv-fastest-first", next === "fastest");
    },
  };
}

export function ServerTools(props: {
  query: string;
  onQuery: (query: string) => void;
  order: Order;
  onOrder: (order: Order) => void;
  autoFocus?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className={styles.tools}>
      <SearchInput
        value={props.query}
        onChange={props.onQuery}
        placeholder={t("Country or server")}
        autoFocus={props.autoFocus}
      />
      <Select<Order>
        options={[
          { value: "name", label: t("By name") },
          { value: "fastest", label: t("Fastest first") },
        ]}
        value={props.order}
        onChange={props.onOrder}
        wideMenu
      />
    </div>
  );
}

/** A delay once the server has answered, and that it has not once all of them have been asked. */
export function ServerDelay(props: { item: GroupItem; className?: string }) {
  const { t } = useI18n();
  const { asked, asking } = useMeasured();
  if (props.item.urlTestDelay > 0) {
    return (
      <span className={cx(styles.delay, styles[urlTestDelayTone(props.item.urlTestDelay)], props.className)}>
        {props.item.urlTestDelay}ms
      </span>
    );
  }
  if (!asked || asking || isAuto(props.item)) {
    return null;
  }
  return <span className={cx(styles.delay, styles.silent, props.className)}>{t("No answer")}</span>;
}

export function useServerName(): (item: { tag: string; type: string; urlTestDelay: number }) => string {
  const { t } = useI18n();
  return (item) => (isAuto(item) && item.tag === "auto" ? t("Auto (the best)") : item.tag);
}

/** The arrows go through the servers from the box above them, Enter there takes the first one found. */
function moveBetweenServers(event: KeyboardEvent<HTMLElement>) {
  const servers = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')];
  const at = servers.indexOf(document.activeElement as HTMLButtonElement);
  if (event.key === "Enter" && at === -1 && event.target instanceof HTMLInputElement) {
    event.preventDefault();
    servers[0]?.click();
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    servers[at + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
  }
}

export function VPN4TVServersDialog(props: { group: Group; onClose: () => void }) {
  const api = useApi();
  const { t } = useI18n();
  const { asking } = useMeasured();
  const name = useServerName();
  const { sections, query, setQuery, order, setOrder } = useServerSections(props.group);
  const [selected, setPendingSelection] = usePendingValue(props.group.selected);

  const pick = (item: GroupItem) => {
    if (item.tag !== selected) {
      setPendingSelection(item.tag);
      api.switchServer(props.group.tag, item.tag).catch((error: unknown) => {
        setPendingSelection(null);
        showError(error);
      });
    }
    props.onClose();
  };

  return (
    <Dialog onClose={props.onClose} className={styles.dialog}>
      <h3>{t("Servers")}</h3>
      <div className={styles.frame} role="presentation" onKeyDown={moveBetweenServers}>
        <ServerTools query={query} onQuery={setQuery} order={order} onOrder={setOrder} autoFocus />
        <div className={styles.list} role="listbox" aria-label={t("Servers")}>
          {sections.map((section) => (
            <div key={section.key} role="group" aria-label={section.title}>
              {section.title !== "" && <div className={styles.country}>{section.title}</div>}
              {section.items.map((item) => (
                <button
                  key={item.tag}
                  type="button"
                  role="option"
                  aria-selected={item.tag === selected}
                  className={styles.server}
                  onClick={() => pick(item)}
                >
                  <span className={styles.check}>
                    {item.tag === selected && <Icon name="check" size={14} />}
                  </span>
                  <span className={styles.name}>{name(item)}</span>
                  <ServerDelay item={item} />
                </button>
              ))}
            </div>
          ))}
          {sections.length === 0 && <p className="secondary-text">{t("Nothing found")}</p>}
        </div>
      </div>
      <div className="row-actions dialog-actions">
        <Button
          disabled={asking}
          onClick={() => {
            measureServers(api, props.group.tag).catch(showError);
          }}
        >
          {asking ? t("Testing...") : t("Test All")}
        </Button>
        <Button onClick={props.onClose}>{t("Close")}</Button>
      </div>
    </Dialog>
  );
}
