import Post from "../models/post.model.js";
import User from "../models/user.model.js";

export const getUserSavedPosts = async (req, res) => {
  const user = await User.findOne({ clerkUserId: req.userId });
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  res.status(200).json(user.savedPosts);
};

export const savePost = async (req, res) => {
  const clerkUserId = req.userId;
  const { postId } = req.body;

  // unsave if postId is already in user's savedPosts
  const unsaved = await User.findOneAndUpdate(
    { clerkUserId, savedPosts: postId },
    { $pull: { savedPosts: postId } }
  );
  if (unsaved) {
    return res.status(200).json("Post unsaved successfully");
  }

  if (!(await Post.exists({ _id: postId }))) {
    return res.status(404).json({ message: "Post not found" });
  }

  const user = await User.findOneAndUpdate(
    { clerkUserId },
    { $addToSet: { savedPosts: postId } }
  );
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }
  res.status(200).json("Post saved successfully");
};
