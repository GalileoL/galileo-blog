import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { toast } from "react-toastify";
import PostMenuActions from "./PostMenuActions.jsx";
import {
  callsTo,
  mockNetwork,
  renderWithProviders,
} from "../../test/utils.jsx";

// signed in without a Clerk username
const account = (id) => ({ id, username: null, publicMetadata: {} });
const clerk = vi.hoisted(() => ({ user: null }));
beforeEach(() => {
  clerk.user = account("u1");
});
vi.mock("@clerk/clerk-react", () => {
  return { useUser: () => ({ user: clerk.user }) };
});
vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const post = { _id: "p1", slug: "s", user: { username: "ada", clerkUserId: "u1" } };

describe("PostMenuActions", () => {
  it("deletes the post and goes home", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const adapter = mockNetwork((c) =>
      c.method === "delete" ? [200, "deleted"] : [200, []]
    );
    const { client } = renderWithProviders(
      <PostMenuActions post={post} />,
      { path: "/posts/s", extraRoutes: [["/", <p>home page</p>]] }
    );
    client.setQueryData(["post", "s"], post);
    const invalidate = vi.spyOn(client, "invalidateQueries");

    fireEvent.click(await screen.findByText("delete this post"));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Post deleted successfully")
    );
    expect(await screen.findByText("home page")).toBeTruthy();
    expect(client.getQueryData(["post", "s"])).toBeUndefined();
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

  // the refetch after a save never answers, so only the rollback can restore
  function failingSave() {
    let fail;
    const gate = new Promise((r) => (fail = r));
    let lists = 0;
    mockNetwork(async (c) => {
      if (c.method === "patch") {
        await gate;
        return [500, { message: "Nope" }];
      }
      if (++lists > 1) await new Promise(() => {});
      return [200, ["other"]];
    });
    return fail;
  }

  it("rolls the save back when it fails", async () => {
    const fail = failingSave();
    const { client } = renderWithProviders(<PostMenuActions post={post} />);
    const saves = () => client.getQueryData(["savedPosts", "u1"]);

    fireEvent.click(await screen.findByText("save this post"));
    await waitFor(() => expect(saves()).toEqual(["other", "p1"]));
    fail();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nope"));
    expect(saves()).toEqual(["other"]);
  });

  it("rolls back for the account that saved, not the current one", async () => {
    const fail = failingSave();
    const Page = () => {
      const [, rerender] = useState(0);
      return (
        <>
          <button onClick={() => rerender((n) => n + 1)}>switch</button>
          <PostMenuActions post={post} />
        </>
      );
    };
    const { client } = renderWithProviders(<Page />);
    const saves = (id) => client.getQueryData(["savedPosts", id]);

    fireEvent.click(await screen.findByText("save this post"));
    await waitFor(() => expect(saves("u1")).toEqual(["other", "p1"]));
    clerk.user = account("u2");
    fireEvent.click(screen.getByText("switch"));
    fail();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nope"));
    expect(saves("u1")).toEqual(["other"]);
    expect(saves("u2")).toBeUndefined();
  });

  it("a late delete response does not touch the post shown now", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let answer;
    const gate = new Promise((r) => (answer = r));
    mockNetwork(async (c) => {
      if (c.method === "delete") await gate;
      return [200, []];
    });
    const other = { ...post, _id: "p2", slug: "s2" };
    const Page = () => {
      const [shown, show] = useState(post);
      return (
        <>
          <button onClick={() => show(other)}>next</button>
          <PostMenuActions post={shown} />
        </>
      );
    };
    const { client } = renderWithProviders(<Page />);
    client.setQueryData(["post", "s"], post);
    client.setQueryData(["post", "s2"], other);

    fireEvent.click(await screen.findByText("delete this post"));
    await screen.findByText("Deleting...");
    fireEvent.click(screen.getByText("next"));
    answer();

    await waitFor(() =>
      expect(client.getQueryData(["post", "s"])).toBeUndefined()
    );
    expect(client.getQueryData(["post", "s2"])).toEqual(other);
  });

  it("hides delete from other users", async () => {
    clerk.user = account("u2");
    mockNetwork(() => [200, []]);
    renderWithProviders(<PostMenuActions post={post} />);
    await screen.findByText("save this post");
    expect(screen.queryByText("delete this post")).toBeNull();
  });
});
