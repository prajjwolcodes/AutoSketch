// The checks behind `pnpm --filter extension check:build` (docs/TASKS.md T6.3): the built
// extension stays under the PRD's size limit (NFR3) and asks for exactly the permissions in
// docs/specs/05-extension-ui.md §1. Pure functions, tested in test/build-check.test.ts.

/** PRD NFR3: the extension's files, unpacked, stay under 300 KB (300,000 bytes). */
export const SIZE_LIMIT_BYTES = 300_000;

export type Permissions = { permissions: string[]; host_permissions: string[] };

/**
 * The permissions spec 05 §1's manifest block lists, with `<WXT_API_BASE>` replaced by `apiBase`.
 * Throws if the spec no longer has them in the expected form.
 */
export function specPermissions(spec: string, apiBase: string): Permissions {
  const section = spec.slice(spec.indexOf("## 1. Manifest"), spec.indexOf("## 2."));
  const list = (name: string): string[] => {
    const match = new RegExp(`^\\s*${name}: (\\[[^\\]]*\\]),`, "m").exec(section);
    if (match?.[1] === undefined) throw new Error(`spec 05 §1 has no ${name} line`);
    return (JSON.parse(match[1]) as string[]).map((value) =>
      value.replace("<WXT_API_BASE>", apiBase),
    );
  };
  return { permissions: list("permissions"), host_permissions: list("host_permissions") };
}

/** Manifest keys that would ask for more access than spec 05 §1 allows. */
const MORE_ACCESS = [
  "optional_permissions",
  "optional_host_permissions",
  "web_accessible_resources",
  "externally_connectable",
] as const;

/** What is wrong with a built manifest's access; empty if it matches spec 05 §1 exactly. */
export function permissionProblems(
  manifest: Record<string, unknown>,
  expected: Permissions,
): string[] {
  const problems: string[] = [];
  const same = (a: unknown, b: string[]) =>
    Array.isArray(a) && a.length === b.length && a.every((value, i) => value === b[i]);
  for (const key of ["permissions", "host_permissions"] as const) {
    if (!same(manifest[key] ?? [], expected[key])) {
      problems.push(
        `${key} is ${JSON.stringify(manifest[key] ?? [])}, spec 05 §1 says ${JSON.stringify(expected[key])}`,
      );
    }
  }
  for (const key of MORE_ACCESS) {
    if (key in manifest) problems.push(`${key} is set; spec 05 §1 has none`);
  }
  const scripts = (manifest.content_scripts ?? []) as { matches?: string[] }[];
  for (const script of scripts) {
    const extra = (script.matches ?? []).filter((m) => !expected.host_permissions.includes(m));
    if (extra.length > 0) problems.push(`a content script also matches ${extra.join(", ")}`);
  }
  return problems;
}

/**
 * What is wrong with a store build's manifest (spec 06 §4): it must not carry our `key`, because
 * the store gives the item its own key and ID.
 */
export function storeProblems(manifest: Record<string, unknown>): string[] {
  return "key" in manifest ? ["has a key; a store zip must not (spec 06 §4)"] : [];
}

export type SizedFile = { path: string; bytes: number };

/** Total bytes, and whether they are under the limit. */
export function sizeTotal(files: SizedFile[], limit = SIZE_LIMIT_BYTES) {
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  return { total, limit, ok: total < limit };
}
