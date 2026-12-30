// example: import { uploadLargeFile } from './api/LargeFileUpload/uploader'
//       await uploadLargeFile(file, { apiBase: '/api', concurrency: 4, onProgress, onPhase, signal });
// Requires a signed-in user: every request carries a Bearer token.
import { getAuthToken } from "../../auth/tokenProvider.js";

// fetch with a fresh Authorization header; throws unless the status is OK
async function request(url, { headers, allow = [], ...options } = {}) {
  const token = await getAuthToken();
  const res = await fetch(url, {
    ...options,
    headers: token
      ? { ...headers, Authorization: `Bearer ${token}` }
      : headers,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok && !allow.includes(res.status)) {
    throw new Error(
      body?.message || body?.error || `Request failed (${res.status})`
    );
  }
  return body ?? {};
}

export async function uploadLargeFile(
  file,
  {
    apiBase = "/api",
    chunkSize = 5 * 1024 * 1024, // frontend initial value, will be finalized by server response
    concurrency = 4,
    onProgress = () => {}, // get progress [0,1]
    onPhase = () => {}, // show phase text
    signal, // can pass AbortController.signal to cancel
  } = {}
) {
  const headersJSON = { "Content-Type": "application/json" };
  const headersOctet = { "Content-Type": "application/octet-stream" };

  // 1)    In web worker, calculate incremental SHA-256 (whole file) + per-chunk SHA-256
  onPhase("calculate hash SHA-256...");
  let { perChunkHashes, overallHash } = await hashInWorker(file, {
    chunkSize,
    signal,
  });

  // 2) check fast upload
  onPhase("check fast upload...");
  // 409 means "file already exists"
  const pre = await request(`${apiBase}/upload/check`, {
    allow: [409],
    method: "POST",
    headers: headersJSON,
    body: JSON.stringify({ filename: file.name, size: file.size, overallHash }),
    signal,
  });

  if (pre.exists) {
    onProgress(1);
    return { ok: true, secondsPassed: true, url: pre.url, hash: overallHash };
  }

  // 3) init（get chunkSize from server end）
  onPhase("initialize upload session...");
  const init = await request(`${apiBase}/upload/init`, {
    allow: [409],
    method: "POST",
    headers: headersJSON,
    body: JSON.stringify({
      filename: file.name,
      size: file.size,
      mime: file.type,
      overallHash,
    }),
    signal,
  });

  // another tab finished the same file since the check
  if (init.exists) {
    onProgress(1);
    return { ok: true, secondsPassed: true, url: init.url, hash: overallHash };
  }
  if (!init.uploadId) throw new Error(init.message || "init failed");

  const uploadId = init.uploadId;
  const serverChunkSize = init.chunkSize || chunkSize;
  const total = Math.ceil(file.size / serverChunkSize);

  // the chunk hashes must match the chunk size the server expects
  if (serverChunkSize !== chunkSize) {
    onPhase("calculate hash SHA-256...");
    ({ perChunkHashes } = await hashInWorker(file, {
      chunkSize: serverChunkSize,
      signal,
    }));
  }

  // 4) check uploaded chunks
  const status = await request(`${apiBase}/upload/${uploadId}/status`, {
    signal,
  });
  const uploaded = new Set(status.uploaded || []);

  // initial
  let doneBytes = 0;
  for (const idx of uploaded) {
    const start = idx * serverChunkSize;
    const end = Math.min(start + serverChunkSize, file.size);
    doneBytes += end - start;
  }
  onProgress(doneBytes / file.size);

  // 5) concurrent upload chunks
  onPhase("uploading chunks...");
  let next = 0,
    inflight = 0,
    stopped = false;

  await new Promise((resolve, reject) => {
    const pump = () => {
      if (stopped) return;
      while (inflight < concurrency && next < total && !stopped) {
        const index = next++;
        if (uploaded.has(index)) continue;

        inflight++;
        (async () => {
          const start = index * serverChunkSize;
          const end = Math.min(start + serverChunkSize, file.size);
          const blob = file.slice(start, end);
          const hash = perChunkHashes[index]; // Worker

          const resp = await request(
            `${apiBase}/upload/${uploadId}/chunk?index=${index}&hash=${hash}`,
            {
              method: "POST",
              headers: headersOctet,
              body: blob,
              signal,
            }
          );

          if (!(resp.ok || resp.dedup)) {
            throw new Error("chunk failed: " + JSON.stringify(resp));
          }

          doneBytes += end - start;
          onProgress(doneBytes / file.size);
        })()
          .then(() => {
            inflight--;
            pump();
          })
          .catch((err) => {
            stopped = true;
            reject(err);
          });
      }
      // every remaining chunk may have been skipped as already uploaded
      if (next >= total && inflight === 0) resolve();
    };
    pump();
  });

  // 6) merge
  onPhase("merging chunks...");
  const done = await request(`${apiBase}/upload/${uploadId}/complete`, {
    method: "POST",
    signal,
  });

  if (!(done.ok || done.already)) {
    throw new Error(done.error || "merge failed");
  }
  onProgress(1);
  return { ...done, secondsPassed: false };
}

// ——  “calculate per-chunk hash + incremental overall hash” —— //
function hashInWorker(file, { chunkSize, signal }) {
  return new Promise((resolve, reject) => {
    // bundler-friendly Worker import method (compatible with Vite/Webpack)
    const worker = new Worker(new URL("./hash.worker.js", import.meta.url), {
      type: "module",
    });
    const cleanup = () => worker.terminate();

    if (signal) {
      const onAbort = () => {
        cleanup();
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
    }

    worker.onmessage = (e) => {
      const { type } = e.data || {};
      if (type === "done") {
        cleanup();
        resolve(e.data);
      }
      // "If need to display the hash progress, you can listen for type === 'hash-progress' here."
    };
    worker.onerror = (err) => {
      cleanup();
      reject(err);
    };

    worker.postMessage({ file, chunkSize });
  });
}
