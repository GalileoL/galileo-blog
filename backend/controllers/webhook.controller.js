import { Webhook } from "svix";
import DeletedUser from "../models/deletedUser.model.js";
import User from "../models/user.model.js";

// Clerk may repeat events or deliver them out of order
const upsertUser = async (data) => {
  const emails = data.email_addresses || [];
  const primaryEmail =
    emails.find((e) => e.id === data.primary_email_address_id) || emails[0];
  // username and email are required and unique, but optional in Clerk:
  // fall back to the Clerk id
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

  const { matchedCount } = await updateIfNewer();
  if (matchedCount === 0) {
    // unknown user, or a newer event was already applied
    try {
      await User.updateOne(
        { clerkUserId },
        { $setOnInsert: { username: email, ...profile } },
        { upsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    // another event may have inserted the user first. If the insert failed
    // for a taken username or email, report it so Clerk tries again
    await updateIfNewer();
    if (!(await User.exists({ clerkUserId }))) {
      throw new Error("User could not be stored");
    }
  }

  // checked last, so a deletion at the same time wins too
  if (await DeletedUser.exists({ clerkUserId })) {
    await User.deleteOne({ clerkUserId });
  }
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
