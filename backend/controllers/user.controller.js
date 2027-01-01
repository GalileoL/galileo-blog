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
  const { postId } = req.body;
  const postExists = !!(await Post.exists({ _id: postId }));

  // toggled by the database, so simultaneous requests can't get lost.
  // A deleted post can still be unsaved, but not saved
  const saved = { $ifNull: ["$savedPosts", []] };
  const before = await User.findOneAndUpdate(
    { clerkUserId: req.userId },
    [
      {
        $set: {
          savedPosts: {
            $cond: [
              { $in: [postId, saved] },
              { $filter: { input: saved, cond: { $ne: ["$$this", postId] } } },
              postExists ? { $concatArrays: [saved, [postId]] } : saved,
            ],
          },
        },
      },
    ],
    { returnDocument: "before", updatePipeline: true }
  );
  if (!before) {
    return res.status(404).json({ message: "User not found" });
  }

  if ((before.savedPosts ?? []).includes(postId)) {
    return res.status(200).json("Post unsaved successfully");
  }
  if (!postExists) {
    return res.status(404).json({ message: "Post not found" });
  }
  res.status(200).json("Post saved successfully");
};
