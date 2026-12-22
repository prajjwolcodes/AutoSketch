// Build-time variables WXT passes to the extension from apps/extension/.env (see .env.example).
interface ImportMetaEnv {
  /** The AutoSketch API's base URL; read through `resolveApiBase`. */
  readonly WXT_API_BASE?: string;
}
