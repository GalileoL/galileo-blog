import mongoose from "mongoose";
const { Schema } = mongoose;

// Remembers the ids of deleted Clerk users, so a late webhook can't bring them
// back. Clerk never reuses an id
const deletedUserSchema = new Schema({
  clerkUserId: { type: String, required: true, unique: true },
  deletedAt: { type: Date, default: Date.now },
});

export default mongoose.model("DeletedUser", deletedUserSchema);
