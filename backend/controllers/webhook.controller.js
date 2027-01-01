import * as crypto from "node:crypto";
import { Webhook } from "svix";
import DeletedUser from "../models/deletedUser.model.js";
import User from "../models/user.model.js";

// public name of a user without a Clerk username, never their email
const randomUsername = () => `user_${crypto.randomBytes(5).toString("hex")}`;

// Clerk may repeat events or deliver them out of order
const upsertUser = async (data) => {
  const emails = data.email_addresses || [];
  const primaryEmail =
    emails.find((e) => e.id === data.primary_email_address_id) || emails[0];
  // required and unique here, but optional in Clerk
  const email = primaryEmail?.email_address || data.id;
  const clerkUserId = data.id;
  const clerkUpdatedAt = data.updated_at ?? 0;

  const profile = { email, img: data.image_url, clerkUpdatedAt };
  // without a username keep the stored one: it is public, the email is not
  if (data.username) profile.username = data.username;

  const updateIfNewer = () =>
    User.updateOne(
      {
        clerkUserId,
        $or: [
          { clerkUpdatedAt: { $lte: clerkUpdatedAt } },
          { clerkUpdatedAt: null },
        ],
      },
      { $set: profile }
    );
  const insertIfMissing = () =>
    User.updateOne(
      { clerkUserId },
      { $setOnInsert: { username: randomUsername(), ...profile } },
      { upsert: true }
    );

  // Clerk usernames are unique, so whoever held this one before has lost it:
  // replace theirs with their Clerk id. Fails if theirs is the newer claim
  const releaseUsername = () =>
    User.updateOne(
      { username: data.username, clerkUpdatedAt: { $not: { $gte: clerkUpdatedAt } } },
      [{ $set: { username: "$clerkUserId" } }],
      { updatePipeline: true }
    );
  const write = async (operation) => {
    try {
      return await operation();
    } catch (error) {
      if (error.code !== 11000 || !error.keyPattern?.username) throw error;
      // without a Clerk username the random one was taken, the next one differs
      if (data.username) await releaseUsername();
      return operation();
    }
  };

  if (await removeIfDeleted(clerkUserId)) return;

  const { matchedCount } = await write(updateIfNewer);
  if (matchedCount === 0) {
    // unknown user, or a newer event was already applied
    try {
      await write(insertIfMissing);
    } catch (error) {
      // another event inserted the user first
      if (error.code !== 11000 || !error.keyPattern?.clerkUserId) throw error;
    }
    await write(updateIfNewer);
  }

  // again, for a deletion that arrived meanwhile
  await removeIfDeleted(clerkUserId);
};

const removeIfDeleted = async (clerkUserId) => {
  if (!(await DeletedUser.exists({ clerkUserId }))) return false;
  await User.deleteOne({ clerkUserId });
  return true;
};

// Clerk retries every non-2xx response
export const clerkWebhook = async (req, res) => {
  const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;

  if (!WEBHOOK_SECRET) {
    throw new Error("CLERK_WEBHOOK_SECRET is not set");
  }

  const wh = new Webhook(WEBHOOK_SECRET);
  let event;

  try {
    event = wh.verify(req.body, req.headers);
  } catch (error) {
    return res.status(400).json({ message: "webhook verification failed" });
  }

  const { type, data } = event;
  if (type === "user.created" || type === "user.updated") {
    await upsertUser(data);
  } else if (type === "user.deleted" && data.id) {
    await DeletedUser.updateOne(
      { clerkUserId: data.id },
      { $set: { deletedAt: new Date() } },
      { upsert: true }
    );
    // posts and comments are kept, their populated user becomes null
    await User.deleteOne({ clerkUserId: data.id });
  }
  res.status(200).json({ ok: true, type, id: data.id });
};
