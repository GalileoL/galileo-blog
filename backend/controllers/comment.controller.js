import Comment from "../models/comment.model.js";
import Post from "../models/post.model.js";
import User from "../models/user.model.js";

const MAX_COMMENT_LENGTH = 1000;

export const getCommentsByPostId = async (req, res) => {
  const comments = await Comment.find({ post: req.params.postId })
    .populate("user", "username img clerkUserId")
    .sort({ createdAt: -1 });
  res.status(200).json(comments);
};

export const createCommentByPostId = async (req, res) => {
  const user = await User.findOne({ clerkUserId: req.userId });
  if (!user) {
    return res.status(401).json({ message: "user is not found" });
  }

  const desc = req.body?.desc;
  if (typeof desc !== "string" || !desc.trim()) {
    return res.status(400).json({ message: "Comment is required" });
  }
  if (desc.trim().length > MAX_COMMENT_LENGTH) {
    return res.status(400).json({
      message: `Comment is limited to ${MAX_COMMENT_LENGTH} characters`,
    });
  }

  const { postId } = req.params;
  if (!(await Post.exists({ _id: postId }))) {
    return res.status(404).json({ message: "Post not found" });
  }

  const comment = await Comment.create({
    desc: desc.trim(),
    post: postId,
    user: user._id,
  });
  // the post may have been deleted meanwhile, together with its comments
  if (!(await Post.exists({ _id: postId }))) {
    await Comment.deleteOne({ _id: comment._id });
    return res.status(404).json({ message: "Post not found" });
  }
  res.status(201).json(comment);
};

export const deleteCommentByCommentId = async (req, res) => {
  const { commentId } = req.params;

  const role = req.auth().sessionClaims?.metadata?.role || "user";
  if (role === "admin") {
    await Comment.findByIdAndDelete(commentId);
    return res.status(200).json({ message: "Comment deleted successfully" });
  }

  const user = await User.findOne({ clerkUserId: req.userId });
  if (!user) {
    return res.status(401).json({ message: "user is not found" });
  }

  const deletedComment = await Comment.findOneAndDelete({
    _id: commentId,
    user: user._id,
  });
  if (!deletedComment) {
    return res
      .status(403)
      .json({ message: "you can only delete your comment" });
  }
  res.status(200).json({ message: "Comment deleted successfully" });
};
