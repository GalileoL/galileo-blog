import { upload } from "@imagekit/react";
import { useRef, useState } from "react";
import { toast } from "react-toastify";
import { PostsAPI } from "../../api/req_modules/posts";

const IKUpload = ({
  children,
  type = "image",
  setProgress,
  setData,
  onPendingChange, // called with true when an upload starts, false when it ends
  className,
  accept,
}) => {
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);

  //   single file upload handler
  const handleSingleFileUpload = async (file) => {
    // short-lived ImageKit credentials from our backend
    const { token, expire, signature } = await PostsAPI.uploadAuth();

    return upload({
      file,
      fileName: file.name,
      expire,
      token,
      signature,
      publicKey: import.meta.env.VITE_IMAGEKIT_PUBLIC_KEY,
      urlEndpoint: import.meta.env.VITE_IMAGEKIT_URL_ENDPOINT,
      tags: ["temp"], // add temp tags for uploaded images
      onProgress: (event) => {
        // process percentage progress
        if (event && event.total) {
          setProgress(Math.round((event.loaded / event.total) * 100));
        }
      },
    });
  };

  const handlePick = async (files) => {
    if (!files || files.length === 0) return;

    setBusy(true);
    onPendingChange?.(true);
    try {
      const res = await handleSingleFileUpload(files[0]);
      setProgress(100);
      setData(res);
    } catch (err) {
      // reset, otherwise the form stays locked on a partial progress
      setProgress(0);
      toast.error(`Upload failed: ${err?.message || "Unknown error"}`);
    } finally {
      setBusy(false);
      onPendingChange?.(false);
    }
  };

  const triggerPick = () => {
    if (!busy) {
      inputRef.current?.click();
    }
  };

  return (
    <div
      className={className ?? "cursor-pointer"}
      onClick={triggerPick}
      aria-disabled={busy}
    >
      <input
        type="file"
        ref={inputRef}
        onChange={(e) => {
          handlePick(e.target.files);
          e.target.value = null; // Reset input value to allow re-uploading the same file
        }}
        className="hidden"
        accept={accept ?? `${type}/*`}
      />
      {children}
    </div>
  );
};

export default IKUpload;
