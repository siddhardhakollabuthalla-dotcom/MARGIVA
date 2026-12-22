export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: '#F6F5F1',
        rail: '#EFECE5',
        surface: '#FFFFFF',
        ink: {
          DEFAULT: '#141413',
          muted: '#5D5B55',
          subtle: '#8A877F',
        },
        line: {
          DEFAULT: '#E2DFD7',
          strong: '#CBC6BA',
        },
        signal: {
          blue: '#1D4ED8',
          teal: '#0F766E',
          amber: '#B45309',
          rust: '#C2410C',
          red: '#B91C1C',
          green: '#15803D',
        },
      },
    },
  },
  plugins: [],
};
