import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

// `src/render/` は、入力 (render-input) と出力だけで動く作りにするため、
// ほかのディレクトリを import しない。ファイルの深さごとに、`src/` の外へ出る
// 相対パスを禁止する。
const renderBoundary = Array.from({ length: 4 }, (_, depth) => ({
  files: [`src/render/${"*/".repeat(depth)}*.{ts,tsx}`],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: [`${"../".repeat(depth + 1)}**`],
            message: "src/render/ からほかのディレクトリは import できません",
          },
          {
            regex: "^(/|src/|@/|~/)",
            message: "src/render/ からほかのディレクトリは import できません",
          },
        ],
      },
    ],
  },
}));

export default tseslint.config(
  {
    ignores: [
      "node_modules/",
      "dist/",
      "coverage/",
      "runs/",
      "/audition/",
      "apm_modules/",
      ".claude/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
  },
  ...renderBoundary,
  prettier,
);
