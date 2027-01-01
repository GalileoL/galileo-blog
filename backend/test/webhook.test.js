import { after, before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import request from "supertest";
import { Webhook } from "svix";
import { WEBHOOK_SECRET } from "./env.js";
import { clearDB, startDB, stopDB } from "./helpers.js";
import app from "../app.js";
import User from "../models/user.model.js";

const send = (event, { secret = WEBHOOK_SECRET } = {}) => {
  const payload = JSON.stringify(event);
  const now = new Date();
  return request(app)
    .post("/api/webhooks/clerk")
    .set("Content-Type", "application/json")
    .set("svix-id", "msg_1")
    .set("svix-timestamp", String(Math.floor(now / 1000)))
    .set("svix-signature", new Webhook(secret).sign("msg_1", now, payload))
    .send(payload);
};

const userData = (data) => ({
  id: "user_1",
  username: "ann",
  image_url: "https://img.example.com/1.png",
  primary_email_address_id: "e2",
  email_addresses: [
    { id: "e1", email_address: "old@example.com" },
    { id: "e2", email_address: "ann@example.com" },
  ],
  ...data,
});

before(startDB);
after(stopDB);
beforeEach(async () => {
  mock.restoreAll();
  await clearDB();
});

test("a bad or missing signature is rejected", async () => {
  const event = { type: "user.created", data: userData() };
  const secret = "whsec_" + Buffer.from("another-secret-value").toString("base64");
  assert.equal((await send(event, { secret })).status, 400);
  const unsigned = await request(app).post("/api/webhooks/clerk").send(event);
  assert.equal(unsigned.status, 400);
  assert.ok(unsigned.body.message);
  assert.equal(await User.countDocuments(), 0);
});

test("duplicate and concurrent events create one user", async () => {
  const event = { type: "user.created", data: userData() };
  const all = await Promise.all([send(event), send(event), send(event)]);
  assert.deepEqual(
    all.map((res) => res.status),
    [200, 200, 200]
  );
  assert.equal((await send(event)).status, 200);

  const users = await User.find();
  assert.equal(users.length, 1);
  assert.equal(users[0].username, "ann");
  assert.equal(users[0].email, "ann@example.com");
  assert.equal(users[0].img, "https://img.example.com/1.png");
});

test("update changes the profile and keeps saved posts", async () => {
  await send({ type: "user.created", data: userData() });
  await User.updateOne({}, { savedPosts: ["p1"] });
  await send({ type: "user.updated", data: userData({ username: "anna" }) });
  const user = await User.findOne();
  assert.equal(user.username, "anna");
  assert.deepEqual([...user.savedPosts], ["p1"]);
});

test("users without a username get a random one, not their email", async () => {
  await send({
    type: "user.created",
    data: userData({ username: null, updated_at: 1 }),
  });
  const { username, email } = await stored();
  assert.match(username, /^user_[0-9a-f]{10}$/);
  assert.equal(email, "ann@example.com");

  // it stays the same, until they choose one
  const update = (name, updated_at) =>
    send({
      type: "user.updated",
      data: userData({ username: name, updated_at }),
    });
  await update(null, 2);
  assert.equal((await stored()).username, username);
  await update("ann", 3);
  assert.equal((await stored()).username, "ann");

  const data = userData({ id: "user_2", username: null, email_addresses: [] });
  assert.equal((await send({ type: "user.created", data })).status, 200);
  assert.equal(await User.countDocuments(), 2);
});

test("a random username that is taken is drawn again", async () => {
  const draws = ["aaaaaaaaaa", "aaaaaaaaaa", "bbbbbbbbbb"];
  mock.method(crypto.default, "randomBytes", () =>
    Buffer.from(draws.shift(), "hex")
  );
  syncBuiltinESMExports();
  try {
    for (const id of ["user_1", "user_2"]) {
      const data = userData({ id, username: null, email_addresses: [] });
      assert.equal((await send({ type: "user.created", data })).status, 200);
    }
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
  const names = (await User.find().sort("clerkUserId")).map((u) => u.username);
  assert.deepEqual(names, ["user_aaaaaaaaaa", "user_bbbbbbbbbb"]);
});

test("delete removes the user, unknown events are accepted", async () => {
  await send({ type: "user.created", data: userData() });
  const event = { type: "user.deleted", data: { id: "user_1", deleted: true } };
  assert.equal((await send(event)).status, 200);
  assert.equal((await send(event)).status, 200);
  assert.equal(await User.countDocuments(), 0);
  const other = await send({ type: "session.created", data: { id: "sess_1" } });
  assert.equal(other.status, 200);
});

test("a database failure asks Clerk to retry", async () => {
  mock.method(console, "error", () => {});
  mock.method(User, "updateOne", async () => {
    throw new Error("db down");
  });
  const res = await send({ type: "user.created", data: userData() });
  assert.equal(res.status, 500);
  assert.deepEqual(res.body, { message: "Internal server error" });
});

const stored = () => User.findOne({ clerkUserId: "user_1" });

test("events that arrive late change nothing", async () => {
  const update = (username, updated_at) =>
    send({ type: "user.updated", data: userData({ username, updated_at }) });
  await update("new", 200);
  assert.equal((await update("old", 100)).status, 200);
  assert.equal((await stored()).username, "new");
  await update("newest", 300);
  assert.equal((await stored()).username, "newest");

  await send({ type: "user.deleted", data: { id: "user_1" } });
  for (const type of ["user.created", "user.updated"]) {
    const res = await send({ type, data: userData({ updated_at: 400 }) });
    assert.equal(res.status, 200);
    assert.equal(await stored(), null);
  }
});

test("removing the username does not publish the email", async () => {
  await send({ type: "user.created", data: userData({ updated_at: 1 }) });
  const data = userData({ username: null, updated_at: 2 });
  await send({ type: "user.updated", data });
  assert.equal((await stored()).username, "ann");
});

test("a username released by one user can be claimed by another", async () => {
  await send({ type: "user.created", data: userData({ updated_at: 1 }) });
  const removed = userData({ username: null, updated_at: 2 });
  await send({ type: "user.updated", data: removed });
  const claimed = (id, updated_at) =>
    userData({ id, updated_at, email_addresses: [] });
  const res = await send({
    type: "user.created",
    data: claimed("user_2", 3),
  });
  assert.equal(res.status, 200);
  assert.equal((await User.findOne({ username: "ann" })).clerkUserId, "user_2");
  assert.equal((await stored()).username, "user_1");
});

test("a retry finishes an interrupted deletion check", async () => {
  await send({ type: "user.deleted", data: { id: "user_1" } });
  // as if the process had stopped right after inserting the user
  await User.create({ clerkUserId: "user_1", username: "a", email: "a" });
  await send({ type: "user.updated", data: userData({ updated_at: 9 }) });
  assert.equal(await stored(), null);
});

test("a taken username is reported, so Clerk tries again", async () => {
  mock.method(console, "error", () => {});
  await send({ type: "user.created", data: userData() });
  const data = userData({ id: "user_2", email_addresses: [] });
  assert.equal((await send({ type: "user.created", data })).status, 500);
});
