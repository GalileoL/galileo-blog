import Comment from "../models/comment.model.js";
import Post, { CATEGORIES } from "../models/post.model.js";
import User from "../models/user.model.js";
import { imagekit, removeTempTags } from "../lib/imagekit.js";
import { sanitizeHTML, isEmptyHTML, mediaUrls } from "../lib/sanitize.js";
import { RESERVED_SLUGS, slugify } from "../lib/slug.js";

// each one costs ImageKit api calls
const MAX_MEDIA = 100;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

export const getPosts = async (req, res) => {
  if (Object.values(req.query).some((value) => typeof value !== "string")) {
    return res.status(400).json({ message: "Invalid query parameters" });
  }

  const page = clamp(parseInt(req.query.page) || 1, 1, 1_000_000);
  const limit = clamp(parseInt(req.query.limit) || 2, 1, 50); // Number of posts per page

  const query = {};

  const cat = req.query.cat;
  const author = req.query.author;
  const searchQuery = req.query.search;
  const sortQuery = req.query.sort;
  const featured = req.query.featured;
  if (cat) {
    query.category = cat;
  }

  if (searchQuery) {
    // search title with regex and case insensitive
    const escaped = searchQuery
      .slice(0, 200)
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.title = { $regex: escaped, $options: "i" };
  }

  if (author) {
    const user = await User.findOne({ username: author }).select("_id");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    query.user = user._id;
  }

  let sortObj = { createdAt: -1 }; // Default sort by createdAt descending
  if (sortQuery) {
    switch (sortQuery) {
      case "newest":
        sortObj = { createdAt: -1 };
        break;
      case "oldest":
        sortObj = { createdAt: 1 };
        break;
      case "popular":
        sortObj = { visit: -1, createdAt: -1 };
        break;
      case "trending":
        sortObj = { visit: -1, createdAt: -1 };
        query.createdAt = {
          $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
        }; // Last 7 days
        break;
      default:
        sortObj = { createdAt: -1 }; // Default case
        break;
    }
  }
  if (featured) {
    query.isFeatured = true;
  }

  const posts = await Post.find(query)
    .populate("user", "username") // Populate user details
    .sort(sortObj)
    .limit(limit)
    .skip((page - 1) * limit);

  // get total count of posts that match the filters
  const totalPosts = await Post.countDocuments(query);

  const hasMore = totalPosts > page * limit;
  res.status(200).send({ posts, hasMore });
};

export const getPostBySlug = async (req, res) => {
  const { slug } = req.params;
  const post = await Post.findOne({ slug }).populate("user", "username img clerkUserId");
  if (!post) {
    return res.status(404).json({ message: "Post not found" });
  }
  res.status(200).json(post);
};

// save the post under the first free slug: title, title-2, title-3...
const saveWithUniqueSlug = async (fields) => {
  const base = slugify(fields.title);
  for (let counter = 1; ; counter++) {
    const slug = counter === 1 ? base : `${base}-${counter}`;
    if (RESERVED_SLUGS.has(slug) || (await Post.exists({ slug }))) continue;
    try {
      return await Post.create({ ...fields, slug });
    } catch (error) {
      // another request took the slug in the meantime, try the next one
      if (error.code !== 11000 || !error.keyPattern?.slug) throw error;
    }
  }
};

export const createPost = async (req, res) => {
  const user = await User.findOne({ clerkUserId: req.userId });
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const {
    title,
    content,
    desc = "",
    img = "",
    category = "general",
  } = req.body || {};
  if (typeof title !== "string" || !title.trim()) {
    return res.status(400).json({ message: "Title is required" });
  }
  if (typeof content !== "string") {
    return res.status(400).json({ message: "Content is required" });
  }
  if (typeof desc !== "string" || typeof img !== "string") {
    return res.status(400).json({ message: "desc and img must be strings" });
  }
  if (!CATEGORIES.includes(category)) {
    return res.status(400).json({ message: "Invalid category" });
  }

  // use sanitize to prevent XSS attacks
  const safeContent = sanitizeHTML(content);
  if (isEmptyHTML(safeContent)) {
    return res.status(400).json({ message: "Content is required" });
  }

  const media = mediaUrls(safeContent);
  if (media.length > MAX_MEDIA) {
    return res
      .status(400)
      .json({ message: `A post is limited to ${MAX_MEDIA} images and videos` });
  }

  const post = await saveWithUniqueSlug({
    title: title.trim(),
    desc,
    img,
    category,
    content: safeContent,
    user: user._id,
  });

  // not awaited, a slow ImageKit should not delay the response
  removeTempTags([img, ...media]);

  res.status(201).json(post);
};

export const deletePost = async (req, res) => {
  const { id } = req.params;

  const role = req.auth().sessionClaims?.metadata?.role || "user";
  if (role === "admin") {
    await Post.findByIdAndDelete(id);
    await Comment.deleteMany({ post: id });
    return res.status(200).send("Post deleted successfully");
  }

  const user = await User.findOne({ clerkUserId: req.userId });
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const deletePost = await Post.findOneAndDelete({
    _id: id,
    user: user._id,
  });

  if (!deletePost) {
    return res.status(403).json({ message: "you can only delete your post" });
  }
  await Comment.deleteMany({ post: id });

  res.status(200).send("Post deleted successfully");
};

export const featurePost = async (req, res) => {
  const { postId } = req.body;

  const role = req.auth().sessionClaims?.metadata?.role || "user";
  if (role !== "admin") {
    return res.status(403).json({ message: "Forbidden in featurePost" });
  }

  // toggled by the database, so simultaneous requests can't get lost
  const updatedPost = await Post.findByIdAndUpdate(
    postId,
    [{ $set: { isFeatured: { $not: "$isFeatured" } } }],
    { returnDocument: "after", updatePipeline: true }
  );
  if (!updatedPost) {
    return res.status(404).json({ message: "Post not found" });
  }

  res
    .status(200)
    .json({ message: "Post featured status updated", post: updatedPost });
};

export const uploadAuth = async (req, res) => {
  const result = imagekit.getAuthenticationParameters();
  res.send(result);
};
