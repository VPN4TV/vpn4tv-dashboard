// VPN4TV: what the keyboard does anywhere in the window (app/windowInput.ts).

import { useI18n } from "../app/i18n";
import { SHORTCUTS } from "../app/windowInput";
import { Button, Dialog } from "../components/ui";

export function VPN4TVShortcutsDialog(props: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog onClose={props.onClose}>
      <h3>{t("Keyboard shortcuts")}</h3>
      <dl className="vpn4tv-shortcuts">
        {SHORTCUTS.map(({ keys, meaning }) => (
          <div key={keys}>
            <dt dir="ltr">{keys}</dt>
            <dd>{t(meaning)}</dd>
          </div>
        ))}
      </dl>
      <div className="row-actions dialog-actions">
        <Button onClick={props.onClose}>{t("Close")}</Button>
      </div>
    </Dialog>
  );
}
