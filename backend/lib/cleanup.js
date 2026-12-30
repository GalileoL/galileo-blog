import * as fsp from "node:fs/promises";
import path from "node:path";
import { TMP_DIR, ensureDir } from "./storage.js";
import { TMP_EXPIRE_MS } from "./config.js";
import { isLocked, withLock } from "./locks.js";

// last activity of an upload session
const lastActive = async (uploadPath) => {
  try {
    const metaPath = path.join(uploadPath, "meta.json");
    return JSON.parse(await fsp.readFile(metaPath, "utf-8")).ts || 0;
  } catch (error) {
    // no usable meta.json, the session may have just been created
    return (await fsp.stat(uploadPath)).mtimeMs;
  }
};

export const sweepTmp = async () => {
  try {
    await ensureDir(TMP_DIR);
    const users = await fsp.readdir(TMP_DIR);
    const now = Date.now();
    for (const userId of users) {
      const userTmp = path.join(TMP_DIR, userId);
      let uploads = [];
      try {
        uploads = await fsp.readdir(userTmp);
      } catch (error) {
        continue;
      }

      for (const uploadId of uploads) {
        const uploadPath = path.join(userTmp, uploadId);
        if (isLocked(uploadPath)) continue; // being merged
        try {
          if (now - (await lastActive(uploadPath)) > TMP_EXPIRE_MS) {
            await withLock(uploadPath, () =>
              fsp.rm(uploadPath, { recursive: true, force: true })
            );
          }
        } catch (error) {
          console.error("Error sweeping upload:", uploadPath, error);
        }
      }
    }
  } catch (error) {
    console.error("Error sweeping temporary directories:", error);
  }
};

export const scheduleSweep = () => {
  setInterval(sweepTmp, 60 * 60 * 1000);
};
