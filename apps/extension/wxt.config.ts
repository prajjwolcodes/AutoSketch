import { defineConfig } from "wxt";
import { resolveApiBase } from "./src/api-base";
import { ANOTHER_COMMAND } from "./src/background/another";
import { TOGGLE_COMMAND, iconPaths } from "./src/background/switch";
import { SKRIBBL_MATCHES } from "./src/skribbl/selectors";

/**
 * Public key (base64 DER SubjectPublicKeyInfo, RSA 2048). Chrome and Edge derive the extension ID
 * from it, so every unpacked or dev build has the same ID: kjeiofaemfnadmmfhlechlebgalpfkgc
 * (origin chrome-extension://kjeiofaemfnadmmfhlechlebgalpfkgc, for ALLOWED_ORIGINS on the API).
 * The private key is apps/extension/extension-key.pem, gitignored and not in the repo; it is only
 * needed to pack a .crx with this ID. Spec 05 §1.
 */
const EXTENSION_PUBLIC_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApivJrZX8D0hHnrBgKKimzWntQECH+5eCvt2IGf+i7iERnJqcDVeRCelyRb7rQYbN0IDjmcEr18/Yo8HhOnnYt+c3WkxeL/tb5hobmO6I3jxIEL8ImT3rdzE7Sf0l+z+gzEu37wa1zKxLeyT2MU16o3715Gmzgc17kICng1yAeL3Ie2yBYCDXUKZ95GF7Iv0qyM5Sz5UUSFXx9mJgN8jtQg8adxkKYMfJnEARWO6lIzD7xGSzFoUDegNuNRr94X+QSv7syR/4NJYcoNTemmJ/C2nNptLJp89apZh9sDKsxlZ34DVODofUGyl2lJRRWfsHS3vlWMtmNHQDG42rZpbR5wIDAQAB";

/**
 * A store build (spec 06 §4), set by scripts/zip-store.ts: the same production build, without our
 * `key`, in `.output/<browser>-mv3-store/` and `…-<browser>-store.zip`. Not a WXT mode: WXT keeps
 * its own logging and dev code out only when the mode is exactly "production".
 */
export const isStoreBuild = () => process.env.AUTOSKETCH_STORE === "1";

export default defineConfig({
  srcDir: "src",
  // WXT defaults to :3000, a common dev port; the API's dev server is on :3001.
  dev: { server: { port: 3100 } },
  ...(isStoreBuild() && {
    outDirTemplate: "{{browser}}-mv{{manifestVersion}}-store",
    zip: { artifactTemplate: "{{name}}-{{packageVersion}}-{{browser}}-store.zip" },
  }),
  // A function, because WXT loads apps/extension/.env into process.env after reading this file.
  manifest: () => ({
    name: "AutoSketch",
    description: "Draws your skribbl.io word for you. Switch it on or off any time.",
    permissions: ["storage"],
    // The API origin must match what the background fetches (src/api-base.ts).
    host_permissions: [...SKRIBBL_MATCHES, `${resolveApiBase(process.env.WXT_API_BASE)}/*`],
    commands: {
      [TOGGLE_COMMAND]: {
        suggested_key: { default: "Alt+Shift+D" },
        description: "Turn AutoSketch on or off",
      },
      [ANOTHER_COMMAND]: {
        suggested_key: { default: "Alt+Shift+S" },
        description: "Draw another picture of your word",
      },
    },
    // Grey until the background has read the switch (it starts OFF). WXT adds `icons` from
    // public/icon/ and the popup from entrypoints/popup/.
    action: { default_title: "AutoSketch", default_icon: iconPaths(false) },
    // Store zips leave the key out: the store gives the item its own key and ID (spec 06 §4).
    ...(!isStoreBuild() && { key: EXTENSION_PUBLIC_KEY }),
  }),
});
