import confetti from 'canvas-confetti';

// The confetti when a shop opens: a business's "Review & Launch" (Step5Confirmation) and a home
// seller's last setup step, Finish (ShopSetup; Alvin, 30 Nov 2026: it had none).
export function celebrateLaunch() {
  confetti({ particleCount: 250, spread: 120, origin: { y: 0.6 }, gravity: 0.8, scalar: 1.3 });
  confetti({ particleCount: 150, spread: 70, origin: { x: 0.2, y: 0.8 }, gravity: 0.8 });
  confetti({ particleCount: 150, spread: 70, origin: { x: 0.8, y: 0.8 }, gravity: 0.8 });
}
