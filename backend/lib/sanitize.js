import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";

const window = new JSDOM("").window;
const DOMPurify = createDOMPurify(window);

const IFRAME_ATTRS = ["class", "src", "width", "height", "allowfullscreen"];

const BASE_OPTIONS = {
  USE_PROFILES: { html: true },
  ADD_TAGS: ["iframe"], // filtered by the hook below
  ADD_ATTR: ["allowfullscreen"],
  // a post must not restyle or imitate the page around it
  FORBID_TAGS: [
    "style",
    "form",
    "input",
    "button",
    "textarea",
    "select",
    "option",
    "fieldset",
    "dialog",
  ],
  FORBID_ATTR: ["id"],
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

// what the editor produces; keep in sync with frontend/src/lib/sanitize.js
const SAFE_STYLES = ["color", "background-color", "text-align"];
const SAFE_CLASS =
  /^(w-full|ql-(align|indent|size|font|direction|video|code-block|syntax|formula|ui)[\w-]*)$/;

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.hasAttribute?.("style")) {
    const style = SAFE_STYLES.map((name) => [
      name,
      node.style.getPropertyValue(name),
    ])
      .filter(([, value]) => value)
      .map(([name, value]) => `${name}: ${value};`)
      .join(" ");
    if (style) node.setAttribute("style", style);
    else node.removeAttribute("style");
  }
  if (node.hasAttribute?.("class")) {
    const classes = [...node.classList].filter((c) => SAFE_CLASS.test(c));
    if (classes.length) node.setAttribute("class", classes.join(" "));
    else node.removeAttribute("class");
  }
});

export const sanitizeHTML = (html, options = {}) => {
  return DOMPurify.sanitize(html, { ...BASE_OPTIONS, ...options });
};

// true for things like "<p><br></p>": no text and no media
export const isEmptyHTML = (html) =>
  !/<(img|iframe|video|audio)\b/i.test(html) &&
  html.replace(/<[^>]*>|&nbsp;|\s/g, "") === "";

// urls of the images and videos in a post
export const mediaUrls = (html) => {
  const doc = new window.DOMParser().parseFromString(html, "text/html");
  return [...doc.querySelectorAll("img[src], iframe[src], video[src]")].map(
    (node) => node.getAttribute("src")
  );
};
