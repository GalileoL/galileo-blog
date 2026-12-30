import { Webhook } from "svix";
import User from "../models/user.model.js";

// create or update the user, so repeated events are harmless
const upsertUser = async (data) => {
  const emails = data.email_addresses || [];
  const primaryEmail =
    emails.find((e) => e.id === data.primary_email_address_id) || emails[0];
  // username and email are required and unique, but optional in Clerk:
  // fall back to the Clerk id
  const email = primaryEmail?.email_address || data.id;

  const update = () =>
    User.updateOne(
      { clerkUserId: data.id },
      { $set: { username: data.username || email, email, img: data.image_url } },
      { upsert: true }
    );

  try {
    await update();
  } catch (error) {
    if (error.code !== 11000) throw error;
    // two events inserted the same user at once, now it can be updated
    await update();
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
    // posts and comments are kept, their populated user becomes null
    await User.deleteOne({ clerkUserId: data.id });
  }
  res.status(200).json({ ok: true, type, id: data.id });
};
