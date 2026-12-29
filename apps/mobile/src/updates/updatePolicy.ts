/** Between two questions to the update service while the app stays open. */
export const CHECK_INTERVAL_MS = 30 * 60 * 1000;

export type UpdateSource = {
  check: () => Promise<{ isAvailable: boolean; isRollBackToEmbedded?: boolean }>;
  download: () => Promise<unknown>;
};

/**
 * Asks for a new version and downloads it, nothing else. It has no way to restart the app: the
 * update applies at the next launch. Any failure (no network, service down) is silent and retried.
 */
export function createUpdateDownloader(source: UpdateSource, now: () => number = Date.now) {
  // The library already asks once at launch.
  let lastCheckAt = now();
  let running = false;
  return async function run(): Promise<boolean> {
    if (running || now() - lastCheckAt < CHECK_INTERVAL_MS) return false;
    running = true;
    lastCheckAt = now();
    try {
      const found = await source.check();
      if (!found.isAvailable && !found.isRollBackToEmbedded) return false;
      await source.download();
      return true;
    } catch {
      return false;
    } finally {
      running = false;
    }
  };
}
