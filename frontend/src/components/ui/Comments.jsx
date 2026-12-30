import Comment from "./Comment";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useUser } from "@clerk/clerk-react";
import { toast } from "react-toastify";
import { CommentsAPI } from "../../api/req_modules/comments.js";

const fetchCommentsByPostId = async (postId) => {
  const comments = await CommentsAPI.getCommentsByPostId(postId);
  return comments || []; // Ensure we return an array
};

const Comments = ({ postId }) => {
  const { user, isLoaded } = useUser();
  const { isPending, error, data } = useQuery({
    queryKey: ["comments", postId],
    queryFn: () => fetchCommentsByPostId(postId),
  });

  const queryClient = useQueryClient();

  // create a comment
  const mutation = useMutation({
    mutationFn: (newComment) =>
      CommentsAPI.createCommentByPostId(postId, newComment),
    // Refetch the latest comments; returning keeps "sending..." until then
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["comments", postId] }),
    onError: (error) => {
      toast.error(error.message || "Failed to create comment");
    },
  });

  const handleCommentSubmit = (e) => {
    e.preventDefault();
    if (mutation.isPending) return;
    const form = e.target;
    const desc = String(new FormData(form).get("desc")).trim();
    if (!desc) {
      toast.error("Comment cannot be empty");
      return;
    }
    // clear only on success, so a failed comment is not lost
    mutation.mutate({ desc }, { onSuccess: () => form.reset() });
  };

  return (
    <div className="flex flex-col gap-8 lg:w-3/5">
      <h1 className="text-xl underline text-gray-500">Comments</h1>
      {isLoaded && !user ? (
        <p className="text-gray-500 mb-8">
          <Link to="/login" className="text-blue-800 underline">
            Log in
          </Link>{" "}
          to leave a comment.
        </p>
      ) : (
        <form
          className="flex items-center justify-between w-full gap-8 mb-8"
          onSubmit={handleCommentSubmit}
        >
          <textarea
            name="desc"
            aria-label="Comment"
            placeholder="Write a comment..."
            readOnly={mutation.isPending}
            className="w-full  rounded-xl p-4"
            style={{
              border: "1px solid black",
            }}
          ></textarea>
          <button
            disabled={mutation.isPending}
            className="px-4 bg-blue-800 disabled:bg-blue-300 disabled:cursor-not-allowed text-white rounded-xl font-medium"
          >
            Send
          </button>
        </form>
      )}
      {isPending ? (
        <div>Loading comments...</div>
      ) : error ? (
        <div>Error loading comments</div>
      ) : (
        <>
          {/* Optimistic UI update for new comment */}
          {mutation.isPending && (
            <Comment
              pending
              comment={{
                desc: `${mutation.variables?.desc} (sending...)`,
                createdAt: new Date(),
                user: {
                  img: user?.imageUrl || "",
                  username: user?.username || "Anonymous",
                },
              }}
            />
          )}
          {data.map((comment) => (
            <Comment key={comment._id} postId={postId} comment={comment} />
          ))}
        </>
      )}
    </div>
  );
};

export default Comments;
