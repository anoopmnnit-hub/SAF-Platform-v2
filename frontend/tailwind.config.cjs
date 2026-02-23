/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Source Sans 3'", "system-ui", "sans-serif"],
        mono: ["'JetBrains Mono'", "ui-monospace", "SFMono-Regular"],
      },
      colors: {
        aviation: {
          blue: "#0A4D8C",
          sky: "#2B7FDB",
        },
        saf: {
          green: "#1B7F5C",
        },
      },
    },
  },
  plugins: [],
};

