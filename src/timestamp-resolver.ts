import {
  isFileLike,
  isFolderLike,
  type AbstractFileLike,
  type AdapterStatResult,
  type SortWithFoldersSettings,
  type FolderLike,
  type TimestampMetric,
} from "./types.ts";

export interface RecursiveFolderTimestamps {
  hasFiles: boolean;
  maxMtime: number | null;
  minCtime: number | null;
  maxCtime: number | null;
}

export interface FsFolderTimestamps {
  ctime: number | null;
  mtime: number | null;
}

export interface FsStatLoaderOptions {
  stat: (normalizedPath: string) => Promise<AdapterStatResult | null>;
  normalizePath: (path: string) => string;
  onStatsUpdated: () => void;
  maxConcurrency?: number;
  debounceMs?: number;
  scheduleTimer?: (callback: () => void, delayMs: number) => number;
  cancelTimer?: (timerId: number) => void;
}

export function normalizeTimestamp(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

export function getParentPath(path: string): string | null {
  if (!path || path === "/") {
    return null;
  }
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const slashIndex = trimmed.lastIndexOf("/");
  if (slashIndex === -1) {
    return "";
  }
  return trimmed.slice(0, slashIndex);
}

function isRootPath(path: string): boolean {
  return path === "" || path === "/";
}

export class FsStatLoader {
  private readonly statFn: (normalizedPath: string) => Promise<AdapterStatResult | null>;
  private readonly normalizePathFn: (path: string) => string;
  private readonly onStatsUpdated: () => void;
  private readonly maxConcurrency: number;
  private readonly debounceMs: number;
  private readonly scheduleTimer: (callback: () => void, delayMs: number) => number;
  private readonly cancelTimer: (timerId: number) => void;

  private readonly cache = new Map<string, FsFolderTimestamps>();
  private readonly pendingQueue: string[] = [];
  private readonly pendingSet = new Set<string>();
  private readonly inFlight = new Set<string>();
  private readonly invalidatedInFlight = new Set<string>();
  private readonly requeueAfterInFlight = new Set<string>();

  private activeWorkers = 0;
  private generation = 0;
  private disposed = false;
  private notifyTimerId: number | null = null;

  constructor(options: FsStatLoaderOptions) {
    this.statFn = options.stat;
    this.normalizePathFn = options.normalizePath;
    this.onStatsUpdated = options.onStatsUpdated;
    this.maxConcurrency = Math.max(1, options.maxConcurrency ?? 8);
    this.debounceMs = Math.max(0, options.debounceMs ?? 100);
    this.scheduleTimer =
      options.scheduleTimer ?? ((cb, ms) => window.setTimeout(cb, ms));
    this.cancelTimer =
      options.cancelTimer ?? ((id) => window.clearTimeout(id));
  }

  getCached(path: string): FsFolderTimestamps | undefined {
    const key = this.toCacheKey(path);
    if (key === null) {
      return undefined;
    }
    return this.cache.get(key);
  }

  request(path: string): void {
    if (this.disposed) {
      return;
    }
    const key = this.toCacheKey(path);
    if (key === null || this.cache.has(key) || this.pendingSet.has(key)) {
      return;
    }
    if (this.inFlight.has(key)) {
      if (this.invalidatedInFlight.has(key)) {
        this.requeueAfterInFlight.add(key);
      }
      return;
    }
    this.pendingSet.add(key);
    this.pendingQueue.push(key);
    this.pumpQueue();
  }

  invalidatePath(path: string): void {
    const key = this.toCacheKey(path);
    if (key === null) {
      return;
    }
    this.cache.delete(key);
    this.removeFromPending(key);
    if (this.inFlight.has(key)) {
      this.invalidatedInFlight.add(key);
    }
  }

  invalidateSubtree(folderPath: string): void {
    const key = this.toCacheKey(folderPath);
    if (key === null) {
      this.clear();
      return;
    }
    const prefix = `${key}/`;
    for (const cachedKey of Array.from(this.cache.keys())) {
      if (cachedKey === key || cachedKey.startsWith(prefix)) {
        this.cache.delete(cachedKey);
      }
    }
    for (let i = this.pendingQueue.length - 1; i >= 0; i--) {
      const queued = this.pendingQueue[i];
      if (queued === key || queued.startsWith(prefix)) {
        this.pendingQueue.splice(i, 1);
        this.pendingSet.delete(queued);
      }
    }
    for (const activeKey of this.inFlight) {
      if (activeKey === key || activeKey.startsWith(prefix)) {
        this.invalidatedInFlight.add(activeKey);
      }
    }
  }

  clear(): void {
    this.generation += 1;
    this.cache.clear();
    this.pendingQueue.length = 0;
    this.pendingSet.clear();
    this.inFlight.clear();
    this.invalidatedInFlight.clear();
    this.requeueAfterInFlight.clear();
    if (this.notifyTimerId !== null) {
      this.cancelTimer(this.notifyTimerId);
      this.notifyTimerId = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
  }

  private toCacheKey(path: string): string | null {
    if (isRootPath(path)) {
      return null;
    }
    const normalized = this.normalizePathFn(path);
    if (isRootPath(normalized)) {
      return null;
    }
    return normalized;
  }

  private removeFromPending(key: string): void {
    if (!this.pendingSet.delete(key)) {
      return;
    }
    const index = this.pendingQueue.indexOf(key);
    if (index !== -1) {
      this.pendingQueue.splice(index, 1);
    }
  }

  private pumpQueue(): void {
    while (
      !this.disposed &&
      this.activeWorkers < this.maxConcurrency &&
      this.pendingQueue.length > 0
    ) {
      const nextKey = this.pendingQueue.shift();
      if (nextKey === undefined) {
        break;
      }
      this.pendingSet.delete(nextKey);
      this.inFlight.add(nextKey);
      this.activeWorkers += 1;
      void this.runWorker(nextKey, this.generation);
    }
  }

  private async runWorker(key: string, workerGeneration: number): Promise<void> {
    let result: AdapterStatResult | null = null;
    try {
      result = await this.statFn(key);
    } catch {
      result = null;
    } finally {
      this.activeWorkers -= 1;
      this.inFlight.delete(key);
    }

    const wasInvalidated = this.invalidatedInFlight.delete(key);
    const shouldRequeue = this.requeueAfterInFlight.delete(key);
    if (this.disposed || workerGeneration !== this.generation || wasInvalidated) {
      if (!this.disposed && workerGeneration === this.generation && wasInvalidated && shouldRequeue) {
        if (!this.cache.has(key) && !this.pendingSet.has(key)) {
          this.pendingSet.add(key);
          this.pendingQueue.push(key);
        }
      }
      this.pumpQueue();
      return;
    }

    const parsed: FsFolderTimestamps =
      result && result.type === "folder"
        ? {
            ctime: normalizeTimestamp(result.ctime),
            mtime: normalizeTimestamp(result.mtime),
          }
        : { ctime: null, mtime: null };

    const previous = this.cache.get(key);
    this.cache.set(key, parsed);

    const hasUsefulUpdate =
      previous === undefined
        ? parsed.ctime !== null || parsed.mtime !== null
        : previous.ctime !== parsed.ctime || previous.mtime !== parsed.mtime;

    if (hasUsefulUpdate) {
      this.scheduleNotify();
    }

    this.pumpQueue();
  }

  private scheduleNotify(): void {
    if (this.disposed) {
      return;
    }
    if (this.notifyTimerId !== null) {
      this.cancelTimer(this.notifyTimerId);
    }
    this.notifyTimerId = this.scheduleTimer(() => {
      this.notifyTimerId = null;
      if (!this.disposed) {
        this.onStatsUpdated();
      }
    }, this.debounceMs);
  }
}

export class FolderTimestampResolver {
  private readonly recursiveCache = new Map<string, RecursiveFolderTimestamps>();
  private readonly fsLoader: FsStatLoader;

  constructor(fsLoader: FsStatLoader) {
    this.fsLoader = fsLoader;
  }

  clearRecursiveCache(): void {
    this.recursiveCache.clear();
  }

  clearAll(): void {
    this.recursiveCache.clear();
    this.fsLoader.clear();
  }

  dispose(): void {
    this.recursiveCache.clear();
    this.fsLoader.dispose();
  }

  onCreate(file: AbstractFileLike): void {
    const isFolder = isFolderLike(file);
    if (isFolder) {
      this.recursiveCache.delete(file.path);
      this.fsLoader.invalidatePath(file.path);
    }
    this.invalidateRecursiveAncestors(file.path);
    const parentPath = file.parent ? file.parent.path : getParentPath(file.path);
    if (parentPath !== null) {
      this.fsLoader.invalidatePath(parentPath);
    }
  }

  onDelete(file: AbstractFileLike): void {
    const isFolder = isFolderLike(file);
    if (isFolder) {
      this.invalidateRecursiveSubtree(file.path);
      this.fsLoader.invalidateSubtree(file.path);
    }
    this.invalidateRecursiveAncestors(file.path);
    const parentPath = file.parent ? file.parent.path : getParentPath(file.path);
    if (parentPath !== null) {
      this.fsLoader.invalidatePath(parentPath);
    }
  }

  onRename(file: AbstractFileLike, oldPath: string): void {
    const isFolder = isFolderLike(file);
    if (isFolder) {
      this.invalidateRecursiveSubtree(oldPath);
      this.invalidateRecursiveSubtree(file.path);
      this.fsLoader.invalidateSubtree(oldPath);
      this.fsLoader.invalidateSubtree(file.path);
    }
    this.invalidateRecursiveAncestors(oldPath);
    this.invalidateRecursiveAncestors(file.path);

    const oldParentPath = getParentPath(oldPath);
    if (oldParentPath !== null) {
      this.fsLoader.invalidatePath(oldParentPath);
    }
    const newParentPath = file.parent ? file.parent.path : getParentPath(file.path);
    if (newParentPath !== null) {
      this.fsLoader.invalidatePath(newParentPath);
    }
  }

  onModify(file: AbstractFileLike): void {
    this.invalidateRecursiveAncestors(file.path);
  }

  getRecursiveStats(
    folder: FolderLike,
    visiting: Set<string> = new Set(),
  ): RecursiveFolderTimestamps {
    const cached = this.recursiveCache.get(folder.path);
    if (cached) {
      return cached;
    }

    if (visiting.has(folder.path)) {
      return { hasFiles: false, maxMtime: null, minCtime: null, maxCtime: null };
    }
    visiting.add(folder.path);

    let hasFiles = false;
    let maxMtime: number | null = null;
    let minCtime: number | null = null;
    let maxCtime: number | null = null;

    for (const child of folder.children) {
      if (isFolderLike(child)) {
        const sub = this.getRecursiveStats(child, visiting);
        if (sub.hasFiles) {
          hasFiles = true;
        }
        if (sub.maxMtime !== null && (maxMtime === null || sub.maxMtime > maxMtime)) {
          maxMtime = sub.maxMtime;
        }
        if (sub.minCtime !== null && (minCtime === null || sub.minCtime < minCtime)) {
          minCtime = sub.minCtime;
        }
        if (sub.maxCtime !== null && (maxCtime === null || sub.maxCtime > maxCtime)) {
          maxCtime = sub.maxCtime;
        }
      } else if (isFileLike(child)) {
        hasFiles = true;
        const mtime = normalizeTimestamp(child.stat?.mtime);
        const ctime = normalizeTimestamp(child.stat?.ctime);
        if (mtime !== null && (maxMtime === null || mtime > maxMtime)) {
          maxMtime = mtime;
        }
        if (ctime !== null) {
          if (minCtime === null || ctime < minCtime) {
            minCtime = ctime;
          }
          if (maxCtime === null || ctime > maxCtime) {
            maxCtime = ctime;
          }
        }
      }
    }

    visiting.delete(folder.path);

    const stats: RecursiveFolderTimestamps = {
      hasFiles,
      maxMtime,
      minCtime,
      maxCtime,
    };
    this.recursiveCache.set(folder.path, stats);
    return stats;
  }

  resolveFolderTimestamp(
    folder: FolderLike,
    metric: TimestampMetric,
    settings: SortWithFoldersSettings,
  ): number | null {
    const getRecursiveValue = (): number | null => {
      const stats = this.getRecursiveStats(folder);
      if (metric === "mtime") {
        return stats.maxMtime;
      }
      return settings.recursiveCreatedMode === "latest"
        ? stats.maxCtime
        : stats.minCtime;
    };

    const getFsValue = (): number | null => {
      if (folder.isRoot?.() || isRootPath(folder.path)) {
        return null;
      }
      const cached = this.fsLoader.getCached(folder.path);
      if (cached === undefined) {
        this.fsLoader.request(folder.path);
        return null;
      }
      return metric === "mtime" ? cached.mtime : cached.ctime;
    };

    if (settings.timestampSource === "recursive") {
      const recursiveValue = getRecursiveValue();
      if (recursiveValue !== null) {
        return recursiveValue;
      }
      return getFsValue();
    }

    if (settings.timestampSource === "hybrid") {
      if (metric === "mtime") {
        const recursiveValue = getRecursiveValue();
        if (recursiveValue !== null) {
          return recursiveValue;
        }
        return getFsValue();
      }
      const fsValue = getFsValue();
      if (fsValue !== null) {
        return fsValue;
      }
      return getRecursiveValue();
    }

    // "filesystem"
    const fsValue = getFsValue();
    if (fsValue !== null) {
      return fsValue;
    }
    return getRecursiveValue();
  }

  resolveItemTimestamp(
    item: AbstractFileLike,
    metric: TimestampMetric,
    settings: SortWithFoldersSettings,
  ): number | null {
    if (isFolderLike(item)) {
      return this.resolveFolderTimestamp(item, metric, settings);
    }
    if (isFileLike(item)) {
      return normalizeTimestamp(metric === "mtime" ? item.stat?.mtime : item.stat?.ctime);
    }
    return null;
  }

  private invalidateRecursiveAncestors(path: string): void {
    let current = getParentPath(path);
    while (current !== null) {
      this.recursiveCache.delete(current);
      current = getParentPath(current);
    }
  }

  private invalidateRecursiveSubtree(folderPath: string): void {
    if (isRootPath(folderPath)) {
      this.recursiveCache.clear();
      return;
    }
    const prefix = `${folderPath}/`;
    for (const cachedKey of Array.from(this.recursiveCache.keys())) {
      if (cachedKey === folderPath || cachedKey.startsWith(prefix)) {
        this.recursiveCache.delete(cachedKey);
      }
    }
  }
}
