// Gestionnaire principal de partie MotoGP 3D (Machine d'état, boucle de jeu et événements)
import * as THREE from 'three';
import { TEAMS, TRACK_DEFINITIONS, WEATHER_PRESETS, PHYSICS_CONFIG } from './constants.js';
import { Circuit } from './track.js';
import { createMotoGPBike, getTireTypeForWeather } from './models.js';
import { BikePhysics } from './physics.js';
import { AIRider } from './ai.js';
import { CameraManager } from './camera.js';
import { MotoGP_HUD } from './hud.js';
import { AudioEngine } from './audio.js';
import { getMarcAdvice, RaceVoiceDirector } from './voice.js';

export function getRaceGridPlan(gridPosition = 1, slotCount = 8) {
  const totalSlots = Math.max(1, Math.min(8, Math.trunc(Number(slotCount) || 8)));
  const requestedPosition = Math.trunc(Number(gridPosition) || 1);
  const playerSlot = Math.max(0, Math.min(totalSlots - 1, requestedPosition - 1));
  return {
    playerSlot,
    opponentSlots: Array.from({ length: totalSlots }, (_, slot) => slot).filter(slot => slot !== playerSlot)
  };
}

export function isWithinPitWindow(trackDistance, totalLength, windowMeters = 150) {
  if (!Number.isFinite(trackDistance) || !Number.isFinite(totalLength) || totalLength <= 0) return false;
  const normalizedDistance = ((trackDistance % totalLength) + totalLength) % totalLength;
  return Math.min(normalizedDistance, totalLength - normalizedDistance) <= windowMeters;
}

export class MotoGPGame {
  constructor(canvasContainer, uiContainer) {
    this.canvasContainer = canvasContainer;
    this.uiContainer = uiContainer;

    this.state = 'MENU'; // 'MENU' | 'COUNTDOWN' | 'RACING' | 'PAUSED' | 'GARAGE' | 'FINISHED'
    this.gameMode = 'grandprix'; // 'grandprix' | 'warmup' | 'timeattack' | 'championship' | 'practice'
    this.selectedTrackId = 'lemans';
    this.selectedTeamId = 'ducati';
    this.selectedWeatherId = 'changeable';
    this.selectedTireType = 'auto';
    this.selectedGridPosition = 1;
    this.aiDifficulty = 'pro';
    this.totalLaps = 3;
    this.dynamicWeather = false;
    this.weatherElapsed = 0;
    this.weatherRainAt = Infinity;
    this.hemisphereLight = null;
    this.ambientLight = null;

    // Three.js Core
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.circuit = null;
    this.cameraManager = null;
    this.sunLight = null;
    this.cameraDrag = null;
    this.audio = new AudioEngine();
    this.voiceDirector = new RaceVoiceDirector({
      onMessage: message => this.hud?.showVoiceMessage(message)
    });
    this.lastCommentedLap = 1;
    this.lastCoachAdviceKey = null;
    this.coachCooldown = 0;
    this.crashShakeTimer = 0;
    this.crashShakeElapsed = 0;

    // Entities
    this.playerPhysics = null;
    this.playerModel = null;
    this.aiRiders = [];
    this.allRiders = [];

    // Inputs
    this.keys = {};
    this.touchInputs = { throttle: 0, brake: 0, steer: 0, rearBrake: 0, nitro: false };
    this.gamepadIndex = null;

    // Countdown state
    this.countdownTimer = 0;
    this.countdownStep = 0;
    this.raceStartTime = 0;

    // HUD
    this.hud = null;
    this.clock = new THREE.Clock();

    this.initRenderer();
    this.initInputListeners();
  }

  initRenderer() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.2, 3500);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.canvasContainer.appendChild(this.renderer.domElement);

    this.cameraManager = new CameraManager(this.camera);
    this.initCameraPointerControls();

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  initCameraPointerControls() {
    const canvas = this.renderer.domElement;
    canvas.style.cursor = 'grab';

    // Molette : éloigner/rapprocher la caméra en troisième personne.
    canvas.addEventListener('wheel', (event) => {
      if ((this.state !== 'RACING' && this.state !== 'COUNTDOWN') || this.cameraManager.isFirstPerson()) return;
      event.preventDefault();
      this.cameraManager.adjustDistance(event.deltaY > 0 ? 0.7 : -0.7);
    }, { passive: false });

    // Glisser horizontalement : déplacer le cadrage sur le côté de la moto.
    canvas.addEventListener('pointerdown', (event) => {
      if ((this.state !== 'RACING' && this.state !== 'COUNTDOWN') || event.button !== 0) return;
      this.cameraDrag = { pointerId: event.pointerId, lastX: event.clientX };
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor = 'grabbing';
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!this.cameraDrag || this.cameraDrag.pointerId !== event.pointerId || this.cameraManager.isFirstPerson()) return;
      const deltaX = event.clientX - this.cameraDrag.lastX;
      this.cameraDrag.lastX = event.clientX;
      this.cameraManager.adjustLateral(deltaX * 0.025);
    });

    const endDrag = (event) => {
      if (!this.cameraDrag || this.cameraDrag.pointerId !== event.pointerId) return;
      this.cameraDrag = null;
      canvas.style.cursor = 'grab';
    };

    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);
  }

  initInputListeners() {
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (typeof e.key === 'string' && e.key.length === 1) {
        this.keys[e.key.toLowerCase()] = true;
      }
      if ((this.state === 'RACING' || this.state === 'COUNTDOWN') &&
          ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      this.audio.init();
      this.audio.resume();

      const canAdjustCamera = this.state === 'RACING' || this.state === 'COUNTDOWN';
      if (canAdjustCamera && !e.repeat) {
        if (e.code === 'KeyC') {
          const name = this.cameraManager.nextMode();
          if (this.hud) this.hud.showAlert(`Caméra : ${name}`, 1500);
        } else if (e.code === 'KeyV') {
          const name = this.cameraManager.togglePerspective();
          if (this.hud) this.hud.showAlert(`Caméra : ${name}`, 1500);
        } else if (e.code === 'PageUp') {
          this.cameraManager.adjustDistance(0.8);
          if (this.hud) this.hud.showAlert('Caméra reculée', 900);
        } else if (e.code === 'PageDown') {
          this.cameraManager.adjustDistance(-0.8);
          if (this.hud) this.hud.showAlert('Caméra rapprochée', 900);
        } else if (e.code === 'KeyJ') {
          this.cameraManager.adjustLateral(-0.7);
          if (this.hud) this.hud.showAlert('Caméra décalée à gauche', 900);
        } else if (e.code === 'KeyL') {
          this.cameraManager.adjustLateral(0.7);
          if (this.hud) this.hud.showAlert('Caméra décalée à droite', 900);
        }
      }
      if (e.code === 'KeyR' && this.state === 'RACING') {
        this.resetPlayerToTrack();
      }
      if (e.code === 'KeyB' && this.state === 'RACING' && !e.repeat) {
        this.openGarage();
      }
      if (e.code === 'Escape' && this.state === 'GARAGE') {
        this.closeGarage();
        return;
      }
      if (e.code === 'KeyP' || e.code === 'Escape') {
        this.togglePause();
      }
      if (e.code === 'KeyM') {
        const muted = this.audio.toggleMute();
        if (this.hud) this.hud.showAlert(muted ? 'Son : Coupé' : 'Son : Activé', 1200);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (typeof e.key === 'string' && e.key.length === 1) {
        this.keys[e.key.toLowerCase()] = false;
      }
    });

    // Avoid stuck throttle/steering when focus leaves the game window.
    window.addEventListener('blur', () => {
      this.keys = {};
      this.touchInputs = { throttle: 0, brake: 0, steer: 0, rearBrake: 0, nitro: false };
    });

    // Gamepad API
    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
      if (this.hud) this.hud.showAlert('Manette connectée !', 2000);
    });

    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadIndex = null;
    });
  }

  setupCameraControls() {
    const bindButton = (id, action, message) => {
      const button = document.getElementById(id);
      if (!button) return;
      button.addEventListener('click', () => {
        const result = action();
        const alertMessage = typeof message === 'function' ? message(result) : message;
        if (this.hud) this.hud.showAlert(alertMessage, 850);
      });
    };

    bindButton('camera-view-toggle', () => this.cameraManager.togglePerspective(), 'Changement de perspective');
    bindButton('camera-cycle', () => this.cameraManager.nextMode(), name => `Caméra : ${name}`);
    bindButton('camera-reset', () => this.cameraManager.resetAdjustments(), 'Caméra recentrée');
    bindButton('camera-shift-left', () => this.cameraManager.adjustLateral(-0.8), 'Caméra décalée à gauche');
    bindButton('camera-shift-right', () => this.cameraManager.adjustLateral(0.8), 'Caméra décalée à droite');
    bindButton('camera-recede', () => this.cameraManager.adjustDistance(0.9), 'Caméra reculée');
    bindButton('camera-approach', () => this.cameraManager.adjustDistance(-0.9), 'Caméra rapprochée');
  }

  setupGarageControls() {
    const button = document.getElementById('hud-garage-button');
    if (button) button.addEventListener('click', () => this.openGarage());
  }

  setupVoiceControls() {
    if (!this.hud || !this.voiceDirector) return;
    this.hud.setVoiceEnabled(this.voiceDirector.enabled, this.voiceDirector.supported);

    const voiceButton = document.getElementById('radio-voice-toggle');
    if (voiceButton) {
      voiceButton.addEventListener('click', () => {
        const enabled = this.voiceDirector.toggleEnabled();
        this.hud.setVoiceEnabled(enabled, this.voiceDirector.supported);
        if (enabled) {
          this.voiceDirector.say('commentator', 'La radio est ouverte. Je reprends le direct.', { interrupt: true });
        } else {
          this.hud.showVoiceMessage({
            speaker: 'commentator',
            label: 'RADIO EN TEXTE',
            text: 'Voix coupée. Les annonces et les conseils restent affichés ici.'
          });
        }
      });
    }

    const adviceButton = document.getElementById('radio-advice-button');
    if (adviceButton) adviceButton.addEventListener('click', () => {
      this.offerMarcAdvice({ force: true, interrupt: true });
    });

    const repeatButton = document.getElementById('radio-repeat-button');
    if (repeatButton) repeatButton.addEventListener('click', () => this.voiceDirector.replayLast());
  }

  offerMarcAdvice({ force = false, interrupt = false } = {}) {
    if (!this.playerPhysics || !this.voiceDirector) return false;
    const telemetry = this.playerPhysics.getTelemetry();
    const advice = getMarcAdvice(telemetry, this.getPlayerInputs());
    if (!force && (advice.key === 'general' || advice.key === this.lastCoachAdviceKey || this.coachCooldown > 0)) {
      return false;
    }
    this.lastCoachAdviceKey = advice.key;
    this.coachCooldown = 18;
    return this.voiceDirector.say('marc', advice.text, { interrupt });
  }

  getPlayerRacePosition() {
    const sorted = [...this.allRiders].sort((a, b) => {
      const distanceA = (a.physics.lap * a.physics.circuit.totalLength) + a.physics.trackDistance;
      const distanceB = (b.physics.lap * b.physics.circuit.totalLength) + b.physics.trackDistance;
      return distanceB - distanceA;
    });
    return Math.max(1, sorted.findIndex(rider => rider.isPlayer) + 1);
  }

  getGarageAvailability() {
    if (!this.circuit || !this.playerPhysics) return { near: false, stopped: false, available: false };
    const projection = this.circuit.projectPoint(this.playerPhysics.pos);
    const nearStartFinish = isWithinPitWindow(
      this.playerPhysics.trackDistance,
      this.circuit.totalLength,
      150
    );
    const nearPitLane = Math.abs(projection.lateralOffset) <=
      this.circuit.roadWidth * 0.5 + this.circuit.curbWidth + this.circuit.runoffWidth + 2;
    const near = nearStartFinish && nearPitLane;
    const stopped = this.playerPhysics.speedKmh <= 45;
    return {
      near,
      stopped,
      available: near && stopped && this.state === 'RACING' && !this.playerPhysics.crashed
    };
  }

  openGarage() {
    const availability = this.getGarageAvailability();
    if (!availability.near) {
      if (this.hud) this.hud.showAlert('Le box est au départ/arrivée. Reviens sur la ligne des stands.', 2600);
      return false;
    }
    if (!availability.stopped) {
      if (this.hud) this.hud.showAlert('Ralentis à moins de 45 km/h pour entrer au box.', 2400);
      return false;
    }
    if (!availability.available) return false;

    this.state = 'GARAGE';
    this.playerPhysics.speedKmh = 0;
    const teamSelect = document.getElementById('garage-team-select');
    const tireSelect = document.getElementById('garage-tire-select');
    if (teamSelect) teamSelect.value = this.selectedTeamId;
    if (tireSelect) tireSelect.value = this.playerPhysics.tireType;
    const modal = document.getElementById('garage-modal');
    if (modal) modal.style.display = 'flex';
    return true;
  }

  applyGarageSetup(teamId, tireType) {
    if (this.state !== 'GARAGE' || !this.playerPhysics || !this.playerModel) return false;
    const team = TEAMS.find(item => item.id === teamId);
    if (!team || !['slick', 'rain'].includes(tireType)) return false;

    const physics = this.playerPhysics;
    const oldRoot = this.playerModel.root;
    const nextModel = createMotoGPBike(team, true, tireType);
    nextModel.root.position.copy(oldRoot.position);
    nextModel.root.rotation.copy(oldRoot.rotation);
    nextModel.root.traverse(object => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    nextModel.update(physics.leanAngle, physics.steerAngle, 0, 0, 0, false);
    this.scene.remove(oldRoot);
    this.scene.add(nextModel.root);
    this.playerModel = nextModel;

    physics.team = team;
    physics.topSpeedKmh = team.topSpeedKmh || 355;
    physics.accelFactor = team.accelFactor || 1.0;
    physics.handlingFactor = team.handlingFactor || 1.0;
    physics.brakingFactor = team.brakingFactor || 1.0;
    physics.tireType = tireType;
    this.selectedTeamId = team.id;
    this.selectedTireType = tireType;
    this.activeTireType = tireType;
    if (this.allRiders[0]) {
      this.allRiders[0].team = team;
      this.allRiders[0].model = nextModel;
    }
    if (this.hud) {
      const tireName = tireType === 'rain' ? 'pneus pluie' : 'slicks';
      this.hud.showAlert(`Box terminé : ${team.name} · ${tireName}`, 2600);
    }
    return true;
  }

  closeGarage() {
    const modal = document.getElementById('garage-modal');
    if (modal) modal.style.display = 'none';
    if (this.state === 'GARAGE') this.state = 'RACING';
  }

  setupMobileControls() {
    const btnGas = document.getElementById('mob-gas');
    const btnBrake = document.getElementById('mob-brake');
    const btnLeft = document.getElementById('mob-left');
    const btnRight = document.getElementById('mob-right');
    const btnNitro = document.getElementById('mob-nitro');

    const bindTouch = (el, onStart, onEnd) => {
      if (!el) return;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); this.audio.init(); onStart(); }, { passive: false });
      el.addEventListener('touchend', (e) => { e.preventDefault(); onEnd(); }, { passive: false });
      el.addEventListener('mousedown', () => { this.audio.init(); onStart(); });
      el.addEventListener('mouseup', () => { onEnd(); });
      el.addEventListener('mouseleave', () => { onEnd(); });
    };

    bindTouch(btnGas, () => { this.touchInputs.throttle = 1; }, () => { this.touchInputs.throttle = 0; });
    bindTouch(btnBrake, () => { this.touchInputs.brake = 1; }, () => { this.touchInputs.brake = 0; });
    bindTouch(btnLeft, () => { this.touchInputs.steer = 1; }, () => { this.touchInputs.steer = 0; });
    bindTouch(btnRight, () => { this.touchInputs.steer = -1; }, () => { this.touchInputs.steer = 0; });
    bindTouch(btnNitro, () => { this.touchInputs.nitro = true; }, () => { this.touchInputs.nitro = false; });
  }

  startRace(config = {}) {
    this.voiceDirector.cancel();
    this.lastCommentedLap = 1;
    this.lastCoachAdviceKey = null;
    this.coachCooldown = 0;
    this.crashShakeTimer = 0;
    this.crashShakeElapsed = 0;
    this.gameMode = config.mode || this.gameMode;
    this.selectedTrackId = config.trackId || this.selectedTrackId;
    this.selectedTeamId = config.teamId || this.selectedTeamId;
    this.selectedWeatherId = config.weatherId || this.selectedWeatherId;
    if (config.tireType) this.selectedTireType = config.tireType;
    this.selectedGridPosition = Number(config.gridPosition) || this.selectedGridPosition || 1;
    this.aiDifficulty = config.difficulty || this.aiDifficulty;
    this.totalLaps = this.gameMode === 'warmup' ? 1 : (config.laps || 3);
    this.cameraManager.resetForRace();
    this.dynamicWeather = false;
    this.weatherElapsed = 0;
    this.weatherRainAt = Infinity;
    this.finalLapAlertShown = false;
    for (const modalId of ['garage-modal', 'pause-modal', 'results-modal']) {
      const modal = document.getElementById(modalId);
      if (modal) modal.style.display = 'none';
    }

    // Reset scene
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }

    const trackDef = TRACK_DEFINITIONS.find(t => t.id === this.selectedTrackId) || TRACK_DEFINITIONS[0];
    const weatherPreset = WEATHER_PRESETS[this.selectedWeatherId] || WEATHER_PRESETS.sunny;
    this.dynamicWeather = Boolean(weatherPreset.variable);
    this.weatherRainAt = this.dynamicWeather
      ? weatherPreset.rainDelayMinSec + Math.random() * (weatherPreset.rainDelayMaxSec - weatherPreset.rainDelayMinSec)
      : Infinity;
    const weatherDef = this.dynamicWeather
      ? { ...WEATHER_PRESETS.sunny, id: weatherPreset.id, name: weatherPreset.name, variable: true, rain: false, gripMultiplier: 1.0 }
      : { ...weatherPreset, variable: false };
    const playerTeam = TEAMS.find(t => t.id === this.selectedTeamId) || TEAMS[0];
    const playerTireType = getTireTypeForWeather(weatherDef, this.selectedTireType);
    this.activeTireType = playerTireType;

    // 1. Setup Lighting & Atmosphere
    this.setupAtmosphere(trackDef, weatherDef);

    // 2. Build 3D Circuit
    this.circuit = new Circuit(trackDef, weatherDef);
    this.circuit.group.traverse((object) => {
      if (object.isMesh) object.receiveShadow = true;
    });
    this.scene.add(this.circuit.group);

    // 3. Player Bike & Physics, using the selected compound on the player's bike.
    this.playerPhysics = new BikePhysics(playerTeam, this.circuit, true, playerTireType);
    this.playerModel = createMotoGPBike(playerTeam, true, playerTireType);
    this.playerModel.root.traverse((object) => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    this.scene.add(this.playerModel.root);

    // Place the player in the selected, painted grid box and fill the other positions with rivals.
    const gridPlan = getRaceGridPlan(this.selectedGridPosition, 8);
    const playerGridSlot = this.circuit.getStartGridSlot(gridPlan.playerSlot);
    this.playerPhysics.resetToTrack(playerGridSlot.startDistance, playerGridSlot.lateralOffset);
    this.playerModel.root.position.copy(this.playerPhysics.pos);
    this.playerModel.root.rotation.x = -this.playerPhysics.pitchAngle;
    this.playerModel.root.rotation.y = this.playerPhysics.yaw;

    // 4. Setup AI Competitors; warm-up and time attack are solo sessions.
    this.aiRiders = [];
    const oppTeams = TEAMS.filter(t => t.id !== playerTeam.id);
    const numAi = this.gameMode === 'timeattack' || this.gameMode === 'warmup' ? 0 : 7;

    for (let i = 0; i < numAi; i++) {
      const oppTeam = oppTeams[i % oppTeams.length];
      const ai = new AIRider(oppTeam, this.circuit, this.aiDifficulty);
      ai.setGridPosition(gridPlan.opponentSlots[i]);
      this.scene.add(ai.model.root);
      this.aiRiders.push(ai);
    }

    this.allRiders = [
      { isPlayer: true, team: playerTeam, physics: this.playerPhysics, model: this.playerModel },
      ...this.aiRiders.map(ai => ({ isPlayer: false, team: ai.team, physics: ai.physics, model: ai.model }))
    ];

    // 5. Initialize HUD
    const hudContainer = document.getElementById('hud-layer');
    this.hud = new MotoGP_HUD(hudContainer, this.circuit);
    this.setupMobileControls();
    this.setupCameraControls();
    this.setupGarageControls();
    this.setupVoiceControls();

    // 6. Start 5-Red-Lights Countdown
    this.state = 'COUNTDOWN';
    this.countdownTimer = 0;
    this.countdownStep = 0;
    this.circuit.setStartLightsCount(0);

    if (this.hud) {
      const sessionAlert = this.gameMode === 'warmup'
        ? 'TOUR DE CHAUFFE — DÉPART SOLO'
        : `GRILLE : P${this.selectedGridPosition} — DÉPART IMMINENT`;
      this.hud.showAlert(sessionAlert, 2600);
    }

    const radioIntro = this.gameMode === 'warmup'
      ? `Tour de chauffe en solo sur ${trackDef.name}. Repère les freinages et prépare ta course.`
      : `Bienvenue au ${trackDef.name}. ${playerTeam.rider} s’élance en P${this.selectedGridPosition}. Bonne course !`;
    this.voiceDirector.say('commentator', radioIntro, { interrupt: true });

    this.clock.start();
  }

  setupAtmosphere(trackDef, weather) {
    // Sky color & Fog
    this.scene.background = new THREE.Color(weather.fogColor);
    this.scene.fog = new THREE.FogExp2(weather.fogColor, weather.fogDensity);

    // Hemisphere light (sky vs ground)
    this.hemisphereLight = new THREE.HemisphereLight(weather.skyGradient[0], trackDef.groundColor, 0.9);
    this.scene.add(this.hemisphereLight);

    // Main directional light with a soft dynamic shadow centered on the player.
    this.sunLight = new THREE.DirectionalLight(weather.sunColor, weather.sunIntensity);
    this.sunLight.position.set(300, 450, 200);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1536, 1536);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 850;
    this.sunLight.shadow.camera.left = -145;
    this.sunLight.shadow.camera.right = 145;
    this.sunLight.shadow.camera.top = 145;
    this.sunLight.shadow.camera.bottom = -145;
    this.sunLight.shadow.bias = -0.00015;
    this.sunLight.shadow.normalBias = 0.035;
    this.sunLight.shadow.radius = 3;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Ambient light
    this.ambientLight = new THREE.AmbientLight(weather.ambientColor, 0.75);
    this.scene.add(this.ambientLight);
  }

  applyWeatherVisuals(weather) {
    if (!this.scene) return;
    this.scene.background = new THREE.Color(weather.fogColor);
    this.scene.fog = new THREE.FogExp2(weather.fogColor, weather.fogDensity);
    if (this.hemisphereLight) {
      this.hemisphereLight.color.set(weather.skyGradient[0]);
      this.hemisphereLight.intensity = weather.rain ? 0.72 : 0.9;
    }
    if (this.sunLight) {
      this.sunLight.color.setHex(weather.sunColor);
      this.sunLight.intensity = weather.sunIntensity;
    }
    if (this.ambientLight) {
      this.ambientLight.color.setHex(weather.ambientColor);
      this.ambientLight.intensity = weather.rain ? 0.62 : 0.75;
    }
  }

  updateDynamicWeather(dt) {
    if (!this.dynamicWeather || !this.circuit || this.circuit.weather.rain) return false;
    this.weatherElapsed += dt;
    if (this.weatherElapsed < this.weatherRainAt) return false;

    const wetPreset = WEATHER_PRESETS.wet;
    this.circuit.setWeatherState({
      ...wetPreset,
      id: 'changeable',
      name: 'Averse surprise',
      variable: true
    });
    this.applyWeatherVisuals(wetPreset);
    if (this.hud) {
      this.hud.showAlert('AVERSE SOUDAINE ! Les slicks glissent — rejoins le box (B) au départ/arrivée.', 6500);
    }
    return true;
  }

  updateShadowAnchor() {
    if (!this.sunLight || !this.playerPhysics) return;
    const pos = this.playerPhysics.pos;
    this.sunLight.target.position.copy(pos);
    this.sunLight.position.set(pos.x + 300, pos.y + 450, pos.z + 200);
  }

  getPlayerInputs() {
    let throttle = 0;
    let brake = 0;
    let steer = 0;
    let rearBrake = 0;
    let nitro = false;

    // Keyboard: physical key codes plus typed letters for AZERTY/QWERTY layouts.
    if (this.keys['KeyW'] || this.keys['KeyZ'] || this.keys.w || this.keys.z || this.keys['ArrowUp']) throttle = 1.0;
    if (this.keys['KeyS'] || this.keys.s || this.keys['ArrowDown']) brake = 1.0;
    // Physics/AI use positive steering for a left turn (the curve tangent's positive yaw).
    // Keyboard labels remain intuitive: left keys produce +1, right keys produce -1.
    if (this.keys['KeyA'] || this.keys['KeyQ'] || this.keys.a || this.keys.q || this.keys['ArrowLeft']) steer += 1.0;
    if (this.keys['KeyD'] || this.keys.d || this.keys['ArrowRight']) steer -= 1.0;
    if (this.keys['Space']) rearBrake = 1.0;
    if (this.keys['ShiftLeft'] || this.keys['ShiftRight']) nitro = true;

    // Touch inputs
    throttle = Math.max(throttle, this.touchInputs.throttle);
    brake = Math.max(brake, this.touchInputs.brake);
    steer += this.touchInputs.steer;
    nitro = nitro || this.touchInputs.nitro;

    // Gamepad API
    if (this.gamepadIndex !== null) {
      const gp = navigator.getGamepads()[this.gamepadIndex];
      if (gp) {
        // Triggers: RT (accelerator), LT (brake)
        if (gp.buttons[7]) throttle = Math.max(throttle, gp.buttons[7].value);
        if (gp.buttons[6]) brake = Math.max(brake, gp.buttons[6].value);
        // Left Stick (steering)
        // Gamepad axis is positive to the right; physics expects positive to the left.
        if (Math.abs(gp.axes[0]) > 0.12) steer -= gp.axes[0];
        // Button A / Cross: Nitro
        if (gp.buttons[0] && gp.buttons[0].pressed) nitro = true;
        // Button B / Circle: Rear Brake
        if (gp.buttons[1] && gp.buttons[1].pressed) rearBrake = 1.0;
      }
    }

    return { throttle, brake, steer, rearBrake, nitro };
  }

  updateCountdown(dt) {
    this.countdownTimer += dt;

    // Sequential 5 red lights: 1 light per 0.9s
    if (this.countdownStep < 5 && this.countdownTimer >= (this.countdownStep + 1) * 0.9) {
      this.countdownStep++;
      this.circuit.setStartLightsCount(this.countdownStep);
      this.audio.playStartBeep(false);
    }

    // After all 5 red lights are on, random pause between 1.2s and 2.4s, then LIGHTS OUT!
    if (this.countdownStep === 5 && this.countdownTimer >= 4.5 + 1.6) {
      this.circuit.setStartLightsCount(0); // All 5 lights turn off!
      this.audio.playStartBeep(true);
      this.state = 'RACING';
      this.raceStartTime = performance.now();
      if (this.hud) {
        this.hud.showAlert(this.gameMode === 'warmup' ? 'TOUR DE CHAUFFE !' : 'DÉPART ! LIGHTS OUT & AWAY WE GO !', 2000);
      }
      this.voiceDirector.say('commentator', this.gameMode === 'warmup'
        ? 'Feu vert pour ton tour de chauffe !'
        : 'Les feux s’éteignent, c’est parti pour le Grand Prix !');
    }
  }

  update(dt) {
    if (this.state === 'PAUSED' || this.state === 'GARAGE' || !this.circuit) return;

    if (this.state === 'COUNTDOWN') {
      this.updateCountdown(dt);
      // In countdown, keep engine revving at idle / player throttle
      const inputs = this.getPlayerInputs();
      this.playerPhysics.rpm = PHYSICS_CONFIG.idleRpm + inputs.throttle * 8000;
      this.audio.updatePlayer(this.playerPhysics.rpm, 1, inputs.throttle, 0, false, false, 0);
    }
    else if (this.state === 'RACING' || this.state === 'FINISHED') {
      const inputs = this.state === 'FINISHED' ? { throttle: 0.3, brake: 0, steer: 0 } : this.getPlayerInputs();
      if (this.state === 'RACING' && this.updateDynamicWeather(dt)) {
        this.voiceDirector.say('commentator', 'Averse soudaine sur le circuit ! Attention à l’adhérence et aux pneus slicks.');
      }

      // 1. Update Player Physics
      const opponentPhys = this.aiRiders.map(ai => ai.physics);
      const previousCrashCount = this.playerPhysics.crashCount;
      this.playerPhysics.update(dt, inputs, opponentPhys);
      if (this.playerPhysics.crashCount > previousCrashCount) {
        this.playerModel.startCrash(Math.sign(this.playerPhysics.leanAngle) || 1);
        this.crashShakeTimer = 0.58;
        this.crashShakeElapsed = 0;
        this.audio.playCrashImpact();
        if (this.hud) {
          this.hud.showAlert('CHUTE ! Perte d’adhérence. Remise en piste dans quelques secondes.', 3400);
          this.hud.triggerCrashEffect();
        }
        this.voiceDirector.say('commentator', 'Chute ! Le pilote est au sol; il va devoir se relever et repartir.', { interrupt: true });
        this.offerMarcAdvice({ force: true });
      }

      // 2. Update Player 3D Model and the animated fall / recovery pose.
      this.playerModel.root.position.copy(this.playerPhysics.pos);
      this.playerModel.root.rotation.x = -this.playerPhysics.pitchAngle;
      this.playerModel.root.rotation.y = this.playerPhysics.yaw;
      this.playerModel.update(
        this.playerPhysics.leanAngle,
        this.playerPhysics.steerAngle,
        this.playerPhysics.speedKmh,
        inputs.throttle,
        inputs.brake,
        this.playerPhysics.sparking
      );
      this.playerModel.updateCrashAnimation(dt, this.playerPhysics);

      // 3. Update AI Riders
      for (const ai of this.aiRiders) {
        ai.update(dt, this.allRiders);
      }

      if (this.playerPhysics.lap > this.lastCommentedLap) {
        this.lastCommentedLap = this.playerPhysics.lap;
        if (this.playerPhysics.lap < this.totalLaps) {
          const position = this.getPlayerRacePosition();
          const standing = position === 1 ? 'tu prends la tête' : `tu es en P${position}`;
          this.voiceDirector.say('commentator', `Tour ${this.playerPhysics.lap} sur ${this.totalLaps}, ${standing}.`);
        }
      }

      if (this.state === 'RACING') {
        this.coachCooldown = Math.max(0, this.coachCooldown - dt);
        this.offerMarcAdvice();
      }

      // 4. Update Audio Engine
      const telem = this.playerPhysics.getTelemetry();
      const garageStatus = this.getGarageAvailability();
      telem.canOpenGarage = garageStatus.available;
      telem.nearGarage = garageStatus.near;
      this.audio.updatePlayer(
        telem.rpm,
        telem.gear,
        inputs.throttle,
        telem.speedKmh,
        telem.surface === 'curb',
        telem.surface === 'gravel',
        this.playerPhysics.tireSlide
      );

      // 5. Update Rain system if wet
      if (this.circuit.weather.rain) {
        this.circuit.updateRain(this.playerPhysics.pos);
      }

      // 6. Check Lap & Finish Condition
      if (this.playerPhysics.lap > this.totalLaps && this.state !== 'FINISHED') {
        this.state = 'FINISHED';
        this.audio.playCheckeredFlag();
        const finishPosition = this.getPlayerRacePosition();
        const finishLine = finishPosition === 1
          ? 'Drapeau à damier, victoire ! Quelle course magnifique !'
          : `Drapeau à damier ! Tu termines en P${finishPosition}. Bravo pour l’effort !`;
        this.voiceDirector.say('commentator', finishLine);
        if (this.hud) {
          this.hud.showAlert('🏁 DRAPEAU À DAMIER ! VICTOIRE !', 5000);
        }
        setTimeout(() => {
          this.showResultsScreen();
        }, 3500);
      }

      // Check final lap alert
      if (this.gameMode !== 'warmup' && this.playerPhysics.lap === this.totalLaps && !this.finalLapAlertShown) {
        this.finalLapAlertShown = true;
        if (this.hud) this.hud.showAlert('DERNIER TOUR ! PUSH TO THE LIMIT !', 2500);
        const position = this.getPlayerRacePosition();
        const standing = position === 1 ? 'tu mènes la course' : `tu es en P${position}`;
        this.voiceDirector.say('commentator', `Dernier tour ! ${standing}. Donne tout jusqu’au drapeau !`);
      }

      // 7. Update HUD
      if (this.hud) {
        this.hud.update(telem, this.allRiders, this.totalLaps, this.cameraManager.getModeName(), this.cameraManager);
      }
    }

    this.updateShadowAnchor();

    // Update Camera and remove the local helmet mesh from the rider's own eye view.
    this.cameraManager.update(dt, this.playerPhysics);
    if (this.playerModel && this.playerModel.headGroup) {
      this.playerModel.headGroup.visible = this.cameraManager.currentMode !== 'helmet';
    }
    if (this.crashShakeTimer > 0) {
      this.crashShakeTimer = Math.max(0, this.crashShakeTimer - dt);
      this.crashShakeElapsed += dt;
      const intensity = 0.16 * (this.crashShakeTimer / 0.58);
      this.camera.position.x += Math.sin(this.crashShakeElapsed * 83) * intensity;
      this.camera.position.y += Math.cos(this.crashShakeElapsed * 61) * intensity * 0.58;
    }

    // Render 3D Scene
    this.renderer.render(this.scene, this.camera);
  }

  resetPlayerToTrack() {
    if (!this.playerPhysics || !this.circuit) return;
    const u = this.playerPhysics.trackDistance;
    this.playerPhysics.resetToTrack(u, 0);
    this.playerModel.root.position.copy(this.playerPhysics.pos);
    this.playerModel.root.rotation.x = -this.playerPhysics.pitchAngle;
    this.playerModel.root.rotation.y = this.playerPhysics.yaw;
    if (this.hud) this.hud.showAlert('Moto replacée sur la piste', 1500);
  }

  togglePause() {
    if (this.state === 'RACING') {
      this.voiceDirector.cancel();
      this.state = 'PAUSED';
      document.getElementById('pause-modal').style.display = 'flex';
    } else if (this.state === 'PAUSED') {
      this.state = 'RACING';
      document.getElementById('pause-modal').style.display = 'none';
    }
  }

  showResultsScreen() {
    const resultsModal = document.getElementById('results-modal');
    if (!resultsModal) return;

    // Calculate final standings and switch the post-race message to a warm-up debrief when appropriate.
    const sorted = [...this.allRiders].sort((a, b) => {
      const distA = (a.physics.lap * a.physics.circuit.totalLength) + a.physics.trackDistance;
      const distB = (b.physics.lap * b.physics.circuit.totalLength) + b.physics.trackDistance;
      return distB - distA;
    });
    const playerPosition = Math.max(1, sorted.findIndex(rider => rider.isPlayer) + 1);
    const resultsTitle = resultsModal.querySelector('.modal-title');
    if (resultsTitle) {
      resultsTitle.textContent = this.gameMode === 'warmup' ? 'FIN DU TOUR DE CHAUFFE' : '🏁 DRAPEAU À DAMIER';
    }
    const postRaceMessage = document.getElementById('results-message');
    if (postRaceMessage) {
      if (this.gameMode === 'warmup') {
        postRaceMessage.textContent = 'Tour de chauffe terminé — circuit repéré, tu es prêt pour la grille !';
      } else if (playerPosition === 1) {
        postRaceMessage.textContent = 'Victoire ! Profite du podium et célèbre ton Grand Prix.';
      } else if (playerPosition <= 3) {
        postRaceMessage.textContent = `Podium en P${playerPosition} ! Beau travail, célèbre ta course.`;
      } else {
        postRaceMessage.textContent = `Course terminée en P${playerPosition}. Analyse tes réglages et reviens plus fort.`;
      }
    }
    const resultsContent = resultsModal.querySelector('.modal-content');
    if (resultsContent) resultsContent.classList.remove('is-celebrating');
    const celebrateButton = document.getElementById('btn-celebrate');
    if (celebrateButton) celebrateButton.textContent = 'CÉLÉBRER 🎉';

    const listEl = document.getElementById('results-list');
    if (listEl) {
      const pointsTable = [25, 20, 16, 13, 11, 10, 9, 8];
      let html = '';
      sorted.forEach((rider, idx) => {
        const pos = idx + 1;
        const pts = pointsTable[idx] || 0;
        const best = rider.physics.bestLapTime ? this.hud.formatTime(rider.physics.bestLapTime) : '--:--.---';
        html += `
          <div class="result-row ${rider.isPlayer ? 'player' : ''}">
            <span class="res-pos p${pos}">P${pos}</span>
            <span class="res-team-dot" style="background:${rider.team.color}"></span>
            <span class="res-num">#${rider.team.number}</span>
            <span class="res-name">${rider.team.rider}</span>
            <span class="res-best">Meilleur : ${best}</span>
            <span class="res-pts">+${pts} PTS</span>
          </div>
        `;
      });
      listEl.innerHTML = html;
    }

    resultsModal.style.display = 'flex';
  }
}
