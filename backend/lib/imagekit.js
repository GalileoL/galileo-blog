import path from "node:path";
import ImageKit from "imagekit";

export const imagekit = new ImageKit({
  urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
  publicKey: process.env.IMAGEKIT_PUBLIC_KEY,
  privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
});

// uploaded images carry a "temp" tag until a post uses them.
// never throws: a post must not fail because of ImageKit
export const removeTempTag = async (img) => {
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
