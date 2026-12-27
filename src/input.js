// Input layer: touch, mouse, and keyboard all feed the same small
// polled/event API so player.js doesn't need to know what device was used.
//
// Charge: press anywhere on the stage (pointerdown - covers touch *and*
// mouse) / hold Space.
// Steer while airborne: touch+drag or mouse-drag left/right across the
// stage, holding the left/right half of the screen, ArrowLeft/ArrowRight,
// or A/D keys. Keys are tracked independently so charging (Space) and
// steering (arrows/AD) can always be combined/held at the same time, and so
// releasing one of two keys bound to the same direction (e.g. ArrowLeft
// while A is still held) doesn't cancel the other.

const DRAG_DEADZONE_PX = 14; // ignore tiny finger wobble during a tap
const DRAG_RANGE_PX = 70;    // drag distance beyond the deadzone for full steer

export function createInput(stageEl) {
  const state = {
    pressed: false,      // charge button currently held
    steerAxis: 0,        // -1..1, smoothed
  };

  const listeners = { press: [], release: [] };
  const onPress = (fn) => listeners.press.push(fn);
  const onRelease = (fn) => listeners.release.push(fn);

  let dragStartX = null;
  let rawSteer = 0; // -1, 0, 1 from discrete sources (keys / screen half)
  let dragSteer = 0; // -1..1 from drag delta

  const keys = { leftArrow: false, leftA: false, rightArrow: false, rightD: false, space: false };

  function fire(list) { for (const fn of list) fn(); }

  function updateRawSteer() {
    const l = keys.leftArrow || keys.leftA;
    const r = keys.rightArrow || keys.rightD;
    if (l && !r) rawSteer = -1;
    else if (r && !l) rawSteer = 1;
    else if (!l && !r) rawSteer = 0;
  }

  // --- touch / mouse (PointerEvent covers both) ---
  stageEl.addEventListener('pointerdown', (e) => {
    state.pressed = true;
    dragStartX = e.clientX;
    dragSteer = 0;
    // NOTE: a press must NOT steer by itself. Setting rawSteer from which
    // half of the screen was tapped (the old behaviour) meant every hop
    // yanked the rabbit sideways, with no way to press neutrally - and
    // drifting onto grass then cost most of your speed. Steering now comes
    // only from a deliberate drag (past DRAG_DEADZONE_PX) or the keys.
    fire(listeners.press);
  });
  stageEl.addEventListener('pointermove', (e) => {
    if (!state.pressed || dragStartX === null) return;
    const dx = e.clientX - dragStartX;
    if (Math.abs(dx) < DRAG_DEADZONE_PX) { dragSteer = 0; return; }
    const eff = dx > 0 ? dx - DRAG_DEADZONE_PX : dx + DRAG_DEADZONE_PX;
    dragSteer = Math.max(-1, Math.min(1, eff / DRAG_RANGE_PX));
  });
  function endPress() {
    if (!state.pressed) return;
    state.pressed = false;
    dragStartX = null;
    dragSteer = 0;
    rawSteer = 0;
    fire(listeners.release);
  }
  stageEl.addEventListener('pointerup', endPress);
  stageEl.addEventListener('pointercancel', endPress);
  stageEl.addEventListener('pointerleave', endPress);
  // Mouse right-click/long-press would otherwise pop a context menu mid-game.
  stageEl.addEventListener('contextmenu', (e) => e.preventDefault());

  // --- keyboard ---
  window.addEventListener('keydown', (e) => {
    switch (e.code) {
      case 'Space':
        e.preventDefault(); // stop the page from scrolling on Space
        if (!e.repeat) {
          keys.space = true;
          state.pressed = true;
          fire(listeners.press);
        }
        break;
      case 'ArrowLeft':
        e.preventDefault();
        keys.leftArrow = true; updateRawSteer();
        break;
      case 'ArrowRight':
        e.preventDefault();
        keys.rightArrow = true; updateRawSteer();
        break;
      case 'KeyA':
        keys.leftA = true; updateRawSteer();
        break;
      case 'KeyD':
        keys.rightD = true; updateRawSteer();
        break;
      default:
        break;
    }
  });
  window.addEventListener('keyup', (e) => {
    switch (e.code) {
      case 'Space':
        keys.space = false;
        state.pressed = false;
        fire(listeners.release);
        break;
      case 'ArrowLeft':
        keys.leftArrow = false; updateRawSteer();
        break;
      case 'ArrowRight':
        keys.rightArrow = false; updateRawSteer();
        break;
      case 'KeyA':
        keys.leftA = false; updateRawSteer();
        break;
      case 'KeyD':
        keys.rightD = false; updateRawSteer();
        break;
      default:
        break;
    }
  });

  /** Call once per frame to smooth/combine steer sources. dt in seconds. */
  function update(dt) {
    // A held pointer only overrides the keys once it has actually dragged.
    const target = (dragStartX !== null && dragSteer !== 0) ? dragSteer : rawSteer;
    const smooth = 1 - Math.pow(0.001, dt); // frame-rate independent smoothing
    state.steerAxis += (target - state.steerAxis) * smooth;
  }

  return { state, onPress, onRelease, update };
}
