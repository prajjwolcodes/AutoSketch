// Tests for the API app. The tsconfig keeps JSX for Next ("preserve"); tests of app/privacy need it
// compiled, with React's automatic runtime as Next uses.
import { defineConfig } from "vitest/config";

export default defineConfig({
  oxc: { jsx: { runtime: "automatic", importSource: "react" } },
});
