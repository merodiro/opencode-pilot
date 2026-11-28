// Config for the Vite+ toolchain (`vp`). Plain object on purpose: importing
// "vite-plus" would require it in node_modules, but it is mise-managed. `vp`
// reads the `pack`, `lint` and `fmt` blocks as-is.
export default {
  // `vp pack`: builds the desktop GUI bundle that package exports point at.
  pack: {
    entry: { "gui-experimental": "./src/gui.tsx" },
    outDir: "dist",
    format: ["cjs"],
    platform: "node",
    treeshake: true,
    deps: { neverBundle: [/^@opencode\/plugin/, /^solid-js/] },
  },
  // `vp check`: format, lint and type-check in one pass. Both type options are
  // needed for the type-check step; `vp check --no-fmt --no-lint` runs only it.
  lint: {
    options: { typeAware: true, typeCheck: true },
    ignorePatterns: ["dist/**"],
  },
  fmt: {
    // The sources were written for 80 columns; oxfmt defaults to 100.
    printWidth: 80,
    // Keep package.json key order: release-please and npm own those edits.
    sortPackageJson: false,
    // Generated or machine-owned files.
    ignorePatterns: [
      "dist/**",
      "CHANGELOG.md",
      "package-lock.json",
      ".release-please-manifest.json",
    ],
  },
};
