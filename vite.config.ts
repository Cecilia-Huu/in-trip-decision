import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Relative assets keep the finished app portable across root and sub-path hosts.
  base: "./",
  plugins: [react()],
});
