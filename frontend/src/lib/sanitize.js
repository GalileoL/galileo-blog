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

// What the editor produces; keep in sync with backend/lib/sanitize.js
const SAFE_STYLES = ["color", "background-color", "text-align"];
const SAFE_CLASS =
  /^(w-full|ql-(align|indent|size|font|direction|video|code-block|syntax|formula|ui)[\w-]*)$/;

// a post must not restyle or cover the page around it
function limitStyling(node) {
  const style = SAFE_STYLES.map((name) => [
    name,
    node.style.getPropertyValue(name),
  ])
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ");
  if (style) node.setAttribute("style", style);
  else node.removeAttribute("style");

  const classes = [...node.classList].filter((c) => SAFE_CLASS.test(c));
  if (classes.length) node.setAttribute("class", classes.join(" "));
  else node.removeAttribute("class");
}

// Sanitize post HTML, keeping iframes only for videos hosted on ImageKit.
// Filtering runs on the returned fragment, so no global DOMPurify hooks are needed.
export function sanitizeHtml(html) {
  const fragment = DOMPurify.sanitize(html ?? "", {
    USE_PROFILES: { html: true },
    ADD_TAGS: ["iframe"],
    ADD_ATTR: ["allowfullscreen", "frameborder"],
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
    RETURN_DOM_FRAGMENT: true,
  });

  fragment.querySelectorAll("[style], [class]").forEach(limitStyling);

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
