import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import * as fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import request from "supertest";
import { storageDir } from "./env.js";
import { bearer, removeStorage, waitFor } from "./helpers.js";
import app from "../app.js";
import { getUserSemaphore, globalSemaphore } from "../lib/concurrency.js";
import { sweepTmp } from "../lib/cleanup.js";
import { Semaphore } from "../lib/semaphore.js";
import { DATA_DIR, FILES_DIR, TMP_DIR } from "../lib/storage.js";

const ALICE = bearer("user_alice");
const BOB = bearer("user_bob");
const CHUNK = 5 * 1024 * 1024;

const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");
const sessionDir = (id) => path.join(TMP_DIR, "user_alice", id);

let server;
before(async () => {
  assert.equal(DATA_DIR, storageDir); // never touch real uploads
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
});
after(async () => {
  server.close();
  await removeStorage();
});

const post = (url, auth, body) =>
  request(server).post(`/api/upload${url}`).set("Authorization", auth).send(body);

const describeFile = (data, filename) => ({
  filename,
  size: data.length,
  mime: "text/plain",
  overallHash: sha256(data),
});

const init = async (data, { auth = ALICE, filename = "a.txt" } = {}) => {
  const res = await post("/init", auth, describeFile(data, filename));
  assert.equal(res.status, 200);
  assert.equal(res.body.chunkSize, CHUNK);
  return res.body.uploadId;
};

const sendChunk = (id, index, data, { auth = ALICE, hash = sha256(data) } = {}) =>
  post(`/${id}/chunk?index=${index}&hash=${hash}`, auth)
    .set("Content-Type", "application/octet-stream")
    .send(data);

// raw request, to control when the body is sent or cut
const openChunk = (id, index) => {
  const req = http.request({
    port: server.address().port,
    method: "POST",
    path: `/api/upload/${id}/chunk?index=${index}`,
    headers: {
      Authorization: ALICE,
      "Content-Type": "application/octet-stream",
      "Transfer-Encoding": "chunked",
    },
  });
  req.on("error", () => {});
  return req;
};

const tmpFiles = async (id) =>
  (await fsp.readdir(sessionDir(id))).filter((f) => f.endsWith(".tmp"));

describe("upload", () => {
  test("happy path: check, init, chunks, complete, download", async () => {
    const data = crypto.randomBytes(CHUNK * 2 + 123);
    const file = describeFile(data, "my file#1.txt");

    const check = await post("/check", ALICE, file);
    assert.equal(check.status, 200);
    assert.equal(check.body.exists, false);

    const id = await init(data, { filename: file.filename });
    const meta = JSON.parse(
      await fsp.readFile(path.join(sessionDir(id), "meta.json"), "utf8")
    );
    assert.equal(meta.mime, "text/plain");

    const early = await post(`/${id}/complete`, ALICE);
    assert.equal(early.status, 400);
    assert.equal(early.body.error, "parts missing or index gap");
    assert.equal(early.body.message, early.body.error);

    const results = await Promise.all(
      [2, 0, 1].map((i) =>
        sendChunk(id, i, data.subarray(i * CHUNK, (i + 1) * CHUNK))
      )
    );
    assert.ok(results.every((res) => res.body.ok));
    const again = await sendChunk(id, 2, data.subarray(2 * CHUNK));
    assert.equal(again.body.dedup, true);

    const status = await request(server)
      .get(`/api/upload/${id}/status`)
      .set("Authorization", ALICE);
    assert.deepEqual(status.body.uploaded, [0, 1, 2]);

    const done = await post(`/${id}/complete`, ALICE);
    assert.equal(done.status, 200);
    assert.equal(done.body.ok, true);
    assert.equal(done.body.hash, file.overallHash);
    await assert.rejects(fsp.stat(sessionDir(id)), { code: "ENOENT" });

    const download = await request(server).get(done.body.url).buffer(true)
      .parse((res, cb) => {
        const parts = [];
        res.on("data", (part) => parts.push(part));
        res.on("end", () => cb(null, Buffer.concat(parts)));
      });
    assert.equal(sha256(download.body), file.overallHash);

    const fast = await post("/check", ALICE, file);
    assert.equal(fast.status, 409);
    assert.equal(fast.body.exists, true);
    assert.equal(fast.body.url, done.body.url);
  });

  test("invalid file descriptions are rejected", async () => {
    const good = describeFile(Buffer.from("x"), "a.txt");
    const invalid = [
      { overallHash: "../../../etc/passwd" },
      { overallHash: good.overallHash.toUpperCase() },
      { overallHash: [good.overallHash] },
      { size: 0 },
      { size: 1.5 },
      { size: "10" },
      { size: 2 ** 60 },
      { filename: "" },
      { filename: { a: 1 } },
    ];
    for (const change of invalid) {
      for (const url of ["/check", "/init"]) {
        const res = await post(url, ALICE, { ...good, ...change });
        assert.equal(res.status, 400, url + JSON.stringify(change));
        assert.ok(res.body.error && res.body.message);
      }
    }
    const tooBig = await post("/init", ALICE, { ...good, size: 3 * 2 ** 30 });
    assert.equal(tooBig.status, 413);
  });

  test("path traversal is rejected or neutralised", async () => {
    for (const id of ["..%2f..%2fuser_bob", "%2e%2e%2fx", "x%00", "abc"]) {
      const res = await post(`/${id}/complete`, ALICE);
      assert.equal(res.status, 400, id);
    }
    const data = Buffer.from("traversal");
    const id = await init(data, { filename: "../../../evil.txt" });
    await sendChunk(id, 0, data);
    const { url } = (await post(`/${id}/complete`, ALICE)).body;
    assert.equal(url, `/files/user_alice/${sha256(data)}__evil.txt`);
  });

  test("very long file names are shortened", async () => {
    const data = Buffer.from("long name");
    const id = await init(data, { filename: "长".repeat(300) + ".txt" });
    await sendChunk(id, 0, data);
    const res = await post(`/${id}/complete`, ALICE);
    assert.equal(res.status, 200);
    assert.match(res.body.url, /\.txt$/);
  });

  test("bad chunks are rejected and can be sent again", async () => {
    const data = Buffer.from("some data");
    const id = await init(data);

    const badHash = await sendChunk(id, 0, data, { hash: sha256("other") });
    assert.equal(badHash.status, 400);
    assert.equal(badHash.body.error, "Hash mismatch");
    assert.equal((await sendChunk(id, 0, data.subarray(1))).status, 400);
    for (const index of [1, -1, 0.5, "x", "", "0&index=0"]) {
      const res = await sendChunk(id, index, data);
      assert.equal(res.status, 400, `index ${index}`);
    }
    const large = await sendChunk(id, 0, Buffer.concat([data, data]));
    assert.equal(large.status, 413);
    assert.deepEqual(await tmpFiles(id), []);

    assert.equal((await sendChunk(id, 0, data)).status, 200);
    const missing = await sendChunk(crypto.randomUUID(), 0, data);
    assert.equal(missing.status, 404);
  });

  test("an oversized body of unknown length gets a 413", async () => {
    const id = await init(Buffer.from("tiny"));
    const req = openChunk(id, 0);
    const response = new Promise((resolve) => req.once("response", resolve));
    req.end(Buffer.alloc(1024 * 1024));
    const res = await response;
    res.resume();
    assert.equal(res.statusCode, 413);
    assert.deepEqual(await tmpFiles(id), []);
  });

  test("a wrong overall hash never publishes a file", async () => {
    const data = Buffer.from("real content");
    const claimed = sha256("claimed content");
    const res = await post("/init", ALICE, {
      ...describeFile(data, "a.txt"),
      overallHash: claimed,
    });
    await sendChunk(res.body.uploadId, 0, data);
    const done = await post(`/${res.body.uploadId}/complete`, ALICE);
    assert.equal(done.status, 400);
    assert.equal(done.body.error, "final file invalid");
    const files = await fsp.readdir(path.join(FILES_DIR, "user_alice"));
    assert.ok(!files.some((f) => f.startsWith(claimed)));
  });

  test("aborted chunks free their slots and can be retried", async () => {
    const data = Buffer.from("retry me please");
    const id = await init(data);
    const semaphore = getUserSemaphore("user_alice");

    // take all 4 slots of the user, and let one more wait
    const reqs = Array.from({ length: 5 }, () => openChunk(id, 0));
    for (const req of reqs) req.write(data.subarray(0, 5));
    await waitFor(async () => (await tmpFiles(id)).length === 4);
    await waitFor(() => semaphore.queue.length === 1);
    assert.equal(semaphore.count, 4);
    assert.equal(globalSemaphore.count, 4);

    // another user is not blocked
    const other = Buffer.from("bob's file");
    const bobId = await init(other, { auth: BOB });
    const bobChunk = await sendChunk(bobId, 0, other, { auth: BOB });
    assert.equal(bobChunk.status, 200);

    for (const req of reqs) req.destroy();
    await waitFor(() => semaphore.count === 0 && globalSemaphore.count === 0);
    assert.deepEqual(await tmpFiles(id), []);

    assert.equal((await sendChunk(id, 0, data)).status, 200);
    assert.equal((await post(`/${id}/complete`, ALICE)).status, 200);
  });

  test("users can't reach each other's uploads", async () => {
    const data = Buffer.from("private to alice");
    const id = await init(data);
    // X-User-Id must not change who the caller is
    const asBob = (req) => req.set("X-User-Id", "user_alice");
    const status = request(server)
      .get(`/api/upload/${id}/status`)
      .set("Authorization", BOB);
    assert.equal((await asBob(status)).status, 404);
    const chunk = asBob(sendChunk(id, 0, data, { auth: BOB }));
    assert.equal((await chunk).status, 404);
    assert.equal((await asBob(post(`/${id}/complete`, BOB))).status, 404);

    await sendChunk(id, 0, data);
    await post(`/${id}/complete`, ALICE);
    const check = asBob(post("/check", BOB, describeFile(data, "a.txt")));
    assert.equal((await check).body.exists, false);
  });

  test("a merge lock blocks, unless it was left by a crash", async () => {
    const data = Buffer.from("locked file");
    const id = await init(data);
    await sendChunk(id, 0, data);
    const lock = path.join(sessionDir(id), ".merge.lock");
    await fsp.writeFile(lock, "");
    assert.equal((await post(`/${id}/complete`, ALICE)).status, 409);

    const old = new Date(Date.now() - 60 * 1000);
    await fsp.utimes(lock, old, old);
    assert.equal((await post(`/${id}/complete`, ALICE)).status, 200);
  });

  test("the sweep removes only expired sessions", async () => {
    const [active, expired] = [
      await init(Buffer.from("active")),
      await init(Buffer.from("expired")),
    ];
    const metaPath = path.join(sessionDir(expired), "meta.json");
    const meta = JSON.parse(await fsp.readFile(metaPath, "utf8"));
    await fsp.writeFile(metaPath, JSON.stringify({ ...meta, ts: 1 }));
    // just created, meta.json not written yet
    const fresh = crypto.randomUUID();
    await fsp.mkdir(sessionDir(fresh));

    await sweepTmp();
    const left = await fsp.readdir(path.join(TMP_DIR, "user_alice"));
    assert.ok(left.includes(active) && left.includes(fresh));
    assert.ok(!left.includes(expired));
  });
});

test("served files can't run as script", async () => {
  await fsp.mkdir(path.join(FILES_DIR, "u"), { recursive: true });
  const names = ["a.html", "a.svg", "a", "a.PNG", "a.mp4"];
  for (const name of names) {
    await fsp.writeFile(path.join(FILES_DIR, "u", name), "<script>1</script>");
    const res = await request(server).get(`/files/u/${name}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    const inline = /\.(PNG|mp4)$/.test(name);
    assert.equal(
      res.headers["content-disposition"],
      inline ? undefined : "attachment",
      name
    );
  }
});

test("semaphore never runs more than max at once", async () => {
  const semaphore = new Semaphore(2);
  let running = 0;
  let peak = 0;
  const work = async () => {
    peak = Math.max(peak, ++running);
    await new Promise((resolve) => setImmediate(resolve));
    running--;
  };
  await Promise.all(
    Array.from({ length: 20 }, async () => {
      // spread the arrivals, so some come exactly at a release
      await new Promise((resolve) => setImmediate(resolve));
      await semaphore.run(work);
    })
  );
  assert.equal(peak, 2);
  assert.equal(semaphore.count, 0);
});
