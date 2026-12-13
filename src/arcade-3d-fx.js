import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

/* -------------------------------------------------------------------------- */
/* Neon studio environment                                                     */
/* -------------------------------------------------------------------------- */

/**
 * A dark room lined with HDR light strips, prefiltered with PMREM. Metal then
 * reflects crisp cyan/indigo highlights over near-black instead of the flat
 * grey of a generic studio room.
 */
export function createNeonEnvironment(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x010207);

  const disposables = [];
  const strip = (w, h, color, intensity, position, lookAt = [0, 0, 0]) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...position);
    mesh.lookAt(...lookAt);
    env.add(mesh);
    disposables.push(geo, mat);
  };

  // Large soft overhead panel (cool white) for broad metal sheen
  strip(9, 3.2, 0xdff4ff, 2.2, [0, 7, 0]);
  // Ring of vertical cyan tubes at the horizon: the signature reflections
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * Math.PI * 2;
    strip(0.14, 5, i % 4 === 0 ? 0x7c83ff : 0x00e1ff, i % 4 === 0 ? 4 : 5, [Math.cos(a) * 8, 1.2, Math.sin(a) * 8]);
  }
  // Two long low key strips grazing the floor plane
  strip(14, 0.22, 0x38bdf8, 5, [0, -1.2, -7.5]);
  strip(14, 0.22, 0x38bdf8, 3, [0, -1.2, 7.5]);
  // Faint warm kicker so highlights aren't monochrome
  strip(2.4, 2.4, 0xffd6a8, 1.1, [-6.5, 3.5, 5]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(env, 0.02);
  pmrem.dispose();
  disposables.forEach((d) => d.dispose());
  return target;
}

/* -------------------------------------------------------------------------- */
/* Blurred floor reflection (MeshReflectorMaterial-style, vanilla)            */
/* -------------------------------------------------------------------------- */

const BLACK_TEX = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
BLACK_TEX.needsUpdate = true;

/**
 * Patches a MeshStandardMaterial so it adds a mip-blurred planar reflection to
 * its emissive term. Glossy tiles get a sharper reflection, rough grooves a
 * blurrier and dimmer one, and it fades out at grazing distance.
 */
export function enableFloorReflection(material) {
  const uniforms = {
    uReflTex: { value: BLACK_TEX },
    uReflMatrix: { value: new THREE.Matrix4() },
    uReflStrength: { value: 0 },
    uReflMaxLod: { value: 6 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uReflMatrix;\nvarying vec4 vReflUv;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvReflUv = uReflMatrix * vec4( position, 1.0 );');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uReflTex;\nuniform float uReflStrength;\nuniform float uReflMaxLod;\nvarying vec4 vReflUv;'
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if ( uReflStrength > 0.0 ) {
          vec2 reflUv = vReflUv.xy / vReflUv.w;
          float gloss = 1.0 - clamp( roughnessFactor * 2.6, 0.0, 1.0 );
          float lod = mix( uReflMaxLod, 1.2, gloss );
          vec3 refl = textureLod( uReflTex, reflUv, lod ).rgb;
          float edge = smoothstep( 0.0, 0.08, reflUv.x ) * smoothstep( 1.0, 0.92, reflUv.x )
                     * smoothstep( 0.0, 0.08, reflUv.y ) * smoothstep( 1.0, 0.92, reflUv.y );
          totalEmissiveRadiance += refl * uReflStrength * ( 0.25 + 0.75 * gloss ) * edge;
        }`
      );
  };
  material.customProgramCacheKey = () => 'floor-reflection-v1';
  material.needsUpdate = true;
  return uniforms;
}

/**
 * Renders the mirrored scene into a mipmapped texture before the main pass.
 * The reflector itself is never added to the scene; the caller hides the
 * floor while it renders so the floor never samples its own target.
 */
export class FloorReflection {
  constructor({ width, height, scale, plane }) {
    this.scale = scale;
    this.reflector = new Reflector(plane.geometry, {
      textureWidth: Math.max(64, Math.round(width * scale)),
      textureHeight: Math.max(64, Math.round(height * scale)),
      clipBias: 0.003,
      multisample: 0,
    });
    const rt = this.reflector.getRenderTarget();
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.reflector.position.copy(plane.position);
    this.reflector.quaternion.copy(plane.quaternion);
    this.reflector.scale.copy(plane.scale);
    this.reflector.updateMatrixWorld(true);
  }

  get texture() {
    return this.reflector.getRenderTarget().texture;
  }

  get textureMatrix() {
    return this.reflector.material.uniforms.textureMatrix.value;
  }

  setSize(width, height) {
    this.reflector
      .getRenderTarget()
      .setSize(Math.max(64, Math.round(width * this.scale)), Math.max(64, Math.round(height * this.scale)));
  }

  render(renderer, scene, camera, hidden = []) {
    const prev = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    this.reflector.onBeforeRender(renderer, scene, camera);
    hidden.forEach((o, i) => (o.visible = prev[i]));
  }

  dispose() {
    this.reflector.dispose();
  }
}

/* -------------------------------------------------------------------------- */
/* Lens grade: chromatic aberration, vignette, film grain                      */
/* -------------------------------------------------------------------------- */

export const LensGradeShader = {
  name: 'LensGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAberration: { value: 0.0016 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.035 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAberration;
    uniform float uVignette;
    uniform float uGrain;
    varying vec2 vUv;

    float hash( vec2 p ) {
      p = fract( p * vec2( 123.34, 456.21 ) );
      p += dot( p, p + 45.32 );
      return fract( p.x * p.y );
    }

    void main() {
      vec2 fromCenter = vUv - 0.5;
      float dist = length( fromCenter );
      // Aberration grows toward the edges only, so the centre stays crisp
      vec2 shift = fromCenter * uAberration * smoothstep( 0.18, 0.75, dist ) * 2.0;
      vec3 col;
      col.r = texture2D( tDiffuse, vUv + shift ).r;
      col.g = texture2D( tDiffuse, vUv ).g;
      col.b = texture2D( tDiffuse, vUv - shift ).b;

      col *= 1.0 - uVignette * smoothstep( 0.32, 0.86, dist );

      float n = hash( vUv * 1024.0 + fract( uTime * 7.31 ) * 97.0 ) - 0.5;
      // Grain is strongest in mid-tones, invisible in pure blacks/whites
      float luma = dot( col, vec3( 0.299, 0.587, 0.114 ) );
      col += n * uGrain * ( 1.0 - abs( luma * 2.0 - 1.0 ) * 0.7 );

      gl_FragColor = vec4( col, 1.0 );
    }`,
};
