/** Keyboard + mouse state, polled once per frame. */
class InputState {
  down = new Set<string>();
  pressed = new Set<string>();
  mdx = 0;
  mdy = 0;
  lmb = false;
  rmb = false;
  lmbP = false;
  lmbR = false;
  rmbP = false;
  rmbR = false;
  wheel = 0;
  locked = false;
  canvas!: HTMLCanvasElement;

  init(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    addEventListener('keydown', (e) => {
      if (['Space', 'Tab', 'AltLeft', 'AltRight'].includes(e.code)) e.preventDefault();
      // arrows move the samurai in play; in the scroll story they still scroll
      if (e.code.startsWith('Arrow') && !document.body.classList.contains('titling')) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      this.pressed.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => {
      this.down.clear();
      this.lmb = this.rmb = false;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.lmb = true; this.lmbP = true; }
      if (e.button === 2) { this.rmb = true; this.rmbP = true; }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) { if (this.lmb) this.lmbR = true; this.lmb = false; }
      if (e.button === 2) { if (this.rmb) this.rmbR = true; this.rmb = false; }
    });
    addEventListener('mousemove', (e) => {
      if (this.locked) { this.mdx += e.movementX; this.mdy += e.movementY; }
    });
    addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.lmb = this.rmb = false; }
    });
  }
  lock() {
    if (!this.locked) this.canvas.requestPointerLock()?.catch?.(() => {});
  }
  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }
  key(c: string) { return this.down.has(c); }
  hit(c: string) { return this.pressed.has(c); }
  endFrame() {
    this.pressed.clear();
    this.mdx = this.mdy = 0;
    this.lmbP = this.lmbR = this.rmbP = this.rmbR = false;
    this.wheel = 0;
  }
}
export const Input = new InputState();
