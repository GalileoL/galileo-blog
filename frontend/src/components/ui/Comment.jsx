import { useUser } from "@clerk/clerk-react";
import IKImage from "../imagekit/IKImage";
import { format } from "timeago.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-toastify";
import { CommentsAPI } from "../../api/req_modules/comments.js";

const Comment = ({ postId, comment, pending = false }) => {
  const { user } = useUser();
  const role = user?.publicMetadata?.role || "user";
  const queryClient = useQueryClient();
  const author = comment.user; // null when the account was deleted
  const canDelete =
    !pending &&
    !!user &&
    (role === "admin" || (!!author && author.username === user.username));

  const mutation = useMutation({
    mutationFn: () => CommentsAPI.deleteCommentByCommentId(comment._id),
    onSuccess: () => {
      toast.success("Comment deleted successfully");
      // Refetch so the comment leaves the list
      return queryClient.invalidateQueries({ queryKey: ["comments", postId] });
    },
    onError: (error) => {
      toast.error(error.message || "Failed to delete comment");
    },
  });

  const handleDeleteComment = () => {
    // check if the user is authenticated
    if (!user) {
      toast.error("You need to be logged in to delete comments");
      return;
    }
    mutation.mutate();
  };

  return (
    <div className="p-4 bg-slate-100 rounded-xl mb-8">
      <div className="flex items-center gap-4">
        {author?.img && (
          <IKImage
            src={author.img}
            alt="user"
            className="rounded-full object-cover w-10 h-10"
            width="40"
            height="40"
          />
        )}
        <span className="font-medium">
          {author ? author.username : "Deleted user"}
        </span>
        <span className="text-gray-500 text-sm">
          {format(comment.createdAt)}
        </span>
        {canDelete && (
          <button
            type="button"
            disabled={mutation.isPending}
            className="text-xs text-red-300 hover:text-red-500 cursor-pointer"
            onClick={handleDeleteComment}
          >
            delete
            {mutation.isPending && (
              <span className="ml-2 text-red-500">Deleting...</span>
            )}
          </button>
        )}
      </div>
      <div className="mt-4">
        <p className="text-gray-500 text-sm">{comment.desc}</p>
      </div>
    </div>
  );
};

export default Comment;
