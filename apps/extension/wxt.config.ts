import { defineConfig } from "wxt";

// Permissions, host permissions and the keyboard command (docs/specs/05-extension-ui.md §1)
// are added by the tasks that first need them.
export default defineConfig({
  srcDir: "src",
  // Keep WXT's dev server off :3000, which `pnpm --filter api dev` uses.
  dev: { server: { port: 3100 } },
  manifest: {
    name: "AutoSketch",
    description: "Draws your skribbl.io word for you. Switch it on or off any time.",
  },
});
