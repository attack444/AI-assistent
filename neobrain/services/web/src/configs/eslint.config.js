// Минимальный flat config для ESLint v9.
// Ловит no-undef / no-unused-vars / no-redeclare, без стилистических придирок.
let browserGlobals = {};
try {
  const globals = require("globals");
  browserGlobals = { ...globals.browser, ...globals.node };
} catch (e) {
  browserGlobals = {
    window: "readonly", document: "readonly", navigator: "readonly",
    localStorage: "readonly", sessionStorage: "readonly",
    console: "readonly", fetch: "readonly",
    setTimeout: "readonly", clearTimeout: "readonly",
    setInterval: "readonly", clearInterval: "readonly",
    alert: "readonly", confirm: "readonly", prompt: "readonly",
  };
}

module.exports = [
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: browserGlobals,
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["warn", { args: "none", ignoreRestSiblings: true }],
      "no-redeclare": "error",
      "no-unreachable": "error",
      "no-dupe-keys": "error",
    },
  },
];
