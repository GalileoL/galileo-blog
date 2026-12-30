import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import path from "node:path";
import * as crypto from "node:crypto";
import { pipeline } from "node:stream/promises";

import {
  DEFAULT_CHUNK_SIZE,
  MAX_UPLOAD_SIZE,
  USER_QUOTA_BYTES,
} from "../lib/config.js";
import {
  MERGE_SUFFIX,
  ensureDir,
  sanitizeFileName,
  getUserDirs,
  writeJsonAtomic,
  dirSize,
} from "../lib/storage.js";
import { getUserSemaphore, globalSemaphore } from "../lib/concurrency.js";
import { withFilelock } from "../lib/locks.js";
import { makeSha256 } from "../lib/hash.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;

// the upload client reads "error", the rest of the api uses "message"
const fail = (res, status, error, details = {}) =>
  res.status(status).json({ message: error, error, ...details });

const httpError = (status, message) =>
  Object.assign(new Error(message), { status });

// write source to a new file. The file is opened first: a stream destroyed while
// still opening would create the file after the caller has cleaned up
const writeNewFile = async (filePath, source) => {
  const file = await fsp.open(filePath, "wx");
  await pipeline(source, file.createWriteStream());
};

// error message for an invalid file description, or null
const checkFileInfo = ({ filename, size, overallHash }) => {
  if (typeof filename !== "string" || !filename.trim()) {
    return "Invalid request: filename is required";
  }
  if (!Number.isSafeInteger(size) || size <= 0) {
    return "Invalid request: size must be a positive integer";
  }
  if (typeof overallHash !== "string" || !SHA256.test(overallHash)) {
    return "Invalid request: overallHash must be a lowercase SHA-256 hex";
  }
  return null;
};

const fileUrl = (userId, finalName) =>
  `/files/${userId}/${encodeURIComponent(finalName)}`;

const usedBytes = async ({ userTmp, userFiles }) =>
  (await dirSize(userTmp)) + (await dirSize(userFiles));

const readMeta = async (dir) =>
  JSON.parse(await fsp.readFile(path.join(dir, "meta.json"), "utf8"));

const listParts = async (dir) =>
  (await fsp.readdir(dir))
    .filter((f) => f.endsWith(".part"))
    .map((f) => parseInt(f.split(".")[0], 10))
    .sort((a, b) => a - b);

// every part is chunkSize long, except the last one
const partSize = ({ size, chunkSize }, index) =>
  Math.min(chunkSize, size - index * chunkSize);

// router.param: the id becomes a directory name, so only allow a UUID
export const validateUploadId = (req, res, next, id) => {
  if (!UUID.test(id)) {
    return fail(res, 400, "Invalid upload id");
  }
  next();
};

// A: check fast pass
export const checkFastPass = async (req, res) => {
  const { userId } = req;
  const { filename, size, overallHash } = req.body || {};
  const invalid = checkFileInfo({ filename, size, overallHash });
  if (invalid) {
    return fail(res, 400, invalid);
  }

  const { userFiles } = getUserDirs(userId);
  const finalName = `${overallHash}__${sanitizeFileName(filename)}`;
  const stat = await fsp
    .stat(path.join(userFiles, finalName))
    .catch(() => null);
  if (stat?.size === size) {
    return fail(res, 409, "File already exists", {
      exists: true,
      url: fileUrl(userId, finalName),
    });
  }

  res.json({ error: "File does not exist", exists: false });
};

// B: init upload
export const initUpload = async (req, res) => {
  const { userId } = req;
  const { filename, size, mime, overallHash } = req.body || {};
  const invalid = checkFileInfo({ filename, size, overallHash });
  if (invalid) {
    return fail(res, 400, invalid);
  }
  if (size > MAX_UPLOAD_SIZE) {
    return fail(res, 413, "File size exceeds maximum limit", {
      limit: MAX_UPLOAD_SIZE,
    });
  }

  // if current usage and new file size exceeds quota, return error
  const dirs = getUserDirs(userId);
  const used = await usedBytes(dirs);
  if (used + size > USER_QUOTA_BYTES) {
    return fail(res, 403, "User quota exceeded", {
      used,
      quota: USER_QUOTA_BYTES,
    });
  }

  //   create upload session, uuid
  const uploadId = crypto.randomUUID();
  const dir = path.join(dirs.userTmp, uploadId);
  await ensureDir(dir);

  await writeJsonAtomic(path.join(dir, "meta.json"), {
    userId,
    filename,
    safeName: sanitizeFileName(filename),
    size,
    mime,
    chunkSize: DEFAULT_CHUNK_SIZE,
    overallHash,
    ts: Date.now(),
  });
  res.json({ uploadId, chunkSize: DEFAULT_CHUNK_SIZE });
};

// c: get chunks that already uploaded
export const getStatus = async (req, res) => {
  const dir = path.join(getUserDirs(req.userId).userTmp, req.params.id);
  try {
    res.json({ uploaded: await listParts(dir) });
  } catch (error) {
    fail(res, 404, "Upload session not found");
  }
};

// d: upload chunk (binary stream + concurrency control + size limit + idempotency)
export const uploadChunk = async (req, res) => {
  // user first: a user waiting for their own slots must not hold a global one
  await getUserSemaphore(req.userId).run(() =>
    globalSemaphore.run(() => receiveChunk(req, res))
  );
};

const receiveChunk = async (req, res) => {
  // the client may have left while waiting for a slot
  if (req.socket.destroyed) return;

  const dirs = getUserDirs(req.userId);
  const dir = path.join(dirs.userTmp, req.params.id);
  const expectedHash = String(req.query.hash || "").trim();

  let meta;
  try {
    meta = await readMeta(dir);
  } catch (error) {
    return fail(res, 404, "Upload session not found");
  }

  const index = /^\d+$/.test(req.query.index) ? Number(req.query.index) : NaN;
  if (!(index < Math.ceil(meta.size / meta.chunkSize))) {
    return fail(res, 400, "Invalid chunk index");
  }

  //   if the part already exists, return dedup response
  const partPath = path.join(dir, `${index}.part`);
  if (fs.existsSync(partPath)) {
    return res.json({ ok: true, dedup: true });
  }

  const expectedSize = partSize(meta, index);
  if (Number(req.headers["content-length"]) > expectedSize) {
    return fail(res, 413, "Chunk too large", { limit: expectedSize });
  }

  //    quota fallback (sessions opened in parallel can add up)
  const used = await usedBytes(dirs);
  if (used > USER_QUOTA_BYTES) {
    return fail(res, 403, "User quota exceeded", {
      used,
      quota: USER_QUOTA_BYTES,
    });
  }

  const hasher = makeSha256();
  let written = 0;
  // destroyOnReturn: false keeps the connection open, so an error can be sent
  const readBody = async function* () {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      written += chunk.length;
      if (written > expectedSize) throw httpError(413, "Chunk too large");
      hasher.update(chunk);
      yield chunk;
    }
  };

  // unique name, so a retry never collides with an aborted request
  const tmpPath = `${partPath}.${crypto.randomUUID()}.tmp`;
  try {
    //   update timestamps, in case of clean up in mistake
    await writeJsonAtomic(path.join(dir, "meta.json"), {
      ...meta,
      ts: Date.now(),
    });
    await writeNewFile(tmpPath, readBody);

    const digest = hasher.digest();
    if (expectedHash && digest !== expectedHash) {
      await fsp.rm(tmpPath, { force: true });
      return fail(res, 400, "Hash mismatch", {
        expected: expectedHash,
        got: digest,
      });
    }
    if (written !== expectedSize) {
      throw httpError(400, "Chunk size mismatch");
    }
    await fsp.rename(tmpPath, partPath);
    res.json({ ok: true, hash: digest });
  } catch (error) {
    await fsp.rm(tmpPath, { force: true });
    if (req.socket.destroyed) return; // aborted by the client

    req.resume(); // skip the rest of the body
    if (error.status) {
      return fail(res, error.status, error.message);
    }
    console.error("Error saving chunk:", error);
    fail(res, 500, "Chunk upload failed");
  }
};

// Complete merge (lock + all chunks present + double verification + cleanup)
export const completeMerge = async (req, res) => {
  const { userTmp, userFiles } = getUserDirs(req.userId);
  const dir = path.join(userTmp, req.params.id);

  let meta;
  try {
    meta = await readMeta(dir);
  } catch (error) {
    return fail(res, 404, "Upload id not found");
  }

  try {
    await ensureDir(userFiles);
    const result = await withFilelock(path.join(dir, ".merge.lock"), () =>
      mergeParts(dir, userFiles, meta)
    );
    if (result.error) {
      return fail(res, 400, result.error, result);
    }

    // the file is in place, leftovers are removed by the sweep if this fails
    await fsp
      .rm(dir, { recursive: true, force: true })
      .catch((error) => console.error("Error removing upload:", error));
    res.json(result);
  } catch (error) {
    if (error.status) {
      return fail(res, error.status, error.message);
    }
    console.error("Error merging upload:", error);
    fail(res, 500, "merge failed");
  }
};

// returns the response body, with an "error" field if the upload is invalid
const mergeParts = async (dir, userFiles, meta) => {
  const { userId, safeName, size, overallHash, chunkSize } = meta;
  const finalName = `${overallHash}__${safeName}`;
  const finalPath = path.join(userFiles, finalName);
  const url = fileUrl(userId, finalName);

  if (fs.existsSync(finalPath)) {
    const stat = await fsp.stat(finalPath);
    return { already: true, size: stat.size, url };
  }

  //  chunk manifest and verification
  const parts = await listParts(dir);
  const expectedParts = Math.ceil(size / chunkSize);
  if (
    parts.length !== expectedParts ||
    parts[0] !== 0 ||
    parts.at(-1) !== expectedParts - 1
  ) {
    return { error: "parts missing or index gap", expectedParts, parts };
  }

  //   combine and total hash
  const totalHasher = makeSha256();
  let written = 0;
  const readParts = async function* () {
    for (const idx of parts) {
      for await (const buf of fs.createReadStream(
        path.join(dir, `${idx}.part`),
        { highWaterMark: 2 * 1024 * 1024 }
      )) {
        written += buf.length;
        totalHasher.update(buf);
        yield buf;
      }
    }
  };

  // merge next to the parts, only a verified file is moved to userFiles
  const mergePath = path.join(dir, `${crypto.randomUUID()}${MERGE_SUFFIX}`);
  try {
    await writeNewFile(mergePath, readParts);
    const totalHash = totalHasher.digest();

    if (written !== size || totalHash !== overallHash) {
      return {
        error: "final file invalid",
        got: { size: written, hash: totalHash },
        expect: { size, hash: overallHash },
      };
    }

    await fsp.rename(mergePath, finalPath);
    return { ok: true, url, size, hash: totalHash };
  } finally {
    await fsp.rm(mergePath, { force: true });
  }
};
