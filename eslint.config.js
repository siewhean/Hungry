// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

const restrictedNativeImports = [
  {
    name: "expo-haptics",
    message: 'Import haptics from "@/lib/haptics" so Settings > Haptic feedback is respected.',
  },
  {
    name: "expo-audio",
    message: 'Play sounds through "@/lib/sounds" so Settings > Sounds is respected.',
  },
];

const restrictedIcons = {
  name: "lucide-react-native",
  message: 'Use AppSymbol or the named icons in "@/components/ui/appSymbolIcons".',
};

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      "dist/*",
      ".venv/**",
      "venv/**",
      "__pycache__/**",
      ".claude/**",
      "output/**",
      ".expo/**",
      ".next/**",
      "coverage/**",
      "store-layout-editor/**",
      "marketing/website/web-v2/**",
      "ios/**",
      "android/**",
    ],
    rules: {
      // The app intentionally lazy-loads many navigation screens with require().
      // Keep syntax/type checks active without warning on that routing pattern.
      "@typescript-eslint/no-require-imports": "off",

      // The integrated branch still contains prototype and V2 screens with staged
      // imports/state for incomplete surfaces. TypeScript remains the source of
      // truth for invalid symbols; this keeps lint output signal-only.
      "@typescript-eslint/no-unused-vars": "off",
      "react-hooks/exhaustive-deps": "off",
      "no-empty-pattern": "off",
      "import/no-duplicates": "off",
      "@typescript-eslint/no-empty-object-type": "off",
      "@typescript-eslint/no-useless-constructor": "off",
      "no-restricted-imports": ["error", { paths: restrictedNativeImports }],

      // eslint-config-expo 57 ships eslint-plugin-react-hooks v7, which adds React Compiler
      // rules as errors. Existing code predates them (~280 hits); keep them visible as warnings
      // until they are fixed in a dedicated pass rather than inside the SDK upgrade.
      "react-hooks/refs": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/incompatible-library": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
  {
    files: ["src/lib/haptics.ts", "src/lib/sounds.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "src/components/ui/AppSymbol.tsx",
      "src/components/ui/appSymbolIcons.tsx",
      "src/lib/haptics.ts",
      "src/lib/sounds.ts",
    ],
    rules: {
      "no-restricted-imports": ["error", { paths: [...restrictedNativeImports, restrictedIcons] }],
    },
  },
  {
    files: ["src/lib/haptics.ts", "src/lib/sounds.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [restrictedIcons] }] },
  },
]);
