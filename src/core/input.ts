export class Input {
  keys = new Set<string>();
  pressed = new Set<string>();
  mouseX = 0; mouseY = 0;
  clicked = false;
  wheel = 0;
  /** gamepad: virtual keys held / pressed this frame, and the analog move vector (length 0..1) */
  padKeys = new Set<string>();
  padPressed = new Set<string>();
  move = { x: 0, y: 0 };
  constructor(target: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (!this.keys.has(k)) this.pressed.add(k);
      this.keys.add(k);
      if (['tab', ' '].includes(k) && (e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
    target.addEventListener('mousemove', (e) => { this.mouseX = e.clientX; this.mouseY = e.clientY; });
    target.addEventListener('mousedown', (e) => { if (e.button === 0) this.clicked = true; });
    target.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
  }
  down(...k: string[]) { return k.some((x) => this.keys.has(x) || this.padKeys.has(x)); }
  hit(...k: string[]) { return k.some((x) => this.pressed.has(x) || this.padPressed.has(x)); }
  endFrame() { this.pressed.clear(); this.padPressed.clear(); this.clicked = false; this.wheel = 0; }
  /** drop everything held or queued (keyboard and pad), e.g. when a UI screen closes */
  clear() { this.keys.clear(); this.pressed.clear(); this.padKeys.clear(); this.padPressed.clear(); this.move.x = this.move.y = 0; this.clicked = false; }
}
