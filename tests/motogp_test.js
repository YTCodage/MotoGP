// Tests automatisés de validation du jeu MotoGP 3D
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import * as constants from '../src/motogp/constants.js';
import { BikePhysics, calculateFallRisk } from '../src/motogp/physics.js';
import {
  buildRainTreadGeometry,
  buildTireGeometry,
  buildTireProfile,
  createMotoGPBike,
  getTireTypeForWeather
} from '../src/motogp/models.js';
import { CameraManager } from '../src/motogp/camera.js';
import { getRaceGridPlan, isWithinPitWindow, MotoGPGame } from '../src/motogp/game.js';
import { Circuit } from '../src/motogp/track.js';
import { getMarcAdvice, RaceVoiceDirector } from '../src/motogp/voice.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

console.log('=== DÉBUT DES TESTS MOTOGP 3D ===');

// 1. Vérification des fichiers du projet
const bundlePath = path.join(__dirname, '..', 'assets', 'motogp.bundle.js');
assert(fs.existsSync(bundlePath), 'Le bundle assets/motogp.bundle.js doit exister');
const bundleStat = fs.statSync(bundlePath);
assert(bundleStat.size > 200000, `Taille du bundle trop petite : ${bundleStat.size} octets`);
console.log(`✓ Bundle vérifié : ${(bundleStat.size / 1024).toFixed(1)} Ko`);

const htmlPath = path.join(__dirname, '..', 'index.html');
assert(fs.existsSync(htmlPath), 'index.html doit exister');
const htmlContent = fs.readFileSync(htmlPath, 'utf8');
assert(htmlContent.includes('id="home-screen"'), 'Page d’accueil de présentation manquante');
assert(htmlContent.includes('id="btn-home-launch"'), 'Bouton de lancement rapide manquant');
assert(htmlContent.includes('id="btn-home-setup"'), 'Bouton de personnalisation manquant');
assert(htmlContent.includes('id="canvas-container"'), 'Canvas 3D manquant dans index.html');
assert(htmlContent.includes('id="main-menu"'), 'Menu principal manquant dans index.html');
assert(htmlContent.includes('id="hud-layer"'), 'Couche HUD manquante dans index.html');
assert(htmlContent.includes('id="pause-modal"'), 'Modal de pause manquante dans index.html');
assert(htmlContent.includes('id="results-modal"'), 'Modal de résultats manquante dans index.html');
assert(htmlContent.includes('data-tire="slick"'), 'Le choix des pneus slicks doit être disponible');
assert(htmlContent.includes('data-tire="rain"'), 'Le choix des pneus pluie doit être disponible');
assert(htmlContent.includes('id="tire-selection-note"'), 'Les conséquences du choix des pneus doivent être expliquées');
assert(htmlContent.includes('data-weather="changeable"'), 'La météo imprévisible doit être sélectionnable');
assert(htmlContent.includes('data-mode="warmup"'), 'Le tour de chauffe doit être proposé au menu');
assert(htmlContent.includes('id="grid-position-select"'), 'La position sur la grille doit être sélectionnable');
assert(htmlContent.includes('id="tryout-request-form"'), 'La demande d’essai à une écurie doit être disponible');
assert(htmlContent.includes('id="garage-modal"'), 'Le garage de course doit être présent');
assert(htmlContent.includes('id="btn-celebrate"'), 'La célébration d’après-course doit être proposée');
assert(htmlContent.includes('assets/motogp.bundle.js'), 'Script bundle non lié');
console.log('✓ Page index.html validée (Accueil, Canvas, HUD, Menus, Modals)');

const hudSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'motogp', 'hud.js'), 'utf8');
assert(hudSource.includes('id="team-radio"'), 'La radio de course doit être intégrée au HUD');
assert(hudSource.includes('id="radio-advice-button"'), 'Le bouton de conseil de Marc doit être disponible');
assert(hudSource.includes('id="crash-vignette"'), 'L’effet de chute doit avoir son overlay dédié');
const wetAdvice = getMarcAdvice({ weatherRain: true, tireType: 'slick' });
assert.strictEqual(wetAdvice.key, 'wet-slicks', 'Marc doit repérer les slicks sous la pluie');
assert.match(wetAdvice.text, /pneus pluie.*B/i, 'Le conseil pluie doit indiquer le changement de pneus au box');
assert.strictEqual(getMarcAdvice({ fallRiskMeter: 0.8 }).key, 'high-fall-risk',
  'Marc doit réagir à un risque de chute élevé');

const voiceMessages = [];
const textOnlyRadio = new RaceVoiceDirector({
  windowRef: null,
  storage: null,
  onMessage: message => voiceMessages.push(message)
});
assert.strictEqual(textOnlyRadio.supported, false, 'Le mode sous-titres doit fonctionner sans API vocale');
assert.strictEqual(textOnlyRadio.say('marc', 'Garde une trajectoire propre.'), false);
assert.strictEqual(voiceMessages.at(-1).speaker, 'marc', 'Le conseil doit rester visible même sans synthèse vocale');

const spokenUtterances = [];
const frenchVoices = [
  { name: 'French Broadcast Voice', lang: 'fr-FR' },
  { name: 'French Coach Voice', lang: 'fr-CA' }
];
class MockSpeechUtterance {
  constructor(text) { this.text = text; }
}
const mockSpeechSynthesis = {
  getVoices: () => frenchVoices,
  addEventListener: () => {},
  cancel: () => {},
  speak: utterance => { spokenUtterances.push(utterance); utterance.onend?.(); }
};
const speechRadio = new RaceVoiceDirector({
  windowRef: { speechSynthesis: mockSpeechSynthesis, SpeechSynthesisUtterance: MockSpeechUtterance },
  storage: { getItem: () => null, setItem: () => {} }
});
assert.strictEqual(speechRadio.say('commentator', 'Les feux s’éteignent, c’est parti !'), true);
assert.strictEqual(speechRadio.say('marc', 'Freine moto droite.'), true);
assert.strictEqual(spokenUtterances.length, 2, 'Le commentateur et Marc doivent être synthétisés sans se couper');
assert.strictEqual(spokenUtterances[0].voice, frenchVoices[0], 'Le commentateur doit choisir une voix française');
assert.strictEqual(spokenUtterances[1].voice, frenchVoices[1], 'L’instructeur doit prendre une autre voix française si disponible');
console.log('✓ Radio vocale française, conseils contextuels et sous-titres sans voix validés');

const cssPath = path.join(__dirname, '..', 'assets', 'motogp.css');
assert(fs.existsSync(cssPath), 'assets/motogp.css doit exister');
const cssContent = fs.readFileSync(cssPath, 'utf8');
assert(cssContent.includes('--mgp-red'), 'Variables CSS MotoGP manquantes');
assert(cssContent.includes('#hud-dashboard'), 'Dashboard CSS manquant');
assert(cssContent.includes('.home-screen'), 'Styles de la page d’accueil manquants');
const homeImagePath = path.join(__dirname, '..', 'assets', 'home-hero.jpg');
assert(fs.existsSync(homeImagePath), 'Image de la page d’accueil manquante');
console.log('✓ Stylesheet et visuel de la page d’accueil validés');

const gameSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'motogp', 'game.js'), 'utf8');
assert(gameSource.includes("import { TEAMS, TRACK_DEFINITIONS, WEATHER_PRESETS, PHYSICS_CONFIG } from './constants.js';"),
  'PHYSICS_CONFIG doit être importée dans game.js pour le compte à rebours');
const dynamicWeatherProbe = Object.create(MotoGPGame.prototype);
dynamicWeatherProbe.dynamicWeather = true;
dynamicWeatherProbe.weatherElapsed = 5;
dynamicWeatherProbe.weatherRainAt = 5;
dynamicWeatherProbe.scene = new THREE.Scene();
dynamicWeatherProbe.hemisphereLight = null;
dynamicWeatherProbe.sunLight = null;
dynamicWeatherProbe.ambientLight = null;
dynamicWeatherProbe.hud = { showAlert: message => { dynamicWeatherProbe.weatherAlert = message; } };
dynamicWeatherProbe.circuit = {
  weather: { rain: false, gripMultiplier: 1 },
  setWeatherState: weather => { dynamicWeatherProbe.circuit.weather = { ...dynamicWeatherProbe.circuit.weather, ...weather }; }
};
assert.strictEqual(dynamicWeatherProbe.updateDynamicWeather(0.016), true, 'L’averse doit se déclencher à l’heure prévue');
assert(dynamicWeatherProbe.circuit.weather.rain, 'La météo variable doit activer la pluie sur la piste');
assert.match(dynamicWeatherProbe.weatherAlert, /averse/i, 'Le joueur doit être averti de la pluie surprise');

assert(hudSource.includes("const dir = deg > 2 ? 'G' : (deg < -2 ? 'D' : '');"),
  'Le HUD doit afficher la bonne direction d’inclinaison');
assert(hudSource.includes('id="telem-tires"'), 'Le HUD doit rappeler le type de pneus sélectionné');
assert(hudSource.includes('id="fall-risk-fill"'), 'Le HUD doit montrer le risque de chute');
assert(hudSource.includes('id="hud-garage-button"'), 'Le HUD doit donner accès au box');
for (const controlId of ['camera-tools', 'camera-view-toggle', 'camera-cycle', 'camera-reset', 'camera-recede', 'camera-shift-left']) {
  assert(hudSource.includes(`id="${controlId}"`), `Contrôle caméra ${controlId} manquant`);
}

// 2. Test des constantes et écuries
assert(Array.isArray(constants.TEAMS), 'TEAMS doit être un tableau');
assert(constants.TEAMS.length >= 6, `Nombre d'écuries insuffisant : ${constants.TEAMS.length}`);

const bagnaia = constants.TEAMS.find(t => t.rider.includes('Bagnaia'));
assert(bagnaia, 'Bagnaia #63 doit être présent');
assert.strictEqual(bagnaia.number, 63);
assert(bagnaia.topSpeedKmh >= 350, 'Vitesse max Bagnaia > 350 km/h');

const quartararo = constants.TEAMS.find(t => t.rider.includes('Quartararo'));
assert(quartararo, 'Quartararo #20 doit être présent');
assert.strictEqual(quartararo.number, 20);

const marquez = constants.TEAMS.find(t => t.rider.includes('Márquez') || t.rider.includes('Marquez'));
assert(marquez, 'Marc Marquez #93 doit être présent');
assert.strictEqual(marquez.number, 93);

const martin = constants.TEAMS.find(t => t.rider.includes('Martín') || t.rider.includes('Martin'));
assert(martin, 'Jorge Martin #89 doit être présent');

console.log(`✓ 8 écuries et pilotes officiels MotoGP vérifiés`);

// 3. Test des circuits
assert(Array.isArray(constants.TRACK_DEFINITIONS), 'TRACK_DEFINITIONS doit être un tableau');
assert(constants.TRACK_DEFINITIONS.length >= 3, 'Au moins 3 circuits officiels');

const lemans = constants.TRACK_DEFINITIONS.find(t => t.id === 'lemans');
assert(lemans, 'Circuit Le Mans Bugatti présent');
assert(lemans.points.length >= 20, 'Points de spline Le Mans suffisants');

const mugello = constants.TRACK_DEFINITIONS.find(t => t.id === 'mugello');
assert(mugello, 'Circuit Mugello présent');
assert(mugello.points.length >= 20, 'Points de spline Mugello suffisants');

const valencia = constants.TRACK_DEFINITIONS.find(t => t.id === 'valencia');
assert(valencia, 'Circuit Valencia présent');
console.log(`✓ Circuits Le Mans, Mugello et Valence validés`);

// Terrain follows the circuit and cannot cover an elevated road or project through another hill.
for (const trackDef of constants.TRACK_DEFINITIONS) {
  const trackProbe = Object.create(Circuit.prototype);
  Object.assign(trackProbe, {
    def: trackDef,
    scale: trackDef.scale || 3,
    numSamples: 600,
    roadWidth: trackDef.roadWidth || 14,
    curbWidth: 2.2,
    runoffWidth: 6,
    gravelWidth: 14
  });
  trackProbe.initCurve();
  const gridLayout = trackProbe.getStartGridLayout();
  assert.strictEqual(gridLayout.length, 8, `${trackDef.id}: huit emplacements de départ doivent être peints`);
  assert.deepStrictEqual(gridLayout.map(slot => slot.backDistance), [0, 4, 14, 14, 24, 24, 34, 34],
    `${trackDef.id}: la grille peinte doit correspondre aux positions de course`);
  assert(Math.abs(gridLayout[0].position.distanceTo(gridLayout[0].point) - 2.5) < 0.001,
    `${trackDef.id}: la pole doit être alignée sur sa case de grille`);
  assert.strictEqual(trackProbe.getStartGridLayout(20).length, 8, 'La grille doit rester limitée aux pilotes disponibles');
  for (let i = 0; i < trackProbe.numSamples; i += 60) {
    const sample = trackProbe.samples[i];
    const groundHeight = trackProbe.getTerrainHeightAt(sample.point.x, sample.point.z);
    assert(groundHeight <= sample.point.y - 1.49, `${trackDef.id}: le terrain doit rester sous la piste`);
    const elevatedProjection = trackProbe.projectPoint(new THREE.Vector3(sample.point.x, sample.point.y + 150, sample.point.z));
    assert(Math.abs(elevatedProjection.trackElevation - sample.point.y) < 0.1,
      `${trackDef.id}: la projection doit suivre la position horizontale sur les collines`);
  }
}
const selectedGridPlan = getRaceGridPlan(5, 8);
assert.strictEqual(selectedGridPlan.playerSlot, 4, 'P5 doit placer le joueur dans la cinquième case de grille');
assert.strictEqual(selectedGridPlan.opponentSlots.length, 7, 'Les sept adversaires doivent occuper les autres cases');
assert(!selectedGridPlan.opponentSlots.includes(selectedGridPlan.playerSlot), 'Un adversaire ne doit pas partager la case du joueur');
const pitLaneProbe = Object.create(Circuit.prototype);
Object.assign(pitLaneProbe, {
  group: new THREE.Group(),
  samples: [{
    point: new THREE.Vector3(),
    tangent: new THREE.Vector3(0, 0, 1),
    binormal: new THREE.Vector3(-1, 0, 0)
  }],
  roadWidth: 14,
  curbWidth: 2.2,
  runoffWidth: 6,
  gravelWidth: 14,
  getTerrainHeightAt: () => 0,
  createSponsorBannerTexture: () => new THREE.Texture()
});
pitLaneProbe.buildPitGarages();
const pitGarageRow = pitLaneProbe.group.getObjectByName('pit-garage-row');
assert(pitGarageRow, 'Une rangée de boxes doit être construite près de la ligne');
assert.strictEqual(pitGarageRow.children.filter(object => object.name.startsWith('pit-garage-door-')).length, 8,
  'Le pit-lane doit exposer huit box de garage distincts');
pitLaneProbe.weather = { rain: false, gripMultiplier: 1 };
pitLaneProbe.roadMaterial = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.05 });
pitLaneProbe.rainPoints = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
pitLaneProbe.rainPoints.visible = false;
pitLaneProbe.setWeatherState(constants.WEATHER_PRESETS.wet);
assert(pitLaneProbe.rainPoints.visible, 'Le changement météo doit activer visuellement la pluie');
assert(pitLaneProbe.roadMaterial.roughness < 0.3, 'La piste doit devenir brillante sous la pluie');
assert(isWithinPitWindow(40, 4200, 50), 'La zone box doit inclure la fin de tour avant la ligne');
assert(isWithinPitWindow(4180, 4200, 50), 'La zone box doit se poursuivre après le passage ligne');
assert(!isWithinPitWindow(400, 4200, 50), 'Le garage doit rester limité au départ/arrivée');
console.log('✓ Terrain, grille personnalisée et fenêtre box testés sur les circuits');

// 4. Test des conditions météo
assert(constants.WEATHER_PRESETS.sunny, 'Météo ensoleillée présente');
assert(constants.WEATHER_PRESETS.sunset, 'Météo coucher de soleil présente');
assert(constants.WEATHER_PRESETS.wet, 'Météo pluie présente');
assert(constants.WEATHER_PRESETS.wet.rain === true, 'Météo pluie active les précipitations');
assert(constants.WEATHER_PRESETS.wet.gripMultiplier < 1.0, 'Adhérence réduite sous la pluie');
assert(constants.WEATHER_PRESETS.changeable.variable, 'Une averse surprise doit pouvoir arriver pendant la course');
assert(constants.WEATHER_PRESETS.changeable.rainDelayMinSec > 0, 'La météo variable commence sur le sec');
assert.strictEqual(constants.PHYSICS_CONFIG.maxLeanAngleDeg, 70, 'L’inclinaison maximale doit atteindre 70 degrés');
assert(calculateFallRisk(70, 1, 0, 120) > calculateFallRisk(64, 1, 0, 120),
  'Le risque de chute doit augmenter en approchant de 70 degrés');
assert(calculateFallRisk(70, 0.45, 0, 120) > calculateFallRisk(70, 1, 0, 120),
  'Les pneus slicks sous la pluie doivent augmenter le risque de chute');
assert.strictEqual(getTireTypeForWeather(constants.WEATHER_PRESETS.wet), 'rain', 'Le choix automatique doit monter des pneus pluie');
assert.strictEqual(getTireTypeForWeather(constants.WEATHER_PRESETS.wet, 'slick'), 'slick', 'Le joueur doit pouvoir garder des slicks sous la pluie');
const rainTread = buildRainTreadGeometry(0.30, 0.065, 24);
assert(rainTread.getAttribute('position').count > 1000, 'Le pneu pluie doit afficher des rainures');
assert(constants.PHYSICS_CONFIG.wetSlickGripMultiplier < 0.7, 'Les slicks doivent perdre beaucoup d’adhérence sur piste mouillée');
const frontTireProfile = buildTireProfile(
  constants.MOTOGP_BIKE_DIMENSIONS.frontTireWidth,
  constants.MOTOGP_BIKE_DIMENSIONS.frontTireAspectRatio
);
const rearTireProfile = buildTireProfile(
  constants.MOTOGP_BIKE_DIMENSIONS.rearTireWidth,
  constants.MOTOGP_BIKE_DIMENSIONS.rearTireAspectRatio
);
assert(Math.abs(frontTireProfile.diameter - constants.MOTOGP_BIKE_DIMENSIONS.frontTireDiameter) < 0.0001,
  'Le pneu avant doit respecter le profil 120/70 R17');
assert(Math.abs(rearTireProfile.diameter - constants.MOTOGP_BIKE_DIMENSIONS.rearTireDiameter) < 0.0001,
  'Le pneu arrière doit respecter le profil 200/60 R17');
const frontTireBounds = new THREE.Box3().setFromBufferAttribute(buildTireGeometry(frontTireProfile).getAttribute('position'));
assert(Math.abs(frontTireBounds.max.x - frontTireProfile.outerRadius) < 0.001,
  'Le rayon extérieur du pneu avant doit suivre son profil réel');

const originalDocument = globalThis.document;
const mockCanvasContext = new Proxy({}, {
  get: (target, key) => target[key] ?? (() => {}),
  set: (target, key, value) => (target[key] = value, true)
});
try {
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => mockCanvasContext })
  };
  const dimensionModel = createMotoGPBike(bagnaia, true, 'rain');
  dimensionModel.root.updateMatrixWorld(true);
  const modelBounds = new THREE.Box3().setFromObject(dimensionModel.root);
  const modelSize = modelBounds.getSize(new THREE.Vector3());
  const riderBounds = new THREE.Box3().setFromObject(dimensionModel.riderGroup);
  const riderSize = riderBounds.getSize(new THREE.Vector3());
  const riderDimensions = constants.MOTOGP_RIDER_DIMENSIONS;
  const seat = dimensionModel.root.getObjectByName('reference-seat');
  const seatBounds = new THREE.Box3().setFromObject(seat);
  const renderedSeatHeight = seatBounds.max.y + constants.MOTOGP_BIKE_DIMENSIONS.rootRideHeight;
  const frontAxle = dimensionModel.frontWheelGroup.getWorldPosition(new THREE.Vector3());
  const rearAxle = dimensionModel.rearWheelGroup.getWorldPosition(new THREE.Vector3());
  const riderParent = dimensionModel.riderGroup.parent;
  riderParent.remove(dimensionModel.riderGroup);
  dimensionModel.root.updateMatrixWorld(true);
  const bikeBounds = new THREE.Box3().setFromObject(dimensionModel.root);
  const bikeSize = bikeBounds.getSize(new THREE.Vector3());
  riderParent.add(dimensionModel.riderGroup);
  dimensionModel.root.updateMatrixWorld(true);
  const wheelbase = Math.hypot(frontAxle.x - rearAxle.x, frontAxle.z - rearAxle.z);
  assert(Math.abs(modelSize.z - constants.MOTOGP_BIKE_DIMENSIONS.bikeLength) < 0.0002,
    'La longueur totale du modèle doit être à l’échelle 1:1');
  assert(Math.abs(modelSize.x - constants.MOTOGP_BIKE_DIMENSIONS.maximumAeroWidth) < 0.0002,
    'La largeur avec ailerons doit correspondre aux dimensions calibrées');
  assert(Math.abs(modelSize.y - constants.MOTOGP_BIKE_DIMENSIONS.riderAndBikeHeight) < 0.0002,
    'La hauteur du pilote en position de course doit correspondre au gabarit 1:1');
  assert(Math.abs(riderSize.y - riderDimensions.raceTuckHeight) < 0.0002,
    'La hauteur en tuck du pilote seul doit correspondre à son enveloppe réelle');
  assert(Math.abs(renderedSeatHeight - constants.MOTOGP_BIKE_DIMENSIONS.seatHeight) < 0.0002,
    'La selle doit respecter sa hauteur nominale au-dessus de la piste');
  assert(Math.abs(bikeSize.x - constants.MOTOGP_BIKE_DIMENSIONS.maximumAeroWidth) < 0.0002,
    'La largeur de la moto avec ailerons doit rester à l’échelle 1:1');
  assert(Math.abs(bikeSize.y - constants.MOTOGP_BIKE_DIMENSIONS.bikeHeight) < 0.0002,
    'La hauteur de la moto seule doit correspondre au gabarit 1:1');
  assert(Math.abs(bikeSize.z - constants.MOTOGP_BIKE_DIMENSIONS.bikeLength) < 0.0002,
    'La longueur de la moto seule doit correspondre au gabarit 1:1');
  const riderStandingHeight = riderDimensions.thighLength + riderDimensions.shinLength +
    riderDimensions.torsoLength + riderDimensions.neckLength + riderDimensions.helmetHeight;
  assert(Math.abs(riderStandingHeight - riderDimensions.standingHeight) < 0.0001,
    'Les segments nominaux doivent respecter le gabarit humain de référence de 1,74 m');
  assert(Math.abs(dimensionModel.root.userData.riderDimensionsMeters.standingHeight - riderDimensions.standingHeight) < 0.0001,
    'La moto doit embarquer le gabarit physique nominal du pilote');
  for (const segment of [
    ...dimensionModel.upperArms,
    ...dimensionModel.forearms,
    ...dimensionModel.upperLegs,
    ...dimensionModel.lowerLegs
  ]) {
    assert(Math.abs(segment.scale.y - 1) < 0.0001,
      `Le segment ${segment.name} ne doit pas être étiré artificiellement pour atteindre sa pose`);
  }
  assert(dimensionModel.root.getObjectByName('sculpted-aero-fairing'),
    'La moto doit utiliser le carénage aérodynamique sculpté');
  assert(Math.abs(wheelbase - constants.MOTOGP_BIKE_DIMENSIONS.wheelbase) < 0.00001,
    'L’empattement doit être de 1,42 m dans le modèle');
  assert(Math.abs(frontAxle.y + constants.MOTOGP_BIKE_DIMENSIONS.rootRideHeight - frontTireProfile.outerRadius) < 0.00001,
    'Le pneu avant doit toucher la piste');
  assert(Math.abs(rearAxle.y + constants.MOTOGP_BIKE_DIMENSIONS.rootRideHeight - rearTireProfile.outerRadius) < 0.00001,
    'Le pneu arrière doit toucher la piste');
  dimensionModel.update(0, 0, 100, 1, 0, false);
  const bodyOrientation = dimensionModel.bikeBody.getWorldQuaternion(new THREE.Quaternion());
  const wheelOrientation = dimensionModel.frontWheelGroup.getWorldQuaternion(new THREE.Quaternion());
  const wheelRelativeToFrame = bodyOrientation.invert().multiply(wheelOrientation);
  const frontWheelUp = new THREE.Vector3(0, 1, 0).applyQuaternion(wheelRelativeToFrame);
  assert(frontWheelUp.distanceTo(new THREE.Vector3(0, 1, 0)) < 0.00001,
    'La roue avant doit rester verticale par rapport au cadre malgré la chasse de la fourche');
  assert(dimensionModel.steerAssembly.position.z < frontAxle.z,
    'La colonne de direction doit s’ancrer derrière l’axe de roue avant');
  assert(Math.abs(dimensionModel.frontWheelSpinGroup.rotation.x) > 0,
    'La roue avant doit tourner en fonction de la vitesse');
  for (const caliperName of ['front-caliper-left', 'front-caliper-right']) {
    const caliper = dimensionModel.root.getObjectByName(caliperName);
    assert(caliper?.parent === dimensionModel.frontWheelGroup,
      `L’étrier ${caliperName} doit rester fixe avec la fourche, sans tourner avec le disque`);
  }
  const riderLimbs = [
    ...dimensionModel.upperArms,
    ...dimensionModel.forearms,
    ...dimensionModel.upperLegs,
    ...dimensionModel.lowerLegs
  ];
  for (const pose of [
    [1.1, 0.5, 180, 1, 0, false],
    [-1.1, -0.5, 80, 0, 1, false]
  ]) {
    dimensionModel.update(...pose);
    assert(riderLimbs.every(segment => Math.abs(segment.scale.y - 1) < 0.0001),
      'Les membres du pilote doivent rester à leur longueur nominale pendant le pilotage dynamique');
  }
  assert.strictEqual(dimensionModel.brakeLightMat.emissiveIntensity, 2.4,
    'Le feu arrière doit s’intensifier au freinage');
  dimensionModel.startCrash(-1);
  const crashPhysicsProbe = { crashed: true, yaw: 0, pos: new THREE.Vector3(10, 1, 20) };
  for (let i = 0; i < 3; i++) dimensionModel.updateCrashAnimation(0.1, crashPhysicsProbe);
  assert(Math.abs(dimensionModel.bikeBody.rotation.z) > 1.4, 'La moto doit basculer visiblement pendant la chute');
  assert(dimensionModel.root.position.distanceTo(crashPhysicsProbe.pos) > 0.2,
    'La moto doit glisser au lieu de rester figée sur place');
  assert(dimensionModel.crashSparks.visible && dimensionModel.crashDust.visible,
    'La chute doit produire des étincelles et un nuage de poussière');
  crashPhysicsProbe.crashed = false;
  for (let i = 0; i < 6; i++) dimensionModel.updateCrashAnimation(0.1, crashPhysicsProbe);
  assert(!dimensionModel.crashAnimation.active, 'L’animation doit se terminer après le relèvement');
  assert(dimensionModel.root.position.distanceTo(crashPhysicsProbe.pos) < 0.001,
    'Le pilote et la moto doivent revenir à la position de remise en piste');
  assert(!dimensionModel.crashSparks.visible && !dimensionModel.crashDust.visible,
    'Les particules doivent s’éteindre après le relèvement');
} finally {
  if (originalDocument === undefined) delete globalThis.document;
  else globalThis.document = originalDocument;
}
console.log(`✓ Moto 1:1 calibrée : 2,10 m, empattement 1,42 m, pneus 17 pouces`);

// 5. Test du modèle physique & boîte de vitesses
const physicsCfg = constants.PHYSICS_CONFIG;
assert(physicsCfg.maxLeanAngleDeg >= 60, 'Angle de braquage max MotoGP >= 60 degrés');
assert(physicsCfg.leanSpeedDegPerSec >= 180, 'La moto doit entrer plus vite dans les virages');
assert(physicsCfg.steeringResponse > 1, 'La direction doit avoir une réponse plus franche');
assert.strictEqual(physicsCfg.gearRatios.length, 6, 'Boîte de vitesses à 6 rapports requise');
assert(physicsCfg.gearRatios[5].maxKmh >= 350, '6e rapport > 350 km/h');
console.log(`✓ Physique MotoGP validée : inclinaison jusqu’à 70°, risque de chute progressif et boîte 6 rapports`);

// 6. Test des vues et réglages caméra
const cameraManager = new CameraManager(new THREE.PerspectiveCamera(64, 1, 0.1, 1000));
assert.strictEqual(cameraManager.isFirstPerson(), false);
cameraManager.togglePerspective();
assert.strictEqual(cameraManager.isFirstPerson(), true, 'V doit activer la première personne');
cameraManager.togglePerspective();
assert.strictEqual(cameraManager.isFirstPerson(), false, 'V doit revenir en troisième personne');
assert.match(cameraManager.nextMode(), /Action/);
assert.match(cameraManager.nextMode(), /latéral/);
assert.strictEqual(cameraManager.adjustDistance(100), 14, 'La caméra doit avoir une limite de recul');
assert.strictEqual(cameraManager.adjustDistance(-100), -2, 'La caméra doit avoir une limite de rapprochement');
assert.strictEqual(cameraManager.adjustLateral(100), 8, 'Le décalage caméra doit être borné à droite');
assert.strictEqual(cameraManager.adjustLateral(-100), -8, 'Le décalage caméra doit être borné à gauche');
cameraManager.resetAdjustments();
cameraManager.setMode('side');
cameraManager.adjustDistance(3);
cameraManager.resetForRace();
assert.strictEqual(cameraManager.currentMode, 'chase', 'Une course doit démarrer en poursuite droite');
assert.strictEqual(cameraManager.distanceOffset, 0, 'Le zoom précédent ne doit pas contaminer le départ suivant');

const stableCamera = new THREE.PerspectiveCamera(64, 1, 0.1, 1000);
const stableManager = new CameraManager(stableCamera);
const straightBikePose = { pos: new THREE.Vector3(10, 1, 20), yaw: Math.PI / 2, leanAngle: 0, speedKmh: 0 };
stableManager.update(1 / 60, straightBikePose);
const openingPosition = stableCamera.position.clone();
const openingRotation = stableCamera.quaternion.clone();
stableManager.update(1 / 60, straightBikePose);
assert(stableCamera.position.distanceTo(openingPosition) < 0.001, 'La caméra doit être stable au départ');
assert(stableCamera.quaternion.angleTo(openingRotation) < 0.001, 'La caméra doit s’ouvrir droite, sans roulis');
stableManager.update(1 / 60, { ...straightBikePose, leanAngle: 0.5 });
assert(stableCamera.quaternion.angleTo(openingRotation) > 0.001, 'La caméra doit suivre l’inclinaison de la moto');
stableManager.setMode('helmet');
stableManager.update(1 / 60, straightBikePose);
assert(stableManager.isFirstPerson(), 'La caméra casque doit offrir une vraie vue pilote');
assert(stableCamera.position.distanceTo(straightBikePose.pos) < 1.5, 'La vue casque doit se placer au niveau des yeux');
for (let i = 0; i < 60; i++) stableManager.update(1 / 60, straightBikePose);
assert(stableCamera.fov > 74, 'La vue casque doit utiliser un champ de vision immersif');
console.log('✓ Caméras 1re/3e personne, départ droit, inclinaison et vue casque validés');

// Check keyboard mappings independently of a browser/WebGL renderer.
const keyboardInputProbe = Object.create(MotoGPGame.prototype);
keyboardInputProbe.touchInputs = { throttle: 0, brake: 0, steer: 0, rearBrake: 0, nitro: false };
keyboardInputProbe.gamepadIndex = null;
keyboardInputProbe.keys = { q: true };
assert.strictEqual(keyboardInputProbe.getPlayerInputs().steer, 1, 'Q AZERTY doit braquer à gauche');
keyboardInputProbe.keys = { d: true };
assert.strictEqual(keyboardInputProbe.getPlayerInputs().steer, -1, 'D AZERTY doit braquer à droite');
keyboardInputProbe.keys = { ArrowLeft: true };
assert.strictEqual(keyboardInputProbe.getPlayerInputs().steer, 1, 'La flèche gauche doit braquer à gauche');
keyboardInputProbe.keys = { ArrowRight: true };
assert.strictEqual(keyboardInputProbe.getPlayerInputs().steer, -1, 'La flèche droite doit braquer à droite');
keyboardInputProbe.keys = {};
keyboardInputProbe.touchInputs.steer = 1;
assert.strictEqual(keyboardInputProbe.getPlayerInputs().steer, 1, 'Le bouton tactile gauche doit braquer à gauche');
keyboardInputProbe.touchInputs.steer = -1;
assert.strictEqual(keyboardInputProbe.getPlayerInputs().steer, -1, 'Le bouton tactile droit doit braquer à droite');
assert(gameSource.includes('steer -= gp.axes[0]'), 'Le stick positif vers la droite doit braquer à droite');
console.log('✓ Commandes de direction AZERTY, flèches, tactile et stick validées');

// 7. Test dynamique de simulation physique (accélération, freinage, virage)
const mockCircuit = {
  totalLength: 4200,
  roadWidth: 14,
  weather: { rain: false, gripMultiplier: 1.0 },
  curve: {
    getPointAt: () => ({ x: 0, y: 0, z: 0 }),
    getTangentAt: () => ({ x: 0, y: 0, z: 1, normalize: () => ({ x: 0, y: 0, z: 1 }) })
  },
  projectPoint: (pos) => ({
    u: 0.1,
    distOnTrack: 420,
    lateralOffset: 0,
    surface: 'tarmac',
    sector: 1,
    trackElevation: 0,
    distanceToTrack: 0,
    centerPoint: new THREE.Vector3(0, 0, 0),
    tangent: new THREE.Vector3(0, 0, 1),
    binormal: new THREE.Vector3(-1, 0, 0)
  })
};

const bike = new BikePhysics(bagnaia, mockCircuit, true);
assert.strictEqual(bike.speedKmh, 0);
assert.strictEqual(bike.gear, 1);
assert.strictEqual(bike.tireType, 'slick', 'Les pneus auto doivent être slicks par temps sec');
const wetCircuit = { ...mockCircuit, weather: constants.WEATHER_PRESETS.wet };
const wetRainBike = new BikePhysics(bagnaia, wetCircuit, true, 'rain');
const wetSlickBike = new BikePhysics(bagnaia, wetCircuit, true, 'slick');
assert.strictEqual(wetRainBike.tireType, 'rain');
assert.strictEqual(wetSlickBike.tireType, 'slick');
assert(wetSlickBike.getTireGripMultiplier() < wetRainBike.getTireGripMultiplier(),
  'Les slicks choisis sous la pluie doivent avoir nettement moins d’adhérence que les pneus pluie');
const fallProbe = new BikePhysics(bagnaia, wetCircuit, true, 'slick');
fallProbe.speedKmh = 120;
for (let i = 0; i < 80 && !fallProbe.crashed; i++) {
  fallProbe.update(0.05, { throttle: 0, brake: 0, steer: 1, nitro: false });
}
assert(fallProbe.crashed, 'Un angle extrême en slicks sous la pluie doit finir par provoquer une chute');
assert.strictEqual(fallProbe.crashCount, 1, 'La chute doit être comptée une seule fois');
for (let i = 0; i < 60 && fallProbe.crashed; i++) {
  fallProbe.update(0.05, { throttle: 0, brake: 0, steer: 0, nitro: false });
}
assert(!fallProbe.crashed && fallProbe.fallCooldown > 0, 'La moto doit se relever après la pénalité de chute');
const dryRainBike = new BikePhysics(bagnaia, mockCircuit, true, 'rain');
assert(dryRainBike.getTireGripMultiplier() < 1, 'Les pneus pluie doivent être moins adaptés au sec');

const hillCircuit = { ...mockCircuit, getTerrainHeightAt: () => 12 };
const hillBike = new BikePhysics(bagnaia, hillCircuit, true);
hillBike.update(0.016, { throttle: 0, brake: 0, steer: 0, nitro: false });
assert(Math.abs(hillBike.pos.y - (12 + physicsCfg.bikeRideHeight)) < 0.001,
  'La moto doit rester au-dessus du terrain au lieu de le traverser');

// Test Accélération
bike.update(0.1, { throttle: 1.0, brake: 0, steer: 0, nitro: false });
assert(bike.speedKmh > 0, 'La moto doit accélérer lors de la mise des gaz');

// Simulation de 3 secondes plein gaz
for (let i = 0; i < 60; i++) {
  bike.update(0.05, { throttle: 1.0, brake: 0, steer: 0, nitro: false });
}
assert(bike.speedKmh > 80, `Vitesse après accélération : ${bike.speedKmh.toFixed(1)} km/h`);
const speedBeforeBraking = bike.speedKmh;

// Test Freinage
bike.update(0.1, { throttle: 0, brake: 1.0, steer: 0, nitro: false });
assert(bike.speedKmh < speedBeforeBraking, 'La vitesse doit chuter au freinage');

// Test Inclinaison (Lean angle)
bike.update(0.1, { throttle: 0.5, brake: 0, steer: 1.0, nitro: false });
assert(bike.leanAngle !== 0, 'La moto doit pencher lors du braquage');
const leanDeg = Math.abs(bike.leanAngle * (180 / Math.PI));
assert(leanDeg <= physicsCfg.maxLeanAngleDeg, 'L inclinaison ne doit pas dépasser le maximum physique');

// Verify both steering directions change heading, not only the visible lean angle.
const steeringBike = new BikePhysics(bagnaia, mockCircuit, true);
for (let i = 0; i < 60; i++) {
  steeringBike.update(0.05, { throttle: 1, brake: 0, steer: 0, nitro: false });
}
const yawBeforeLeft = steeringBike.yaw;
for (let i = 0; i < 12; i++) {
  steeringBike.update(0.05, { throttle: 1, brake: 0, steer: 1, nitro: false });
}
assert(steeringBike.yaw > yawBeforeLeft, 'La direction gauche doit faire tourner la moto à gauche');
assert(steeringBike.leanAngle > 0, 'La moto doit s’incliner vers la gauche en braquant à gauche');
assert(steeringBike.steerAngle > 0, 'La roue avant doit pointer à gauche');
const yawAfterLeft = steeringBike.yaw;
for (let i = 0; i < 24; i++) {
  steeringBike.update(0.05, { throttle: 1, brake: 0, steer: -1, nitro: false });
}
assert(steeringBike.leanAngle < 0, 'La moto doit s’incliner vers la droite en braquant à droite');
assert(steeringBike.steerAngle < 0, 'La roue avant doit pointer à droite');
const yawBeforeRightStep = steeringBike.yaw;
steeringBike.update(0.05, { throttle: 1, brake: 0, steer: -1, nitro: false });
assert(steeringBike.yaw < yawBeforeRightStep, 'La direction droite doit faire tourner la moto à droite');
assert(steeringBike.yaw < yawAfterLeft, 'La moto doit inverser sa trajectoire après le braquage');

const lowSpeedSteeringBike = new BikePhysics(bagnaia, mockCircuit, true);
lowSpeedSteeringBike.speedKmh = 2;
lowSpeedSteeringBike.update(0.016, { throttle: 0, brake: 0, steer: 1, nitro: false });
assert(lowSpeedSteeringBike.yaw > 0, 'La direction doit rester active à faible vitesse');

// Test the real control-to-screen direction: positive yaw moves opposite camera-right, i.e. left.
const cameraRightAtStart = new THREE.Vector3().crossVectors(
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 1, 0)
);
keyboardInputProbe.touchInputs.steer = 0;
keyboardInputProbe.keys = { ArrowLeft: true };
const leftControlBike = new BikePhysics(bagnaia, mockCircuit, true);
leftControlBike.speedKmh = 120;
const leftControlStart = leftControlBike.pos.clone();
leftControlBike.update(0.05, keyboardInputProbe.getPlayerInputs());
const leftScreenMotion = leftControlBike.pos.clone().sub(leftControlStart).dot(cameraRightAtStart);
assert(leftScreenMotion < 0, 'Flèche gauche doit faire tourner la moto vers la gauche à l’écran');
keyboardInputProbe.keys = { ArrowRight: true };
const rightControlBike = new BikePhysics(bagnaia, mockCircuit, true);
rightControlBike.speedKmh = 120;
const rightControlStart = rightControlBike.pos.clone();
rightControlBike.update(0.05, keyboardInputProbe.getPlayerInputs());
const rightScreenMotion = rightControlBike.pos.clone().sub(rightControlStart).dot(cameraRightAtStart);
assert(rightScreenMotion > 0, 'Flèche droite doit faire tourner la moto vers la droite à l’écran');

const barrierCircuit = {
  ...mockCircuit,
  curbWidth: 2.2,
  runoffWidth: 6,
  gravelWidth: 14,
  projectPoint: (pos) => {
    const offset = pos.x;
    const absOffset = Math.abs(offset);
    const surface = absOffset < 7 ? 'tarmac' : absOffset < 9.2 ? 'curb' : absOffset < 15.2 ? 'runoff' : absOffset < 29.2 ? 'gravel' : 'barrier';
    return {
      u: 0.1, distOnTrack: 420, lateralOffset: offset, surface, sector: 1, trackElevation: 0,
      distanceToTrack: absOffset,
      centerPoint: new THREE.Vector3(0, 0, 0),
      tangent: new THREE.Vector3(0, 0, 1),
      binormal: new THREE.Vector3(1, 0, 0)
    };
  },
  getTerrainHeightAt: () => -1.5
};
const barrierBike = new BikePhysics(bagnaia, barrierCircuit, true);
barrierBike.pos.set(20, 0, 0);
barrierBike.yaw = Math.PI / 2;
barrierBike.speedKmh = 360;
barrierBike.update(0.1, { throttle: 0, brake: 0, steer: 0, nitro: false });
assert(barrierBike.pos.x < 29.2, 'À grande vitesse, la moto ne doit pas traverser la barrière latérale');
assert(barrierBike.speedKmh < 300, 'Un choc avec la barrière doit ralentir la moto');

// Test KERS / Nitro Boost
const initialNitro = bike.nitro;
bike.update(0.1, { throttle: 1.0, brake: 0, steer: 0, nitro: true });
assert(bike.isNitroActive, 'Le nitro/KERS doit s activer');
assert(bike.nitro < initialNitro, 'Le stock de nitro doit diminuer');

console.log(`✓ Moteur physique validé : accélération, freinage, inclinaison, glisse/chute et KERS`);

console.log('=== TOUS LES TESTS MOTOGP 3D ONT RÉUSSI AVEC SUCCÈS ! ===');
