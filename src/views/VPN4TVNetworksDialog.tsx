// VPN4TV: in which networks the VPN is not wanted: the ones the computer is in
// now, and those ticked before. As NetworksPage of the program for Windows.

import { useEffect, useState } from "react";

import type { DesktopHost } from "../app/desktop";
import { showError } from "../app/errorStore";
import { useI18n } from "../app/i18n";
import { Button, Dialog, Spinner } from "../components/ui";
import { loadStoredJson, saveStoredJson } from "../lib/storage";

export interface KnownNetwork {
  id: string;
  name: string;
}

export function loadQuietNetworks(): KnownNetwork[] {
  const stored = loadStoredJson("vpn4tv-quiet-networks");
  return Array.isArray(stored)
    ? (stored as Partial<KnownNetwork>[]).filter(
        (entry): entry is KnownNetwork => typeof entry?.id === "string" && typeof entry.name === "string",
      )
    : [];
}

export function VPN4TVNetworksDialog(props: { host: DesktopHost; onClose: () => void }) {
  const { t } = useI18n();
  const [quiet, setQuiet] = useState<KnownNetwork[]>(loadQuietNetworks);
  // One that has just been unticked stays in the list until the dialog is closed.
  const [listed] = useState(quiet);
  const [here, setHere] = useState<KnownNetwork[] | null>(null);

  useEffect(() => {
    let stale = false;
    props.host.profiles
      .vpn4tvNetworks()
      .then((networks) => {
        if (!stale) {
          setHere(networks);
        }
      })
      .catch(showError);
    return () => {
      stale = true;
    };
  }, [props.host]);

  const toggle = (network: KnownNetwork) => {
    const others = quiet.filter(({ id }) => id !== network.id);
    const next = others.length === quiet.length ? [...quiet, { id: network.id, name: network.name }] : others;
    setQuiet(next);
    saveStoredJson("vpn4tv-quiet-networks", next);
  };

  const now = here ?? [];
  return (
    <Dialog onClose={props.onClose}>
      <h3>{t("Networks without VPN")}</h3>
      <p className="secondary-text">
        {t(
          "In the networks ticked here the VPN turns itself off, for example at home behind a router with a VPN. In any other network it comes back.",
        )}
      </p>
      <ul className="vpn4tv-app-list">
        {[...now, ...listed.filter(({ id }) => now.every((network) => network.id !== id))].map((network) => (
          <li key={network.id}>
            <label className="vpn4tv-app-row">
              <input
                type="checkbox"
                checked={quiet.some(({ id }) => id === network.id)}
                onChange={() => toggle(network)}
              />
              <span>{network.name}</span>
              {now.includes(network) && <span className="secondary-text">{t("This computer is in it now")}</span>}
            </label>
          </li>
        ))}
      </ul>
      {here === null && <Spinner />}
      {here !== null && here.length === 0 && (
        <p className="secondary-text">{t("Connect to the network to add it here.")}</p>
      )}
      <div className="row-actions dialog-actions">
        <Button onClick={props.onClose}>{t("Close")}</Button>
      </div>
    </Dialog>
  );
}
