import express from "express";
import { getUserSavedPosts, savePost } from "../controllers/user.controller.js";
import requireAuth from "../middlewares/requireAuth.js";
import validateId from "../middlewares/validateId.js";
const router = express.Router();

router.get("/saved", requireAuth, getUserSavedPosts);
router.patch("/save", requireAuth, validateId("postId"), savePost);

export default router;
