export function haptic(style: 'light' | 'medium' = 'light'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    navigator.vibrate(style === 'medium' ? 14 : 7);
  } catch {
    // Ignore environments that restrict vibration
  }
}
