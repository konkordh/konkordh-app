import eslint from "@eslint/js";
import prettier from "eslint-plugin-prettier/recommended";
import solid from "eslint-plugin-solid/configs/typescript";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  {
    ignores: [
      // minified files
      "**/i18n/catalogs/**",
      "**/i18n/locales/**",

      // build artifacts
      "**/coverage/**",
      "**/dist/**",
      "**/dev-dist/**",
      // Konkord: third-party minified worklet
      "**/public/rnnoise/**",
      "**/styled-system/**",
    ],
  },
  {
    languageOptions: {
      parserOptions: {
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  solid,
  prettier,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          caughtErrors: "all",
          varsIgnorePattern: "^_",
          argsIgnorePattern: "^_",
        },
      ],
      "solid/jsx-no-undef": ["off"],
      "prettier/prettier": ["warn"],
    },
  },
  // Konkord: plain scripts served as they are (public/rede.js, the network
  // test page) run in the browser, with its names
  {
    files: ["**/public/**/*.js"],
    languageOptions: {
      sourceType: "script",
      globals: Object.fromEntries(
        [
          "AbortSignal",
          "Blob",
          "RTCPeerConnection",
          "URL",
          "URLSearchParams",
          "Worker",
          "addEventListener",
          "btoa",
          "clearTimeout",
          "console",
          "crypto",
          "document",
          "fetch",
          "localStorage",
          "location",
          "navigator",
          "performance",
          "prompt",
          "self",
          "setInterval",
          "setTimeout",
          "window",
        ].map((name) => [name, "readonly"]),
      ),
    },
  },
]);
