import * as T from "three";

const count = 15;
const frequency = 1 / 58;

const vertex = `
  attribute float along;
  attribute float across;
  varying vec2 paint;
  void main() {
    paint=vec2(along,across);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;

const fragment = `
  uniform vec3 ink;
  uniform float clock;
  uniform float visibility;
  varying vec2 paint;
  void main() {
    float t=paint.x;
    float v=paint.y;
    float ripple=sin(t*23.-clock*14.);
    float w=sin(t*28.-clock*22.);
    float center=1.-smoothstep(.02,.2,abs(v-.50-ripple*.10));
    float ribbon=1.-smoothstep(.018,.085,abs(v-.24-w*.07));
    float foam=1.-smoothstep(.018,.063,abs(v-.77+ripple*.09));
    float breaks=smoothstep(-.42,.36,sin(t*26.-clock*19.));
    float strands=max(center*.79,max(ribbon*breaks*.54,foam*(1.-breaks)*.55));
    float alpha=strands*(1.-smoothstep(.12,1.,t))*smoothstep(0.,.17,t)*visibility;
    if(alpha<.018) discard;
    vec3 color=mix(ink,vec3(.91,.98,1.),max(foam,center*.68));
    gl_FragColor=vec4(color,alpha);
    #include <colorspace_fragment>
  }
`;

export class ComicWake {
  private readonly history = Array.from(
    { length: count },
    () => new T.Vector3(),
  );
  private readonly position = new T.BufferAttribute(
    new Float32Array(count * 6),
    3,
  ).setUsage(T.DynamicDrawUsage);
  private readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private readonly previous = new T.Vector3();
  private readonly center = new T.Vector3();
  private readonly direction = new T.Vector3();
  private readonly view = new T.Vector3();
  private readonly width = new T.Vector3();
  private readonly sample = new T.Vector3();
  private first = 0;
  private size = 0;
  private elapsed = 0;
  private clock = 0;

  constructor(root: T.Group, color: T.ColorRepresentation) {
    const mesh = new T.Mesh(
      new T.BufferGeometry(),
      new T.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        uniforms: {
          ink: { value: new T.Color(color) },
          clock: { value: 0 },
          visibility: { value: 0 },
        },
        side: T.DoubleSide,
        transparent: true,
        forceSinglePass: true,
        depthWrite: false,
      }),
    );
    mesh.name = "Burst water trail";
    mesh.frustumCulled = false;
    mesh.visible = false;
    const along = [],
      across = [],
      indices = [];
    for (let i = 0; i < count; i++) {
      along.push(i / (count - 1), i / (count - 1));
      across.push(0, 1);
      if (i) {
        const n = i * 2;
        indices.push(n - 2, n - 1, n, n - 1, n + 1, n);
      }
    }
    mesh.geometry.setAttribute("position", this.position);
    mesh.geometry.setAttribute("along", new T.Float32BufferAttribute(along, 1));
    mesh.geometry.setAttribute(
      "across",
      new T.Float32BufferAttribute(across, 1),
    );
    mesh.geometry.setIndex(indices);
    root.add(mesh);
    this.mesh = mesh;
  }

  private at(age: number) {
    return this.history[(this.first + Math.min(age, this.size - 1)) % count];
  }

  update(
    dt: number,
    point: T.Vector3,
    camera: T.Camera,
    speed: number,
    active: boolean,
    reduced: boolean,
    sliding: boolean,
  ) {
    if (dt <= 0) return;
    if (this.previous.distanceToSquared(point) > 6 || reduced) {
      this.size = 0;
      this.elapsed = 0;
    }
    const showing = active && !reduced && speed > 2.3;
    const u = this.mesh.material.uniforms;
    u.visibility.value = T.MathUtils.damp(
      u.visibility.value,
      +showing,
      showing ? 16 : 9,
      dt,
    );
    this.mesh.visible =
      !reduced && u.visibility.value > 0.035 && (showing || this.size > 1);
    if (!this.mesh.visible) {
      this.size = 0;
      this.previous.copy(point);
      return;
    }

    if (!this.size) {
      this.history[this.first].copy(point);
      this.size = 1;
    }
    this.elapsed += dt;
    // Sample positions in time, with intermediate positions when frame rate drops.
    while (this.elapsed >= frequency) {
      this.elapsed -= frequency;
      this.first = (this.first + count - 1) % count;
      this.history[this.first].lerpVectors(
        this.previous,
        point,
        Math.max(0, 1 - this.elapsed / dt),
      );
      this.size = Math.min(count, this.size + 1);
    }
    this.previous.copy(point);
    this.clock += dt;
    u.clock.value = this.clock;
    this.view.setFromMatrixColumn(camera.matrixWorld, 2);
    const rows = Math.min(count, this.size + 1);
    this.mesh.geometry.setDrawRange(0, (rows - 1) * 6);
    const thickness = T.MathUtils.clamp(speed * 0.042, 0.22, 0.66);
    for (let i = 0; i < rows; i++) {
      const p = i === 0 ? point : this.at(i - 1);
      const t = i / (count - 1);
      const older = this.at(i);
      this.direction.subVectors(older, i < 2 ? point : this.at(i - 2));
      if (sliding) this.width.set(-this.direction.z, 0, this.direction.x).normalize();
      else this.width.crossVectors(this.view, this.direction).normalize();
      this.center.copy(p).sub(point);
      this.center.y += sliding ? .11 : .17 + (1 - t) * .34;
      this.center.addScaledVector(
        this.width,
        Math.sin(t * 16 - this.clock * 14) * t * 0.17,
      );
      const size =
        thickness *
        (1 - t * 0.8) *
        (0.83 + 0.17 * Math.sin(t * 15 - this.clock * 13));
      this.sample.copy(this.center).addScaledVector(this.width, -size);
      this.position.setXYZ(i * 2, this.sample.x, this.sample.y, this.sample.z);
      this.sample.copy(this.center).addScaledVector(this.width, size);
      this.position.setXYZ(
        i * 2 + 1,
        this.sample.x,
        this.sample.y,
        this.sample.z,
      );
    }
    this.position.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}
