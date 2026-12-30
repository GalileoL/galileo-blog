import express from "express";

import {
  getCommentsByPostId,
  createCommentByPostId,
  deleteCommentByCommentId,
} from "../controllers/comment.controller.js";
import requireAuth from "../middlewares/requireAuth.js";
import validateId from "../middlewares/validateId.js";
const router = express.Router();

router.get("/:postId", validateId("postId"), getCommentsByPostId);
router.post(
  "/:postId",
  requireAuth,
  validateId("postId"),
  createCommentByPostId
);
router.delete(
  "/:commentId",
  requireAuth,
  validateId("commentId"),
  deleteCommentByCommentId
);

export default router;
