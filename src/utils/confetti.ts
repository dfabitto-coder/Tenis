/**
 * Safe, worker-free visual celebration effect.
 * Uses lightweight DOM elements that auto-cleanup, completely avoiding any OffscreenCanvas or Web Worker crashes.
 */
export function fireCelebration(options?: { count?: number }): void {
  if (typeof document === 'undefined') return;

  try {
    const container = document.createElement('div');
    container.style.position = 'fixed';
    container.style.inset = '0';
    container.style.pointerEvents = 'none';
    container.style.zIndex = '9999';
    container.style.overflow = 'hidden';
    document.body.appendChild(container);

    const count = options?.count || 28;
    const colors = ['#10b981', '#059669', '#34d399', '#6ee7b7', '#047857'];

    for (let i = 0; i < count; i++) {
      const particle = document.createElement('div');
      const size = Math.floor(Math.random() * 5) + 5;
      const color = colors[Math.floor(Math.random() * colors.length)];
      const startX = 50 + (Math.random() * 30 - 15);
      const targetX = startX + (Math.random() * 50 - 25);
      const duration = 1.1 + Math.random() * 0.7;
      const delay = Math.random() * 0.15;
      const rotate = Math.random() * 720 - 360;

      particle.style.position = 'absolute';
      particle.style.width = `${size}px`;
      particle.style.height = `${size * (Math.random() > 0.5 ? 1 : 1.5)}px`;
      particle.style.backgroundColor = color;
      particle.style.borderRadius = Math.random() > 0.5 ? '2px' : '50%';
      particle.style.left = `${startX}%`;
      particle.style.bottom = '20%';
      particle.style.opacity = '1';
      particle.style.transition = `transform ${duration}s cubic-bezier(0.22, 1, 0.36, 1) ${delay}s, opacity ${duration}s ease-in ${delay}s`;
      particle.style.transform = `translate(0, 0) rotate(0deg)`;

      container.appendChild(particle);

      requestAnimationFrame(() => {
        const xOffset = (targetX - startX) * 8;
        const yOffset = -window.innerHeight * (0.35 + Math.random() * 0.25);
        particle.style.transform = `translate(${xOffset}px, ${yOffset}px) rotate(${rotate}deg)`;
        particle.style.opacity = '0';
      });
    }

    setTimeout(() => {
      try {
        if (container.parentNode) {
          container.parentNode.removeChild(container);
        }
      } catch (e) {}
    }, 2200);
  } catch (e) {}
}

export default fireCelebration;
