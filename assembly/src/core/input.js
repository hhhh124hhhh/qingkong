const KEY_MAP = {
  KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd',
  ArrowUp: 'w', ArrowLeft: 'a', ArrowDown: 's', ArrowRight: 'd',
  ShiftLeft: 'shift', ShiftRight: 'shift',
  ControlLeft: 'ctrl', KeyC: 'c', KeyE: 'e', KeyF: 'f', KeyJ: 'j', KeyR: 'r', KeyQ: 'q',
  Space: 'space', Escape: 'escape', Enter: 'enter',
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.held = new Set();
    this._tapped = new Set();
    this.look = { x: 0, y: 0 };
    this.wheel = 0;
    this.buttons = new Set();
    this.locked = false;
    this.enabled = true;
    this._listeners = [];

    const on = (el, ev, fn, opts) => {
      el.addEventListener(ev, fn, opts);
      this._listeners.push([el, ev, fn]);
    };

    on(window, 'keydown', (e) => {
      const k = KEY_MAP[e.code];
      if (!k) return;
      if (['w', 'a', 's', 'd', 'space', 'ctrl'].includes(k)) e.preventDefault();
      if (!this.held.has(k)) this._tapped.add(k);
      this.held.add(k);
    });
    on(window, 'keyup', (e) => {
      const k = KEY_MAP[e.code];
      if (k) this.held.delete(k);
    });
    on(window, 'blur', () => { this.held.clear(); this.buttons.clear(); });

    on(canvas, 'mousedown', (e) => {
      this.buttons.add(e.button);
      this._tapped.add(e.button === 0 ? 'click' : e.button === 2 ? 'rclick' : 'm' + e.button);
    });
    on(window, 'mouseup', (e) => this.buttons.delete(e.button));
    on(canvas, 'contextmenu', (e) => e.preventDefault());
    on(window, 'mousemove', (e) => {
      if (!this.locked) return;
      this.look.x += e.movementX;
      this.look.y += e.movementY;
    });
    on(window, 'wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });

    on(document, 'pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.held.clear(); this.buttons.clear(); }
    });
  }

  requestLock() {
    if (this.locked) return Promise.resolve();
    const p = this.canvas.requestPointerLock?.();
    return p && p.catch ? p.catch(() => {}) : Promise.resolve();
  }

  injectKey(code, down) {
    const k = KEY_MAP[code] || code;
    if (down) { if (!this.held.has(k)) this._tapped.add(k); this.held.add(k); }
    else this.held.delete(k);
  }

  injectLook(dx, dy) { this.look.x += dx; this.look.y += dy; }

  injectButton(index) {
    const name = index === 0 ? 'click' : index === 2 ? 'rclick' : 'm' + index;
    this._tapped.add(name);
    this.buttons.add(index);
    window.setTimeout(() => this.buttons.delete(index), 60);
  }

  isDown(k) { return this.enabled && this.held.has(k); }
  tapped(k) { return this.enabled && this._tapped.has(k); }
  dragging(k) { return this.enabled && (k === 'click' ? this.buttons.has(0) : k === 'rclick' ? this.buttons.has(2) : false); }

  consumeLook(sens = 0.0022) {
    const out = { x: this.look.x * sens, y: this.look.y * sens };
    this.look.x = 0; this.look.y = 0;
    return out;
  }

  consumeWheel() { const w = this.wheel; this.wheel = 0; return w; }
  endFrame() { this._tapped.clear(); }
  dispose() { for (const [el, ev, fn] of this._listeners) el.removeEventListener(ev, fn); }
}
