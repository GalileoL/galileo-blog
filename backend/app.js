import express from "express";
import cors from "cors";
import { clerkMiddleware } from "@clerk/express";
import userRoute from "./routes/user.route.js";
import postRoute from "./routes/post.route.js";
import commentRoute from "./routes/comment.route.js";
import webhookRoute from "./routes/webhook.route.js";
import uploadRoute from "./routes/upload.route.js";
import { serveFiles } from "./middlewares/serveFiles.js";

const app = express();

// CLIENT_URL can be a comma-separated list of origins
const allowedOrigins = (process.env.CLIENT_URL || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins }));
app.use(clerkMiddleware());

// these two read the request body themselves, keep them before express.json()
app.use("/api/webhooks", webhookRoute);
app.use("/api/upload", uploadRoute);

// posts carry rich text, the default 100kb is too small
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/files", serveFiles);

app.use("/api/users", userRoute);
app.use("/api/posts", postRoute);
app.use("/api/comments", commentRoute);

app.use((req, res) => {
  res.status(404).json({ message: "Not found" });
});

// error handling
app.use((err, req, res, next) => {
  const isClientError = err.status >= 400 && err.status < 500;
  if (!isClientError) {
    console.error("Error occurred:", err);
  }
  if (res.headersSent) {
    return next(err);
  }

  res
    .status(isClientError ? err.status : 500)
    .json({ message: isClientError ? err.message : "Internal server error" });
});

export default app;
