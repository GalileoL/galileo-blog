import Post from "../models/post.model.js";

const increaseVisit = async (req, res, next) => {
  const slug = req.params.slug;

  try {
    await Post.findOneAndUpdate({ slug }, { $inc: { visit: 1 } });
  } catch (error) {
    // a missed visit should not break the page
    console.error("Error increasing visit:", error);
  }

  next();
};

export default increaseVisit;
