import { useEffect } from "react";
import { useUser } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-toastify";
import { PostsAPI } from "../../api/req_modules/posts.js";
import { UsersAPI } from "../../api/req_modules/users.js";

const PostMenuActions = ({ post }) => {
  const { user } = useUser();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isLoggedIn = !!user;
  // per user, so switching accounts never shows the previous user's saves
  const savedPostsKey = ["savedPosts", user?.id];

  const {
    isPending,
    error,
    data: savedPosts,
  } = useQuery({
    queryKey: savedPostsKey,
    queryFn: () => UsersAPI.getUserSavedPosts(),
    enabled: isLoggedIn,
    // http.js retries, and only for the same account
    retry: false,
  });

  const isSaved = savedPosts?.includes(post._id) || false;
  const isAdmin = user?.publicMetadata?.role === "admin";
  const isAuthor = !!user && post.user?.clerkUserId === user.id;

  useEffect(() => {
    if (error && isLoggedIn) {
      toast.error("Failed to fetch saved posts");
    }
  }, [error, isLoggedIn]);

  const invalidatePostLists = () => {
    queryClient.invalidateQueries({ queryKey: ["posts"] });
    queryClient.invalidateQueries({ queryKey: ["featuredPosts"] });
  };

  // the page may show another post by the time a response arrives, so the
  // callbacks use the post given to mutate()
  const deleteMutation = useMutation({
    mutationFn: (target) => PostsAPI.deletePost(target._id),
    onSuccess: (data, target) => {
      invalidatePostLists();
      toast.success("Post deleted successfully");
      navigate("/");
      queryClient.removeQueries({ queryKey: ["post", target.slug] });
      queryClient.removeQueries({ queryKey: ["comments", target._id] });
    },
    onError: (error) => {
      toast.error(error.message || "Failed to delete post");
    },
  });

  // same as feature, use optimistic update
  const saveMutation = useMutation({
    mutationFn: () => UsersAPI.savePost(post._id),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: savedPostsKey });
      const prev = queryClient.getQueryData(savedPostsKey);
      queryClient.setQueryData(savedPostsKey, (old) => {
        const ids = old ?? [];
        return ids.includes(post._id)
          ? ids.filter((id) => id !== post._id)
          : [...ids, post._id];
      });
      // the callbacks below may run after switching accounts
      return { prev, key: savedPostsKey };
    },
    onSuccess: (message) => {
      toast.success(message);
    },
    onError: (error, variables, context) => {
      // if unsuccessful, revert to previous state
      if (context?.prev) {
        queryClient.setQueryData(context.key, context.prev);
      }
      toast.error(error.message || "Failed to save post");
    },
    onSettled: (data, error, variables, context) => {
      // let cache invalidation
      queryClient.invalidateQueries({
        queryKey: context?.key ?? savedPostsKey,
      });
    },
  });

  const featureMutation = useMutation({
    mutationFn: (target) => PostsAPI.featurePost(target._id),
    onMutate: async (target) => {
      await queryClient.cancelQueries({ queryKey: ["post", target.slug] });
      const prev = queryClient.getQueryData(["post", target.slug]);

      // Optimistically update the post's isFeatured status
      queryClient.setQueryData(["post", target.slug], (old) =>
        old ? { ...old, isFeatured: !old.isFeatured } : old
      );

      return { prev };
    },
    onSuccess: (res) => {
      toast.success(res.message);
    },
    onError: (error, target, context) => {
      // only if still cached: the post may be deleted or replaced meanwhile
      if (context?.prev) {
        queryClient.setQueryData(["post", target.slug], (old) =>
          old?._id === target._id ? context.prev : old
        );
      }
      toast.error(error.message || "Failed to feature post");
    },
    onSettled: (data, error, target) => {
      queryClient.invalidateQueries({ queryKey: ["post", target.slug] });
      invalidatePostLists();
    },
  });

  const handleDeletePost = () => {
    if (window.confirm("Are you sure you want to delete this post?")) {
      deleteMutation.mutate(post);
    }
  };

  const handleSavePost = () => {
    // check if the user is authenticated
    if (!user) {
      toast.error("You need to be logged in to save posts");
      navigate("/login");
      return;
    }
    saveMutation.mutate();
  };

  const handleFeaturePost = () => {
    // check if the user is authenticated
    if (!user) {
      toast.error("You need to be logged in to feature posts");
      navigate("/login");
      return;
    }

    featureMutation.mutate(post);
  };

  return (
    <div className="flex flex-col gap-2">
      <h1 className="mt-8 mb-4 text-sm font-medium">Actions</h1>

      {!isLoggedIn ? (
        "Login to do more actions!"
      ) : isPending ? (
        "Loading..."
      ) : error ? (
        "Login to do more actions!"
      ) : (
        <button
          disabled={saveMutation.isPending}
          className="flex items-center gap-2 py-2 text-sm cursor-pointer disabled:cursor-not-allowed"
          onClick={handleSavePost}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20px"
            height="20px"
            viewBox="0 0 48 48"
          >
            <path
              d="M12 4C10.3 4 9 5.3 9 7v34l15-9 15 9V7c0-1.7-1.3-3-3-3H12z"
              stroke="black"
              strokeWidth="2"
              // when saveMutation is pending, fill the heart with black if the post is saved, otherwise leave it empty
              //  this can optimistically update the UI

              fill={isSaved ? "black" : "none"}
            ></path>
          </svg>
          <span>save this post</span>
          {saveMutation.isPending && (
            <span className="text-sm text-gray-500">Saving...</span>
          )}
        </button>
      )}

      {isAdmin && (
        // feature post button
        <button
          disabled={featureMutation.isPending}
          className="flex items-center gap-2 py-2 text-sm cursor-pointer disabled:cursor-not-allowed"
          onClick={handleFeaturePost}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            width="20px"
            height="20px"
          >
            <path
              d="M24 2L29.39 16.26L44 18.18L33 29.24L35.82 44L24 37L12.18 44L15 29.24L4 18.18L18.61 16.26L24 2Z"
              stroke="black"
              strokeWidth="2"
              fill={post.isFeatured ? "black" : "none"}
            />
          </svg>
          <span>Feature</span>
          {featureMutation.isPending && (
            <span className="text-xs">(in progress)</span>
          )}
        </button>
      )}

      {(isAuthor || isAdmin) && (
        <button
          disabled={deleteMutation.isPending}
          className="flex items-center gap-2 py-2 text-sm cursor-pointer disabled:cursor-not-allowed"
          onClick={handleDeletePost}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="20px"
            height="20px"
            viewBox="0 0 50 50"
            fill="red"
          >
            <path d="M 21 2 C 19.354545 2 18 3.3545455 18 5 L 18 7 L 10.154297 7 A 1.0001 1.0001 0 0 0 9.984375 6.9863281 A 1.0001 1.0001 0 0 0 9.8398438 7 L 8 7 A 1.0001 1.0001 0 1 0 8 9 L 9 9 L 9 45 C 9 46.645455 10.354545 48 12 48 L 38 48 C 39.645455 48 41 46.645455 41 45 L 41 9 L 42 9 A 1.0001 1.0001 0 1 0 42 7 L 40.167969 7 A 1.0001 1.0001 0 0 0 39.841797 7 L 32 7 L 32 5 C 32 3.3545455 30.645455 2 29 2 L 21 2 z M 21 4 L 29 4 C 29.554545 4 30 4.4454545 30 5 L 30 7 L 20 7 L 20 5 C 20 4.4454545 20.445455 4 21 4 z M 11 9 L 18.832031 9 A 1.0001 1.0001 0 0 0 19.158203 9 L 30.832031 9 A 1.0001 1.0001 0 0 0 31.158203 9 L 39 9 L 39 45 C 39 45.554545 38.554545 46 38 46 L 12 46 C 11.445455 46 11 45.554545 11 45 L 11 9 z M 18.984375 13.986328 A 1.0001 1.0001 0 0 0 18 15 L 18 40 A 1.0001 1.0001 0 1 0 20 40 L 20 15 A 1.0001 1.0001 0 0 0 18.984375 13.986328 z M 24.984375 13.986328 A 1.0001 1.0001 0 0 0 24 15 L 24 40 A 1.0001 1.0001 0 1 0 26 40 L 26 15 A 1.0001 1.0001 0 0 0 24.984375 13.986328 z M 30.984375 13.986328 A 1.0001 1.0001 0 0 0 30 15 L 30 40 A 1.0001 1.0001 0 1 0 32 40 L 32 15 A 1.0001 1.0001 0 0 0 30.984375 13.986328 z" />
          </svg>
          <span>delete this post</span>
          {deleteMutation.isPending && (
            <span className="text-sm text-gray-500">Deleting...</span>
          )}
        </button>
      )}
    </div>
  );
};

export default PostMenuActions;
