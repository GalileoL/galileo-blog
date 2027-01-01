import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AxiosError } from "axios";
import { vi } from "vitest";
import { http } from "../api/http.js";

// Replace the network with a handler: (config) => [status, data]
export function mockNetwork(handler) {
  const adapter = vi.fn(async (config) => {
    const [status, data] = await handler(config);
    const response = { status, data, headers: {}, config };
    if (status >= 400) {
      throw new AxiosError("failed", "ERR", config, null, response);
    }
    return response;
  });
  http.defaults.adapter = adapter;
  return adapter;
}

export const callsTo = (adapter, method, url) =>
  adapter.mock.calls
    .map(([config]) => config)
    .filter((c) => c.method === method && c.url === url);

export function renderWithProviders(ui, { path = "/", search = "", extraRoutes = [] } = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: 0 } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path + search]}>
        <Routes>
          <Route path={path} element={ui} />
          {extraRoutes.map(([path, element]) => (
            <Route key={path} path={path} element={element} />
          ))}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...view, client };
}
