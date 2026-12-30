import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import WritePage from "./WritePage.jsx";
import { callsTo, mockNetwork, renderWithProviders } from "../test/utils.jsx";

vi.mock("@clerk/clerk-react", () => ({
  useUser: () => ({ isLoaded: true, isSignedIn: true, user: {} }),
}));
vi.mock("react-quill-new", () => ({
  default: ({ value, onChange }) => (
    <textarea
      aria-label="Content"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

async function fillAndSend() {
  const type = (label, value) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type("Title", "Hello");
  type("Description", "Short");
  fireEvent.change(await screen.findByLabelText("Content"), {
    target: { value: "<p>Body</p>" },
  });
  fireEvent.click(screen.getByRole("button", { name: "send" }));
}

const setup = () =>
  renderWithProviders(<WritePage />, {
    extraRoutes: [["/posts/:slug", <p>post page</p>]],
  });

describe("WritePage", () => {
  it("posts once, navigates to the new slug and refreshes lists", async () => {
    const adapter = mockNetwork(() => [200, { slug: "hello" }]);
    const { client } = setup();
    const invalidate = vi.spyOn(client, "invalidateQueries");

    await fillAndSend();

    expect(await screen.findByText("post page")).toBeTruthy();
    const posts = callsTo(adapter, "post", "/posts");
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0].data)).toMatchObject({
      title: "Hello",
      category: "general",
      content: "<p>Body</p>",
      img: "",
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["posts"] });
  });

  it("cannot be submitted again while the POST is pending", async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    const adapter = mockNetwork(async () => {
      await gate;
      return [200, { slug: "hello" }];
    });
    setup();
    await fillAndSend();

    const button = await screen.findByRole("button", { name: "Loading..." });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    release();

    expect(await screen.findByText("post page")).toBeTruthy();
    expect(callsTo(adapter, "post", "/posts")).toHaveLength(1);
  });

  it("shows the error and does not resend a failed POST", async () => {
    const adapter = mockNetwork(() => [500, { message: "Server down" }]);
    setup();

    await fillAndSend();

    expect(await screen.findByText("Error: Server down")).toBeTruthy();
    await waitFor(() =>
      expect(callsTo(adapter, "post", "/posts")).toHaveLength(1)
    );
  });
});
