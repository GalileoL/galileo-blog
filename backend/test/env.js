// Dummy settings for the tests. Import this before anything from the app: it is
// synchronous, so the settings are in place when the app modules load.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
});

export { privateKey };
export const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-test-"));
export const CLIENT_URL = "http://localhost:5173";
export const WEBHOOK_SECRET =
  "whsec_" + Buffer.from("test-secret-test-secret!").toString("base64");

Object.assign(process.env, {
  NODE_ENV: "test",
  CLIENT_URL: `${CLIENT_URL}, https://blog.example.com/`,
  STORAGE_DIR: storageDir,
  CLERK_PUBLISHABLE_KEY:
    "pk_test_" + Buffer.from("clerk.example.com$").toString("base64"),
  CLERK_SECRET_KEY: "sk_test_dummy",
  CLERK_JWT_KEY: publicKey.export({ type: "spki", format: "pem" }),
  CLERK_TELEMETRY_DISABLED: "1",
  CLERK_WEBHOOK_SECRET: WEBHOOK_SECRET,
  IMAGEKIT_URL_ENDPOINT: "https://ik.imagekit.io/blog",
  IMAGEKIT_PUBLIC_KEY: "public_dummy",
  IMAGEKIT_PRIVATE_KEY: "private_dummy",
});
