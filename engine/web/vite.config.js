// Builds one HTML file with everything inside. gallery.py then adds the saved collections to it.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const oneFile = {
  name: "one-file", enforce: "post",
  generateBundle(_, bundle) {
    const page = bundle["index.html"];
    for (const [name, file] of Object.entries(bundle)) {
      if (name.endsWith(".css")) page.source = page.source.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${file.source}</style>`);
      else if (name.endsWith(".js")) {
        const code = file.code.replaceAll("</script", "<\\/script");
        page.source = page.source.replace(/<script type="module"[^>]*><\/script>/, "").replace("</body>", () => `<script type="module">${code}</script>\n</body>`);
      } else continue;
      delete bundle[name];
    }
  },
};
export default defineConfig({ plugins: [react(), oneFile], build: { assetsInlineLimit: 1e8, chunkSizeWarningLimit: 5000, modulePreload: false } });
