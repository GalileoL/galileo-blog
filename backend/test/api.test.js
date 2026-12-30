import { after, before, beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import request from "supertest";
import { CLIENT_URL } from "./env.js";
import {
  bearer,
  clearDB,
  createUser,
  startDB,
  stopDB,
  waitFor,
} from "./helpers.js";
import app from "../app.js";
import { imagekit } from "../lib/imagekit.js";
import Comment from "../models/comment.model.js";
import Post from "../models/post.model.js";
import User from "../models/user.model.js";

const ALICE = bearer("user_alice");
const BOB = bearer("user_bob");
const ADMIN = bearer("user_root", { role: "admin" });
const MISSING_ID = "0123456789abcdef01234567";

let alice;

const api = (method, url, auth, body) => {
  const req = request(app)[method](url);
  if (auth) req.set("Authorization", auth);
  return body === undefined ? req : req.send(body);
};
const createPost = (body = {}, auth = ALICE) =>
  api("post", "/api/posts", auth, {
    title: "Hello",
    content: "<p>text</p>",
    ...body,
  });

before(startDB);
after(stopDB);
beforeEach(async () => {
  mock.restoreAll();
  // no test may reach ImageKit
  mock.method(imagekit, "listFiles", async () => []);
  mock.method(imagekit, "bulkRemoveTags", async () => ({}));
  await clearDB();
  alice = await createUser("alice");
  await createUser("bob");
});

describe("app", () => {
  test("protected routes answer 401 without a valid login", async () => {
    const { privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    const forged = bearer("user_alice", { key: privateKey });
    const routes = [
      ["get", "/api/posts/upload-auth"],
      ["post", "/api/posts"],
      ["patch", "/api/posts/feature"],
      ["delete", `/api/posts/${MISSING_ID}`],
      ["post", `/api/comments/${MISSING_ID}`],
      ["delete", `/api/comments/${MISSING_ID}`],
      ["get", "/api/users/saved"],
      ["patch", "/api/users/save"],
      ["post", "/api/upload/check"],
      ["post", "/api/upload/init"],
      ["get", `/api/upload/${crypto.randomUUID()}/status`],
      ["post", `/api/upload/${crypto.randomUUID()}/chunk`],
      ["post", `/api/upload/${crypto.randomUUID()}/complete`],
    ];
    for (const [method, url] of routes) {
      for (const auth of [undefined, forged]) {
        const res = await api(method, url, auth).set("X-User-Id", "user_alice");
        assert.equal(res.status, 401, `${method} ${url}`);
        assert.ok(res.body.message);
      }
    }
  });

  test("upload-auth returns ImageKit parameters", async () => {
    const res = await api("get", "/api/posts/upload-auth", ALICE);
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body).sort(), [
      "expire",
      "signature",
      "token",
    ]);
  });

  test("a session cookie alone is not enough", async () => {
    const token = ALICE.replace("Bearer ", "");
    const now = Math.floor(Date.now() / 1000);
    const res = await request(app)
      .post("/api/posts")
      .set("Cookie", `__session=${token}; __client_uat=${now - 60}; __clerk_db_jwt=dev`)
      .type("form")
      .send({ title: "Forged", content: "<p>x</p>" });
    assert.equal(res.status, 401);
    const odd = await request(app)
      .post("/api/posts")
      .set("Cookie", `__session=${token}; __client_uat=${now - 60}; __clerk_db_jwt=dev`)
      .set("Authorization", BOB.replace("Bearer", "bearer"))
      .send({ title: "Mixed", content: "<p>x</p>" });
    assert.equal(odd.status, 401);
    assert.equal(await Post.countDocuments(), 0);
  });

  test("CORS allows only the configured origins", async () => {
    for (const origin of [CLIENT_URL, "https://blog.example.com"]) {
      const res = await request(app)
        .options("/api/posts")
        .set("Origin", origin)
        .set("Access-Control-Request-Method", "POST")
        .set("Access-Control-Request-Headers", "authorization");
      assert.equal(res.headers["access-control-allow-origin"], origin);
      assert.match(res.headers["access-control-allow-headers"], /authorization/);
    }
    const res = await request(app)
      .get("/api/posts")
      .set("Origin", "https://evil.example.com");
    assert.equal(res.headers["access-control-allow-origin"], undefined);
  });

  test("errors never expose internals", async () => {
    mock.method(console, "error", () => {});
    mock.method(Post, "find", () => {
      throw new Error("secret detail");
    });
    const res = await api("get", "/api/posts");
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { message: "Internal server error" });

    const badJson = await request(app)
      .post("/api/posts")
      .set("Content-Type", "application/json")
      .send("{oops");
    assert.equal(badJson.status, 400);
    assert.deepEqual(Object.keys(badJson.body), ["message"]);

    const missing = await api("get", "/protect");
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.body, { message: "Not found" });
  });
});

describe("posts", () => {
  test("create ignores fields the client must not set", async () => {
    const res = await createPost({
      _id: MISSING_ID,
      user: MISSING_ID,
      isFeatured: true,
      visit: 999,
      slug: "mine",
      category: "seo",
    });
    assert.equal(res.status, 201);
    assert.notEqual(res.body._id, MISSING_ID);
    assert.equal(res.body.user, alice.id);
    assert.equal(res.body.isFeatured, false);
    assert.equal(res.body.visit, 0);
    assert.equal(res.body.slug, "hello");
    assert.equal(res.body.category, "seo");
  });

  test("create validates its input", async () => {
    const invalid = [
      { title: "  " },
      { title: { $ne: 1 } },
      { title: null },
      { content: null },
      { content: "<p><br></p>" },
      { content: "<script>alert(1)</script>" },
      { category: "nope" },
      { img: 1 },
      { content: `<img src="/a.png">`.repeat(101) },
    ];
    for (const body of invalid) {
      const res = await createPost(body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal((await api("post", "/api/posts", ALICE)).status, 400);
    assert.equal(await Post.countDocuments(), 0);
  });

  test("slugs are url safe, unique and never reserved", async () => {
    const slugOf = async (title) => (await createPost({ title })).body.slug;
    assert.equal(await slugOf("A/B? C#1"), "a-b-c-1");
    assert.equal(await slugOf("你好 世界！"), "你好-世界");
    assert.equal(await slugOf("???"), "post");
    assert.equal(await slugOf("Same"), "same");
    assert.equal(await slugOf("Same"), "same-2");
    assert.equal(await slugOf("Same"), "same-3");
    assert.equal(await slugOf("Upload Auth"), "upload-auth-2");
    assert.equal(await slugOf("feature"), "feature-2");

    const found = await api(
      "get",
      `/api/posts/${encodeURIComponent("你好-世界")}`
    );
    assert.equal(found.body.title, "你好 世界！");
  });

  test("posts created at the same time get different slugs", async () => {
    const all = await Promise.all(
      Array.from({ length: 5 }, () => createPost({ title: "Race" }))
    );
    assert.deepEqual(
      all.map((res) => res.status),
      [201, 201, 201, 201, 201]
    );
    assert.equal(new Set(all.map((res) => res.body.slug)).size, 5);
  });

  test("the temp tag of the cover image is removed", async () => {
    imagekit.listFiles.mock.mockImplementation(async () => [
      { fileId: "other", filePath: "/covers/other/a.png" },
      { fileId: "file1", filePath: "/covers/a.png" },
    ]);
    await createPost({ img: "/covers/a.png" });
    await waitFor(() => imagekit.bulkRemoveTags.mock.callCount() === 1);
    assert.deepEqual(imagekit.listFiles.mock.calls[0].arguments[0], {
      path: "/covers",
      name: "a.png",
      tags: "temp",
    });
    assert.deepEqual(imagekit.bulkRemoveTags.mock.calls[0].arguments, [
      ["file1"],
      ["temp"],
    ]);
  });

  test("temp tags of media in the content are removed", async () => {
    imagekit.listFiles.mock.mockImplementation(async ({ path, name }) => [
      { fileId: name, filePath: path === "/" ? `/${name}` : `${path}/${name}` },
    ]);
    const base = "https://ik.imagekit.io/blog";
    await createPost({
      content:
        `<img src="${base}/a%20b.png"><img src="https://other.example/x.png">` +
        `<iframe class="ql-video" src="${base}/v/c.mp4?x=1&amp;y=2"></iframe>`,
    });
    await waitFor(() => imagekit.bulkRemoveTags.mock.callCount() === 2);
    assert.deepEqual(
      imagekit.bulkRemoveTags.mock.calls.map((call) => call.arguments),
      [
        [["a b.png"], ["temp"]],
        [["c.mp4"], ["temp"]],
      ]
    );
    assert.deepEqual(
      imagekit.listFiles.mock.calls.map(({ arguments: [q] }) => [q.path, q.name]),
      [
        ["/", "a b.png"],
        ["/v", "c.mp4"],
      ]
    );
  });

  test("an ImageKit failure does not fail the post", async () => {
    const log = mock.method(console, "error", () => {});
    imagekit.listFiles.mock.mockImplementation(async () => {
      throw new Error("ImageKit is down");
    });
    assert.equal((await createPost({ img: "/a.png" })).status, 201);
    await waitFor(() => log.mock.callCount() === 1);
  });

  test("hasMore counts only the filtered posts", async () => {
    for (let i = 0; i < 3; i++) await createPost({ category: "seo" });
    for (let i = 0; i < 3; i++) await createPost({ category: "marketing" });

    const list = async (query) =>
      (await api("get", `/api/posts?${query}`)).body;
    assert.equal((await list("cat=seo&limit=2&page=1")).hasMore, true);
    const last = await list("cat=seo&limit=2&page=2");
    assert.equal(last.posts.length, 1);
    assert.equal(last.hasMore, false);
  });

  test("list clamps paging and rejects repeated parameters", async () => {
    await createPost();
    for (const query of ["page=-1&limit=-5", "page=0&limit=1e9"]) {
      const res = await api("get", `/api/posts?${query}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.posts.length, 1);
    }
    const huge = await api("get", `/api/posts?page=${"9".repeat(30)}`);
    assert.equal(huge.status, 200);
    assert.equal((await api("get", "/api/posts?cat=a&cat=b")).status, 400);
  });

  test("search treats regex characters as text", async () => {
    await createPost({ title: "Learn C++ (fast)" });
    await createPost({ title: "Other" });
    const search = async (text) => {
      const url = `/api/posts?limit=10&search=${encodeURIComponent(text)}`;
      const res = await api("get", url);
      assert.equal(res.status, 200);
      return res.body.posts.map((post) => post.title);
    };
    assert.deepEqual(await search("c++ (FAST)"), ["Learn C++ (fast)"]);
    assert.deepEqual(await search(".*"), []);
    assert.deepEqual(await search("("), ["Learn C++ (fast)"]);
  });

  test("get by slug counts the visit, or returns 404", async () => {
    await createPost();
    assert.equal((await api("get", "/api/posts/hello")).body.visit, 1);
    const missing = await api("get", "/api/posts/nope");
    assert.equal(missing.status, 404);
    assert.ok(missing.body.message);

    mock.method(console, "error", () => {});
    mock.method(Post, "findOneAndUpdate", async () => {
      throw new Error("no write");
    });
    assert.equal((await api("get", "/api/posts/hello")).status, 200);
  });

  test("only the owner or an admin deletes, comments go too", async () => {
    for (const auth of [ALICE, ADMIN]) {
      const { _id } = (await createPost()).body;
      await api("post", `/api/comments/${_id}`, BOB, { desc: "hi" });
      const url = `/api/posts/${_id}`;
      assert.equal((await api("delete", url, BOB)).status, 403);
      assert.equal(await Comment.countDocuments(), 1);
      assert.equal((await api("delete", url, auth)).status, 200);
      assert.equal(await Post.countDocuments(), 0);
      assert.equal(await Comment.countDocuments(), 0);
    }
    assert.equal((await api("delete", "/api/posts/bad", ALICE)).status, 400);
  });

  test("only an admin features a post", async () => {
    const postId = (await createPost()).body._id;
    const feature = (auth, body) =>
      api("patch", "/api/posts/feature", auth, body);
    assert.equal((await feature(ALICE, { postId })).status, 403);
    assert.equal((await feature(ADMIN, { postId: "bad" })).status, 400);
    assert.equal((await feature(ADMIN, { postId: MISSING_ID })).status, 404);
    const res = await feature(ADMIN, { postId });
    assert.equal(res.body.post.isFeatured, true);
    assert.ok(res.body.message);

    // an even number of toggles: reading and writing separately would lose one
    const both = await Promise.all([1, 2].map(() => feature(ADMIN, { postId })));
    assert.deepEqual(
      both.map((r) => r.body.post.isFeatured).sort(),
      [false, true]
    );
    assert.equal((await Post.findById(postId)).isFeatured, true);
  });

  test("save toggles", async () => {
    const postId = (await createPost()).body._id;
    const save = (id) => api("patch", "/api/users/save", BOB, { postId: id });
    const saved = async () => (await api("get", "/api/users/saved", BOB)).body;

    assert.equal((await save(postId)).body, "Post saved successfully");
    assert.deepEqual(await saved(), [postId]);
    assert.equal((await save(postId)).body, "Post unsaved successfully");
    assert.deepEqual(await saved(), []);
    assert.equal((await save("bad")).status, 400);
    assert.equal((await save(MISSING_ID)).status, 404);
    assert.equal((await api("patch", "/api/users/save", BOB)).status, 400);
    assert.equal((await save({ _bsontype: "ObjectId" })).status, 400);

    const all = await Promise.all([1, 2, 3, 4].map(() => save(postId)));
    assert.deepEqual(all.map((res) => res.body).sort(), [
      "Post saved successfully",
      "Post saved successfully",
      "Post unsaved successfully",
      "Post unsaved successfully",
    ]);
    assert.deepEqual(await saved(), []);
    await save(postId);
    await Post.deleteOne({ _id: postId });
    assert.equal((await save(postId)).body, "Post unsaved successfully");
    assert.deepEqual(await saved(), []);
  });
});

describe("comments", () => {
  test("create stores only desc, for an existing post", async () => {
    const post = (await createPost()).body;
    const comment = (body, id = post._id) =>
      api("post", `/api/comments/${id}`, ALICE, body);

    const res = await comment({
      desc: "  nice  ",
      user: MISSING_ID,
      post: MISSING_ID,
      createdAt: "2000-01-01",
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.desc, "nice");
    assert.equal(res.body.user, alice.id);
    assert.equal(res.body.post, post._id);
    assert.ok(new Date(res.body.createdAt) > new Date("2020-01-01"));

    assert.equal((await comment({ desc: "  " })).status, 400);
    assert.equal((await comment({ desc: ["x"] })).status, 400);
    assert.equal((await comment({ desc: "x".repeat(1001) })).status, 400);
    assert.equal((await comment({ desc: "x" }, MISSING_ID)).status, 404);
    assert.equal((await comment({ desc: "x" }, "bad")).status, 400);
    assert.equal((await api("get", "/api/comments/bad")).status, 400);
  });

  test("a comment does not outlive a post deleted meanwhile", async () => {
    const post = (await createPost()).body;
    const create = Comment.create.bind(Comment);
    mock.method(Comment, "create", async (fields) => {
      await api("delete", `/api/posts/${post._id}`, ALICE);
      return create(fields);
    });
    const url = `/api/comments/${post._id}`;
    assert.equal((await api("post", url, BOB, { desc: "late" })).status, 404);
    assert.equal(await Comment.countDocuments(), 0);
  });

  test("only the owner or an admin deletes", async () => {
    const post = (await createPost()).body;
    for (const auth of [BOB, ADMIN]) {
      const { _id } = (
        await api("post", `/api/comments/${post._id}`, BOB, { desc: "hi" })
      ).body;
      const url = `/api/comments/${_id}`;
      assert.equal((await api("delete", url, ALICE)).status, 403);
      assert.equal((await api("delete", url, auth)).status, 200);
      assert.equal(await Comment.countDocuments(), 0);
    }
  });

  test("content of a deleted user is returned with user null", async () => {
    const post = (await createPost()).body;
    await api("post", `/api/comments/${post._id}`, ALICE, { desc: "hi" });
    await User.deleteOne({ clerkUserId: "user_alice" });

    const list = await api("get", "/api/posts");
    assert.equal(list.body.posts[0].user, null);
    const single = await api("get", `/api/posts/${post.slug}`);
    assert.equal(single.body.user, null);
    const comments = await api("get", `/api/comments/${post._id}`);
    assert.equal(comments.body[0].user, null);
  });
});
