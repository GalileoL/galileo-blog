import mongoose from "mongoose";
const { Schema } = mongoose;

export const CATEGORIES = [
  "general",
  "web-design",
  "development",
  "databases",
  "seo",
  "marketing",
];

const postSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    img: {
      type: String,
    },
    title: {
      type: String,
      required: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
    },
    desc: {
      type: String,
    },
    category: {
      type: String,
      default: "general",
    },
    content: {
      type: String,
      required: true,
    },
    isFeatured: {
      type: Boolean,
      default: 0,
    },
    visit: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// for the post list: sort, by category, by author
postSchema.index({ createdAt: -1 });
postSchema.index({ visit: -1, createdAt: -1 });
postSchema.index({ category: 1, createdAt: -1 });
postSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model("Post", postSchema);
