import { createContext, useContext, useEffect, useState } from "react";

import type { Code, Transport } from "@connectrpc/connect";

import { isTerminalCode, type StreamPhase, type StreamSnapshot } from "../api/stream";
import type { NetworkQualityTestProgress, STUNTestProgress } from "../gen/daemon/started_service_pb";
import type { PreferenceStorage } from "../lib/storage";
import { showError } from "./errorStore";
import { useLatestRef } from "./useLatest";

export type DaemonConnectionPhase =
  | "connecting"
  | "connected"
  | "owned-by-other-user"
  | "unavailable"
  | "not-installed"
  | "not-running"
  | "version-mismatch";

export interface DaemonConnectionState {
  phase: DaemonConnectionPhase;
  errorMessage?: string;
  daemonVersion?: string;
  bundledDaemonVersion?: string;
}

export type DesktopProfileType = "local" | "remote";

export interface DesktopProfile {
  id: string;
  name: string;
  type: DesktopProfileType;
  remoteUrl?: string;
  autoUpdate: boolean;
  autoUpdateIntervalMinutes: number;
  lastUpdated?: number;
}

export interface DesktopProfilesState {
  selectedId: string | null;
  profiles: DesktopProfile[];
}

export interface DesktopServer {
  id: string;
  name: string;
  url: string;
  secret: string;
}

export interface DesktopServersState {
  servers: DesktopServer[];
  activeId: string | null;
}

export interface DesktopProfileCreate {
  name: string;
  type: DesktopProfileType;
  content?: string;
  remoteUrl?: string;
  autoUpdate?: boolean;
  autoUpdateIntervalMinutes?: number;
}

export interface DesktopProfilePatch {
  name?: string;
  remoteUrl?: string;
  autoUpdate?: boolean;
  autoUpdateIntervalMinutes?: number;
}

export interface DesktopCrashReport {
  name: string;
  crashedAt: number;
  isRead: boolean;
}

export interface DesktopCrashReportFile {
  name: string;
  content: string;
  isBinary: boolean;
}

export interface DesktopOOMReport {
  name: string;
  recordedAt: number;
  isRead: boolean;
}

export interface DesktopOOMReportFile {
  name: string;
  content: string;
  isProfile: boolean;
}

export interface DesktopCrashReportExportOptions {
  withConfiguration: boolean;
  withLog: boolean;
  encrypt: boolean;
}

export interface DesktopReportArchive {
  fileName: string;
  data: Uint8Array;
  mediaType: string;
}

export type DesktopSpeedMode = "disabled" | "enabled" | "unified";

export type DesktopUpdateTrack = "stable" | "beta";
export type DesktopUpdateInstallResult = "started" | "signer-mismatch" | "not-newer";

export interface DesktopUpdateInfo {
  versionName: string;
  releaseURL: string;
  downloadURL: string;
  releaseNotes: string;
  isPrerelease: boolean;
  fileSize: number;
}

export interface DesktopUpdatesState {
  supported: boolean;
  track: DesktopUpdateTrack;
  stableTrackAvailable: boolean;
  checkUpdateEnabled: boolean;
  prompted: boolean;
  info: DesktopUpdateInfo | null;
  checking: boolean;
  downloading: boolean;
  installing: boolean;
  downloadProgress: number;
}

export interface DesktopSettingsState {
  speedMode: DesktopSpeedMode;
  openAtLogin: boolean;
  trayEnabled: boolean;
  trayInBackground: boolean;
  oomKillerEnabled: boolean;
  oomMemoryLimitMB: number;
  oomKillerKillConnections: boolean;
}

export type DesktopTerminalContextMenuResult =
  | { action: "copy" }
  | { action: "paste"; text: string }
  | null;

export interface DesktopOpenConnectBrowserRequest {
  url: string;
  finalURL: string;
  cookieNames: string[];
  earlyCookieNames: string[];
  headerNames: string[];
  callbackURLPrefixes: string[];
}

export interface DesktopOpenConnectBrowserResult {
  finalURL: string;
  cookies: Array<{ name: string; value: string }>;
  headers: Array<{ name: string; values: string[] }>;
}

export interface VPN4TVSubscriptionInfo {
  upload?: number;
  download?: number;
  total?: number;
  expireEpochSec?: number;
}

/** VPN4TV: something to know beside the connection itself; the words for it are here. */
export interface VPN4TVNotice {
  /** Once it has been closed it does not come again under this name. */
  id: string;
  kind: "clock" | "other-vpn" | "quiet-network" | "proxy" | "left-out";
  /** Of the other VPNs, the network or the servers. */
  names: string[];
  /** There is a page of the system settings for it. */
  settings: boolean;
}

/** VPN4TV: a screen asked for from outside: add a key, or add the one in the clipboard. */
export type VPN4TVOpenRequest = "add" | "paste";

/** «Send to support»: sent now, kept to go by itself, or neither; the code is shown either way. */
export interface VPN4TVSupportReportResult {
  code: string;
  outcome: "sent" | "saved" | "failed";
}

export interface VPN4TVOnboardingSession {
  uuid: string;
  code: string;
  codeDisplay: string;
  qrLink: string;
  deepLink: string;
  /** Our proxy for Telegram, while the server names one; a change comes as an event. */
  proxyUrl: string | null;
}

export type VPN4TVOnboardingEvent =
  | { type: "user"; name: string }
  | { type: "imported"; profileName: string }
  | { type: "error"; message: string }
  | { type: "proxy"; link: string | null }
  | { type: "offline" }
  | { type: "online" }
  | { type: "expired" };

export interface DesktopHost {
  // VPN4TV: Telegram onboarding — the main process runs the poll and creates
  // the profile; the dialog only renders progress.
  vpn4tvOnboarding: {
    start(): Promise<VPN4TVOnboardingSession>;
    restart(): Promise<VPN4TVOnboardingSession>;
    cancel(): Promise<void>;
    openExternal(link: string): Promise<void>;
    onEvent(listener: (event: VPN4TVOnboardingEvent) => void): () => void;
  };
  platform: string;
  appVersion(): Promise<string>;
  transport: Transport;
  preferences: PreferenceStorage;
  daemon: {
    getState(): Promise<DaemonConnectionState>;
    onStateChanged(listener: (state: DaemonConnectionState) => void): () => void;
    retryConnection(): void;
  };
  terminal: {
    openWindow(route: string): void;
    closeWindow(): void;
    readClipboardText(): Promise<string>;
    writeClipboardText(text: string): Promise<void>;
    openContextMenu(selectionText: string): Promise<DesktopTerminalContextMenuResult>;
  };
  profileEditor: {
    openWindow(profileId: string, readOnly: boolean): void;
    closeWindow(): void;
    setDirty(dirty: boolean): void;
    onCloseRequested(listener: () => void): () => void;
  };
  openConnectBrowser: {
    authenticate(
      browserSessionID: string,
      storageID: string,
      request: DesktopOpenConnectBrowserRequest,
    ): Promise<DesktopOpenConnectBrowserResult | null>;
    cancel(browserSessionID: string): void;
  };
  setup: {
    repairInstall(): Promise<boolean>;
    repairStart(): Promise<boolean>;
  };
  service: {
    start(): Promise<void>;
    stop(): Promise<void>;
    takeOver(): Promise<void>;
  };
  servers: {
    load(): Promise<DesktopServersState>;
    save(state: DesktopServersState): Promise<void>;
  };
  configuration: {
    check(content: string): Promise<void>;
    format(content: string): Promise<string>;
    generateSchema(): Promise<string>;
  };
  tools: {
    startStandaloneNetworkQualityTest(
      request: { configURL: string; serial: boolean; http3: boolean; maxRuntimeSeconds: number },
      options: { signal: AbortSignal },
    ): AsyncIterable<NetworkQualityTestProgress>;
    startStandaloneSTUNTest(
      request: { server: string },
      options: { signal: AbortSignal },
    ): AsyncIterable<STUNTestProgress>;
  };
  systemProxy: {
    status(): Promise<{ available: boolean; enabled: boolean }>;
    setEnabled(enabled: boolean): Promise<void>;
  };
  core: {
    info(): Promise<{ version: string }>;
    securitySettings(): Promise<{ available: boolean; insecureModeEnabled: boolean }>;
    setInsecureModeEnabled(enabled: boolean): Promise<void>;
    workingDirectory(): Promise<{ path: string; size: number }>;
    destroyWorkingDirectory(): Promise<void>;
  };
  reports: {
    crash: {
      list(): Promise<DesktopCrashReport[]>;
      read(name: string): Promise<DesktopCrashReportFile[]>;
      markRead(name: string): Promise<void>;
      exportFile(name: string, options: DesktopCrashReportExportOptions): Promise<boolean>;
      createArchive(name: string, options: DesktopCrashReportExportOptions): Promise<DesktopReportArchive>;
      remove(name: string): Promise<void>;
      removeAll(): Promise<void>;
    };
    oom: {
      list(): Promise<DesktopOOMReport[]>;
      read(name: string): Promise<DesktopOOMReportFile[]>;
      markRead(name: string): Promise<void>;
      exportFile(name: string, options: DesktopCrashReportExportOptions): Promise<boolean>;
      createArchive(name: string, options: DesktopCrashReportExportOptions): Promise<DesktopReportArchive>;
      remove(name: string): Promise<void>;
      removeAll(): Promise<void>;
    };
    triggerDebugCrash(type: "go" | "native"): Promise<void>;
    triggerAppCrash(type: "js" | "native"): Promise<void>;
    triggerOOMReport(): Promise<void>;
  };
  profiles: {
    list(): Promise<DesktopProfilesState>;
    /** VPN4TV: expiry / traffic captured from the subscription headers. */
    vpn4tvSubscriptionInfo(id: string): Promise<VPN4TVSubscriptionInfo | null>;
    /** VPN4TV: stable per-install id, shown in About for support. */
    vpn4tvDeviceId(): Promise<string>;
    /** VPN4TV: a key that our server gives out and that is here already; null without one. */
    vpn4tvOwnKey(): Promise<string | null>;
    /** Import pasted proxy URIs, a subscription link, or a plain config. Without a name it takes the one in the key. */
    vpn4tvImportManual(name: string, content: string): Promise<string>;
    /** VPN4TV: the key in the clipboard; false when there is no text in it. */
    vpn4tvPasteKey(): Promise<boolean>;
    /** VPN4TV: a file with a key, or with all the keys of this app. */
    vpn4tvImportFile(fileName: string, text: string): Promise<void>;
    /** VPN4TV: what keeps the VPN from working though the app is well. */
    vpn4tvNotice(): Promise<VPN4TVNotice | null>;
    vpn4tvCloseNotice(id: string): Promise<void>;
    vpn4tvNoticeSettings(kind: VPN4TVNotice["kind"]): Promise<void>;
    onVpn4tvNotice(listener: (notice: VPN4TVNotice | null) => void): () => void;
    onVpn4tvOpen(listener: (request: VPN4TVOpenRequest) => void): () => void;
    /** VPN4TV: the networks this computer is in. */
    vpn4tvNetworks(): Promise<{ id: string; name: string }[]>;
    /** VPN4TV: all the keys into one file, and back; how many new ones came, null when no file was picked. */
    vpn4tvSaveKeys(): Promise<boolean>;
    vpn4tvTakeKeys(): Promise<number | null>;
    /** Running executables, for setting up split tunnelling. */
    vpn4tvRunningApplications(): Promise<string[]>;
    /** Pick an application on disk; returns the name sing-box matches on. */
    vpn4tvPickApplication(): Promise<string | null>;
    /** «Send to support»: the Logs screen's lines (null: the app reads them itself) and this computer's state under a short code. */
    vpn4tvSendSupportReport(logLines: string[] | null): Promise<VPN4TVSupportReportResult>;
    onChanged(listener: () => void): () => void;
    create(init: DesktopProfileCreate): Promise<void>;
    updateMetadata(id: string, patch: DesktopProfilePatch): Promise<void>;
    remove(id: string): Promise<void>;
    reorder(ids: string[]): Promise<void>;
    select(id: string): Promise<void>;
    readContent(id: string): Promise<string>;
    writeContent(id: string, content: string): Promise<void>;
    updateRemote(id: string): Promise<void>;
    pickImportFile(): Promise<{ fileName: string; data: Uint8Array } | null>;
    exportFile(id: string): Promise<boolean>;
    importData(fileName: string, data: Uint8Array): Promise<void>;
    decodeData(data: Uint8Array): Promise<{ name: string }>;
    exportData(id: string): Promise<boolean>;
    encodeData(id: string): Promise<Uint8Array>;
  };
  settings: {
    get(): Promise<DesktopSettingsState>;
    setSpeedMode(mode: DesktopSpeedMode): Promise<void>;
    setOpenAtLogin(value: boolean): Promise<void>;
    setTrayEnabled(value: boolean): Promise<void>;
    setTrayInBackground(value: boolean): Promise<void>;
    setOOMKillerEnabled(value: boolean): Promise<void>;
    setOOMMemoryLimitMB(value: number): Promise<void>;
    setOOMKillerKillConnections(value: boolean): Promise<void>;
    cacheSize(): Promise<number>;
    clearCache(): Promise<void>;
  };
  updates: {
    state(): Promise<DesktopUpdatesState>;
    check(): Promise<DesktopUpdateInfo | null>;
    getGitHubToken(): Promise<string>;
    setGitHubToken(value: string): Promise<void>;
    downloadAndInstall(): Promise<DesktopUpdateInstallResult>;
    installWithElevation(): Promise<boolean>;
    setTrack(track: DesktopUpdateTrack): Promise<void>;
    setCheckUpdateEnabled(value: boolean): Promise<void>;
    setPrompted(): Promise<void>;
    markShown(): Promise<void>;
    onStateChanged(listener: (state: DesktopUpdatesState) => void): () => void;
    onPresentRequested(listener: () => void): () => void;
  };
  // window.close() destroys sandboxed renderer webContents without emitting the host window's close event.
  application: {
    showMainWindow(): void;
    closeTrayMenu(): void;
    quit(): void;
  };
  onImportRemoteProfile(listener: (request: { name: string; url: string }) => void): () => void;
  onImportProfileFile(listener: (request: { fileName: string; data: Uint8Array }) => void): () => void;
}

export const DesktopHostContext = createContext<DesktopHost | null>(null);

export function useDesktopHost(): DesktopHost | null {
  return useContext(DesktopHostContext);
}

export const DesktopLocalContext = createContext(false);

export function useLocalDesktopHost(): DesktopHost | null {
  const host = useContext(DesktopHostContext);
  const local = useContext(DesktopLocalContext);
  return local ? host : null;
}

export function useDaemonConnection(host: DesktopHost): DaemonConnectionState {
  const [state, setState] = useState<DaemonConnectionState>({ phase: "connecting" });

  useEffect(() => {
    let stale = false;
    let pushed = false;
    const unsubscribe = host.daemon.onStateChanged((value) => {
      pushed = true;
      setState(() => value);
    });
    host.daemon
      .getState()
      .then((value) => {
        if (!stale && !pushed) {
          setState(() => value);
        }
      })
      .catch(() => {});
    return () => {
      stale = true;
      unsubscribe();
    };
  }, [host]);

  return state;
}

const REMOTE_RECONNECT_ATTEMPTS = 3;
const REMOTE_STABLE_CONNECTION_MS = 5000;

export interface RemoteSessionFailure {
  hadConnected: boolean;
  message: string;
}

export class RemoteSessionMonitor {
  private hadConnected = false;
  private cycleActive = false;
  private connectedAt = 0;
  private attempts = 0;

  constructor(private onEnd: (failure: RemoteSessionFailure) => void) {}

  update(phase: StreamPhase, errorMessage: string | undefined, errorCode: Code | undefined) {
    if (phase === "active") {
      if (!this.cycleActive) {
        this.cycleActive = true;
        this.hadConnected = true;
        this.connectedAt = Date.now();
      }
      return;
    }
    if (phase !== "error") {
      return;
    }
    const established = this.cycleActive;
    this.cycleActive = false;
    if (established && !isTerminalCode(errorCode)) {
      if (Date.now() - this.connectedAt >= REMOTE_STABLE_CONNECTION_MS) {
        this.attempts = 0;
      }
      if (this.attempts < REMOTE_RECONNECT_ATTEMPTS) {
        this.attempts += 1;
        return;
      }
    }
    this.onEnd({ hadConnected: this.hadConnected, message: errorMessage ?? "" });
  }
}

export function useRemoteSession(
  monitor: StreamSnapshot<unknown> | null,
  onEnd: (failure: RemoteSessionFailure) => void,
) {
  const onEndRef = useLatestRef(onEnd);
  const [session] = useState(() => new RemoteSessionMonitor((failure) => onEndRef.current(failure)));
  const phase = monitor?.phase ?? null;
  const errorMessage = monitor?.error;
  const errorCode = monitor?.errorCode;

  useEffect(() => {
    if (phase !== null) {
      session.update(phase, errorMessage, errorCode);
    }
  }, [session, phase, errorMessage, errorCode]);
}

export function useDesktopProfiles(host: DesktopHost): DesktopProfilesState {
  const [state, setState] = useState<DesktopProfilesState>({ selectedId: null, profiles: [] });

  useEffect(() => {
    let stale = false;
    let sequence = 0;
    const reload = () => {
      const token = ++sequence;
      host.profiles
        .list()
        .then((value) => {
          if (!stale && token === sequence) {
            setState(() => value);
          }
        })
        .catch(showError);
    };
    reload();
    const unsubscribe = host.profiles.onChanged(reload);
    return () => {
      stale = true;
      unsubscribe();
    };
  }, [host]);

  return state;
}
