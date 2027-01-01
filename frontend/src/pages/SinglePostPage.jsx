import { Link, useParams } from "react-router-dom";
import IKImage from "../components/imagekit/IKImage";
import { Comments, PostMenuActions, Search } from "../components";
import { useQuery } from "@tanstack/react-query";
import { format } from "timeago.js";
import { PostsAPI } from "../api/req_modules/posts";
import { sanitizeHtml } from "../lib/sanitize.js";
import { BROWSE_CATEGORIES } from "../constants/categories.js";
import SinglePostPageSkeleton from "../components/skeletons/SinglePostPageSkeleton";

const AuthorLink = ({ user, className }) =>
  user ? (
    <Link
      to={`/posts?author=${encodeURIComponent(user.username)}`}
      className={className}
    >
      {user.username}
    </Link>
  ) : (
    <span>Deleted user</span>
  );

const SinglePostPage = () => {
  const { slug } = useParams();

  const { isPending, error, data } = useQuery({
    queryKey: ["post", slug],
    queryFn: () => PostsAPI.getPostBySlug(slug),
    // a missing post will not appear on retry
    retry: (count, err) => err?.status !== 404 && count < 1,
  });

  if (isPending)
    return (
      <div>
        <SinglePostPageSkeleton />
      </div>
    );
  if (error?.status === 404)
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center gap-4 text-center">
        <h1 className="text-4xl font-bold text-gray-800">404</h1>
        <p className="text-gray-500">Post not found.</p>
        <Link to="/posts" className="text-blue-800 underline">
          Browse all posts
        </Link>
      </div>
    );
  if (error) return <div>Error: {error.message ?? "Unknown error"}</div>;
  if (!data) return <div>No post found</div>;

  return (
    <div className="flex flex-col gap-8">
      {/* details */}
      <div className="flex gap-8">
        <div className="lg:w-3/5 flex flex-col gap-8">
          <h1 className="text-xl md:text-3xl xl:text-4xl 2xl:text-5xl font-semibold">
            {data.title}
          </h1>
          <div className="flex items-center gap-2 text-gray-500 text-sm">
            <span>written by</span>
            <AuthorLink user={data.user} className="text-blue-800" />
            <span>on</span>
            <Link to={`/posts?cat=${data.category}`} className="text-blue-800">
              {data.category}
            </Link>
            <span>{format(data.createdAt)}</span>
          </div>
          <p className="text-gray-500 font-medium">{data.desc}</p>
        </div>
        {data.img && (
          <div className="hidden lg:block w-2/5">
            <IKImage
              src={data.img}
              alt="post"
              className="rounded-2xl object-cover"
              width="735"
              height="412"
            />
          </div>
        )}
      </div>
      {/* content */}
      <div className="flex flex-col md:flex-row gap-12">
        {/* text */}
        <div className="lg:text-lg flex flex-col gap-4 flex-1 min-w-0">
          <div
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(data.content) }}
          />
        </div>
        {/* menu */}
        <div className="px-4 h-max sticky top-8 flex flex-col gap-4">
          <h1 className=" mb-4 text-sm font-medium">Author</h1>
          <div className="flex flex-col gap-4">
            {/* image and name */}
            <div className="flex  gap-8 items-center">
              {data.user && (
                <IKImage
                  src={data.user.img || "userImg.jpeg"}
                  alt="author"
                  className="rounded-full object-cover"
                  width="50"
                  height="50"
                />
              )}
              <AuthorLink user={data.user} className="text-lg text-blue-800" />
            </div>
          </div>
          <PostMenuActions post={data} />
          <h1 className="mt-8 mb-4 text-sm font-medium">Categories</h1>
          <div className="flex flex-col gap-2 text-sm">
            <Link className="underline" to="/posts">
              All
            </Link>
            {BROWSE_CATEGORIES.map(({ value, label }) => (
              <Link
                key={value}
                className="underline"
                to={`/posts?cat=${value}`}
              >
                {label}
              </Link>
            ))}
            <h1 className="mt-8 mb-4 text-sm font-medium">Search</h1>
            <Search />
          </div>
        </div>
      </div>
      <Comments postId={data._id} />
    </div>
  );
};

export default SinglePostPage;
