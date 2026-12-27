import { App, FuzzySuggestModal, Modal, Setting, TFolder } from "obsidian";
import {
  normalizeFolderPath,
  SORT_ORDER_LABELS,
  SORT_ORDERS,
  type ResolvedFolderSortRule,
} from "./folder-sort-rules.ts";
import type { SortOrder } from "./types.ts";

const INHERIT_VALUE = "__inherit__";

export interface FolderSortRuleModalOptions {
  folderPath: string;
  directSortOrder?: SortOrder;
  inheritedRule?: ResolvedFolderSortRule;
  onSelect: (sortOrder: SortOrder | null) => void | Promise<void>;
}

export class FolderSortRuleModal extends Modal {
  private readonly options: FolderSortRuleModalOptions;
  private selectedValue: string;

  constructor(app: App, options: FolderSortRuleModalOptions) {
    super(app);
    this.options = options;
    this.selectedValue = options.directSortOrder ?? INHERIT_VALUE;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.titleEl.setText("Folder-specific sort");

    contentEl.createEl("p", {
      text: `Sort order for "${this.options.folderPath}" and its subfolders. This overrides the file explorer sort menu.`,
    });

    if (
      this.options.directSortOrder === undefined &&
      this.options.inheritedRule !== undefined
    ) {
      const inherited = this.options.inheritedRule;
      contentEl.createEl("p", {
        cls: "setting-item-description",
        text: `Currently inherits "${inherited.path}" (${SORT_ORDER_LABELS[inherited.sortOrder]}).`,
      });
    }

    new Setting(contentEl).setName("Sort order").addDropdown((dropdown) => {
      dropdown.addOption(INHERIT_VALUE, "Use file explorer sort");
      for (const sortOrder of SORT_ORDERS) {
        dropdown.addOption(sortOrder, SORT_ORDER_LABELS[sortOrder]);
      }
      dropdown.setValue(this.selectedValue);
      dropdown.onChange((value) => {
        this.selectedValue = value;
      });
    });

    new Setting(contentEl)
      .addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((button) =>
        button
          .setButtonText("Apply")
          .setCta()
          .onClick(() => {
            const value = this.selectedValue;
            this.close();
            void this.options.onSelect(
              value === INHERIT_VALUE ? null : (value as SortOrder),
            );
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class FolderPickerModal extends FuzzySuggestModal<TFolder> {
  private readonly onChoose: (folder: TFolder) => void;

  constructor(app: App, onChoose: (folder: TFolder) => void) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder("Choose a folder to give it its own sort order");
  }

  getItems(): TFolder[] {
    return this.app.vault
      .getAllLoadedFiles()
      .filter(
        (file): file is TFolder =>
          file instanceof TFolder && normalizeFolderPath(file.path) !== null,
      );
  }

  getItemText(folder: TFolder): string {
    return normalizeFolderPath(folder.path) ?? folder.name;
  }

  onChooseItem(folder: TFolder): void {
    this.onChoose(folder);
  }
}
