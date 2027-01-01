import path from "node:path";
import express from "express";
import { FILES_DIR } from "../lib/storage.js";

// types a browser can show without running scripts, so no html or svg
const INLINE_EXTENSIONS = new Set(
  ".jpg .jpeg .png .gif .webp .avif .bmp .mp4 .m4v .webm .mov .ogv".split(" ")
);

export const serveFiles = express.static(FILES_DIR, {
  index: false,
  setHeaders: (res, filePath) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!INLINE_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
      res.setHeader("Content-Disposition", "attachment");
    }
  },
});
