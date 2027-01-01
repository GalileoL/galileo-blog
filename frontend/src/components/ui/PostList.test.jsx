import { expect, it } from "vitest";
import { waitFor } from "@testing-library/react";
import PostList from "./PostList.jsx";
import { mockNetwork, renderWithProviders } from "../../test/utils.jsx";

it("keeps the filters but not the paging of the address bar", async () => {
  const adapter = mockNetwork(() => [200, { posts: [], hasMore: false }]);
  renderWithProviders(<PostList />, { path: "/", search: "?cat=seo&page=7" });
  await waitFor(() => expect(adapter).toHaveBeenCalled());
  expect(adapter.mock.calls[0][0].params).toEqual({
    cat: "seo",
    page: 1,
    limit: 10,
  });
});
