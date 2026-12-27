import { App, Notice, PluginSettingTab, Setting, type SettingDefinitionItem } from "obsidian";
import type SortWithFoldersPlugin from "./main.ts";
import { FolderPickerModal, FolderSortRuleModal } from "./folder-sort-modal.ts";
import {
  FOLDER_RULE_CONTROL_PREFIX,
  getDirectFolderSortRule,
  isSortOrder,
  normalizeFolderPath,
  resolveFolderSortRule,
  SORT_ORDER_OPTIONS,
} from "./folder-sort-rules.ts";
import { DEFAULT_SETTINGS } from "./settings-schema.ts";
import type {
  SortWithFoldersSettings,
  FolderPlacement,
  RecursiveCreatedMode,
  TimestampSource,
} from "./types.ts";

const PLACEMENT_OPTIONS: Record<FolderPlacement, string> = {
  mixed: "Mix folders and files by date",
  "folders-first": "Keep folders above files",
};

const TIMESTAMP_SOURCE_OPTIONS: Record<TimestampSource, string> = {
  recursive: "Descendant files (OS metadata for empty folders)",
  hybrid: "Modified from descendant files, created from OS metadata",
  filesystem: "OS filesystem metadata (descendant files as fallback)",
};

const CREATED_MODE_OPTIONS: Record<RecursiveCreatedMode, string> = {
  earliest: "Oldest descendant file",
  latest: "Newest descendant file",
};

export class SortWithFoldersSettingTab extends PluginSettingTab {
  private readonly plugin: SortWithFoldersPlugin;

  constructor(app: App, plugin: SortWithFoldersPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  getControlValue(key: string): unknown {
    return this.plugin.getSettingValue(key);
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    await this.plugin.updateSettingValue(key, value);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const ruleEntries = this.getRuleEntries();

    return [
      {
        name: "Enable sorting with folders",
        desc: "Include folders when sorting the file explorer by created or modified date.",
        control: {
          type: "toggle",
          key: "enabled",
          defaultValue: DEFAULT_SETTINGS.enabled,
        },
      },
      {
        name: "Folder placement",
        desc: "Choose whether folders mix with files by date or stay grouped above files.",
        control: {
          type: "dropdown",
          key: "placement",
          options: PLACEMENT_OPTIONS,
          defaultValue: DEFAULT_SETTINGS.placement,
        },
      },
      {
        name: "Folder timestamp source",
        desc: "Choose how folder created and modified dates are calculated. Unavailable values automatically fall back to the other method.",
        control: {
          type: "dropdown",
          key: "timestampSource",
          options: TIMESTAMP_SOURCE_OPTIONS,
          defaultValue: DEFAULT_SETTINGS.timestampSource,
        },
      },
      {
        name: "Created date from descendant files",
        desc: "When deriving a folder's created date from descendant files, choose whether to use the oldest or newest file.",
        control: {
          type: "dropdown",
          key: "recursiveCreatedMode",
          options: CREATED_MODE_OPTIONS,
          defaultValue: DEFAULT_SETTINGS.recursiveCreatedMode,
        },
      },
      {
        name: "Sort folders in reverse for Z to A",
        desc: "Also sort folders from Z to A when sorting the file explorer by file name in reverse order.",
        control: {
          type: "toggle",
          key: "sortFoldersReverseAlphabetical",
          defaultValue: DEFAULT_SETTINGS.sortFoldersReverseAlphabetical,
        },
      },
      {
        type: "list",
        id: "folder-sort-rules",
        heading: "Folder-specific sort",
        emptyState:
          "No folder-specific sort rules yet. Right-click a folder in the file explorer or add a rule here.",
        addItem: {
          name: "Add folder rule",
          action: () => {
            this.openFolderRuleModal();
          },
        },
        onDelete: (index) => {
          const entry = ruleEntries[index];
          if (!entry) {
            return;
          }
          void this.plugin.setFolderSortRule(entry[0], null).then(() => {
            this.refreshSettingsUi();
          });
        },
        items: ruleEntries.map(([path, order]) => ({
          id: `folder-rule-${path}`,
          name: path,
          desc: "Sorts this folder and its subfolders.",
          control: {
            type: "dropdown",
            key: `${FOLDER_RULE_CONTROL_PREFIX}${path}`,
            options: SORT_ORDER_OPTIONS,
            defaultValue: order,
          },
        })),
      },
      {
        name: "Refresh cached folder timestamps",
        desc: "Clear cached filesystem metadata and re-sort open file explorer views.",
        render: (setting) => {
          setting.addButton((button) =>
            button.setButtonText("Refresh").onClick(() => {
              this.plugin.refreshTimestamps();
              new Notice("Folder timestamps refreshed.");
            }),
          );
        },
      },
    ];
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Enable sorting with folders")
      .setDesc(
        "Include folders when sorting the file explorer by created or modified date.",
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enabled).onChange(async (value) => {
          await this.plugin.updateSettingValue("enabled", value);
        }),
      );

    new Setting(containerEl)
      .setName("Folder placement")
      .setDesc(
        "Choose whether folders mix with files by date or stay grouped above files.",
      )
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(PLACEMENT_OPTIONS)
          .setValue(this.plugin.settings.placement)
          .onChange(async (value) => {
            await this.plugin.updateSettingValue("placement", value);
          }),
      );

    new Setting(containerEl)
      .setName("Folder timestamp source")
      .setDesc(
        "Choose how folder created and modified dates are calculated. Unavailable values automatically fall back to the other method.",
      )
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(TIMESTAMP_SOURCE_OPTIONS)
          .setValue(this.plugin.settings.timestampSource)
          .onChange(async (value) => {
            await this.plugin.updateSettingValue("timestampSource", value);
          }),
      );

    new Setting(containerEl)
      .setName("Created date from descendant files")
      .setDesc(
        "When deriving a folder's created date from descendant files, choose whether to use the oldest or newest file.",
      )
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(CREATED_MODE_OPTIONS)
          .setValue(this.plugin.settings.recursiveCreatedMode)
          .onChange(async (value) => {
            await this.plugin.updateSettingValue("recursiveCreatedMode", value);
          }),
      );

    new Setting(containerEl)
      .setName("Sort folders in reverse for Z to A")
      .setDesc(
        "Also sort folders from Z to A when sorting the file explorer by file name in reverse order.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.sortFoldersReverseAlphabetical)
          .onChange(async (value) => {
            await this.plugin.updateSettingValue("sortFoldersReverseAlphabetical", value);
          }),
      );

    new Setting(containerEl)
      .setName("Folder-specific sort")
      .setDesc(
        "Override the file explorer sort order for individual folders and their subfolders. Right-click a folder in the file explorer or add a rule here.",
      )
      .setHeading();

    const ruleEntries = this.getRuleEntries();
    if (ruleEntries.length === 0) {
      containerEl.createEl("p", {
        cls: "setting-item-description",
        text: "No folder-specific sort rules yet.",
      });
    }

    for (const [path, order] of ruleEntries) {
      new Setting(containerEl)
        .setName(path)
        .setDesc("Sorts this folder and its subfolders.")
        .addDropdown((dropdown) =>
          dropdown
            .addOptions(SORT_ORDER_OPTIONS)
            .setValue(order)
            .onChange(async (value) => {
              if (isSortOrder(value)) {
                await this.plugin.setFolderSortRule(path, value);
              }
            }),
        )
        .addExtraButton((button) =>
          button
            .setIcon("trash")
            .setTooltip("Remove rule")
            .onClick(async () => {
              await this.plugin.setFolderSortRule(path, null);
              this.refreshSettingsUi();
            }),
        );
    }

    new Setting(containerEl)
      .setName("Add folder rule")
      .setDesc("Choose a folder to give it its own sort order.")
      .addButton((button) =>
        button.setButtonText("Add rule").onClick(() => this.openFolderRuleModal()),
      );

    new Setting(containerEl)
      .setName("Refresh cached folder timestamps")
      .setDesc("Clear cached filesystem metadata and re-sort open file explorer views.")
      .addButton((button) =>
        button.setButtonText("Refresh").onClick(() => {
          this.plugin.refreshTimestamps();
          new Notice("Folder timestamps refreshed.");
        }),
      );
  }

  private getRuleEntries(): Array<[string, SortWithFoldersSettings["folderSortRules"][string]]> {
    return Object.entries(this.plugin.settings.folderSortRules).sort(([a], [b]) =>
      a.localeCompare(b),
    );
  }

  private openFolderRuleModal(): void {
    new FolderPickerModal(this.app, (folder) => {
      const folderPath = normalizeFolderPath(folder.path);
      if (folderPath === null) {
        return;
      }
      const directSortOrder = getDirectFolderSortRule(
        this.plugin.settings.folderSortRules,
        folderPath,
      );
      const inheritedRule =
        directSortOrder === undefined
          ? resolveFolderSortRule(this.plugin.settings.folderSortRules, folderPath)
          : undefined;
      new FolderSortRuleModal(this.app, {
        folderPath,
        directSortOrder,
        inheritedRule,
        onSelect: async (sortOrder) => {
          if (sortOrder !== null) {
            await this.plugin.setFolderSortRule(folderPath, sortOrder);
          } else if (directSortOrder !== undefined) {
            await this.plugin.setFolderSortRule(folderPath, null);
          }
          this.refreshSettingsUi();
        },
      }).open();
    }).open();
  }

  private refreshSettingsUi(): void {
    const tab = this as unknown as { update?: () => void };
    if (typeof tab.update === "function") {
      tab.update();
    } else {
      this.display();
    }
  }
}
