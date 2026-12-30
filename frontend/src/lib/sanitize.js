import DOMPurify from "dompurify";

// True only for an https URL with the same origin as the ImageKit endpoint
// and a path below the endpoint's path (so /x does not match /xevil).
export function isAllowedVideoSrc(
  src,
  endpoint = import.meta.env.VITE_IMAGEKIT_URL_ENDPOINT
) {
  try {
    const url = new URL(src);
    const base = new URL(endpoint);
    const prefix = base.pathname.replace(/\/?$/, "/");
    return (
      url.protocol === "https:" &&
      url.origin === base.origin &&
      url.pathname.startsWith(prefix)
    );
  } catch {
    return false;
  }
}

// Sanitize post HTML, keeping iframes only for videos hosted on ImageKit.
// Filtering runs on the returned fragment, so no global DOMPurify hooks are needed.
export function sanitizeHtml(html) {
  const fragment = DOMPurify.sanitize(html ?? "", {
    USE_PROFILES: { html: true },
    ADD_TAGS: ["iframe"],
    ADD_ATTR: ["allowfullscreen", "frameborder"],
    RETURN_DOM_FRAGMENT: true,
  });

  fragment.querySelectorAll("iframe").forEach((frame) => {
    const src = frame.getAttribute("src");
    if (!isAllowedVideoSrc(src)) {
      frame.remove();
      return;
    }
    frame.setAttribute("src", new URL(src).href);
    frame.textContent = "";
  });

  // a <template> is inert: nothing loads while we serialize
  const template = document.createElement("template");
  template.content.append(fragment);
  return template.innerHTML;
}
