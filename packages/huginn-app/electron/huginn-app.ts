import { analytics, analyticsShim, reinitializeAnalytics } from "@huginnjs/shared";
import { ElectronAnalytics } from "@huginnjs/shared/electron-analytics";
import { Tray, app, Menu, ipcMain, nativeImage, session } from "electron";
import updater from "electron-updater";
import { hostname } from "node:os";
import path from "node:path";

import { ElectronStorage } from "../shared/electron-storage";
import { StorageController } from "../shared/storage-controller";
import { applyAutostartSettings } from "./autostart";
import { MainWindow } from "./main-window";

const { autoUpdater } = updater;

export class HuginnApp {
   private storage: StorageController<ElectronStorage>;
   private mainWindow?: MainWindow;
   private tray?: Tray;
   private allowedToRun: boolean;
   private analyticsReinitialization = Promise.resolve();

   public constructor(allowedToRun: boolean) {
      this.allowedToRun = allowedToRun;
      this.storage = new StorageController(new ElectronStorage(app.isPackaged ? "" : "dev", analyticsShim));

      this.configureUpdater();
      this.registerEvents();

      app.on("ready", async () => await this.onReady());
      app.on("window-all-closed", () => this.handleAllWindowClosed());
      app.on("second-instance", (_e, argv) => this.handleSecondInstance(argv));
   }

   public static async create(allowedToRun: boolean) {
      const instance = new HuginnApp(allowedToRun);
      await instance.storage.mergeNewProperties();
      await instance.storage.setupClientInfo();
      await instance.initAnalytics();

      return instance;
   }

   private registerEvents() {
      this.registerCliEvents();
      this.registerAppEvents();
      // this.startOverlayCheck();
   }

   private async onReady() {
      if (!this.allowedToRun) {
         app.quit();
         return;
      }

      this.mainWindow = new MainWindow();
      this.createTray();

      const settings = await this.storage.loadFile("settings");
      await this.applyProxySettings(settings.data.useProxy);
      try {
         await applyAutostartSettings(settings.data.autostart);
      } catch (error) {
         analytics.log({ body: "could not apply autostart settings", attributes: { error: String(error) }, level: "error" });
      }
   }

   private handleAllWindowClosed() {
      if (process.platform !== "darwin") {
         app.quit();
      }
   }

   private handleSecondInstance(argv: string[]) {
      const cmd = argv.find((arg) => arg.startsWith("huginn://"));
      if (cmd) {
         this.mainWindow?.window.webContents.send("cli:deep-link", cmd);
      }

      this.mainWindow?.window.show();
      this.mainWindow?.window.focus();
   }

   async initAnalytics() {
      const reinitialize = this.analyticsReinitialization.catch(() => {}).then(async () => await this.reinitializeAnalytics());
      this.analyticsReinitialization = reinitialize;
      await reinitialize;
   }

   private async reinitializeAnalytics() {
      const { data: settings } = await this.storage.loadFile("settings");
      const { data: info } = await this.storage.loadFile("client-info");

      await reinitializeAnalytics(
         () =>
            new ElectronAnalytics(process.env.VITE_PUBLIC_POSTHOG_KEY!, {
               serviceName: "app-electron",
               posthogHost: settings.currentUrls.posthog,
               clientId: info.id,
               resourceAttributes: {
                  os: ({ win32: "windows", darwin: "macos", linux: "linux" } as Record<string, string>)[process.platform] ?? process.platform,
                  osVersion: process.getSystemVersion(),
                  osArch: process.arch,
                  device: hostname(),
                  client: "Huginn Client",
                  clientVersion: app.getVersion(),
                  browserVersion: process.versions.chrome,
                  electronVersion: process.versions.electron,
                  electron: true,
               },
            }),
      );

      console.log(settings, info, process.env.VITE_PUBLIC_POSTHOG_KEY);

      this.storage.adapter.setAnalytics(analytics);
   }

   private configureUpdater() {
      autoUpdater.autoInstallOnAppQuit = false;
      autoUpdater.allowDowngrade = true;
      autoUpdater.autoDownload = false;

      autoUpdater.on("update-downloaded", () => {
         autoUpdater.quitAndInstall(true, true);
      });
   }

   private createTray() {
      const iconName = "tray.png";
      const iconPath = app.isPackaged
         ? path.join(process.resourcesPath, "electron-assets", iconName)
         : path.join(__dirname, "../", "electron-assets", iconName);
      const icon = nativeImage.createFromPath(iconPath);

      if (icon.isEmpty()) return;

      this.tray = new Tray(icon);
      const contextMenu = Menu.buildFromTemplate([
         {
            label: "Quit",
            type: "normal",
            click: () => {
               app.quit();
            },
         },
      ]);

      this.tray.setContextMenu(contextMenu);
      this.tray.setToolTip("Huginn");

      this.tray.on("click", () => {
         this.mainWindow?.window.show();
      });
   }

   public async applyProxySettings(useSystemProxy: boolean) {
      analytics.log({ body: "applying proxy settings", attributes: { use_proxy: useSystemProxy }, level: "info" });
      if (useSystemProxy) {
         await session.defaultSession.setProxy({ mode: "system" });
      } else {
         await session.defaultSession.setProxy({ mode: "direct" });
      }
      await session.defaultSession.closeAllConnections();
   }

   private registerCliEvents() {
      ipcMain.handle("cli:get-args", () => {
         return process.argv;
      });
   }

   private registerAppEvents() {
      ipcMain.handle("app:set-autostart", async (_, enabled: boolean) => {
         await applyAutostartSettings(enabled);
      });
      ipcMain.handle("app:set-proxy", async (_, useSystemProxy: boolean) => {
         await this.applyProxySettings(useSystemProxy);
      });
      ipcMain.handle("app:reinitialize-analytics", async () => {
         await this.initAnalytics();
      });
   }

   // private startOverlayCheck() {
   //    setInterval(async () => {
   //       const applications = await native.getOpenApplications();
   //       const fullscreenApp = applications.filter((app) => app.isBorderlessFullscreen && app.rect && app.rect.width > 0 && app.rect.height > 0)[0];
   //       console.log(fullscreenApp);

   //       // clean up old overlay
   //       if (!fullscreenApp) {
   //          console.log("NO LONGER EXISTS");
   //          if (this.overlayWindow) {
   //             this.overlayWindow.window.close();
   //             this.overlayWindow = undefined;
   //          }
   //          return;
   //       }

   //    }, 5000);
   // }
}
