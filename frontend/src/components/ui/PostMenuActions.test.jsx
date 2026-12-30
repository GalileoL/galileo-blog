import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "react-toastify";
import PostMenuActions from "./PostMenuActions.jsx";
import {
  callsTo,
  mockNetwork,
  renderWithProviders,
} from "../../test/utils.jsx";

vi.mock("@clerk/clerk-react", () => {
  const user = { id: "u1", username: "ada", publicMetadata: {} };
  return { useUser: () => ({ user }) };
});
vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const post = { _id: "p1", slug: "s", user: { username: "ada" } };

describe("PostMenuActions", () => {
  it("deletes the post and goes home", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const adapter = mockNetwork((c) =>
      c.method === "delete" ? [200, "deleted"] : [200, []]
    );
    const { client } = renderWithProviders(
      <PostMenuActions post={post} />,
      {}
    );
    const invalidate = vi.spyOn(client, "invalidateQueries");

    fireEvent.click(await screen.findByText("delete this post"));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Post deleted successfully")
    );
    expect(callsTo(adapter, "delete", "/posts/p1")).toHaveLength(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["posts"] });
  });

  it("marks the post saved before the server answers", async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    let saved = [];
    mockNetwork(async (c) => {
      if (c.method === "patch") {
        await gate;
        saved = ["p1"];
        return [200, "Post saved"];
      }
      return [200, saved];
    });
    const { client } = renderWithProviders(<PostMenuActions post={post} />);

    fireEvent.click(await screen.findByText("save this post"));

    await waitFor(() =>
      expect(client.getQueryData(["savedPosts", "u1"])).toEqual(["p1"])
    );
    expect(toast.success).not.toHaveBeenCalled();
    release();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Post saved")
    );
  });

  it("rolls the save back when it fails", async () => {
    mockNetwork((c) =>
      c.method === "patch" ? [500, { message: "Nope" }] : [200, ["other"]]
    );
    const { client } = renderWithProviders(<PostMenuActions post={post} />);

    fireEvent.click(await screen.findByText("save this post"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nope"));
    expect(client.getQueryData(["savedPosts", "u1"])).toEqual(["other"]);
  });
});
