import js from "@eslint/js";
import pluginVue from "eslint-plugin-vue";
import globals from "globals";
import unicorn from "eslint-plugin-unicorn";

export default [
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      ".cursor/**",
    ],
  },
  js.configs.recommended,
  ...pluginVue.configs["flat/recommended"],
  {
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      semi: ["error", "always"],
      quotes: ["error", "double", { avoidEscape: true }],
    },
  },
  {
    plugins: { unicorn },
    rules: {
      "unicorn/filename-case": "off",
    },
  },
  {
    files: ["src/**/*.vue"],
    rules: {
      "unicorn/filename-case": ["error", { case: "pascalCase" }],
      "vue/html-quotes": ["error", "double"],
    },
  },
  {
    files: ["src/**/*.js"],
    rules: {
      "unicorn/filename-case": ["error", { case: "kebabCase" }],
    },
  },
];
