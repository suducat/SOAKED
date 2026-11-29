import type { Point } from "./config.ts";

const DEAD_ZONE = 0.18;

export class Thumbstick {
  readonly value: Point = { x: 0, z: 0 };
  private pointer: number | undefined;
  private centerX = 0;
  private centerY = 0;
  private radius = 1;
  private knob: HTMLElement;

  constructor(
    private readonly base: HTMLElement,
    private readonly change: (point: Point) => void,
    private readonly stop: (cancelled: boolean) => void,
  ) {
    this.knob = base.querySelector(".stick-knob")!;
    base.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" || this.pointer !== undefined) return;
      event.preventDefault();
      this.pointer = event.pointerId;
      const bounds = base.getBoundingClientRect();
      this.centerX = bounds.left + bounds.width / 2;
      this.centerY = bounds.top + bounds.height / 2;
      this.radius = Math.max(1, bounds.width * 0.38);
      base.setPointerCapture(event.pointerId);
      base.classList.add("held");
      this.update(event);
    });
    base.addEventListener("pointermove", (event) => {
      if (event.pointerId === this.pointer) this.update(event);
    });
    base.addEventListener("pointerup", (event) => {
      if (event.pointerId === this.pointer) this.finish(false);
    });
    for (const type of ["pointercancel", "lostpointercapture"] as const)
      base.addEventListener(type, (event) => {
        if (event.pointerId === this.pointer) this.finish(true);
      });
  }

  reset() {
    if (this.pointer !== undefined) this.finish(true);
  }

  private update(event: PointerEvent) {
    const x = (event.clientX - this.centerX) / this.radius;
    const z = (event.clientY - this.centerY) / this.radius;
    const distance = Math.hypot(x, z);
    const limit = Math.max(1, distance);
    this.knob.style.transform = `translate3d(${(x / limit) * this.radius}px,${(z / limit) * this.radius}px,0)`;
    const strength =
      distance > DEAD_ZONE
        ? (Math.min(1, distance) - DEAD_ZONE) / ((1 - DEAD_ZONE) * distance)
        : 0;
    this.value.x = x * strength;
    this.value.z = z * strength;
    this.change(this.value);
  }

  private finish(cancelled: boolean) {
    const pointer = this.pointer!;
    this.pointer = undefined;
    if (this.base.hasPointerCapture(pointer))
      this.base.releasePointerCapture(pointer);
    this.base.classList.remove("held");
    this.knob.style.transform = "";
    this.value.x = this.value.z = 0;
    this.stop(cancelled);
  }
}
