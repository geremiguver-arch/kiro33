import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

/**
 * DEV_FIXES п.12: ESLint over src with the react-hooks rules and a fetch
 * restriction — the app is offline-first, so `fetch` is reserved for the
 * service worker (public/sw.js, plain JS, not linted here) and the PDF font
 * loader, which only reads same-origin bundled assets.
 */
export default tseslint.config(
  { ignores: ["dist/", "dist-demo/", "dist-full/", "node_modules/", "coverage/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      // Stage 2: confirmations go through the shared ConfirmDialog component.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.name='confirm'], CallExpression[callee.object.name='window'][callee.property.name='confirm']",
          message:
            "Use the shared ConfirmDialog component (src/app/components.tsx) instead of window.confirm — localized buttons, focus management, aria-modal.",
        },
      ],
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "Offline-first app: do not call fetch from app code. The only allowed callers are public/sw.js and src/pdf/render.ts (same-origin bundled fonts).",
        },
      ],
    },
  },
  {
    files: ["src/pdf/render.ts"],
    rules: { "no-restricted-globals": "off" },
  },
  {
    // The service worker runs in the SW global scope; fetch is its job.
    files: ["public/**/*.js"],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    files: ["scripts/**/*.mjs", "eslint.config.js"],
    languageOptions: { globals: { ...globals.node } },
  },
);
