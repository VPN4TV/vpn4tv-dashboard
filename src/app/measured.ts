// VPN4TV: whether all servers have been asked since this connection began: only
// then is a server without a delay one that does not answer. As ServiceLink of
// the program for Windows.

import { useSyncExternalStore } from "react";

import type { DaemonApi } from "../api/daemon";

const LOOK_MILLISECONDS = 250;
/** Sixteen seconds: a server that has not answered by then is not going to. */
const LOOKS = 64;

interface Measured {
  /** Every one of them has been asked. */
  asked: boolean;
  /** They are being asked now, because somebody wants to know. */
  asking: boolean;
}

let state: Measured = { asked: false, asking: false };
let connection = 0;
const listeners = new Set<() => void>();

function set(next: Partial<Measured>): void {
  state = { ...state, ...next };
  for (const listener of listeners) {
    listener();
  }
}

/** Another connection: nothing is known of its servers. */
export function forgetMeasured(): void {
  connection += 1;
  set({ asked: false, asking: false });
}

/** Asks the servers of the group and waits for their answers. */
export async function measureServers(api: DaemonApi, group: string, shown = true): Promise<void> {
  const mine = connection;
  if (shown) {
    set({ asking: true });
  }
  try {
    await api.urlTest(group);
    for (let looked = 0; looked < LOOKS && mine === connection; looked++) {
      const items = api.groups.getSnapshot().data.groups.find(({ tag }) => tag === group)?.items ?? [];
      if (items.length > 0 && items.every((item) => item.urlTestDelay > 0)) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, LOOK_MILLISECONDS));
    }
    if (mine === connection) {
      set({ asked: true });
    }
  } finally {
    if (shown && mine === connection) {
      set({ asking: false });
    }
  }
}

export function useMeasured(): Measured {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
