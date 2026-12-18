/** The Android app's game server (LocalGamePlugin.java), for hosting a two-device game. */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface HostStatus {
  running: boolean;
  /** This phone's local network addresses, Wi-Fi first. */
  addresses: string[];
  port?: number;
  key?: string;
  /** The host seat's token. */
  token?: string;
}

interface LocalGamePlugin {
  start(): Promise<HostStatus>;
  stop(): Promise<HostStatus>;
  status(): Promise<HostStatus>;
  pendingJoin(): Promise<{ url?: string | null }>;
  addListener(event: 'join', fn: (e: { url: string }) => void): Promise<PluginListenerHandle>;
}

export const LocalGame = registerPlugin<LocalGamePlugin>('LocalGame');

/** Hosting works only in the Android app, which can run a server. */
export const canHost = (): boolean => Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('LocalGame');

/** Running inside the Android app (with or without hosting). */
export const inAndroidApp = (): boolean => Capacitor.getPlatform() === 'android';
