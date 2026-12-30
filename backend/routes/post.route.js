import express from "express";
import {
  getPosts,
  getPostBySlug,
  createPost,
  deletePost,
  uploadAuth,
  featurePost,
} from "../controllers/post.controller.js";
import requireAuth from "../middlewares/requireAuth.js";
import validateId from "../middlewares/validateId.js";
import increaseVisit from "../middlewares/increaseVisit.js";

const router = express.Router();

router.get("/upload-auth", requireAuth, uploadAuth);
router.get("/", getPosts);
router.get("/:slug", increaseVisit, getPostBySlug);
router.post("/", requireAuth, createPost);
router.delete("/:id", requireAuth, validateId("id"), deletePost);
router.patch("/feature", requireAuth, validateId("postId"), featurePost);

export default router;
