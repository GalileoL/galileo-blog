import mongoose from "mongoose";
const { Schema } = mongoose;

// Remembers deleted Clerk users, so a late webhook can't bring them back.
// Kept longer than Clerk retries an event.
const deletedUserSchema = new Schema({
  clerkUserId: { type: String, required: true, unique: true },
  deletedAt: { type: Date, default: Date.now, expires: "30d" },
});

export default mongoose.model("DeletedUser", deletedUserSchema);
