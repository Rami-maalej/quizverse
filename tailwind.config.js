export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: {
    colors: {
      stage: '#46178f', deep: '#2d0b63', ink: '#28164c', paper: '#ffffff',
      triangle: '#e21b3c', diamond: '#1368ce', circle: '#d89e00', square: '#26890c',
      silver: '#ded7ee',
    },
    fontFamily: { sans: ['Montserrat', '"Avenir Next"', '"Trebuchet MS"', 'ui-rounded', 'system-ui', 'sans-serif'] },
  } },
}
