import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        background: '#0B0B0C',
        foreground: '#ECECEC',
        surface: {
          DEFAULT: '#141416',
          elevated: '#1B1B1F',
        },
        card: {
          DEFAULT: '#141416',
          foreground: '#ECECEC',
        },
        popover: {
          DEFAULT: '#1B1B1F',
          foreground: '#ECECEC',
        },
        border: 'rgba(255,255,255,0.08)',
        input: 'rgba(255,255,255,0.14)',
        ring: '#20B8CD',
        primary: {
          DEFAULT: '#20B8CD',
          hover: '#1CA5B8',
          foreground: '#04171B',
        },
        accent: {
          DEFAULT: '#20B8CD',
          hover: '#1CA5B8',
          foreground: '#04171B',
        },
        secondary: {
          DEFAULT: '#1B1B1F',
          foreground: '#ECECEC',
        },
        muted: {
          DEFAULT: '#1B1B1F',
          foreground: '#9A9AA2',
        },
        destructive: {
          DEFAULT: '#F87171',
          foreground: '#1F0707',
        },
        success: '#34D399',
        warning: '#FBBF24',
        danger: '#F87171',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      maxWidth: {
        content: '1100px',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
