/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Space Grotesk"', "Inter", "system-ui", "sans-serif"],
      },
      colors: {
        surface: "#0b0f1a",
        panel: "#11182a",
        accent: "#f97316",
        success: "#10b981",
        danger: "#ef4444",
      },
      boxShadow: {
        glow: "0 10px 60px rgba(249, 115, 22, 0.35)",
      },
    },
  },
  plugins: [],
};
