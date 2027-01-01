import { describe, expect, it } from "vitest";
import DOMPurify from "dompurify";
import { sanitizeHtml } from "./sanitize.js";

const frame = (src) => `<iframe class="ql-video" src="${src}"></iframe>`;

describe("sanitizeHtml", () => {
  it("keeps a video hosted under the ImageKit endpoint", () => {
    const html = sanitizeHtml(frame("https://ik.imagekit.io/x/v.mp4"));
    expect(html).toContain('src="https://ik.imagekit.io/x/v.mp4"');
    expect(html).toContain("<iframe");
  });

  it.each([
    "https://ik.imagekit.io/xevil/v.mp4",
    "https://ik.imagekit.io/x/../evil/v.mp4",
    "https://ik.imagekit.io.evil.com/x/v.mp4",
    "https://ik.imagekit.io@evil.com/x/v.mp4",
    "http://ik.imagekit.io/x/v.mp4",
    "//ik.imagekit.io/x/v.mp4",
    "/x/v.mp4",
    "javascript:alert(1)",
  ])("removes the iframe for %s", (src) => {
    expect(sanitizeHtml(frame(src))).not.toContain("<iframe");
  });

  it("strips scripts, handlers and srcdoc", () => {
    const html = sanitizeHtml(
      '<p onclick="x()">hi<script>x()</script></p><iframe srcdoc="<b>"></iframe>'
    );
    expect(html).toBe("<p>hi</p>");
  });

  it("removes page-wide styling and form controls", () => {
    expect(
      sanitizeHtml(
        '<p>a</p><style>body{display:none}</style><form><input></form><p id="root" class="fixed ql-align-center" style="position:fixed;color:red">b</p>'
      )
    ).toBe('<p>a</p><p class="ql-align-center" style="color: red;">b</p>');
  });

  it("does not change the default DOMPurify behaviour", () => {
    sanitizeHtml(frame("https://ik.imagekit.io/x/v.mp4"));
    expect(
      DOMPurify.sanitize(frame("https://ik.imagekit.io/x/v.mp4"))
    ).not.toContain("<iframe");
  });
});
