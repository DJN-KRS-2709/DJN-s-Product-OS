// Type definitions for Electron API exposed via preload
interface ElectronAPI {
  // App info
  getAppInfo: () => Promise<{
    version: string;
    name: string;
    isDev: boolean;
    platform: string;
    arch: string;
  }>;
  getServerPort: () => Promise<number>;
  getServerStatus: () => Promise<{
    isRunning: boolean;
    isReady: boolean;
    port: number;
    uptime: number;
    restartCount: number;
  } | null>;
  restartServer: () => Promise<{ success: boolean }>;

  // External actions
  openExternal: (url: string) => Promise<void>;
  showItemInFolder: (filePath: string) => Promise<void>;

  // Platform detection
  platform: string;
  isElectron: boolean;

  // Event listeners
  onServerReady: (callback: () => void) => () => void;
  onUpdateAvailable: (callback: (info: { version: string }) => void) => () => void;
  onUpdateDownloaded: (callback: (info: { version: string }) => void) => () => void;
  onMenuAction: (callback: (action: string) => void) => () => void;

  // Preferences
  getPreferences: () => Promise<{
    workspacePath?: string;
    theme?: string;
    autoUpdate?: boolean;
  }>;
  setPreferences: (prefs: Record<string, unknown>) => Promise<{ success: boolean }>;

  // Updates
  checkForUpdates: () => Promise<{ status: string; updateInfo?: unknown }>;
  installUpdate: () => Promise<void>;

  // Setup wizard
  checkSetupStatus: () => Promise<{
    setupComplete: boolean;
    workspacePath?: string;
    workspaceExists: boolean;
    setupVersion?: string;
    currentVersion: string;
  }>;
  checkCliTools: () => Promise<{
    tools: Array<{
      name: string;
      required: boolean;
      description: string;
      installed: boolean;
      version?: string;
    }>;
    allRequiredInstalled: boolean;
    allOptionalInstalled: boolean;
  }>;
  selectWorkspaceFolder: () => Promise<string | null>;
  completeSetup: (config: {
    workspacePath: string;
    credentials?: Record<string, string>;
  }) => Promise<{ success: boolean }>;

  // Native notifications
  showNotification: (options: {
    title: string;
    body: string;
    icon?: string;
  }) => Promise<boolean>;

  // Dock badge (macOS)
  setBadgeCount: (count: number) => Promise<boolean>;

  // Window management
  focusWindow: () => Promise<boolean>;
}

interface Versions {
  node: string;
  chrome: string;
  electron: string;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
    versions?: Versions;
  }
}

export {};
