// Builds src/dev-warnings.jsx alone, as one classic script, for scripts/bundlers.mjs.
export default {
  build: {
    outDir: "dist-dev-warnings",
    emptyOutDir: true,
    rollupOptions: { input: "src/dev-warnings.jsx", output: { format: "iife", entryFileNames: "dev-warnings.js" } },
  },
};
