import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "react-toastify";
import Comments from "./Comments.jsx";
import {
  callsTo,
  mockNetwork,
  renderWithProviders,
} from "../../test/utils.jsx";

const clerk = vi.hoisted(() => ({ user: null }));
vi.mock("@clerk/clerk-react", () => ({
  useUser: () => ({ isLoaded: true, user: clerk.user }),
}));
vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const ada = { id: "u1", username: null, publicMetadata: {} };
const comment = (_id, desc, user = { username: "ada", clerkUserId: "u1" }) => ({
  _id,
  desc,
  user,
  createdAt: new Date().toISOString(),
});

function server({ fail = false } = {}) {
  let comments = [comment("1", "first"), comment("2", "orphan", null)];
  return mockNetwork((c) => {
    if (c.method === "post") {
      if (fail) return [500, { message: "Nope" }];
      comments = [...comments, comment("3", JSON.parse(c.data).desc)];
      return [201, comments.at(-1)];
    }
    if (c.method === "delete") {
      comments = comments.filter((x) => !c.url.endsWith(x._id));
      return [200, "deleted"];
    }
    return [200, comments];
  });
}

const submit = (value) => {
  const box = screen.getByLabelText("Comment");
  fireEvent.change(box, { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  return box;
};

beforeEach(() => {
  clerk.user = ada;
});

describe("Comments", () => {
  it("creates a comment and clears the box", async () => {
    server();
    renderWithProviders(<Comments postId="p" />);
    await screen.findByText("first");

    const box = submit("  nice  ");

    expect(await screen.findByText("nice")).toBeTruthy();
    await waitFor(() => expect(box.value).toBe(""));
  });

  it("keeps the text when creating fails", async () => {
    const adapter = server({ fail: true });
    renderWithProviders(<Comments postId="p" />);
    await screen.findByText("first");

    const box = submit("keep me");

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Nope"));
    expect(box.value).toBe("keep me");
    expect(callsTo(adapter, "post", "/comments/p")).toHaveLength(1);
  });

  it("rejects a blank comment", async () => {
    const adapter = server();
    renderWithProviders(<Comments postId="p" />);
    await screen.findByText("first");

    submit("   ");

    expect(toast.error).toHaveBeenCalledWith("Comment cannot be empty");
    expect(callsTo(adapter, "post", "/comments/p")).toHaveLength(0);
  });

  it("removes a deleted comment from the list", async () => {
    server();
    renderWithProviders(<Comments postId="p" />);
    await screen.findByText("first");

    fireEvent.click(screen.getByRole("button", { name: "delete" }));

    await waitFor(() => expect(screen.queryByText("first")).toBeNull());
  });

  it("shows a login hint and deleted users when signed out", async () => {
    clerk.user = null;
    server();
    renderWithProviders(<Comments postId="p" />);

    expect(await screen.findByText("Deleted user")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Log in" })).toBeTruthy();
    expect(screen.queryByLabelText("Comment")).toBeNull();
  });
});
