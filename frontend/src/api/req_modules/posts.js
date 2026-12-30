import { http } from "../http.js";
export const PostsAPI = {
  uploadAuth() {
    // each token is single use, so concurrent uploads must not be deduplicated
    return http.get("/posts/upload-auth", { _withAuth: true, _dedupe: false });
  },
  getPosts(params) {
    return http.get("/posts", {
      params: params,
      _withAuth: false, // Assuming posts can be fetched without auth
    });
  },
  getPostBySlug(slug) {
    return http.get(`/posts/${encodeURIComponent(slug)}`, { _withAuth: false });
  },
  createPost(newPost) {
    return http.post("/posts", newPost, { _withAuth: true });
  },
  deletePost(id) {
    return http.delete(`/posts/${id}`, { _withAuth: true });
  },
  featurePost(postId) {
    return http.patch(
      "/posts/feature",
      {
        postId: postId,
      },
      { _withAuth: true }
    );
  },
};
