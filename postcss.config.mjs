const config = {
  // The light theme is generated from the dark stylesheets after Tailwind runs.
  plugins: ["@tailwindcss/postcss", "./postcss/light-theme.cjs"],
};

export default config;
