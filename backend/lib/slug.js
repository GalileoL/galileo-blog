// used by GET /api/posts/upload-auth and PATCH /api/posts/feature
export const RESERVED_SLUGS = new Set(["upload-auth", "feature"]);

// keep letters and numbers of any language, everything else becomes "-"
export const slugify = (title) => {
  const words = title
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-");
  // spread by code point, so a character is never cut in half
  const slug = [...words].slice(0, 100).join("").replace(/^-+|-+$/g, "");
  return slug || "post";
};
