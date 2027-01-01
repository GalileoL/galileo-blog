import { useUser } from "@clerk/clerk-react";
import "react-quill-new/dist/quill.snow.css";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { IKUpload } from "../components";
import { sanitizeHtml } from "../lib/sanitize.js";
import { CATEGORIES } from "../constants/categories.js";
import { PostsAPI } from "../api/req_modules/posts.js";
import WritePageSkeleton from "../components/skeletons/WritePageSkeleton.jsx";
import ReactQuillSkeleton from "../components/skeletons/ReactQuillSkeleton.jsx";

const ReactQuill = lazy(() => import("react-quill-new"));

const escapeAttr = (v) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

const WritePage = () => {
  const { isLoaded, isSignedIn } = useUser();
  const [value, setValue] = useState("");
  const [cover, setCover] = useState("");
  const [progress, setProgress] = useState(0);
  // counted, not derived from the progress: that is 0 or 100 while waiting
  const [uploads, setUploads] = useState(0);
  const trackUpload = (pending) => setUploads((n) => n + (pending ? 1 : -1));

  // insert uploaded image and video into the react-quill editor
  const insertImage = (file) =>
    setValue(
      (prev) =>
        `${prev}<img src="${escapeAttr(file.url)}" alt="image" class="w-full" />`
    );
  const insertVideo = (file) =>
    setValue(
      (prev) =>
        `${prev}<iframe class="ql-video" frameborder="0" allowfullscreen="true" src="${escapeAttr(file.url)}"></iframe>`
    );

  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // this is for sending the post data to the backend
  // we use react-query to handle the mutation
  const mutation = useMutation({
    mutationFn: (newPost) => PostsAPI.createPost(newPost),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      queryClient.invalidateQueries({ queryKey: ["featuredPosts"] });
      // a deleted post may have used the same slug
      queryClient.removeQueries({ queryKey: ["post", res.slug] });
      toast.success("Post created successfully!");
      navigate(`/posts/${res.slug}`);
    },
  });

  if (!isLoaded)
    return (
      <div>
        <WritePageSkeleton />
      </div>
    );
  if (isLoaded && !isSignedIn)
    return <div>You must be signed in to write a post</div>;

  const handleSubmit = (e) => {
    // Prevent the default form submission, keep SPA handling
    e.preventDefault();
    if (uploads > 0) {
      toast.error("Please wait for the upload to finish");
      return;
    }
    const formData = new FormData(e.target);

    // XSS protection: sanitize the content
    const safeContent = sanitizeHtml(value);

    const data = {
      img: cover?.filePath || "",
      title: formData.get("title"),
      category: formData.get("category"),
      desc: formData.get("desc"),
      content: safeContent,
    };
    // check title
    if (!data.title) {
      toast.error("Title is required");
      return;
    }
    // check description
    if (!data.desc) {
      toast.error("Description is required");
      return;
    }
    // check content
    if (!data.content) {
      toast.error("Content is required");
      return;
    }

    mutation.mutate(data);
  };

  const editorDisabled = mutation.isPending || uploads > 0;

  return (
    <div className="flex flex-col gap-6 md:h-[calc(100vh-80px)]">
      <h1 className="text-cl font-light">Create a new post</h1>
      <form onSubmit={handleSubmit} className="flex flex-col gap-6 flex-1 mb-6">
        <IKUpload
              type="image"
              setProgress={setProgress}
              setData={setCover}
              onPendingChange={trackUpload}
            >
          <button
            type="button"
            className=" bg-white w-max p-2 shadow-md rounded-xl text-sm text-gray-500"
          >
            Add a cover image
          </button>
        </IKUpload>
        {/* if select cover image (uploaded cover image), show preview */}
        {cover && (
          <div className="relative w-64 sm:w-72 md:w-80 lg:w-[28rem] aspect-video">
            {/* preview */}
            <img
              src={
                cover.url ||
                `${import.meta.env.VITE_IMAGEKIT_URL_ENDPOINT}/${
                  cover.filePath
                }`
              }
              alt="Cover"
              className="h-full w-full object-cover rounded-2xl shadow-lg ring-1 ring-black/10"
            />

            {/* left up corner remove button */}
            <button
              type="button"
              onClick={() => setCover(null)}
              className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-red-500/90 px-3 py-1.5
                 text-xs font-medium text-white shadow-sm hover:bg-red-600 focus:outline-none
                 focus-visible:ring-2 focus-visible:ring-white/80 transition"
              aria-label="Remove cover"
            >
              Remove
            </button>
          </div>
        )}

        <label htmlFor="title" className="sr-only">
          Title
        </label>
        <input
          id="title"
          type="text"
          placeholder="My Awesome Story"
          className=" p-2 text-4xl font-semibold bg-transparent outline-none"
          name="title"
        />
        <div className="flex items-center gap-4">
          <label htmlFor="category" className="text-sm ">
            Choose a category:
          </label>
          <select
            name="category"
            id="category"
            className="rounded-xl bg-white shadow-md  p-2"
          >
            {CATEGORIES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <label htmlFor="desc" className="sr-only">
          Description
        </label>
        <textarea
          name="desc"
          id="desc"
          placeholder="A short description of your post"
          className="bg-white shadow-md rounded-xl p-4"
        ></textarea>
        <div className="flex flex-1">
          <div className="flex flex-col gap-2 mr-2">
            <IKUpload
              type="image"
              setProgress={setProgress}
              setData={insertImage}
              onPendingChange={trackUpload}
            >
              <span> 🌉</span>
            </IKUpload>
            <IKUpload
              type="video"
              setProgress={setProgress}
              setData={insertVideo}
              onPendingChange={trackUpload}
            >
              <span> 🎥</span>
            </IKUpload>
          </div>
          {/* lazy load editor */}
          <Suspense
            fallback={
              <div>
                <ReactQuillSkeleton />
              </div>
            }
          >
            <ReactQuill
              theme="snow"
              className="bg-white shadow-md rounded-xl p-2 flex-1"
              value={value}
              onChange={setValue}
              readOnly={editorDisabled}
            />
          </Suspense>
        </div>
        <button
          disabled={editorDisabled}
          className="bg-blue-800 disabled:bg-blue-300 disabled:cursor-not-allowed text-white  rounded-xl font-medium mt-4 p-2 w-36 cursor-pointer"
        >
          {mutation.isPending ? "Loading..." : "send"}
        </button>
        {"progress: " + progress + "%"}
        {mutation.isError && (
          <div className="text-red-500">Error: {mutation.error.message}</div>
        )}
      </form>
    </div>
  );
};

export default WritePage;
