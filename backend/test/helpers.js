// Shared setup: in-memory MongoDB, dummy settings and locally signed Clerk
// tokens. Clerk verifies them for real with CLERK_JWT_KEY, no network needed.
import { privateKey, storageDir } from "./env.js";
import * as crypto from "node:crypto";
import * as fsp from "node:fs/promises";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import DeletedUser from "../models/deletedUser.model.js";
import Comment from "../models/comment.model.js";
import Post from "../models/post.model.js";
import User from "../models/user.model.js";

const base64url = (data) =>
  Buffer.from(JSON.stringify(data)).toString("base64url");

// Authorization header of a signed in user
export const bearer = (userId, { role, key = privateKey } = {}) => {
  const now = Math.floor(Date.now() / 1000);
  const body = [
    { alg: "RS256", typ: "JWT", kid: "test" },
    {
      iss: "https://clerk.example.com",
      sub: userId,
      sid: "sess_test",
      iat: now - 10,
      nbf: now - 10,
      exp: now + 600,
      ...(role && { metadata: { role } }),
    },
  ]
    .map(base64url)
    .join(".");
  const signature = crypto.sign("RSA-SHA256", Buffer.from(body), key);
  return `Bearer ${body}.${signature.toString("base64url")}`;
};

let mongo;

export const startDB = async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([User.init(), Post.init(), Comment.init(), DeletedUser.init()]);
};

export const stopDB = async () => {
  await mongoose.disconnect();
  await mongo.stop();
  await removeStorage();
};

export const removeStorage = () =>
  fsp.rm(storageDir, { recursive: true, force: true });

export const clearDB = () =>
  Promise.all(
    [User, Post, Comment, DeletedUser].map((model) => model.deleteMany())
  );

export const createUser = (name) =>
  User.create({
    clerkUserId: `user_${name}`,
    username: name,
    email: `${name}@example.com`,
  });

// poll until check() is truthy
export const waitFor = async (check) => {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("waitFor timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
