import path from "node:path";
import ImageKit from "imagekit";

export const imagekit = new ImageKit({
  urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
  publicKey: process.env.IMAGEKIT_PUBLIC_KEY,
  privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
});

// uploaded images carry a "temp" tag until a post uses them.
// never throws: a post must not fail because of ImageKit
const removeTempTag = async (img) => {
  try {
    const filePath = path.posix.join("/", img);
    // plain filters instead of searchQuery, so the name can't inject a query
    const files = await imagekit.listFiles({
      path: path.posix.dirname(filePath),
      name: path.posix.basename(filePath),
      tags: "temp",
    });
    const file = files.find((f) => f.filePath === filePath);
    if (file) {
      await imagekit.bulkRemoveTags([file.fileId], ["temp"]);
    }
  } catch (error) {
    console.error("Error removing temp tag:", error);
  }
};

// path of a file in our ImageKit account from its path or url, or null
const toFilePath = (src) => {
  if (!/^[a-z][a-z\d+.-]*:/i.test(src)) return src;
  const endpoint = process.env.IMAGEKIT_URL_ENDPOINT?.replace(/\/+$/, "");
  if (!endpoint || !src.startsWith(`${endpoint}/`)) return null;
  try {
    return decodeURIComponent(new URL(src).href.slice(endpoint.length).split(/[?#]/)[0]);
  } catch {
    return null;
  }
};

const MAX_MEDIA = 100; // one post must not flood the ImageKit api

// the files used by a post, given as paths or urls
export const removeTempTags = async (sources) => {
  const paths = new Set(sources.filter(Boolean).map(toFilePath).filter(Boolean));
  for (const filePath of [...paths].slice(0, MAX_MEDIA)) {
    await removeTempTag(filePath);
  }
};
