tailwind.config = {
  theme: {
    extend: {
      colors: {
        navy: '#0B224B',
        leaf: '#3FA622',
        cloud: '#F8FAFC'
      },
      keyframes: {
        'cinematic-enter': {
          '0%': { opacity: '0', transform: 'translate3d(0, 34px, 0) scale(.985)', filter: 'blur(8px)' },
          '55%': { opacity: '.82', filter: 'blur(2px)' },
          '100%': { opacity: '1', transform: 'translate3d(0, 0, 0) scale(1)', filter: 'blur(0)' }
        },
        'slow-drift': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-12px)' }
        }
      },
      animation: {
        'cinematic-enter': 'cinematic-enter .78s cubic-bezier(.2,.75,.25,1) both',
        'slow-drift': 'slow-drift 7s ease-in-out infinite'
      }
    }
  }
};
