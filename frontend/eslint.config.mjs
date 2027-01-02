import { FlatCompat } from "@eslint/eslintrc";
import { fileURLToPath } from "node:url";

const compat = new FlatCompat({ baseDirectory: fileURLToPath(new URL(".", import.meta.url)) });
const config = [
  { ignores: [".next/**", "out/**", "build/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  // Keep legacy demo typing debt visible without weakening the live manager rules.
  {
    files: [
      "src/features/{products,inventory,reports}/components/{products,inventory,reports}-workspace.tsx",
    ],
    rules: { "@typescript-eslint/no-explicit-any": "warn" },
  },
];
export default config;
