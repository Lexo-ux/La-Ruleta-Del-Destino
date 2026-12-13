import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import {
  FloorReflection,
  LensGradeShader,
  createNeonEnvironment,
  enableFloorReflection,
} from './arcade-3d-fx.js';
import {
  FrameBudgetMonitor,
  QUALITY_PRESETS,
  THERMAL_STATE,
  estimateInitialTier,
  isMobileDevice,
  resolveTier,
} from './utils/render-quality.js';
import { computeSliceLayout, normalizeOptions } from './utils/wheel-math.js';
import {
  ARCADE_CAMERA_PRESETS,
  computeArcadeCameraPose,
  computeLedBarState,
} from './utils/arcade-3d-logic.js';
import {
  buildCobaltPodiumLatheGeometry,
  buildProjectorPylonGeometry,
  createBridgeWallTexture,
  createCobaltAnodizedBumpTexture,
  createCobaltCoreHubTexture,
  createCobaltFloorPulseMaterial,
  createContactShadowTexture,
  createCoreToScreenBeamMaterial,
  createHexMetalFloorTextures,
  createHologramBeamMaterial,
  createHologramCardMaterial,
  createMicroDotTexture,
  createScreenScanlineMaterial,
  createSideHudWingTexture,
  createSoftGlowTexture,
  renderPanoramicScreenRoulette,
  renderWinnerHologramTexture,
} from './arcade-3d-assets.js';

const FLOOR_Y = -0.55;
const PODIUM_Z = 0.35;
const OUTER_LED_COUNT = 28;
const INNER_LED_COUNT = 24;
const MOTE_COUNT = 64;
const SPARK_COUNT = 48;

// Reusable scratch math objects (zero per-frame GC allocations)
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _vec2 = new THREE.Vector2();
const _vec3 = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _iceCyanColor = new THREE.Color(0x8cfaff);
const _electricCyanColor = new THREE.Color(0x00e5ff);
const _skyBlueColor = new THREE.Color(0x38bdf8);
const _whiteColor = new THREE.Color(0xffffff);
const _dimLedColor = new THREE.Color(0x0b223a);

function detectSoftwareWebGL() {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return { supported: false, isSoftwareGl: true, gpuName: '' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftwareGl, gpuName: gpu };
  } catch {
    return { supported: false, isSoftwareGl: true, gpuName: '' };
  }
}

/**
 * Full Three.js WebGL PBR 3D stage powering Neo-Tokio Arcade ('cyber') in AAA
 * Tron: Legacy / Iron Man Stark HUD cinematic styling:
 * - Dark brushed-graphite metallic podium (metalness 0.85, roughness 0.25) with
 *   RoomEnvironment PMREM reflections and thin recessed LED metal segments.
 * - Subtle reflective hexagonal obsidian floor & dark FogExp2 chamber depth.
 * - Translucent holographic light beam linking the central core upward to the
 *   live scanline-shaded panoramic roulette screen.
 * - Subtle EffectComposer + UnrealBloomPass post-processing on GPU, with crisp
 *   luminous micro-particles and core-erupting 3D winner hologram projection.
 */
export class ArcadeWheel3D {
  constructor(mountEl, callbacks = {}) {
    this.mountEl = mountEl;
    this.onHubPointerDown = callbacks.onHubPointerDown || (() => {});
    this.onHubPointerUp = callbacks.onHubPointerUp || (() => {});
    this.onDragSpin = callbacks.onDragSpin || (() => {});
    this.onManualAngleDelta = callbacks.onManualAngleDelta || (() => {});
    this.onContextLost = callbacks.onContextLost || (() => {});

    const probe = detectSoftwareWebGL();
    this.supported = probe.supported;
    this.isSoftwareGl = probe.isSoftwareGl;

    // Adaptive quality: device hints pick a starting tier, frame times and
    // Discord's mobile thermal state can only lower it afterwards.
    this.baseTier = estimateInitialTier({
      isSoftwareGl: this.isSoftwareGl,
      isMobile: isMobileDevice({
        userAgent: navigator.userAgent,
        maxTouchPoints: navigator.maxTouchPoints,
        platform: navigator.platform,
      }),
      deviceMemory: navigator.deviceMemory,
      cores: navigator.hardwareConcurrency,
      gpuName: probe.gpuName,
    });
    // Debug/QA override: ?calidad=0..3 pins the tier and disables auto-downgrade
    const pinParam = new URLSearchParams(window.location.search).get('calidad');
    const pinned = pinParam === null || pinParam === '' ? NaN : Number(pinParam);
    this.pinnedTier = Number.isInteger(pinned) && pinned >= 0 && pinned <= 3 && !this.isSoftwareGl ? pinned : null;
    if (this.pinnedTier !== null) this.baseTier = this.pinnedTier;
    this.thermalState = THERMAL_STATE.UNHANDLED;
    this.tier = resolveTier({ baseTier: this.baseTier, thermalState: this.thermalState });
    this.quality = QUALITY_PRESETS[this.tier];
    this.frameMonitor = new FrameBudgetMonitor();

    this.active = false;
    this.disposed = false;
    this.cameraPresetId = 'hero';

    this.options = [];
    this.layout = [];
    this.winnerHighlightIndex = -1;
    this.wheelAngle = 0;
    this.pointerAngle = 0;
    this.chargeLevel = 0;
    this.isCharging = false;
    this.isSpinning = false;
    this.spinSpeedRatio = 0;
    this.isCelebrating = false;
    this.celebrationProgress = 0;
    this.spinBurst = 0;
    this.pointerX = 0;
    this.pointerY = 0;
    this.isHoveringHub = false;
    this.isHubPressing = false;
    this.isDraggingScreen = false;
    this.dragLastClientX = 0;
    this.dragAccum = 0;

    // 3D Core Hologram projection state
    this.activeWinner = null;
    this.hologramActive = false;
    this.hologramReveal = 0;
    this.hologramAge = 0;

    // Screen canvas redraw throttling state
    this.screenNeedsRedraw = true;
    this.lastScreenDrawTime = -1;
    this.lastScreenAngle = NaN;

    this.width = 640;
    this.height = 520;
    this.elapsedSec = 0;
    this.lastFrameNow = 0;
    this.frameId = 0;
    this.renderBusy = false;
    this.renderDirty = false;

    this.motes = [];
    this.sparks = [];
    this.disposables = [];

    if (!this.supported || !this.mountEl) return;

    this.initScene();
    this.bindEvents();
  }

  isAvailable() {
    return this.supported && !this.disposed && Boolean(this.renderer);
  }

  initScene() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioCap));
    this.renderer.shadowMap.enabled = this.quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const canvas = this.renderer.domElement;
    canvas.className = 'arcade-3d-canvas';
    canvas.dataset.testid = 'arcade-3d-canvas';
    canvas.setAttribute('aria-label', 'Escenario 3D holográfico con núcleo central y pantalla ruleta');
    this.mountEl.innerHTML = '';
    this.mountEl.dataset.hologramActive = 'false';
    this.mountEl.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04070f);
    this.scene.fog = new THREE.FogExp2(0x04070f, 0.032);

    // Dark neon studio environment: metal reflects light strips over near-black
    this.envRenderTarget = createNeonEnvironment(this.renderer);
    this.scene.environment = this.envRenderTarget.texture;

    this.camera = new THREE.PerspectiveCamera(52, 1.25, 0.1, 65);
    const initialPose = computeArcadeCameraPose({ presetId: this.cameraPresetId, aspect: 1.25 });
    this.camera.position.set(...initialPose.position);
    this.cameraTarget = new THREE.Vector3(...initialPose.target);
    this.camera.lookAt(this.cameraTarget);

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.raycaster = new THREE.Raycaster();
    this.raycaster.layers.set(1);

    // Shared procedural dark-graphite PBR & holographic textures
    this.anodizedBumpTex = createCobaltAnodizedBumpTexture(this.maxAnisotropy);
    this.contactShadowTex = createContactShadowTexture();
    this.bridgeWallTex = createBridgeWallTexture(this.maxAnisotropy);
    this.bridgeWallTex.wrapS = THREE.RepeatWrapping;
    this.bridgeWallTex.repeat.x = -1;
    this.bridgeWallTex.offset.x = 1;
    this.floorHex = createHexMetalFloorTextures(this.maxAnisotropy);
    this.hubButtonTex = createCobaltCoreHubTexture(this.maxAnisotropy);
    this.microDotTex = createMicroDotTexture();
    this.cyanGlowTex = createSoftGlowTexture('rgba(205, 255, 255, 0.9)', 'rgba(0, 224, 255, 0.34)');
    this.leftWingTex = createSideHudWingTexture('left', this.maxAnisotropy);
    this.rightWingTex = createSideHudWingTexture('right', this.maxAnisotropy);

    // Dynamic Live Panoramic Roulette Screen CanvasTexture (adaptive resolution for SwiftShader vs GPU)
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = this.isSoftwareGl ? 1024 : 1536;
    this.screenCanvas.height = this.isSoftwareGl ? 340 : 512;
    this.screenCtx = this.screenCanvas.getContext('2d');
    this.screenTexture = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTexture.colorSpace = THREE.SRGBColorSpace;
    this.screenTexture.anisotropy = this.isSoftwareGl ? 1 : this.maxAnisotropy;

    // Dynamic 1024×512 Floating 3D Winner Hologram CanvasTexture
    this.winnerHoloCanvas = document.createElement('canvas');
    this.winnerHoloCanvas.width = 1024;
    this.winnerHoloCanvas.height = 512;
    this.winnerHoloCtx = this.winnerHoloCanvas.getContext('2d');
    this.winnerHoloTexture = new THREE.CanvasTexture(this.winnerHoloCanvas);
    this.winnerHoloTexture.colorSpace = THREE.SRGBColorSpace;
    this.winnerHoloTexture.anisotropy = this.maxAnisotropy;

    this.disposables.push(
      this.anodizedBumpTex,
      this.contactShadowTex,
      this.bridgeWallTex,
      this.floorHex.map,
      this.floorHex.roughnessMap,
      this.floorHex.emissiveMap,
      this.hubButtonTex,
      this.microDotTex,
      this.cyanGlowTex,
      this.leftWingTex,
      this.rightWingTex,
      this.screenTexture,
      this.winnerHoloTexture
    );

    this.buildLighting();
    this.buildCommandDeckEnvironment();
    this.buildCobaltCorePodium();
    this.buildCoreHologramProjector();
    this.buildParticles();
    this.applyQuality(this.tier, { force: true });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  disposePostProcessing() {
    for (const pass of this.composer?.passes || []) pass.dispose?.();
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    this.lensPass = null;
    this.smaaPass = null;
    this.outputPass = null;
  }

  buildPostProcessing() {
    this.disposePostProcessing();
    const q = this.quality;
    if (!q.post) return;

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q.msaa });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // Bloom only on what is genuinely brighter than the metal: LEDs, core, beams
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.5, 0.42, 0.86);
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    if (q.smaa) {
      this.smaaPass = new SMAAPass();
      this.composer.addPass(this.smaaPass);
    }

    if (q.lens) {
      this.lensPass = new ShaderPass(LensGradeShader);
      if (this.tier <= 1) this.lensPass.uniforms.uAberration.value = 0.001;
      this.composer.addPass(this.lensPass);
    }

    this.composer.setSize(this.width, this.height);
  }

  /** Switches every tier-dependent feature. Cheap to call; no-ops when unchanged. */
  applyQuality(tier, { force = false } = {}) {
    if (!this.renderer) return;
    const next = Math.max(0, Math.min(3, tier));
    if (!force && next === this.tier) return;
    this.tier = next;
    this.quality = QUALITY_PRESETS[next];
    const q = this.quality;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatioCap));
    this.renderer.setSize(this.width, this.height, false);
    if (this.renderer.shadowMap.enabled !== q.shadows) {
      this.renderer.shadowMap.enabled = q.shadows;
      if (this.keyLight) this.keyLight.castShadow = q.shadows;
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowMapReady = false;
    }

    // Planar floor reflection
    this.floorReflection?.dispose();
    this.floorReflection = null;
    if (q.reflector > 0 && this.floorMesh) {
      const pr = this.renderer.getPixelRatio();
      this.floorReflection = new FloorReflection({
        width: this.width * pr,
        height: this.height * pr,
        scale: q.reflector,
        plane: this.floorMesh,
      });
    }
    if (this.floorReflUniforms) {
      this.floorReflUniforms.uReflStrength.value = this.floorReflection ? 1.5 : 0;
      if (this.floorReflection) {
        this.floorReflUniforms.uReflTex.value = this.floorReflection.texture;
        this.floorReflUniforms.uReflMatrix.value = this.floorReflection.textureMatrix;
      }
    }

    this.buildPostProcessing();
    this.frameMonitor.reset();
    if (this.mountEl) this.mountEl.dataset.qualityTier = String(next);
    if (this.active) this.requestRender();
  }

  /** Discord THERMAL_STATE_UPDATE (mobile): caps quality while the phone is hot. */
  setThermalState(state) {
    this.thermalState = state;
    this.applyQuality(resolveTier({ baseTier: this.baseTier, thermalState: state }));
  }

  buildLighting() {
    // Low ambient light for dramatic high-contrast obsidian & cyan rim lighting
    const hemi = new THREE.HemisphereLight(0x4cb8ff, 0x04070f, 0.34);
    this.scene.add(hemi);

    // Crisp grazing metallic key light
    const keyLight = new THREE.DirectionalLight(0xe8f4ff, 1.85);
    this.keyLight = keyLight;
    keyLight.position.set(4.8, 8.2, 4.6);
    keyLight.castShadow = this.quality.shadows;
    if (!this.isSoftwareGl) {
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 24;
      keyLight.shadow.camera.left = -6;
      keyLight.shadow.camera.right = 6;
      keyLight.shadow.camera.top = 6;
      keyLight.shadow.camera.bottom = -6;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(keyLight);

    // High-contrast electric cyan rim directional light carving the brushed-graphite silhouettes
    const rimLight = new THREE.DirectionalLight(0x00e5ff, 1.55);
    rimLight.position.set(-5.2, 3.6, -5.8);
    this.scene.add(rimLight);

    // Subtle cool side edge pools
    this.leftDeckLight = new THREE.PointLight(0x0096e6, 1.55, 14, 1.7);
    this.leftDeckLight.position.set(-4.6, 2.0, 1.5);
    this.scene.add(this.leftDeckLight);

    this.rightDeckLight = new THREE.PointLight(0x0096e6, 1.55, 14, 1.7);
    this.rightDeckLight.position.set(4.6, 2.0, 1.5);
    this.scene.add(this.rightDeckLight);

    // Central plasma emitter core light reflecting off brushed metal & hex floor
    this.hubEnergyLight = new THREE.PointLight(0x38f2ff, 2.8, 10.5, 1.6);
    this.hubEnergyLight.position.set(0, FLOOR_Y + 1.45, PODIUM_Z);
    this.scene.add(this.hubEnergyLight);
  }

  buildCommandDeckEnvironment() {
    const wallRadius = 8.6;
    const wallHeight = 5.4;
    const wallCenterZ = 1.85;
    const wallCenterY = FLOOR_Y + wallHeight * 0.5 - 0.14;

    // 1. Dark Brushed-Graphite Panoramic Curved Chamber Wall
    const wallGeo = new THREE.CylinderGeometry(
      wallRadius,
      wallRadius,
      wallHeight,
      72,
      1,
      true,
      Math.PI * 0.54,
      Math.PI * 0.92
    );
    const wallMat = new THREE.MeshBasicMaterial({
      map: this.bridgeWallTex,
      side: THREE.BackSide,
      fog: true,
    });
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.position.set(0, wallCenterY, wallCenterZ);
    this.scene.add(wallMesh);

    // 2. LIVE Curved Panoramic Holographic Roulette Screen with Subtle Animated Scanlines Shader
    const screenRadius = wallRadius - 0.16;
    const screenArc = Math.PI * 0.44;
    const screenHeight = 3.22;
    const screenCenterY = FLOOR_Y + 3.24;
    const screenGeo = new THREE.CylinderGeometry(
      screenRadius,
      screenRadius,
      screenHeight,
      56,
      1,
      true,
      Math.PI - screenArc * 0.5,
      screenArc
    );
    this.screenMat = createScreenScanlineMaterial(this.screenTexture);
    this.screenMesh = new THREE.Mesh(screenGeo, this.screenMat);
    this.screenMesh.position.set(0, screenCenterY, wallCenterZ);
    this.scene.add(this.screenMesh);

    // Razor-thin glowing cyan curved visor rails framing the panoramic screen
    const screenRailGeo = new THREE.TorusGeometry(screenRadius - 0.04, 0.022, 10, 64, screenArc);
    const screenRailMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      toneMapped: false,
    });
    const topScreenRail = new THREE.Mesh(screenRailGeo, screenRailMat);
    topScreenRail.rotation.x = Math.PI / 2;
    topScreenRail.rotation.z = Math.PI * 0.5 - screenArc * 0.5;
    topScreenRail.position.set(0, screenCenterY + screenHeight * 0.5 + 0.025, wallCenterZ);
    this.scene.add(topScreenRail);

    const botScreenRail = new THREE.Mesh(screenRailGeo, screenRailMat);
    botScreenRail.rotation.x = Math.PI / 2;
    botScreenRail.rotation.z = Math.PI * 0.5 - screenArc * 0.5;
    botScreenRail.position.set(0, screenCenterY - screenHeight * 0.5 - 0.025, wallCenterZ);
    this.scene.add(botScreenRail);

    // Layer-1 raycast proxy aligned with the curved panoramic screen so users can drag-scroll it
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.BackSide });
    this.screenProxy = new THREE.Mesh(screenGeo, proxyMat);
    this.screenProxy.position.copy(this.screenMesh.position);
    this.screenProxy.layers.set(1);
    this.screenProxy.userData.hitRole = 'screen';
    this.scene.add(this.screenProxy);

    // 3. Flanking Floating 3D Holographic Telemetry Wing Displays
    const wingGeo = new THREE.PlaneGeometry(1.48, 2.02);
    const leftWingMat = new THREE.MeshBasicMaterial({
      map: this.leftWingTex,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.leftHudWing = new THREE.Mesh(wingGeo, leftWingMat);
    this.leftHudWing.position.set(-6.15, FLOOR_Y + 2.75, -2.05);
    this.leftHudWing.rotation.y = 0.62;
    this.scene.add(this.leftHudWing);

    const rightWingMat = new THREE.MeshBasicMaterial({
      map: this.rightWingTex,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.rightHudWing = new THREE.Mesh(wingGeo, rightWingMat);
    this.rightHudWing.position.set(6.15, FLOOR_Y + 2.75, -2.05);
    this.rightHudWing.rotation.y = -0.62;
    this.scene.add(this.rightHudWing);

    // Fine Tron cyan architectural horizon rim framing the circular chamber floor edge
    const bayRimGeo = new THREE.TorusGeometry(wallRadius - 0.1, 0.028, 10, 72, Math.PI * 0.92);
    const bayRimMat = new THREE.MeshBasicMaterial({
      color: 0x00d8ff,
      toneMapped: false,
    });
    const bayRim = new THREE.Mesh(bayRimGeo, bayRimMat);
    bayRim.rotation.x = Math.PI / 2;
    bayRim.rotation.z = Math.PI * 0.04;
    bayRim.position.set(0, FLOOR_Y + 0.03, wallCenterZ);
    this.scene.add(bayRim);

    // 4. Deep Obsidian Reflective Hexagonal Grid Floor (#04070f high-contrast glossy metal)
    const floorGeo = new THREE.CircleGeometry(16.0, 72);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x3a4d6b,
      map: this.floorHex.map,
      roughnessMap: this.floorHex.roughnessMap,
      emissive: 0xffffff,
      emissiveMap: this.floorHex.emissiveMap,
      emissiveIntensity: 1.15,
      roughness: 0.3,
      metalness: 0.84,
      envMapIntensity: 0.11,
    });
    this.floorReflUniforms = enableFloorReflection(floorMat);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, FLOOR_Y, PODIUM_Z);
    floor.updateMatrixWorld(true);
    floor.receiveShadow = !this.isSoftwareGl;
    this.floorMesh = floor;
    this.scene.add(floor);

    // 5. Subtle Expanding Cyan Holographic Floor Pulse Ring around the Podium
    const pulseGeo = new THREE.PlaneGeometry(9.6, 9.6);
    this.floorPulseMat = createCobaltFloorPulseMaterial();
    const pulseMesh = new THREE.Mesh(pulseGeo, this.floorPulseMat);
    pulseMesh.rotation.x = -Math.PI / 2;
    pulseMesh.position.set(0, FLOOR_Y + 0.02, PODIUM_Z);
    this.scene.add(pulseMesh);

    // Deep dark contact shadow directly beneath the brushed-metal podium
    const shadowGeo = new THREE.CircleGeometry(3.85, 48);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const mainShadow = new THREE.Mesh(shadowGeo, shadowMat);
    mainShadow.rotation.x = -Math.PI / 2;
    mainShadow.position.set(0, FLOOR_Y + 0.012, PODIUM_Z);
    this.scene.add(mainShadow);

    // 6. Translucent Upward Holographic Light Beam rising from the Central Core toward the Screen
    const coreStart = new THREE.Vector3(0, FLOOR_Y + 0.56, PODIUM_Z);
    const screenAim = new THREE.Vector3(0, screenCenterY + 0.15, wallCenterZ - screenRadius + 0.75);
    const beamDelta = new THREE.Vector3().subVectors(screenAim, coreStart);
    const beamLen = beamDelta.length();
    const beamMid = new THREE.Vector3().addVectors(coreStart, screenAim).multiplyScalar(0.5);

    const coreToScreenGeo = new THREE.CylinderGeometry(2.85, 0.76, beamLen, 44, 1, true);
    this.coreToScreenBeamMat = createCoreToScreenBeamMaterial();
    this.coreToScreenBeam = new THREE.Mesh(coreToScreenGeo, this.coreToScreenBeamMat);
    this.coreToScreenBeam.position.copy(beamMid);
    this.coreToScreenBeam.quaternion.setFromUnitVectors(_upVec, beamDelta.clone().normalize());
    this.scene.add(this.coreToScreenBeam);

    this.disposables.push(
      wallGeo,
      wallMat,
      screenGeo,
      this.screenMat,
      screenRailGeo,
      screenRailMat,
      proxyMat,
      wingGeo,
      leftWingMat,
      rightWingMat,
      bayRimGeo,
      bayRimMat,
      floorGeo,
      floorMat,
      pulseGeo,
      this.floorPulseMat,
      shadowGeo,
      shadowMat,
      coreToScreenGeo,
      this.coreToScreenBeamMat
    );
  }

  buildCobaltCorePodium() {
    // Master horizontal brushed-graphite metallic podium seated flush on the hex floor
    // Local +Z is UP out of the podium face
    this.machineGroup = new THREE.Group();
    this.machineGroup.position.set(0, FLOOR_Y + 0.02, PODIUM_Z);
    this.machineGroup.rotation.x = -Math.PI / 2;
    this.scene.add(this.machineGroup);

    // Primary brushed dark-graphite metallic PBR material (metalness: 0.85, roughness: 0.25)
    const graphiteMetalMat = new THREE.MeshPhysicalMaterial({
      color: 0x0d1322,
      metalness: 0.85,
      roughness: 0.25,
      clearcoat: 0.28,
      clearcoatRoughness: 0.24,
      bumpMap: this.anodizedBumpTex,
      bumpScale: 0.012,
      envMapIntensity: 1.05,
    });
    const obsidianRecessMat = new THREE.MeshPhysicalMaterial({
      color: 0x050912,
      metalness: 0.85,
      roughness: 0.32,
      envMapIntensity: 0.72,
    });
    const titaniumTrimMat = new THREE.MeshPhysicalMaterial({
      color: 0x526582,
      metalness: 0.92,
      roughness: 0.22,
      envMapIntensity: 1.0,
    });
    const cyanGlowMat = new THREE.MeshBasicMaterial({
      color: 0x7ef9ff,
      toneMapped: false,
    });
    const skyGlowMat = new THREE.MeshBasicMaterial({
      color: 0x00c8ff,
      toneMapped: false,
    });

    // 1. Multi-Tier Precision-Machined Brushed Graphite Podium Body
    const podiumGeo = buildCobaltPodiumLatheGeometry();
    const podiumMesh = new THREE.Mesh(podiumGeo, graphiteMetalMat);
    podiumMesh.castShadow = !this.isSoftwareGl;
    podiumMesh.receiveShadow = !this.isSoftwareGl;
    this.machineGroup.add(podiumMesh);

    // Crisp machined titanium & recessed cyan hairline trim rings accentuating podium steps
    const outerSpecRingGeo = new THREE.TorusGeometry(3.23, 0.016, 10, 80);
    const outerSpecRing = new THREE.Mesh(outerSpecRingGeo, titaniumTrimMat);
    outerSpecRing.position.z = 0.19;
    this.machineGroup.add(outerSpecRing);

    const midRimRingGeo = new THREE.TorusGeometry(2.54, 0.018, 10, 80);
    const midRimRing = new THREE.Mesh(midRimRingGeo, titaniumTrimMat);
    midRimRing.position.z = 0.382;
    this.machineGroup.add(midRimRing);

    // Thin recessed cyan fiber-optic conduit nested inside the dark graphite moat
    const moatConduitGeo = new THREE.TorusGeometry(2.28, 0.013, 10, 72);
    const moatConduit = new THREE.Mesh(moatConduitGeo, skyGlowMat);
    moatConduit.position.z = 0.252;
    this.machineGroup.add(moatConduit);

    const innerRimRingGeo = new THREE.TorusGeometry(1.42, 0.018, 12, 80);
    const innerRimRing = new THREE.Mesh(innerRimRingGeo, cyanGlowMat);
    innerRimRing.position.z = 0.548;
    this.machineGroup.add(innerRimRing);

    // 2. Outer Ring of 28 Thin Recessed Metallic LED Strip Segments (replaces large blue spheres!)
    const outerLedGeo = new THREE.BoxGeometry(0.052, 0.34, 0.02);
    const ledSegmentMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.outerLedInstanced = new THREE.InstancedMesh(outerLedGeo, ledSegmentMat, OUTER_LED_COUNT);
    this.outerLedInstanced.frustumCulled = false;

    const outerLedR = 2.93;
    for (let i = 0; i < OUTER_LED_COUNT; i++) {
      const a = (i / OUTER_LED_COUNT) * Math.PI * 2;
      _dummy.position.set(Math.cos(a) * outerLedR, Math.sin(a) * outerLedR, 0.254);
      _dummy.rotation.set(0, 0, a);
      _dummy.rotateY(0.22);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.outerLedInstanced.setMatrixAt(i, _dummy.matrix);
      this.outerLedInstanced.setColorAt(i, _electricCyanColor);
    }
    this.outerLedInstanced.instanceMatrix.needsUpdate = true;
    if (this.outerLedInstanced.instanceColor) this.outerLedInstanced.instanceColor.needsUpdate = true;
    this.machineGroup.add(this.outerLedInstanced);

    // 3. Inner Ring of 24 Thin Recessed Metallic LED Segments hugging the central core
    const innerLedGeo = new THREE.BoxGeometry(0.036, 0.21, 0.016);
    this.innerLedInstanced = new THREE.InstancedMesh(innerLedGeo, ledSegmentMat, INNER_LED_COUNT);
    this.innerLedInstanced.frustumCulled = false;

    const innerLedR = 1.77;
    for (let i = 0; i < INNER_LED_COUNT; i++) {
      const a = (i / INNER_LED_COUNT) * Math.PI * 2;
      _dummy.position.set(Math.cos(a) * innerLedR, Math.sin(a) * innerLedR, 0.432);
      _dummy.rotation.set(0, 0, a);
      _dummy.rotateY(0.22);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.innerLedInstanced.setMatrixAt(i, _dummy.matrix);
      this.innerLedInstanced.setColorAt(i, _iceCyanColor);
    }
    this.innerLedInstanced.instanceMatrix.needsUpdate = true;
    if (this.innerLedInstanced.instanceColor) this.innerLedInstanced.instanceColor.needsUpdate = true;
    this.machineGroup.add(this.innerLedInstanced);

    // 4. Four Machined Graphite Hologram Projector Clamps around the central core emitter
    const pylonGeo = buildProjectorPylonGeometry();
    const pylonLedGeo = new THREE.BoxGeometry(0.11, 0.022, 0.024);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const pylonGroup = new THREE.Group();
      pylonGroup.position.set(Math.cos(a) * 1.44, Math.sin(a) * 1.44, 0.46);
      pylonGroup.rotation.z = a - Math.PI / 2;
      pylonGroup.rotation.x = 0.62;

      const pylonMesh = new THREE.Mesh(pylonGeo, graphiteMetalMat);
      pylonGroup.add(pylonMesh);

      const led = new THREE.Mesh(pylonLedGeo, i % 2 === 0 ? cyanGlowMat : skyGlowMat);
      led.position.set(0, 0.34, 0.082);
      pylonGroup.add(led);

      this.machineGroup.add(pylonGroup);
    }

    // 5. PURE HERO RADIANT CENTER ENERGY CORE ("GIRAR" / Stark Arc-Reactor Emitter Nucleus)
    this.hubGroup = new THREE.Group();
    this.hubGroup.position.z = 0.46;
    this.machineGroup.add(this.hubGroup);

    const coreWellGeo = new THREE.CylinderGeometry(1.28, 1.34, 0.08, 48);
    coreWellGeo.rotateX(Math.PI / 2);
    const coreWell = new THREE.Mesh(coreWellGeo, obsidianRecessMat);
    coreWell.position.z = 0.04;
    this.hubGroup.add(coreWell);

    const coreHaloRingGeo = new THREE.TorusGeometry(1.24, 0.026, 12, 64);
    this.hubRingMat = new THREE.MeshBasicMaterial({
      color: 0x9efaff,
      toneMapped: false,
    });
    const coreHaloRing = new THREE.Mesh(coreHaloRingGeo, this.hubRingMat);
    coreHaloRing.position.z = 0.11;
    this.hubGroup.add(coreHaloRing);

    // Clickable center energy core emitter disc
    const capCylGeo = new THREE.CylinderGeometry(1.18, 1.22, 0.09, 48);
    capCylGeo.rotateX(Math.PI / 2);
    this.hubCapMesh = new THREE.Mesh(capCylGeo, titaniumTrimMat);
    this.hubCapMesh.position.z = 0.055;
    this.hubGroup.add(this.hubCapMesh);

    const capFaceGeo = new THREE.CircleGeometry(1.16, 64);
    this.hubFaceMat = new THREE.MeshBasicMaterial({
      map: this.hubButtonTex,
      toneMapped: false,
    });
    this.hubFaceMesh = new THREE.Mesh(capFaceGeo, this.hubFaceMat);
    this.hubFaceMesh.position.z = 0.108;
    this.hubGroup.add(this.hubFaceMesh);

    // Counter-rotating floating holographic aperture rings hovering directly over the core emitter
    this.apertureRingA = new THREE.Group();
    this.apertureRingA.position.z = 0.22;
    const arcGeoA = new THREE.TorusGeometry(1.06, 0.013, 8, 24, Math.PI * 0.42);
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Mesh(arcGeoA, cyanGlowMat);
      seg.rotation.z = (i / 3) * Math.PI * 2;
      this.apertureRingA.add(seg);
    }
    this.hubGroup.add(this.apertureRingA);

    this.apertureRingB = new THREE.Group();
    this.apertureRingB.position.z = 0.34;
    const arcGeoB = new THREE.TorusGeometry(0.84, 0.011, 8, 20, Math.PI * 0.32);
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Mesh(arcGeoB, i % 2 === 0 ? skyGlowMat : cyanGlowMat);
      seg.rotation.z = (i / 4) * Math.PI * 2 + 0.3;
      this.apertureRingB.add(seg);
    }
    this.hubGroup.add(this.apertureRingB);

    // Precision spinning perimeter emitter vanes
    this.reactorVanes = new THREE.Group();
    this.reactorVanes.position.z = 0.12;
    const vaneGeo = new THREE.BoxGeometry(0.13, 0.02, 0.018);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const vane = new THREE.Mesh(vaneGeo, i % 4 === 0 ? cyanGlowMat : skyGlowMat);
      vane.position.set(Math.cos(a) * 1.3, Math.sin(a) * 1.3, 0);
      vane.rotation.z = a;
      this.reactorVanes.add(vane);
    }
    this.hubGroup.add(this.reactorVanes);

    // Subtle additive optical bloom glow rising from the center energy core
    const hubGlowMat = new THREE.SpriteMaterial({
      map: this.cyanGlowTex,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.hubGlowSprite = new THREE.Sprite(hubGlowMat);
    this.hubGlowSprite.position.z = 0.28;
    this.hubGlowSprite.scale.set(2.9, 2.9, 1);
    this.hubGroup.add(this.hubGlowSprite);

    // Layer-1 Raycast Proxy for clicking/holding the entire pure energy core
    const hubProxyMat = new THREE.MeshBasicMaterial({ visible: false });
    const hubProxyGeo = new THREE.CircleGeometry(1.42, 32);
    this.hubProxy = new THREE.Mesh(hubProxyGeo, hubProxyMat);
    this.hubProxy.position.z = 0.64;
    this.hubProxy.layers.set(1);
    this.hubProxy.userData.hitRole = 'hub';
    this.machineGroup.add(this.hubProxy);

    this.interactables = [this.hubProxy, this.screenProxy];

    this.disposables.push(
      graphiteMetalMat,
      obsidianRecessMat,
      titaniumTrimMat,
      cyanGlowMat,
      skyGlowMat,
      podiumGeo,
      outerSpecRingGeo,
      midRimRingGeo,
      moatConduitGeo,
      innerRimRingGeo,
      outerLedGeo,
      innerLedGeo,
      ledSegmentMat,
      pylonGeo,
      pylonLedGeo,
      coreWellGeo,
      coreHaloRingGeo,
      this.hubRingMat,
      capCylGeo,
      capFaceGeo,
      this.hubFaceMat,
      arcGeoA,
      arcGeoB,
      vaneGeo,
      hubGlowMat,
      hubProxyMat,
      hubProxyGeo
    );
  }

  /**
   * Builds the 3D Core-Erupting Volumetric Hologram Projection Assembly hovering directly
   * above the center energy core! Reveals smoothly whenever a spin produces a winner.
   */
  buildCoreHologramProjector() {
    this.hologramGroup = new THREE.Group();
    this.hologramGroup.position.set(0, FLOOR_Y + 0.56, PODIUM_Z);
    this.hologramGroup.visible = false;
    this.scene.add(this.hologramGroup);

    // 1. Volumetric Upward Holographic Light Cone erupting from the center emitter lens
    const beamGeo = new THREE.CylinderGeometry(2.05, 0.58, 2.75, 40, 1, true);
    this.holoBeamMat = createHologramBeamMaterial();
    this.holoBeamMesh = new THREE.Mesh(beamGeo, this.holoBeamMat);
    this.holoBeamMesh.position.y = 1.34;
    this.hologramGroup.add(this.holoBeamMesh);

    // 1b. Four angled laser emitter rays connecting the 4 podium projector clamps into the hologram base
    const rayGeo = new THREE.CylinderGeometry(0.012, 0.022, 1.55, 8, 1, true);
    this.holoRayMat = new THREE.MeshBasicMaterial({
      color: 0x7efaff,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.holoRays = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const ray = new THREE.Mesh(rayGeo, this.holoRayMat);
      ray.position.set(Math.cos(a) * 0.92, 0.72, Math.sin(a) * 0.92);
      ray.lookAt(0, 1.52, 0);
      ray.rotateX(Math.PI / 2);
      this.holoRays.add(ray);
    }
    this.hologramGroup.add(this.holoRays);

    // 2. Floating 3D Holographic Result Card
    const cardGeo = new THREE.PlaneGeometry(3.95, 1.88);
    this.holoCardMat = createHologramCardMaterial(this.winnerHoloTexture);
    this.holoCardMesh = new THREE.Mesh(cardGeo, this.holoCardMat);
    this.holoCardMesh.position.y = 1.82;
    this.hologramGroup.add(this.holoCardMesh);

    // 3. Two Tilted Counter-Rotating Holographic Orbital Telemetry Rings
    const orbRingGeoA = new THREE.TorusGeometry(2.18, 0.014, 8, 72);
    this.holoRingMatA = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.holoOrbitA = new THREE.Mesh(orbRingGeoA, this.holoRingMatA);
    this.holoOrbitA.position.y = 1.78;
    this.holoOrbitA.rotation.x = Math.PI * 0.44;
    this.holoOrbitA.rotation.y = 0.22;
    this.hologramGroup.add(this.holoOrbitA);

    const orbRingGeoB = new THREE.TorusGeometry(1.52, 0.012, 8, 56);
    this.holoRingMatB = new THREE.MeshBasicMaterial({
      color: 0x7ef9ff,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.holoOrbitB = new THREE.Mesh(orbRingGeoB, this.holoRingMatB);
    this.holoOrbitB.position.y = 0.78;
    this.holoOrbitB.rotation.x = Math.PI * 0.48;
    this.holoOrbitB.rotation.y = -0.28;
    this.hologramGroup.add(this.holoOrbitB);

    // 4. Precision Holographic Apex Wireframe Marker above the projection
    const crystalGeo = new THREE.OctahedronGeometry(0.16, 0);
    this.holoCrystalMat = new THREE.MeshBasicMaterial({
      color: 0xb8ffff,
      wireframe: true,
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    });
    this.holoCrystal = new THREE.Mesh(crystalGeo, this.holoCrystalMat);
    this.holoCrystal.position.y = 2.98;
    this.hologramGroup.add(this.holoCrystal);

    this.disposables.push(
      beamGeo,
      this.holoBeamMat,
      rayGeo,
      this.holoRayMat,
      cardGeo,
      this.holoCardMat,
      orbRingGeoA,
      this.holoRingMatA,
      orbRingGeoB,
      this.holoRingMatB,
      crystalGeo,
      this.holoCrystalMat
    );
  }

  /**
   * Subtle, tiny luminous spherical micro-particles (THREE.Points) replacing
   * all boxy/square confetti octahedrons!
   */
  buildParticles() {
    // 1. Ambient drifting subtle glowing micro-particles rising gently around the core & chamber
    const motePos = new Float32Array(MOTE_COUNT * 3);
    const moteCol = new Float32Array(MOTE_COUNT * 3);
    for (let i = 0; i < MOTE_COUNT; i++) {
      const angle = (i / MOTE_COUNT) * Math.PI * 2 + (i % 5) * 0.19;
      const dist = 0.85 + ((i * 1.13) % 4.3);
      const x = Math.cos(angle) * dist;
      const y = FLOOR_Y + 0.2 + ((i * 0.59) % 4.3);
      const z = PODIUM_Z + Math.sin(angle) * dist * 0.72 - (i % 3) * 0.45;
      this.motes.push({
        x,
        y,
        z,
        vy: 0.14 + ((i * 13) % 7) * 0.028,
        driftPhase: i * 0.85,
      });
      motePos[i * 3] = x;
      motePos[i * 3 + 1] = y;
      motePos[i * 3 + 2] = z;

      const c = i % 4 === 0 ? _whiteColor : i % 3 === 0 ? _skyBlueColor : _electricCyanColor;
      moteCol[i * 3] = c.r;
      moteCol[i * 3 + 1] = c.g;
      moteCol[i * 3 + 2] = c.b;
    }

    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCol, 3));
    const moteMat = new THREE.PointsMaterial({
      map: this.microDotTex,
      size: 0.095,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.motePoints = new THREE.Points(moteGeo, moteMat);
    this.motePoints.frustumCulled = false;
    this.scene.add(this.motePoints);

    // 2. Reactive Emitter Micro-Sparks bursting softly upward out of the central core
    const sparkPos = new Float32Array(SPARK_COUNT * 3);
    const sparkCol = new Float32Array(SPARK_COUNT * 3);
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparks.push({ active: false, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5 });
      sparkPos[i * 3] = 0;
      sparkPos[i * 3 + 1] = -100;
      sparkPos[i * 3 + 2] = 0;
      sparkCol[i * 3] = 0.72;
      sparkCol[i * 3 + 1] = 0.98;
      sparkCol[i * 3 + 2] = 1.0;
    }

    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkCol, 3));
    const sparkMat = new THREE.PointsMaterial({
      map: this.microDotTex,
      size: 0.135,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);

    this.disposables.push(moteGeo, moteMat, sparkGeo, sparkMat);
  }

  bindEvents() {
    const canvas = this.renderer.domElement;

    this.handleContextLost = (e) => {
      e.preventDefault();
      this.cancelPendingFrame();
      this.onContextLost();
    };
    this.handleContextRestored = () => {
      if (this.active) this.requestRender();
    };
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.handlePointerMove = (e) => {
      if (!this.active) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (this.isDraggingScreen && !this.isSpinning && this.options.length >= 2) {
        const dx = e.clientX - this.dragLastClientX;
        this.dragLastClientX = e.clientX;
        const deltaRad = (-dx / Math.max(240, rect.width)) * Math.PI * 1.45;
        this.dragAccum += Math.abs(deltaRad);
        this.onManualAngleDelta(deltaRad);
        return;
      }

      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);

      _vec2.set(nx, ny);
      this.raycaster.setFromCamera(_vec2, this.camera);
      const hits = this.raycaster.intersectObjects(this.interactables, false);

      const canInteract = !this.isSpinning && this.options.length >= 2;
      const role = hits[0]?.object?.userData?.hitRole || null;

      const overHub = canInteract && role === 'hub';
      const overScreen = canInteract && role === 'screen';
      if (overHub !== this.isHoveringHub) {
        this.isHoveringHub = overHub;
        this.requestRender();
      }
      canvas.style.cursor = overHub ? 'pointer' : overScreen ? 'grab' : 'default';
    };

    this.handlePointerDown = (e) => {
      if (!this.active || this.isSpinning || this.options.length < 2) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);

      _vec2.set(nx, ny);
      this.raycaster.setFromCamera(_vec2, this.camera);
      const hits = this.raycaster.intersectObjects(this.interactables, false);
      const role = hits[0]?.object?.userData?.hitRole || null;

      if (role === 'hub') {
        this.isHubPressing = true;
        this.onHubPointerDown(e);
        this.requestRender();
      } else if (role === 'screen') {
        this.isDraggingScreen = true;
        this.dragLastClientX = e.clientX;
        this.dragAccum = 0;
        canvas.style.cursor = 'grabbing';
      }
    };

    this.handlePointerUp = () => {
      if (this.isHubPressing) {
        this.isHubPressing = false;
        this.onHubPointerUp();
        this.requestRender();
        return;
      }
      if (!this.isDraggingScreen) return;
      this.isDraggingScreen = false;
      canvas.style.cursor = 'default';
      if (this.dragAccum > 0.22 && !this.isSpinning && this.options.length >= 2) {
        this.onDragSpin();
      }
      this.dragAccum = 0;
    };

    this.handlePointerLeave = () => {
      if (this.isHoveringHub) {
        this.isHoveringHub = false;
        canvas.style.cursor = 'default';
        this.requestRender();
      }
    };

    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointerleave', this.handlePointerLeave);
    window.addEventListener('pointerup', this.handlePointerUp);
  }

  setActive(active) {
    if (!this.isAvailable()) return;
    const next = Boolean(active);
    if (this.active === next) return;
    this.active = next;
    this.mountEl.classList.toggle('hidden', !next);

    if (next) {
      this.lastFrameNow = performance.now();
      this.resize(this.mountEl.clientWidth || this.width, this.mountEl.clientHeight || this.height);
      this.screenNeedsRedraw = true;
      this.redrawPanoramicScreen(true);
      this.startOrRequestRender();
    } else {
      this.cancelPendingFrame();
      this.renderBusy = false;
      this.renderDirty = false;
    }
  }

  setCameraPreset(presetId) {
    if (!ARCADE_CAMERA_PRESETS[presetId]) return;
    this.cameraPresetId = presetId;
    if (this.active) this.requestRender();
  }

  setPointerParallax(nx, ny, spinBurst = 0) {
    this.pointerX = nx;
    this.pointerY = ny;
    this.spinBurst = Math.max(this.spinBurst, spinBurst);
    if (this.active) this.requestRender();
  }

  setOptions(options) {
    this.options = normalizeOptions(options);
    this.layout = computeSliceLayout(this.options);
    this.winnerHighlightIndex = -1;
    this.screenNeedsRedraw = true;
    if (this.isAvailable()) {
      this.redrawPanoramicScreen(true);
      if (this.active) this.requestRender();
    }
  }

  showWinnerHologram(winner) {
    if (!winner || !this.isAvailable()) return;
    this.activeWinner = winner;
    this.hologramActive = true;
    this.hologramReveal = 0.02;
    this.hologramAge = 0;
    this.hologramGroup.visible = true;
    this.mountEl.dataset.hologramActive = 'true';

    renderWinnerHologramTexture({
      ctx: this.winnerHoloCtx,
      width: this.winnerHoloCanvas.width,
      height: this.winnerHoloCanvas.height,
      winner,
    });
    this.winnerHoloTexture.needsUpdate = true;

    this.screenNeedsRedraw = true;
    this.spawnTickSparks(22, 1.45);
    if (this.active) this.requestRender();
  }

  clearWinnerHologram() {
    this.activeWinner = null;
    this.hologramActive = false;
    this.hologramReveal = 0;
    this.hologramAge = 0;
    if (this.hologramGroup) {
      this.hologramGroup.visible = false;
    }
    if (this.mountEl) {
      this.mountEl.dataset.hologramActive = 'false';
    }
    this.screenNeedsRedraw = true;
    if (this.active) this.requestRender();
  }

  syncWheelSnapshot(snapshot) {
    if (!snapshot) return;
    const prevAngle = this.wheelAngle;
    const prevSpin = this.isSpinning;
    const prevCharge = this.chargeLevel;
    const prevWinner = this.winnerHighlightIndex;

    this.wheelAngle = snapshot.angle;
    this.pointerAngle = snapshot.pointerAngle || 0;
    this.chargeLevel = snapshot.chargeLevel || 0;
    this.isCharging = Boolean(snapshot.isCharging);
    this.isSpinning = Boolean(snapshot.isSpinning);
    this.spinSpeedRatio = snapshot.spinSpeedRatio || 0;
    this.isCelebrating = Boolean(snapshot.isCelebrating);
    this.celebrationProgress = snapshot.celebrationProgress || 0;
    this.winnerHighlightIndex = typeof snapshot.winnerHighlightIndex === 'number' ? snapshot.winnerHighlightIndex : -1;

    if (
      Math.abs(prevAngle - this.wheelAngle) > 0.0005 ||
      prevSpin !== this.isSpinning ||
      Math.abs(prevCharge - this.chargeLevel) > 0.01 ||
      prevWinner !== this.winnerHighlightIndex
    ) {
      this.screenNeedsRedraw = true;
    }

    if (this.active) {
      this.requestRender();
    }
  }

  spawnTickSparks(count = 4, intensity = 1) {
    if (!this.active || !this.isAvailable()) return;
    let spawned = 0;
    for (let i = 0; i < this.sparks.length && spawned < count; i++) {
      const s = this.sparks[i];
      if (s.active) continue;
      s.active = true;
      const ringA = Math.random() * Math.PI * 2;
      const ringR = Math.random() * 0.78;
      s.x = Math.cos(ringA) * ringR;
      s.y = FLOOR_Y + 0.62;
      s.z = PODIUM_Z + Math.sin(ringA) * ringR;
      const spd = (0.55 + Math.random() * 1.1) * intensity;
      s.vx = Math.cos(ringA) * spd;
      s.vy = (1.9 + Math.random() * 2.1) * intensity;
      s.vz = Math.sin(ringA) * spd;
      s.life = 0;
      s.maxLife = 0.48 + Math.random() * 0.36;
      spawned++;
    }
    this.requestRender();
  }

  resize(width, height) {
    if (!this.isAvailable() || width <= 0 || height <= 0) return;
    this.width = Math.max(160, Math.floor(width));
    this.height = Math.max(160, Math.floor(height));
    const aspect = this.width / this.height;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height, false);
    if (this.composer) {
      this.composer.setSize(this.width, this.height);
    }
    if (this.floorReflection) {
      const pr = this.renderer.getPixelRatio();
      this.floorReflection.setSize(this.width * pr, this.height * pr);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(this.width, this.height);
    }
    if (this.active) {
      this.requestRender();
    }
  }

  redrawPanoramicScreen(force = false) {
    if (!this.screenCtx) return;
    const minInterval = this.isSoftwareGl ? 0.08 : 0.025;
    if (
      !force &&
      !this.screenNeedsRedraw &&
      this.elapsedSec - this.lastScreenDrawTime < (this.isSpinning ? minInterval : 0.14)
    ) {
      return;
    }

    this.screenNeedsRedraw = false;
    this.lastScreenDrawTime = this.elapsedSec;
    this.lastScreenAngle = this.wheelAngle;

    renderPanoramicScreenRoulette({
      ctx: this.screenCtx,
      width: this.screenCanvas.width,
      height: this.screenCanvas.height,
      layout: this.layout,
      wheelAngle: this.wheelAngle,
      spinSpeedRatio: this.spinSpeedRatio,
      chargeLevel: this.chargeLevel,
      isCharging: this.isCharging,
      isSpinning: this.isSpinning,
      pointerKick: Math.min(1, Math.abs(this.pointerAngle) * 3.4),
      winnerHighlightIndex: this.winnerHighlightIndex,
      activeWinner: this.activeWinner,
      timeSec: this.elapsedSec,
    });
    this.screenTexture.needsUpdate = true;
  }

  renderFrame() {
    // The reflection pass reuses the shadow map (it doesn't update it), so it
    // only runs once the main pass has produced one.
    if (this.floorReflection && (this.shadowMapReady || !this.renderer.shadowMap.enabled)) {
      this.floorReflection.render(this.renderer, this.scene, this.camera, [this.floorMesh]);
    }
    if (this.lensPass) this.lensPass.uniforms.uTime.value = this.elapsedSec;
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.shadowMapReady = true;
  }

  afterDraw(cb) {
    const gl = this.renderer.getContext();
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed || !this.active) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 110);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 110);
    }
  }

  cancelPendingFrame() {
    if (this.frameId) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.frameId = 0;
    }
  }

  startOrRequestRender() {
    if (!this.active || !this.isAvailable()) return;
    if (this.isSoftwareGl) {
      this.requestRender();
    } else if (!this.frameId) {
      this.lastFrameNow = performance.now();
      const loop = (now) => {
        if (!this.active || this.disposed) {
          this.frameId = 0;
          return;
        }
        const rawDt = (now - this.lastFrameNow) / 1000;
        const dt = Math.min(0.05, Math.max(0.001, rawDt));
        this.lastFrameNow = now;
        this.updateScene(dt);
        this.renderFrame();
        if (this.pinnedTier === null && !document.hidden && this.frameMonitor.sample(rawDt, this.tier)) {
          console.info(`[Arcade3D] Bajando calidad gráfica a nivel ${this.tier - 1} para mantener la fluidez`);
          this.baseTier = this.tier - 1;
          this.applyQuality(this.baseTier);
        }
        this.frameId = requestAnimationFrame(loop);
      };
      this.frameId = requestAnimationFrame(loop);
    }
  }

  requestRender() {
    if (!this.active || !this.isAvailable()) return;
    if (!this.isSoftwareGl) {
      this.startOrRequestRender();
      return;
    }
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame((now) => {
      if (!this.active || this.disposed) {
        this.renderBusy = false;
        return;
      }
      this.renderDirty = false;
      const dt = Math.min(0.12, Math.max(0.016, (now - (this.lastFrameNow || now - 16)) / 1000));
      this.lastFrameNow = now;

      const stillMoving = this.updateScene(dt);
      this.renderFrame();

      const done = () => {
        this.renderBusy = false;
        if (!this.active || this.disposed) return;
        if (this.renderDirty || stillMoving) {
          this.requestRender();
        }
      };
      this.afterDraw(done);
    });
  }

  updateScene(dt) {
    this.elapsedSec += dt;
    this.spinBurst = Math.max(0, this.spinBurst - dt * 2.4);

    // 1. Update Live Panoramic Screen Roulette Texture + Scanline Shader Uniforms
    this.redrawPanoramicScreen(false);

    const activeCharge = this.isCharging ? this.chargeLevel : 0;
    this.screenMat.uniforms.uTime.value = this.elapsedSec;
    this.screenMat.uniforms.uCharge.value = activeCharge;
    this.screenMat.uniforms.uSpin.value = this.spinSpeedRatio;

    this.floorPulseMat.uniforms.uTime.value = this.elapsedSec;
    this.floorPulseMat.uniforms.uCharge.value = activeCharge;
    this.floorPulseMat.uniforms.uSpin.value = this.spinSpeedRatio;

    // Translucent core-to-screen hologram light beam intensifies during charge & spin
    const targetBeamIntensity = this.hologramActive
      ? 0.28
      : 0.56 + activeCharge * 0.55 + this.spinSpeedRatio * 0.35;
    this.coreToScreenBeamMat.uniforms.uTime.value = this.elapsedSec;
    this.coreToScreenBeamMat.uniforms.uIntensity.value = THREE.MathUtils.damp(
      this.coreToScreenBeamMat.uniforms.uIntensity.value,
      targetBeamIntensity,
      8,
      dt
    );

    if (this.bloomPass) {
      this.bloomPass.strength = 0.4 + activeCharge * 0.2 + (this.hologramActive ? 0.12 : 0);
    }

    // 2. Kinetic Charge Vibration + Pure Center Core Aperture Dynamics
    const jitter = this.isCharging ? this.chargeLevel * 0.036 : 0;
    this.machineGroup.position.x = jitter ? Math.sin(this.elapsedSec * 72) * jitter : 0;
    this.machineGroup.position.z = PODIUM_Z + (jitter ? Math.cos(this.elapsedSec * 84) * jitter : 0);

    const vaneSpeed = this.isCharging
      ? 2.4 + this.chargeLevel * 13
      : this.isSpinning
        ? 1.8 + this.spinSpeedRatio * 9
        : this.hologramActive
          ? 1.5
          : 0.55;
    this.reactorVanes.rotation.z += dt * vaneSpeed;
    this.apertureRingA.rotation.z += dt * (vaneSpeed * 0.85);
    this.apertureRingB.rotation.z -= dt * (vaneSpeed * 1.2);

    const ringBoost = this.hologramActive ? 0.14 : activeCharge * 0.1;
    this.apertureRingA.position.z = THREE.MathUtils.damp(this.apertureRingA.position.z, 0.22 + ringBoost, 10, dt);
    this.apertureRingB.position.z = THREE.MathUtils.damp(this.apertureRingB.position.z, 0.34 + ringBoost * 1.5, 10, dt);

    const hubPressZ = this.isHubPressing ? 0.025 : this.isHoveringHub ? 0.08 : 0.055;
    this.hubCapMesh.position.z = THREE.MathUtils.damp(this.hubCapMesh.position.z, hubPressZ, 16, dt);
    this.hubFaceMesh.position.z = this.hubCapMesh.position.z + 0.053;

    const isOverdrive = this.isCharging && this.chargeLevel > 0.82;
    this.hubRingMat.color.copy(isOverdrive ? _whiteColor : _iceCyanColor);

    const hubScale = 2.85 + activeCharge * 1.05 + (this.hologramActive ? 0.85 : 0) + (this.isHoveringHub ? 0.28 : 0);
    this.hubGlowSprite.scale.set(hubScale, hubScale, 1);
    this.hubGlowSprite.material.opacity = Math.min(
      0.88,
      0.44 + activeCharge * 0.36 + (this.hologramActive ? 0.28 : 0) + (this.isHoveringHub ? 0.12 : 0)
    );

    this.hubEnergyLight.intensity = 2.6 + activeCharge * 4.2 + (this.hologramActive ? 3.5 : 0);

    // Subtle futuristic levitation on the flanking holographic telemetry wings
    const wingBob = Math.sin(this.elapsedSec * 1.6) * 0.05;
    this.leftHudWing.position.y = FLOOR_Y + 2.75 + wingBob;
    this.rightHudWing.position.y = FLOOR_Y + 2.75 - wingBob;

    // 3. 3D Floating Winner Hologram Projection Animation (erupts from center core!)
    let holoTransitioning = false;
    if (this.hologramActive) {
      this.hologramAge += dt;
      if (this.hologramReveal < 1) {
        this.hologramReveal = Math.min(1, this.hologramReveal + dt * (this.isSoftwareGl ? 3.2 : 1.75));
        holoTransitioning = this.hologramReveal < 0.999;
      }
      const easeReveal = 1 - Math.pow(1 - this.hologramReveal, 3);
      this.holoBeamMat.uniforms.uTime.value = this.elapsedSec;
      this.holoBeamMat.uniforms.uReveal.value = easeReveal;
      this.holoCardMat.uniforms.uTime.value = this.elapsedSec;
      this.holoCardMat.uniforms.uReveal.value = easeReveal;
      this.holoRayMat.opacity = 0.52 * easeReveal;
      this.holoRays.scale.set(1, Math.max(0.05, easeReveal), 1);

      const levitate = Math.sin(this.elapsedSec * 2.5) * 0.06;
      this.holoCardMesh.position.y = 1.82 + levitate + (1 - easeReveal) * -0.35;
      this.holoCardMesh.scale.setScalar(0.86 + easeReveal * 0.14);
      const lookYaw = Math.atan2(
        this.camera.position.x - this.hologramGroup.position.x,
        this.camera.position.z - this.hologramGroup.position.z
      );
      this.holoCardMesh.rotation.y = THREE.MathUtils.damp(this.holoCardMesh.rotation.y, lookYaw * 0.72, 10, dt);

      this.holoOrbitA.rotation.z += dt * 0.85;
      this.holoOrbitB.rotation.z -= dt * 1.25;
      this.holoOrbitA.scale.setScalar(0.4 + easeReveal * 0.6);
      this.holoOrbitB.scale.setScalar(0.4 + easeReveal * 0.6);
      this.holoCrystal.rotation.y += dt * 1.6;
      this.holoCrystal.rotation.x += dt * 0.8;
      this.holoCrystal.position.y = 2.98 + levitate * 1.3;
      this.holoCrystal.scale.setScalar(easeReveal);
    }

    // 4. Outer & Inner Recessed Thin Metallic LED Strip Segments
    const activeChase = this.isSpinning || this.isCharging || this.isCelebrating || this.hologramActive;
    for (let i = 0; i < OUTER_LED_COUNT; i++) {
      if (activeChase) {
        const led = computeLedBarState(i, OUTER_LED_COUNT, {
          timeSec: this.elapsedSec,
          isSpinning: this.isSpinning,
          isCharging: this.isCharging,
          chargeLevel: this.chargeLevel,
          isCelebrating: this.isCelebrating || this.hologramActive,
          spinSpeedRatio: this.spinSpeedRatio,
        });
        const target =
          led.channel === 'white'
            ? _whiteColor
            : led.channel === 'magenta'
              ? _skyBlueColor
              : _iceCyanColor;
        _color.copy(_dimLedColor).lerp(target, Math.max(0.36, led.intensity));
      } else {
        const shimmer = 0.68 + 0.32 * Math.sin(this.elapsedSec * 2.4 - i * 0.45);
        _color.copy(_dimLedColor).lerp(_electricCyanColor, shimmer);
      }
      this.outerLedInstanced.setColorAt(i, _color);
    }
    if (this.outerLedInstanced.instanceColor) this.outerLedInstanced.instanceColor.needsUpdate = true;

    for (let i = 0; i < INNER_LED_COUNT; i++) {
      if (activeChase) {
        const led = computeLedBarState(INNER_LED_COUNT - 1 - i, INNER_LED_COUNT, {
          timeSec: this.elapsedSec * 1.25,
          isSpinning: this.isSpinning,
          isCharging: this.isCharging,
          chargeLevel: this.chargeLevel,
          isCelebrating: this.isCelebrating || this.hologramActive,
          spinSpeedRatio: this.spinSpeedRatio,
        });
        const target = led.channel === 'white' ? _whiteColor : _iceCyanColor;
        _color.copy(_dimLedColor).lerp(target, Math.max(0.42, led.intensity));
      } else {
        const shimmer = 0.72 + 0.28 * Math.sin(this.elapsedSec * 2.9 + i * 0.55);
        _color.copy(_electricCyanColor).lerp(_whiteColor, shimmer * 0.55);
      }
      this.innerLedInstanced.setColorAt(i, _color);
    }
    if (this.innerLedInstanced.instanceColor) this.innerLedInstanced.instanceColor.needsUpdate = true;

    // 5. Subtle Luminous Micro-Particles & Core Emitter Micro-Sparks (THREE.Points)
    const moteMult = 1 + activeCharge * 2.0 + this.spinSpeedRatio * 1.5 + (this.hologramActive ? 0.9 : 0);
    const moteAttr = this.motePoints.geometry.attributes.position;
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      m.y += m.vy * dt * moteMult;
      if (m.y > 4.2) m.y = FLOOR_Y + 0.18;
      const sway = Math.sin(this.elapsedSec * 0.9 + m.driftPhase) * 0.08;
      moteAttr.setXYZ(i, m.x + sway, m.y, m.z);
    }
    moteAttr.needsUpdate = true;

    let anyActiveSpark = false;
    const sparkAttr = this.sparkPoints.geometry.attributes.position;
    const sparkColAttr = this.sparkPoints.geometry.attributes.color;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        sparkAttr.setXYZ(i, 0, -100, 0);
      } else {
        anyActiveSpark = true;
        s.vy -= 3.2 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        const fade = Math.max(0.05, 1 - s.life / s.maxLife);
        sparkAttr.setXYZ(i, s.x, s.y, s.z);
        sparkColAttr.setXYZ(i, 0.65 * fade, 0.96 * fade, 1.0 * fade);
      }
    }
    sparkAttr.needsUpdate = true;
    sparkColAttr.needsUpdate = true;

    // 6. Smooth Exponentially Damped 3D Camera Pose (~52 FOV)
    const pose = computeArcadeCameraPose({
      presetId: this.cameraPresetId,
      pointerX: this.pointerX,
      pointerY: this.pointerY,
      chargeLevel: activeCharge,
      spinBurst: this.spinBurst,
      aspect: this.camera.aspect,
    });

    const dampK = this.isSoftwareGl ? 14 : 7.5;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, pose.position[0], dampK, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, pose.position[1], dampK, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, pose.position[2], dampK, dt);

    this.cameraTarget.x = THREE.MathUtils.damp(this.cameraTarget.x, pose.target[0], dampK, dt);
    this.cameraTarget.y = THREE.MathUtils.damp(this.cameraTarget.y, pose.target[1], dampK, dt);
    this.cameraTarget.z = THREE.MathUtils.damp(this.cameraTarget.z, pose.target[2], dampK, dt);

    const nextFov = THREE.MathUtils.damp(this.camera.fov, pose.fov, dampK, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.cameraTarget);

    _vec3.set(pose.position[0], pose.position[1], pose.position[2]);
    const camMoving = this.camera.position.distanceTo(_vec3) > 0.025;
    return (
      this.isSpinning ||
      this.isCharging ||
      this.isCelebrating ||
      holoTransitioning ||
      this.spinBurst > 0.02 ||
      anyActiveSpark ||
      camMoving
    );
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;
    this.cancelPendingFrame();

    if (this.renderer?.domElement) {
      const canvas = this.renderer.domElement;
      canvas.removeEventListener('webglcontextlost', this.handleContextLost);
      canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
      canvas.removeEventListener('pointermove', this.handlePointerMove);
      canvas.removeEventListener('pointerdown', this.handlePointerDown);
      canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    }
    window.removeEventListener('pointerup', this.handlePointerUp);

    for (const d of this.disposables) {
      if (d && typeof d.dispose === 'function') {
        d.dispose();
      }
    }
    this.disposePostProcessing();
    this.floorReflection?.dispose();
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
    }
    if (this.renderer) {
      this.renderer.dispose();
    }
  }
}
