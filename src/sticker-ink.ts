import * as T from "three";

// Alpha coverage stays local to the decal and its texture. The screen-space
// derivative converts the desired outline width to UVs at the current DPR.
export const stickerCoverage = `
  float stickerCoverage(sampler2D image,vec2 uv,vec2 delta) {
    float edge=0.;
    edge=max(edge,texture2D(image,uv+vec2(delta.x,0.)).a);
    edge=max(edge,texture2D(image,uv-vec2(delta.x,0.)).a);
    edge=max(edge,texture2D(image,uv+vec2(0.,delta.y)).a);
    edge=max(edge,texture2D(image,uv-vec2(0.,delta.y)).a);
    edge=max(edge,texture2D(image,uv+delta*.7).a);
    edge=max(edge,texture2D(image,uv-delta*.7).a);
    edge=max(edge,texture2D(image,uv+vec2(delta.x,-delta.y)*.7).a);
    return max(edge,texture2D(image,uv+vec2(-delta.x,delta.y)*.7).a);
  }
`;

export function stickerMaterial(material: T.MeshBasicMaterial, outline = 1.14) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + stickerCoverage)
      .replace(
        "#include <map_fragment>",
        `
        #ifdef USE_MAP
          vec4 decal=texture2D(map,vMapUv);
          vec2 stepUv=clamp(fwidth(vMapUv)*${outline.toFixed(2)},vec2(.002),vec2(.031));
          if(decal.a < .44) {
            if(stickerCoverage(map,vMapUv,stepUv) < .46) discard;
            diffuseColor.rgb = vec3(.96,.99,1.);
            diffuseColor.a *= .93;
          } else diffuseColor *= decal;
        #endif
      `,
      );
  };
  material.customProgramCacheKey = () => "sticker-ink-v1-" + outline;
  return material;
}
