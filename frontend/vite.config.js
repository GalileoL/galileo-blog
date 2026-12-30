import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.js",
    env: {
      VITE_IMAGEKIT_URL_ENDPOINT: "https://ik.imagekit.io/x",
      VITE_IMAGEKIT_PUBLIC_KEY: "public_test",
      VITE_API_URL: "",
    },
  },
  build: {
    outDir: "dist-vite",

    // remove console logs in production
    minify: "terser",
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
      format: {
        // remove all comments
        comments: false,
      },
    },
  },
});
