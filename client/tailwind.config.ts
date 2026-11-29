import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Cairo Variable'", "'Cairo'", 'sans-serif'],
      },
      colors: {
        navy: {
          DEFAULT: '#122f4a',
          dark: '#0c2236',
          light: '#1d4568',
          tint: '#eaf0f6',
        },
        gold: {
          DEFAULT: '#c9a227',
          light: '#e6c65c',
          tint: '#fcf6e3',
        },
        canvas: '#f4f6f9',
        surface: {
          DEFAULT: '#ffffff',
          muted: '#f8fafc',
        },
      },
      borderRadius: {
        sm: '6px',
        md: '10px',
        lg: '14px',
        xl: '18px',
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        'card-hover': 'var(--shadow-card-hover)',
        topbar: 'var(--shadow-topbar)',
        dock: 'var(--shadow-dock)',
        modal: 'var(--shadow-modal)',
      },
    },
  },
  plugins: [],
};

export default config;
