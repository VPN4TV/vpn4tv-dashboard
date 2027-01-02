// VPN4TV: what the main screen is asked to do from elsewhere: by the keyboard, by
// the icon on the taskbar, by a file dropped on another page. It waits until the
// screen is there.

import { navigate } from "./context";

/** «home»: the screen itself, without anything over it. */
export type HomeCommand = "home" | "toggle" | "update" | "add" | "servers";

let waiting: HomeCommand[] = [];
let screen: ((command: HomeCommand) => void) | null = null;

export function askHome(command: HomeCommand): void {
  if (screen !== null) {
    screen(command);
    return;
  }
  waiting.push(command);
  navigate("overview");
}

/** The main screen is there, until what this returns is called. */
export function obeyAtHome(obey: (command: HomeCommand) => void): () => void {
  screen = obey;
  const asked = waiting;
  waiting = [];
  asked.forEach(obey);
  return () => {
    if (screen === obey) {
      screen = null;
    }
  };
}
