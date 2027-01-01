import { describe, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { upload } from "@imagekit/react";
import { toast } from "react-toastify";
import IKUpload from "./IKUpload.jsx";
import { setAuthTokenProvider } from "../../auth/tokenProvider.js";
import { mockNetwork, renderWithProviders } from "../../test/utils.jsx";

vi.mock("@imagekit/react", () => ({ upload: vi.fn() }));
vi.mock("react-toastify", () => ({ toast: { error: vi.fn() } }));

const credentials = { token: "t", expire: 1, signature: "s" };

function pick() {
  const setProgress = vi.fn();
  const setData = vi.fn();
  const { container } = renderWithProviders(
    <IKUpload setProgress={setProgress} setData={setData}>
      pick
    </IKUpload>
  );
  fireEvent.change(container.querySelector("input"), {
    target: { files: [new File(["a"], "a.png", { type: "image/png" })] },
  });
  return { setProgress, setData };
}

describe("IKUpload", () => {
  it("uploads with credentials fetched by an authenticated GET", async () => {
    setAuthTokenProvider(async () => "jwt");
    const adapter = mockNetwork(() => [200, credentials]);
    upload.mockResolvedValue({ url: "u" });

    const { setData } = pick();

    await waitFor(() => expect(setData).toHaveBeenCalledWith({ url: "u" }));
    const [config] = adapter.mock.calls[0];
    expect(config.method).toBe("get");
    expect(config.url).toBe("/posts/upload-auth");
    expect(config.headers.Authorization).toBe("Bearer jwt");
    expect(upload.mock.calls[0][0]).toMatchObject(credentials);
  });

  it("shows a toast and resets progress on failure", async () => {
    mockNetwork(() => [200, credentials]);
    upload.mockImplementation(async ({ onProgress }) => {
      onProgress({ loaded: 1, total: 2 });
      throw new Error("network");
    });

    const { setProgress, setData } = pick();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Upload failed: network")
    );
    expect(setProgress.mock.calls).toEqual([[50], [0]]);
    expect(setData).not.toHaveBeenCalled();
  });
});
