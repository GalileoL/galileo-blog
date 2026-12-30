import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";

const window = new JSDOM("").window;
const DOMPurify = createDOMPurify(window);

const IFRAME_ATTRS = ["class", "src", "width", "height", "allowfullscreen"];

const BASE_OPTIONS = {
  USE_PROFILES: { html: true },
  ADD_TAGS: ["iframe"], // filtered by the hook below
  ADD_ATTR: ["allowfullscreen"],
};

// video embeds must live under our own ImageKit endpoint
const isAllowedEmbed = (src) => {
  try {
    // parsing also resolves "." and ".." segments
    const url = new URL(src);
    const endpoint = new URL(process.env.IMAGEKIT_URL_ENDPOINT);
    const prefix = endpoint.pathname.replace(/\/+$/, "") + "/";
    return (
      url.protocol === "https:" &&
      url.origin === endpoint.origin &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith(prefix) &&
      !/%2f|%5c/i.test(url.pathname) // encoded slashes could hide ".."
    );
  } catch {
    return false;
  }
};

DOMPurify.addHook("uponSanitizeElement", (node, data) => {
  if (data.tagName !== "iframe") return;
  if (!isAllowedEmbed(node.getAttribute("src"))) {
    node.remove();
    return;
  }
  node.textContent = "";
  for (const { name } of [...node.attributes]) {
    if (!IFRAME_ATTRS.includes(name)) node.removeAttribute(name);
  }
});

export const sanitizeHTML = (html, options = {}) => {
  return DOMPurify.sanitize(html, { ...BASE_OPTIONS, ...options });
};

// true for things like "<p><br></p>": no text and no media
export const isEmptyHTML = (html) =>
  !/<(img|iframe|video|audio)\b/i.test(html) &&
  html.replace(/<[^>]*>|&nbsp;|\s/g, "") === "";
