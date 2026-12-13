import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCADE_CAMERA_PRESETS,
  canvasAngleToThreeZ,
  canvasPolarToThreeXY,
  rotateThreeXY,
  computeArcadeCameraPose,
  computeLedBarState,
  computeScreenReelWindow,
} from './arcade-3d-logic.js';
import { computeSliceLayout, getWeightedWinnerIndex, pickWeightedSpinTarget } from './wheel-math.js';

test('canvasAngleToThreeZ and canvasPolarToThreeXY align 3D slice midpoint exactly under top 12-o-clock pointer', () => {
  const options = [
    { label: 'Cyber', weight: 1 },
    { label: 'Neon', weight: 3 },
    { label: 'Mecha', weight: 2 },
    { label: 'Arcade', weight: 2 },
  ];
  const layout = computeSliceLayout(options);

  for (let s = 0; s < layout.length; s++) {
    const slice = layout[s];
    // Canvas angle that puts this slice's midpoint at top pointer (-PI/2)
    const wheelAngle = -Math.PI / 2 - slice.midAngle;
    assert.equal(getWeightedWinnerIndex(wheelAngle, options), s);

    // Local Three.js position of slice midpoint on the wheel disc (radius 2.0)
    const localPt = canvasPolarToThreeXY(slice.midAngle, 2.0);
    const worldPt = rotateThreeXY(localPt.x, localPt.y, canvasAngleToThreeZ(wheelAngle));

    // Must land directly at 12 o'clock: x ≈ 0, y ≈ +2.0
    assert.ok(Math.abs(worldPt.x) < 1e-6, `Expected x≈0 for slice ${s}, got ${worldPt.x}`);
    assert.ok(Math.abs(worldPt.y - 2.0) < 1e-6, `Expected y≈2.0 for slice ${s}, got ${worldPt.y}`);
  }
});

test('pickWeightedSpinTarget maps winner into upper laser pointer cone in 3D space', () => {
  const options = [
    { label: 'Premio A', weight: 1 },
    { label: 'Premio B', weight: 4 },
    { label: 'Premio C', weight: 2 },
  ];
  const layout = computeSliceLayout(options);
  const res = pickWeightedSpinTarget(0.42, options, { randomUnit: () => 0.37 });
  assert.ok(res);

  const winSlice = layout[res.winnerIndex];
  const startPt = canvasPolarToThreeXY(winSlice.startAngle, 1);
  const endPt = canvasPolarToThreeXY(winSlice.endAngle, 1);
  const rotZ = canvasAngleToThreeZ(res.targetRotation);
  const wStart = rotateThreeXY(startPt.x, startPt.y, rotZ);
  const wEnd = rotateThreeXY(endPt.x, endPt.y, rotZ);

  const midPt = canvasPolarToThreeXY(winSlice.midAngle, 1);
  const wMid = rotateThreeXY(midPt.x, midPt.y, rotZ);
  assert.ok(wMid.y > 0 || wStart.y > 0 || wEnd.y > 0);
});

test('computeScreenReelWindow matches getWeightedWinnerIndex 1:1 across arbitrary angles and weighted slices', () => {
  const options = [
    { label: 'Valorant', weight: 1 },
    { label: 'Minecraft', weight: 3 },
    { label: 'Película', weight: 2 },
    { label: 'Reto de Voz', weight: 1 },
  ];
  const layout = computeSliceLayout(options);
  const testAngles = [0, 0.37, 1.57, 2.91, 4.44, 6.12, 19.73, -3.14];

  for (const angle of testAngles) {
    const expectedIdx = getWeightedWinnerIndex(angle, options);
    const win = computeScreenReelWindow(layout, angle, Math.PI * 1.18);
    assert.equal(win.activeIndex, expectedIdx, `Mismatch at angle ${angle}`);

    const centerItem = win.visibleItems.find((it) => it.isCenter);
    assert.ok(centerItem, `Expected a centered item at angle ${angle}`);
    assert.equal(centerItem.index, expectedIdx);
    assert.ok(
      centerItem.startNorm <= 1e-6 && centerItem.endNorm >= -1e-6,
      `Center item [${centerItem.startNorm}, ${centerItem.endNorm}] must straddle 0.0`
    );
  }
});

test('computeScreenReelWindow sweeps items right-to-left as wheelAngle increases smoothly', () => {
  const options = [
    { label: 'A', weight: 1 },
    { label: 'B', weight: 1 },
    { label: 'C', weight: 1 },
    { label: 'D', weight: 1 },
  ];
  const layout = computeSliceLayout(options);
  const w1 = computeScreenReelWindow(layout, 0.5, Math.PI * 1.2);
  const w2 = computeScreenReelWindow(layout, 0.6, Math.PI * 1.2);
  const a1 = w1.visibleItems.find((it) => it.isCenter);
  const a2 = w2.visibleItems.find((it) => it.index === a1?.index && it.cycle === a1?.cycle);
  assert.ok(a1 && a2);
  assert.ok(a2.centerNorm < a1.centerNorm, 'Increasing wheelAngle should sweep reel cards right-to-left');
});

test('computeArcadeCameraPose handles presets, parallax, Ki charge zoom, and narrow aspect pullback', () => {
  const hero = computeArcadeCameraPose({ presetId: 'hero', aspect: 1.4 });
  const front = computeArcadeCameraPose({ presetId: 'front', aspect: 1.4 });
  const cabinet = computeArcadeCameraPose({ presetId: 'cabinet', aspect: 1.4 });

  assert.equal(hero.position[0], ARCADE_CAMERA_PRESETS.hero.position[0]);
  assert.equal(hero.fov, 52, 'Hero camera should use ~52 degree FOV to avoid fisheye distortion');
  assert.equal(front.position[0], 0);
  assert.ok(cabinet.position[0] < 0 && cabinet.position[1] < hero.position[1]);

  const charged = computeArcadeCameraPose({ presetId: 'hero', chargeLevel: 1, aspect: 1.4 });
  assert.ok(charged.position[2] < hero.position[2], 'Ki charge should push camera closer');
  assert.ok(charged.fov < hero.fov, 'Ki charge should tighten FOV dramatically');

  const narrow = computeArcadeCameraPose({ presetId: 'hero', aspect: 0.72 });
  assert.ok(narrow.position[2] > hero.position[2] + 1.0, 'Narrow aspect should pull camera back');
});

test('computeLedBarState responds deterministically to idle, overdrive charge, and celebration', () => {
  const idle = computeLedBarState(0, 24, { timeSec: 0, isSpinning: false });
  assert.ok(idle.intensity >= 0.9);
  assert.equal(idle.channel, 'magenta');

  const overdrive = computeLedBarState(2, 24, { timeSec: 1.2, isCharging: true, chargeLevel: 0.95 });
  assert.equal(overdrive.channel, 'white');
  assert.equal(overdrive.intensity, 1);

  const celeb = computeLedBarState(1, 24, { timeSec: 0.5, isCelebrating: true });
  assert.ok(celeb.intensity >= 0.3 && celeb.intensity <= 1);
});
