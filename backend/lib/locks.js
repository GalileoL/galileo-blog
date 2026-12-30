import * as fsp from "node:fs/promises";

// the holder refreshes the lock file, so an older one was left by a crash
const STALE_MS = 30 * 1000;

const openLock = async (lockPath, canRetry = true) => {
  try {
    // get handle, "w" means write, "x" means exclusive
    return await fsp.open(lockPath, "wx");
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;

    const stat = await fsp.stat(lockPath).catch(() => null);
    if (canRetry && stat && Date.now() - stat.mtimeMs > STALE_MS) {
      await fsp.rm(lockPath, { force: true });
      return openLock(lockPath, false);
    }
    const err = new Error("locked");
    err.status = 409;
    throw err;
  }
};

export const withFilelock = async (lockPath, fn) => {
  const handle = await openLock(lockPath);
  const heartbeat = setInterval(() => {
    const now = new Date();
    handle.utimes(now, now).catch(() => {});
  }, STALE_MS / 3);
  try {
    return await fn();
  } finally {
    // release the lock
    clearInterval(heartbeat);
    await handle.close().catch(() => {});
    await fsp.rm(lockPath, { force: true }).catch(() => {});
  }
};
