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

export const ensureDir = (p) => fsp.mkdir(p, { recursive: true });

export const sanitizeFileName = (name) => {
  const safe = path.basename(name).replace(/[\\/\x00-\x1f]/g, "_");
  // file systems allow 255 bytes, leave room for the hash prefix.
  // Keep the end, so the extension stays
  const bytes = Buffer.from(safe);
  let start = Math.max(0, bytes.length - 180);
  while ((bytes[start] & 0xc0) === 0x80) start++; // not inside a character
  return bytes.toString("utf8", start);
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
    if (error.code === "ENOENT") return 0;
    throw error; // don't report used space as free
  }
  for (const element of entries) {
    const p = path.join(dir, element.name);
    if (element.isDirectory()) {
      total += await dirSize(p);
    } else {
      try {
        const stats = await fsp.stat(p);
        total += stats.size;
      } catch (error) {}
    }
  }
  return total;
};
