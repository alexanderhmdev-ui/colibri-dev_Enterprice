module.exports = {
  theme: {
    extend: {
      colors: {
        navy: '#0B224B',
        leaf: '#3FA622',
        cloud: '#F8FAFC'
      },
      keyframes: {
        'cinematic-enter': {
          '0%': { opacity: '0', transform: 'translate3d(0, 18px, 0) scale(.992)', filter: 'blur(4px)' },
          '45%': { opacity: '.92', filter: 'blur(.8px)' },
          '100%': { opacity: '1', transform: 'translate3d(0, 0, 0) scale(1)', filter: 'blur(0)' }
        },
        'slow-drift': {
          '0%, 100%': { transform: 'translate3d(0, 0, 0)' },
          '50%': { transform: 'translate3d(0, -10px, 0)' }
        }
      },
      animation: {
        'cinematic-enter': 'cinematic-enter .42s cubic-bezier(.22, 1, .36, 1) both',
        'slow-drift': 'slow-drift 6.5s ease-in-out infinite'
      }
    }
  }
};
