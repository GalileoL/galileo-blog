import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import path from "node:path";
import * as crypto from "node:crypto";
import { pipeline } from "node:stream/promises";

import {
  DEFAULT_CHUNK_SIZE,
  MAX_OPEN_UPLOADS,
  MAX_UPLOAD_SIZE,
  TMP_EXPIRE_MS,
  USER_QUOTA_BYTES,
} from "../lib/config.js";
import {
  ensureDir,
  sanitizeFileName,
  getUserDirs,
  writeJsonAtomic,
  dirSize,
} from "../lib/storage.js";
import { runLimited, runQuotaCheck } from "../lib/concurrency.js";
import { isLocked, withLock } from "../lib/locks.js";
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
  if (filename.length > 1000) {
    return "Invalid request: filename is too long";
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

const readMeta = async (dir) =>
  JSON.parse(await fsp.readFile(path.join(dir, "meta.json"), "utf8"));

const isExpired = (meta) => Date.now() - meta.ts > TMP_EXPIRE_MS;

// unfinished uploads of a user: [{ id, dir, meta }]. MAX_OPEN_UPLOADS keeps
// this short
const listSessions = async (userTmp) => {
  const entries = await fsp
    .readdir(userTmp, { withFileTypes: true })
    .catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
  // skip stray files such as .DS_Store
  const ids = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  const sessions = await Promise.all(
    ids.map(async (id) => {
      const dir = path.join(userTmp, id);
      // no meta.json: just created or just removed. Any other error must not
      // hide the space this upload has reserved
      const meta = await readMeta(dir).catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      return { id, dir, meta };
    })
  );
  return sessions.filter(({ meta }) => meta);
};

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

  await runQuotaCheck(userId, () =>
    openSession(res, userId, { filename, size, mime, overallHash })
  );
};

const openSession = async (res, userId, { filename, size, mime, overallHash }) => {
  const { userTmp, userFiles } = getUserDirs(userId);
  const safeName = sanitizeFileName(filename);

  // published since the client checked
  const finalName = `${overallHash}__${safeName}`;
  const published = await fsp
    .stat(path.join(userFiles, finalName))
    .catch(() => null);
  if (published?.size === size) {
    return fail(res, 409, "File already exists", {
      exists: true,
      url: fileUrl(userId, finalName),
    });
  }

  const sessions = [];
  for (const session of await listSessions(userTmp)) {
    const { dir, meta } = session;
    if (isExpired(meta) && !isLocked(dir)) {
      // don't let it hold space until the next sweep
      await withLock(dir, () => fsp.rm(dir, { recursive: true, force: true }));
    } else {
      sessions.push(session);
    }
  }

  // continue an interrupted upload of the same file
  const previous = sessions.find(
    ({ meta }) =>
      meta.overallHash === overallHash &&
      meta.size === size &&
      meta.safeName === safeName
  );
  if (previous) {
    const { id, dir, meta } = previous;
    const completing = () =>
      fail(res, 409, "This file is being completed, try again later");
    if (isLocked(dir)) return completing();
    const resumed = await writeJsonAtomic(path.join(dir, "meta.json"), {
      ...meta,
      ts: Date.now(),
    }).then(
      () => true,
      () => false // just finished or removed, start over
    );
    if (isLocked(dir)) return completing(); // started during the write
    if (resumed) {
      return res.json({ uploadId: id, chunkSize: meta.chunkSize });
    }
  }

  if (sessions.length >= MAX_OPEN_UPLOADS) {
    return fail(res, 429, "Too many unfinished uploads", {
      limit: MAX_OPEN_UPLOADS,
    });
  }

  // a session reserves its full size, so parallel uploads can't exceed the quota
  const reserved = sessions.reduce((sum, { meta }) => sum + meta.size, 0);
  const used = reserved + (await dirSize(userFiles));
  if (used + size > USER_QUOTA_BYTES) {
    return fail(res, 403, "User quota exceeded", {
      used,
      quota: USER_QUOTA_BYTES,
    });
  }

  //   create upload session, uuid
  const uploadId = crypto.randomUUID();
  const dir = path.join(userTmp, uploadId);
  await ensureDir(dir);

  await writeJsonAtomic(path.join(dir, "meta.json"), {
    userId,
    safeName,
    size,
    mime: typeof mime === "string" ? mime.slice(0, 100) : undefined,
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
  await runLimited(req.userId, () => receiveChunk(req, res));
};

const receiveChunk = async (req, res) => {
  // the client may have left while waiting for a slot
  if (req.socket.destroyed) return;

  const dir = path.join(getUserDirs(req.userId).userTmp, req.params.id);
  const expectedHash = String(req.query.hash || "").trim();

  let meta;
  try {
    meta = await readMeta(dir);
  } catch (error) {
    return fail(res, 404, "Upload session not found");
  }
  // it can be removed at any moment, so don't revive it
  if (isExpired(meta)) {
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
    // check and rename in one step: the first accepted part is never replaced
    if (fs.existsSync(partPath)) {
      await fsp.rm(tmpPath, { force: true });
      return res.json({ ok: true, dedup: true });
    }
    fs.renameSync(tmpPath, partPath);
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
  const { userTmp } = getUserDirs(req.userId);
  const dir = path.join(userTmp, req.params.id);
  try {
    // the lock also keeps the sweep away from this upload
    await withLock(dir, () =>
      runLimited(req.userId, () => finishUpload(req, res, dir))
    );
  } catch (error) {
    if (error.status) {
      return fail(res, error.status, error.message);
    }
    console.error("Error merging upload:", error);
    fail(res, 500, "merge failed");
  }
};

const finishUpload = async (req, res, dir) => {
  let meta;
  try {
    meta = await readMeta(dir);
  } catch (error) {
    return fail(res, 404, "Upload id not found");
  }

  const { userFiles } = getUserDirs(req.userId);
  await ensureDir(userFiles);
  const result = await mergeParts(dir, userFiles, meta);

  // a finished upload is in place, and a corrupt one must not be resumed.
  // Leftovers are removed by the sweep if this fails
  if (!result.error || result.corrupt) {
    await fsp
      .rm(dir, { recursive: true, force: true })
      .catch((error) => console.error("Error removing upload:", error));
  }
  if (result.error) {
    return fail(res, 400, result.error, result);
  }
  res.json(result);
};

// returns the response body, with an "error" field if the upload is invalid
const mergeParts = async (dir, userFiles, meta) => {
  const { userId, safeName, size, overallHash, chunkSize } = meta;
  const finalName = `${overallHash}__${safeName}`;
  const finalPath = path.join(userFiles, finalName);
  const url = fileUrl(userId, finalName);

  // a damaged file (wrong size) is replaced
  const published = await fsp.stat(finalPath).catch(() => null);
  if (published?.size === size) {
    return { already: true, size, url };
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
  const mergePath = path.join(dir, `${crypto.randomUUID()}.merge`);
  try {
    await writeNewFile(mergePath, readParts);
    const totalHash = totalHasher.digest();

    if (written !== size || totalHash !== overallHash) {
      return {
        error: "final file invalid",
        corrupt: true,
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
