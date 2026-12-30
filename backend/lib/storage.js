import * as fsp from "node:fs/promises";
import * as crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = path.resolve(
  process.env.STORAGE_DIR || path.join(__dirname, "..", "storage")
);
export const TMP_DIR = path.join(DATA_DIR, "tmp");
export const FILES_DIR = path.join(DATA_DIR, "files");

// a merge in progress, not counted in the quota (its parts already are)
export const MERGE_SUFFIX = ".merge";

export const ensureDir = (p) => fsp.mkdir(p, { recursive: true });

export const sanitizeFileName = (name) => {
  let safe = path.basename(name).replace(/[\\/\x00-\x1f]/g, "_");
  // file systems allow 255 bytes, leave room for the hash prefix. Cut the
  // start by code point, so the extension stays
  while (Buffer.byteLength(safe) > 180) {
    safe = [...safe].slice(1).join("");
  }
  return safe;
};

export const getUserDirs = (userId) => {
  if (!/^[\w-]+$/.test(userId)) {
    throw new Error("Unexpected user id format");
  }
  return {
    userTmp: path.join(TMP_DIR, userId),
    userFiles: path.join(FILES_DIR, userId),
  };
};

// write then rename, so readers never see a half written file
export const writeJsonAtomic = async (filePath, data) => {
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    await fsp.writeFile(tmpPath, JSON.stringify(data, null, 2));
    await fsp.rename(tmpPath, filePath);
  } catch (error) {
    await fsp.rm(tmpPath, { force: true });
    throw error;
  }
};

export const dirSize = async (dir) => {
  let total = 0;
  let entries = [];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch (error) {
    return 0;
  }
  for (const element of entries) {
    const p = path.join(dir, element.name);
    if (element.isDirectory()) {
      total += await dirSize(p);
    } else if (!element.name.endsWith(MERGE_SUFFIX)) {
      try {
        const stats = await fsp.stat(p);
        total += stats.size;
      } catch (error) {}
    }
  }
  return total;
};
