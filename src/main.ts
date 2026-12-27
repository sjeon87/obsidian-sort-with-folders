import { Notice, Plugin, TFolder, normalizePath } from "obsidian";
import { FileExplorerPatcher } from "./explorer-patcher.ts";
import { FolderSortRuleModal } from "./folder-sort-modal.ts";
import {
  FOLDER_RULE_CONTROL_PREFIX,
  getDirectFolderSortRule,
  isSortOrder,
  normalizeFolderPath,
  resolveFolderSortRule,
} from "./folder-sort-rules.ts";
import { SortWithFoldersSettingTab } from "./settings.ts";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./settings-schema.ts";
import { FolderTimestampResolver, FsStatLoader } from "./timestamp-resolver.ts";
import type { FolderSortRules, SortOrder, SortWithFoldersSettings } from "./types.ts";

export default class SortWithFoldersPlugin extends Plugin {
  settings: SortWithFoldersSettings = Object.assign({}, DEFAULT_SETTINGS);
  private resolver: FolderTimestampResolver | null = null;
  private patcher: FileExplorerPatcher | null = null;
  private isUnloaded = false;

  async onload(): Promise<void> {
    this.isUnloaded = false;
    await this.loadSettings();

    const fsLoader = new FsStatLoader({
      stat: (path) => this.app.vault.adapter.stat(path),
      normalizePath,
      onStatsUpdated: () => {
        if (!this.isUnloaded) {
          this.patcher?.refreshAll();
        }
      },
    });

    this.resolver = new FolderTimestampResolver(fsLoader);
    this.patcher = new FileExplorerPatcher({
      getLeaves: () => this.app.workspace.getLeavesOfType("file-explorer"),
      getApp: () => this.app,
      getSettings: () => this.settings,
      resolver: this.resolver,
    });

    this.addSettingTab(new SortWithFoldersSettingTab(this.app, this));
    this.registerCommands();
    this.registerFolderMenu();

    this.app.workspace.onLayoutReady(() => {
      if (this.isUnloaded) {
        return;
      }
      this.registerVaultEvents();
      this.registerEvent(
        this.app.workspace.on("layout-change", () => {
          if (this.patcher?.ensurePatched()) {
            this.patcher.refreshAll();
          }
        }),
      );
      this.patcher?.ensurePatched();
      this.patcher?.refreshAll();
    });
  }

  onunload(): void {
    this.isUnloaded = true;
    this.patcher?.unload();
    this.patcher = null;
    this.resolver = null;
  }

  async onExternalSettingsChange(): Promise<void> {
    await this.loadSettings();
    this.onSettingsChanged();
  }

  async loadSettings(): Promise<void> {
    const saved: unknown = await this.loadData();
    this.settings = sanitizeSettings(saved);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  getSettingValue(key: string): unknown {
    if (key.startsWith(FOLDER_RULE_CONTROL_PREFIX)) {
      const path = key.slice(FOLDER_RULE_CONTROL_PREFIX.length);
      return getDirectFolderSortRule(this.settings.folderSortRules, path);
    }
    if (Object.prototype.hasOwnProperty.call(this.settings, key)) {
      return this.settings[key as keyof SortWithFoldersSettings];
    }
    return undefined;
  }

  async updateSettingValue(key: string, value: unknown): Promise<void> {
    if (key.startsWith(FOLDER_RULE_CONTROL_PREFIX)) {
      const path = key.slice(FOLDER_RULE_CONTROL_PREFIX.length);
      await this.setFolderSortRule(path, isSortOrder(value) ? value : null);
      return;
    }
    const candidate = Object.assign({}, this.settings, { [key]: value });
    this.settings = sanitizeSettings(candidate);
    await this.saveSettings();
    this.onSettingsChanged();
  }

  async setFolderSortRule(
    folderPath: string,
    sortOrder: SortOrder | null,
  ): Promise<void> {
    const normalizedPath = normalizeFolderPath(folderPath);
    if (normalizedPath === null) {
      return;
    }
    const nextRules: FolderSortRules = { ...this.settings.folderSortRules };
    if (sortOrder === null) {
      delete nextRules[normalizedPath];
    } else {
      nextRules[normalizedPath] = sortOrder;
    }
    await this.updateSettingValue("folderSortRules", nextRules);
  }

  onSettingsChanged(): void {
    this.resolver?.clearRecursiveCache();
    this.patcher?.ensurePatched();
    this.patcher?.refreshAll(true);
  }

  refreshTimestamps(): void {
    this.resolver?.clearAll();
    this.patcher?.ensurePatched();
    this.patcher?.refreshAll(true);
  }

  private registerVaultEvents(): void {
    const { vault } = this.app;

    this.registerEvent(
      vault.on("create", (file) => {
        this.resolver?.onCreate(file);
      }),
    );

    this.registerEvent(
      vault.on("delete", (file) => {
        this.resolver?.onDelete(file);
      }),
    );

    this.registerEvent(
      vault.on("rename", (file, oldPath) => {
        this.resolver?.onRename(file, oldPath);
      }),
    );

    this.registerEvent(
      vault.on("modify", (file) => {
        this.resolver?.onModify(file);
      }),
    );
  }

  private registerFolderMenu(): void {
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFolder)) {
          return;
        }
        const folderPath = normalizeFolderPath(file.path);
        if (folderPath === null) {
          return;
        }
        const directSortOrder = getDirectFolderSortRule(
          this.settings.folderSortRules,
          folderPath,
        );
        const inheritedRule =
          directSortOrder === undefined
            ? resolveFolderSortRule(this.settings.folderSortRules, folderPath)
            : undefined;

        menu.addItem((item) => {
          item
            .setTitle("Folder-specific sort…")
            .setIcon("arrow-up-down")
            .onClick(() => {
              new FolderSortRuleModal(this.app, {
                folderPath,
                directSortOrder,
                inheritedRule,
                onSelect: async (sortOrder) => {
                  await this.setFolderSortRule(folderPath, sortOrder);
                },
              }).open();
            });
        });
      }),
    );
  }

  private registerCommands(): void {
    this.addCommand({
      id: "toggle-enabled",
      name: "Toggle sorting",
      callback: async () => {
        await this.updateSettingValue("enabled", !this.settings.enabled);
        new Notice(
          this.settings.enabled
            ? "Sorting with folders enabled."
            : "Sorting with folders disabled.",
        );
      },
    });

    this.addCommand({
      id: "toggle-placement",
      name: "Toggle mixing folders with files",
      callback: async () => {
        const nextPlacement =
          this.settings.placement === "mixed" ? "folders-first" : "mixed";
        await this.updateSettingValue("placement", nextPlacement);
        new Notice(
          nextPlacement === "mixed"
            ? "Folders now mix with files by date."
            : "Folders now stay above files.",
        );
      },
    });

    this.addCommand({
      id: "refresh-timestamps",
      name: "Refresh cached folder timestamps",
      callback: () => {
        this.refreshTimestamps();
        new Notice("Folder timestamps refreshed.");
      },
    });
  }
}
