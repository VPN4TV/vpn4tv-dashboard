// VPN4TV: the keyboard over the whole window, and keys that come into it: pasted,
// dropped as a file, a link or its text, or asked for by the icon on the taskbar.

import { useEffect } from "react";

import { navigate } from "./context";
import type { DesktopHost } from "./desktop";
import { showError } from "./errorStore";
import { askHome } from "./homeCommands";
import type { MessageKey } from "./i18n";
import { useLatestRef } from "./useLatest";

/** A key is a few kilobytes, a long list of servers a few hundred. */
const MOST = 4 << 20;

const MAC = /mac/iu.test(navigator.platform);

/** What can be pressed anywhere in the window; the list in the settings says the same. */
export const SHORTCUTS: { keys: string; meaning: MessageKey }[] = (
  [
    ["K", "Connect or disconnect"],
    ["V", "Paste key"],
    ["N", "Add Key"],
    ["R", "Update the key"],
    ["F", "Search"],
    [",", "Settings"],
    ["1 … 5", "Pages"],
  ] satisfies [string, MessageKey][]
).map(([key, meaning]) => ({ keys: MAC ? `⌘ ${key}` : `Ctrl + ${key}`, meaning }));

/** A box with text takes what is typed, pasted or dropped there itself. */
function takesText(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest("input, textarea, .cm-editor, .xterm") !== null)
  );
}

async function takeFile(host: DesktopHost, file: File): Promise<void> {
  if (file.size > MOST) {
    throw new Error("the file is too large");
  }
  if (file.name.toLowerCase().endsWith(".bpf")) {
    await host.profiles.importData(file.name, new Uint8Array(await file.arrayBuffer()));
  } else {
    await host.profiles.vpn4tvImportFile(file.name, (await file.text()).trim());
  }
}

/** Keys as files or as text; the main screen shows what came of it. */
async function take(host: DesktopHost, files: readonly File[], text: string): Promise<void> {
  if (files.length === 0 && text.trim() === "") {
    return;
  }
  try {
    for (const file of files) {
      await takeFile(host, file);
    }
    if (files.length === 0) {
      await host.profiles.vpn4tvImportManual("", text);
    }
    askHome("home");
  } catch (error) {
    showError(error);
  }
}

/** The key in the clipboard, by a button or by an order from outside; without one a key is asked for. */
export async function pasteKey(host: DesktopHost, askForIt: () => void): Promise<void> {
  try {
    if (await host.profiles.vpn4tvPasteKey()) {
      askHome("home");
    } else {
      askForIt();
    }
  } catch (error) {
    showError(error);
  }
}

export function useWindowInput(host: DesktopHost | null, pages: readonly string[]): void {
  const pagesNow = useLatestRef(pages);
  useEffect(() => {
    if (host === null) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const only = MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      // A question in front of the window has the keyboard to itself, and so has a terminal.
      if (
        !only ||
        event.altKey ||
        event.shiftKey ||
        document.querySelector("dialog[open]") !== null ||
        (event.target instanceof HTMLElement && event.target.closest(".cm-editor, .xterm") !== null)
      ) {
        return;
      }
      const page = pagesNow.current[event.code.startsWith("Digit") ? Number(event.code.slice(5)) - 1 : -1];
      const actions: Record<string, () => void> = {
        // By the place of the key: the letters of another layout are other ones.
        KeyK: () => askHome("toggle"),
        KeyN: () => askHome("add"),
        KeyR: () => askHome("update"),
        KeyF: () => {
          const box = document.querySelector<HTMLInputElement>("input[data-search]");
          if (box === null) {
            askHome("servers");
          } else {
            box.focus();
            box.select();
          }
        },
        Comma: () => navigate("settings"),
      };
      const action = page === undefined ? actions[event.code] : () => navigate(page);
      if (action !== undefined) {
        event.preventDefault();
        action();
      }
    };
    const onPaste = (event: ClipboardEvent) => {
      if (
        takesText(event.target) ||
        event.clipboardData === null ||
        // The dialog for a new key takes one this way too.
        document.querySelector("dialog[open]:not(:has([data-takes-keys]))") !== null
      ) {
        return;
      }
      event.preventDefault();
      void take(host, [...event.clipboardData.files], event.clipboardData.getData("text/plain"));
    };
    const taken = (event: DragEvent) => {
      const types = event.dataTransfer?.types ?? [];
      return types.includes("Files") || (!takesText(event.target) && types.includes("text/plain"));
    };
    const onDragOver = (event: DragEvent) => {
      if (taken(event)) {
        event.preventDefault();
        if (event.dataTransfer !== null) {
          event.dataTransfer.dropEffect = "copy";
        }
      }
    };
    const onDrop = (event: DragEvent) => {
      if (taken(event) && event.dataTransfer !== null) {
        event.preventDefault();
        void take(host, [...event.dataTransfer.files], event.dataTransfer.getData("text/plain"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    const unsubscribe = host.profiles.onVpn4tvOpen((request) => {
      if (request === "add") {
        askHome("add");
      } else {
        void pasteKey(host, () => askHome("add"));
      }
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
      unsubscribe();
    };
  }, [host, pagesNow]);
}
