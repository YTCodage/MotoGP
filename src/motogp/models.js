// Création procédurale de prototypes MotoGP, pilotes, liveries et pneus adaptés à la météo.
import * as THREE from 'three';
import { MOTOGP_BIKE_DIMENSIONS, MOTOGP_RIDER_DIMENSIONS } from './constants.js';

const UP_AXIS = new THREE.Vector3(0, 1, 0);

function createFairingGeometry(noseTipZ) {
  const stations = [
    { z: -0.76, width: 0.07, centerY: 0.31, height: 0.10 },
    { z: -0.62, width: 0.15, centerY: 0.21, height: 0.19 },
    { z: -0.40, width: 0.23, centerY: 0.12, height: 0.27 },
    { z: -0.13, width: 0.29, centerY: 0.10, height: 0.29 },
    { z: 0.16, width: 0.30, centerY: 0.14, height: 0.29 },
    { z: 0.40, width: 0.25, centerY: 0.25, height: 0.27 },
    { z: 0.60, width: 0.18, centerY: 0.36, height: 0.23 },
    { z: noseTipZ - 0.13, width: 0.085, centerY: 0.46, height: 0.15 },
    { z: noseTipZ, width: 0.009, centerY: 0.50, height: 0.03 }
  ];
  const radialSegments = 20;
  const positions = [];
  const indices = [];

  for (const station of stations) {
    for (let radial = 0; radial < radialSegments; radial++) {
      const angle = (radial / radialSegments) * Math.PI * 2;
      positions.push(
        Math.cos(angle) * station.width,
        station.centerY + Math.sin(angle) * station.height,
        station.z
      );
    }
  }

  for (let ring = 0; ring < stations.length - 1; ring++) {
    for (let radial = 0; radial < radialSegments; radial++) {
      const next = (radial + 1) % radialSegments;
      const a = ring * radialSegments + radial;
      const b = ring * radialSegments + next;
      const c = (ring + 1) * radialSegments + radial;
      const d = (ring + 1) * radialSegments + next;
      indices.push(a, b, c, b, d, c);
    }
  }

  for (const [ring, station, reverse] of [
    [0, stations[0], true],
    [stations.length - 1, stations[stations.length - 1], false]
  ]) {
    const centerIndex = positions.length / 3;
    positions.push(0, station.centerY, station.z);
    for (let radial = 0; radial < radialSegments; radial++) {
      const next = (radial + 1) % radialSegments;
      const a = ring * radialSegments + radial;
      const b = ring * radialSegments + next;
      if (reverse) indices.push(centerIndex, b, a);
      else indices.push(centerIndex, a, b);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createLimbSegment(length, radius, material, name, parent) {
  const geometry = new THREE.CapsuleGeometry(radius, Math.max(0.001, length - radius * 2), 5, 10);
  const segment = new THREE.Mesh(geometry, material);
  segment.name = name;
  segment.userData.nominalLength = length;
  segment.castShadow = true;
  parent.add(segment);
  return segment;
}

function poseLimbSegment(segment, start, end) {
  const direction = new THREE.Vector3().subVectors(end, start);
  const length = direction.length();
  if (length < 0.0001) return;
  segment.position.copy(start).add(end).multiplyScalar(0.5);
  segment.quaternion.setFromUnitVectors(UP_AXIS, direction.multiplyScalar(1 / length));
  segment.scale.set(1, length / segment.userData.nominalLength, 1);
}

function findElbowPoint(shoulder, wrist, upperLength, forearmLength, side) {
  const axis = new THREE.Vector3().subVectors(wrist, shoulder);
  const distance = axis.length();
  if (distance < 0.0001) return shoulder.clone();
  axis.multiplyScalar(1 / distance);

  const along = THREE.MathUtils.clamp(
    (upperLength * upperLength - forearmLength * forearmLength + distance * distance) / (2 * distance),
    0,
    distance
  );
  const bendHeight = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));
  const preferredBend = new THREE.Vector3(0, -axis.z, axis.y);
  if (preferredBend.lengthSq() < 0.0001) preferredBend.set(side, 0, 0);
  preferredBend.normalize();
  return shoulder.clone().addScaledVector(axis, along).addScaledVector(preferredBend, bendHeight);
}

function createSpokeSet(radius, width, material, spokeCount = 10) {
  const spokes = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.006, 0.006, 1, 6),
    material,
    spokeCount * 2
  );
  const dummy = new THREE.Object3D();
  let index = 0;
  for (const side of [-1, 1]) {
    for (let spoke = 0; spoke < spokeCount; spoke++) {
      const hubAngle = (spoke / spokeCount) * Math.PI * 2;
      const rimAngle = hubAngle + (side > 0 ? 0.30 : -0.30);
      const start = new THREE.Vector3(
        side * width * 0.42,
        Math.cos(hubAngle) * 0.046,
        Math.sin(hubAngle) * 0.046
      );
      const end = new THREE.Vector3(
        side * width * 0.43,
        Math.cos(rimAngle) * radius * 0.92,
        Math.sin(rimAngle) * radius * 0.92
      );
      const direction = new THREE.Vector3().subVectors(end, start);
      dummy.position.copy(start).add(end).multiplyScalar(0.5);
      dummy.quaternion.setFromUnitVectors(UP_AXIS, direction.clone().normalize());
      dummy.scale.set(1, direction.length(), 1);
      dummy.updateMatrix();
      spokes.setMatrixAt(index++, dummy.matrix);
    }
  }
  spokes.instanceMatrix.needsUpdate = true;
  spokes.castShadow = false;
  return spokes;
}

export function buildTireProfile(sectionWidth, aspectRatio, rimDiameter = MOTOGP_BIKE_DIMENSIONS.rimDiameter) {
  const rimRadius = rimDiameter * 0.5;
  const tubeRadius = (sectionWidth * aspectRatio) * 0.5;
  return {
    rimRadius,
    outerRadius: rimRadius + tubeRadius * 2,
    majorRadius: rimRadius + tubeRadius,
    tubeRadius,
    axialScale: sectionWidth / (tubeRadius * 2),
    width: sectionWidth,
    diameter: (rimRadius + tubeRadius * 2) * 2
  };
}

export function buildTireGeometry(profile, radialSegments = 16, tubularSegments = 32) {
  const geometry = new THREE.TorusGeometry(profile.majorRadius, profile.tubeRadius, radialSegments, tubularSegments);
  geometry.scale(1, 1, profile.axialScale);
  return geometry;
}

export function getTireTypeForWeather(weather = {}, preferred = 'auto') {
  if (preferred === 'slick' || preferred === 'rain') return preferred;
  return weather.rain ? 'rain' : 'slick';
}

export function buildRainTreadGeometry(majorRadius, tubeRadius, grooveCount = 24, axialScale = 1) {
  const positions = [];
  const segments = 14;
  const halfGrooveWidth = 0.012;
  const phiStart = -1.08;
  const phiEnd = 1.08;
  const liftedTubeRadius = tubeRadius + 0.0001;
  const groovePoint = (theta, phi) => {
    const radius = majorRadius + liftedTubeRadius * Math.cos(phi);
    return [radius * Math.cos(theta), radius * Math.sin(theta), liftedTubeRadius * Math.sin(phi) * axialScale];
  };

  // Fine, alternating diagonal sipes sit just above the torus skin and follow its tread profile.
  for (let groove = 0; groove < grooveCount; groove++) {
    const centerAngle = (groove / grooveCount) * Math.PI * 2;
    const direction = groove % 2 === 0 ? 1 : -1;
    for (let segment = 0; segment < segments; segment++) {
      const phi0 = phiStart + ((phiEnd - phiStart) * segment) / segments;
      const phi1 = phiStart + ((phiEnd - phiStart) * (segment + 1)) / segments;
      const theta0 = centerAngle + direction * phi0 * 0.32;
      const theta1 = centerAngle + direction * phi1 * 0.32;
      const a = groovePoint(theta0 - halfGrooveWidth, phi0);
      const b = groovePoint(theta1 - halfGrooveWidth, phi1);
      const c = groovePoint(theta0 + halfGrooveWidth, phi0);
      const d = groovePoint(theta1 + halfGrooveWidth, phi1);
      positions.push(...a, ...b, ...c, ...c, ...b, ...d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function createMotoGPBike(team, isPlayer = false, tireType = 'slick') {
  const root = new THREE.Group();
  root.name = `bike_${team.id}`;
  root.rotation.order = 'YXZ';
  const selectedTire = tireType === 'rain' ? 'rain' : 'slick';
  root.userData.teamId = team.id;
  root.userData.rider = team.rider;
  root.userData.tireType = selectedTire;
  root.userData.riderDimensionsMeters = { ...MOTOGP_RIDER_DIMENSIONS };
  root.userData.dimensionsMeters = {
    length: MOTOGP_BIKE_DIMENSIONS.bikeLength,
    wheelbase: MOTOGP_BIKE_DIMENSIONS.wheelbase,
    maximumAeroWidth: MOTOGP_BIKE_DIMENSIONS.maximumAeroWidth,
    bikeHeight: MOTOGP_BIKE_DIMENSIONS.bikeHeight,
    riderAndBikeHeight: MOTOGP_BIKE_DIMENSIONS.riderAndBikeHeight,
    seatHeight: MOTOGP_BIKE_DIMENSIONS.seatHeight,
    frontTireDiameter: MOTOGP_BIKE_DIMENSIONS.frontTireDiameter,
    rearTireDiameter: MOTOGP_BIKE_DIMENSIONS.rearTireDiameter
  };

  const frontTireProfile = buildTireProfile(
    MOTOGP_BIKE_DIMENSIONS.frontTireWidth,
    MOTOGP_BIKE_DIMENSIONS.frontTireAspectRatio
  );
  const rearTireProfile = buildTireProfile(
    MOTOGP_BIKE_DIMENSIONS.rearTireWidth,
    MOTOGP_BIKE_DIMENSIONS.rearTireAspectRatio
  );
  const bikeBodyYOffset = 0.38;
  const steerAssemblyYOffset = 0.28;
  const swingarmYOffset = 0.08;
  const rearWheelZ = -0.65;
  const rearSwingarmZ = -0.15;
  const forkRake = -0.38; // Top of the fork sits aft of the front axle, as on a real race bike.
  const frontWheelYOffset = (frontTireProfile.outerRadius - MOTOGP_BIKE_DIMENSIONS.rootRideHeight -
    bikeBodyYOffset - steerAssemblyYOffset) / Math.cos(forkRake);
  const rearWheelYOffset = rearTireProfile.outerRadius - MOTOGP_BIKE_DIMENSIONS.rootRideHeight -
    bikeBodyYOffset - swingarmYOffset;
  const rearWheelCenterZ = rearSwingarmZ + rearWheelZ;
  const frontWheelCenterZ = rearWheelCenterZ + MOTOGP_BIKE_DIMENSIONS.wheelbase;

  const primaryColor = new THREE.Color(team.color);
  const accentColor = new THREE.Color(team.accentColor);
  const suitColor = new THREE.Color(team.suitColor || team.color);

  // Shared reusable materials
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x181818,
    roughness: 0.4,
    metalness: 0.2
  });

  const fairingMat = new THREE.MeshPhysicalMaterial({
    color: primaryColor,
    roughness: 0.23,
    metalness: 0.32,
    clearcoat: 0.88,
    clearcoatRoughness: 0.16
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: accentColor,
    roughness: 0.25,
    metalness: 0.36,
    clearcoat: 0.62,
    clearcoatRoughness: 0.22
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x151515,
    roughness: selectedTire === 'rain' ? 0.92 : 0.82,
    metalness: 0.02
  });
  const rainGrooveMat = new THREE.MeshStandardMaterial({
    color: 0x070809,
    roughness: 0.98,
    metalness: 0,
    side: THREE.DoubleSide
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x101010,
    roughness: 0.3,
    metalness: 0.8
  });
  const spokeMat = new THREE.MeshStandardMaterial({
    color: 0x8c9196,
    roughness: 0.28,
    metalness: 0.82
  });

  const goldForkMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.2,
    metalness: 0.9
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdddddd,
    roughness: 0.15,
    metalness: 0.95
  });

  const brakeDiscMat = new THREE.MeshStandardMaterial({
    color: 0x777777,
    roughness: 0.3,
    metalness: 0.7
  });

  const brakeCaliperMat = new THREE.MeshStandardMaterial({
    color: 0xcc0000,
    roughness: 0.3,
    metalness: 0.6
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xff3547,
    emissive: 0xff0011,
    emissiveIntensity: 0.35,
    roughness: 0.28,
    metalness: 0.08
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.45,
    roughness: 0.05,
    transmission: 0.9,
    ior: 1.5
  });

  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x706c64,
    roughness: 0.35,
    metalness: 0.85
  });

  // Base bike container (tilts when leaning)
  const bikeBody = new THREE.Group();
  bikeBody.position.y = bikeBodyYOffset;
  root.add(bikeBody);

  // 1. CHASSIS / TWIN-SPAR FRAME
  const frameGeo = new THREE.BoxGeometry(0.32, 0.28, 0.9);
  const frameMesh = new THREE.Mesh(frameGeo, carbonMat);
  frameMesh.position.set(0, 0.22, 0.05);
  bikeBody.add(frameMesh);

  // 2. ENGINE BLOCK
  const engineGeo = new THREE.BoxGeometry(0.3, 0.26, 0.45);
  const engineMesh = new THREE.Mesh(engineGeo, chromeMat);
  engineMesh.position.set(0, 0.1, 0.05);
  bikeBody.add(engineMesh);

  // Radiator
  const radGeo = new THREE.BoxGeometry(0.28, 0.25, 0.08);
  const radMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6, metalness: 0.5 });
  const radMesh = new THREE.Mesh(radGeo, radMat);
  radMesh.position.set(0, 0.18, 0.38);
  radMesh.rotation.x = -0.2;
  bikeBody.add(radMesh);

  // 3. Long, sculpted aero fairing: a lofted monocoque replaces the toy-like cone nose.
  const noseTipZ = rearWheelCenterZ - rearTireProfile.outerRadius + MOTOGP_BIKE_DIMENSIONS.bikeLength;
  const fairingShell = new THREE.Mesh(createFairingGeometry(noseTipZ), fairingMat);
  fairingShell.name = 'sculpted-aero-fairing';
  fairingShell.castShadow = true;
  fairingShell.receiveShadow = true;
  bikeBody.add(fairingShell);

  // Aerodynamic Winglets (Front Ground-Effect Wings)
  const wingGeo = new THREE.BoxGeometry(0.32, 0.02, 0.16);
  const leftWing = new THREE.Mesh(wingGeo, carbonMat);
  leftWing.position.set(0.20, 0.42, 0.65);
  leftWing.rotation.set(-0.15, 0.2, -0.15);
  bikeBody.add(leftWing);

  const rightWing = new THREE.Mesh(wingGeo, carbonMat);
  rightWing.position.set(-0.20, 0.42, 0.65);
  rightWing.rotation.set(-0.15, -0.2, 0.15);
  bikeBody.add(rightWing);

  // Lower Winglets
  const lowWingGeo = new THREE.BoxGeometry(0.22, 0.015, 0.12);
  const leftLowWing = new THREE.Mesh(lowWingGeo, accentMat);
  leftLowWing.position.set(0.20, 0.26, 0.52);
  leftLowWing.rotation.set(-0.1, 0.15, -0.1);
  bikeBody.add(leftLowWing);

  const rightLowWing = new THREE.Mesh(lowWingGeo, accentMat);
  rightLowWing.position.set(-0.20, 0.26, 0.52);
  rightLowWing.rotation.set(-0.1, -0.15, 0.1);
  bikeBody.add(rightLowWing);

  // Windscreen
  const screenGeo = new THREE.CylinderGeometry(0.12, 0.2, 0.32, 8, 1, true, 0, Math.PI);
  const screenMesh = new THREE.Mesh(screenGeo, glassMat);
  screenMesh.position.set(0, 0.58, 0.45);
  screenMesh.rotation.set(0.65, 0, Math.PI);
  bikeBody.add(screenMesh);

  // Rounded lower belly pan and team-colored tank sit inside the sculpted side fairing.
  const bellyGeo = new THREE.SphereGeometry(1, 18, 12);
  bellyGeo.scale(0.19, 0.12, 0.40);
  const bellyMesh = new THREE.Mesh(bellyGeo, accentMat);
  bellyMesh.position.set(0, 0.015, 0.04);
  bikeBody.add(bellyMesh);
  const sideBellyGeo = new THREE.SphereGeometry(1, 16, 12);
  sideBellyGeo.scale(0.045, 0.14, 0.34);
  for (const side of [-1, 1]) {
    const sideBelly = new THREE.Mesh(sideBellyGeo, accentMat);
    sideBelly.position.set(side * 0.275, 0.04, -0.035);
    sideBelly.castShadow = true;
    bikeBody.add(sideBelly);
  }

  // 4. FUEL TANK & SEAT
  const tankGeo = new THREE.SphereGeometry(1, 18, 12);
  tankGeo.scale(0.15, 0.13, 0.29);
  const tankMesh = new THREE.Mesh(tankGeo, fairingMat);
  tankMesh.position.set(0, 0.42, 0.08);
  tankMesh.rotation.x = -0.12;
  bikeBody.add(tankMesh);

  // The rendered saddle top matches the nominal track-to-seat height in the dimensions table.
  const seatThickness = 0.08;
  const seatLength = 0.35;
  const seatTilt = 0.08;
  const seatGeo = new THREE.BoxGeometry(0.24, seatThickness, seatLength);
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  const seatMesh = new THREE.Mesh(seatGeo, seatMat);
  seatMesh.name = 'reference-seat';
  const seatHalfHeight = seatThickness * 0.5 * Math.cos(seatTilt) + seatLength * 0.5 * Math.sin(seatTilt);
  seatMesh.position.set(
    0,
    MOTOGP_BIKE_DIMENSIONS.seatHeight - MOTOGP_BIKE_DIMENSIONS.rootRideHeight - bikeBodyYOffset - seatHalfHeight,
    -0.25
  );
  seatMesh.rotation.x = seatTilt;
  bikeBody.add(seatMesh);

  // Tail Cowl & Rear Aero Fin
  const tailGeo = new THREE.ConeGeometry(0.18, 0.5, 5);
  tailGeo.rotateX(-Math.PI / 2);
  tailGeo.rotateZ(Math.PI / 5);
  const tailMesh = new THREE.Mesh(tailGeo, fairingMat);
  tailMesh.position.set(0, 0.42, -0.55);
  tailMesh.scale.set(0.9, 0.65, 1.0);
  bikeBody.add(tailMesh);

  // Tail spoiler / wings
  const tailWingGeo = new THREE.BoxGeometry(0.26, 0.015, 0.1);
  const tailWing = new THREE.Mesh(tailWingGeo, carbonMat);
  tailWing.position.set(0, 0.5, -0.72);
  tailWing.rotation.x = -0.18;
  bikeBody.add(tailWing);

  const brakeLight = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 0.025), brakeLightMat);
  brakeLight.name = 'rear-brake-light';
  brakeLight.position.set(0, 0.43, -0.83);
  bikeBody.add(brakeLight);

  // Number Plate Front & Rear
  const numberTex = createNumberTexture(team.number, team.numberColor, team.color);
  const numberMat = new THREE.MeshBasicMaterial({ map: numberTex, transparent: true });
  const sponsorTex = createSponsorDecalTexture(team);
  const sponsorMat = new THREE.MeshBasicMaterial({ map: sponsorTex, side: THREE.DoubleSide, toneMapped: false });
  for (const side of [-1, 1]) {
    const sponsorDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.11), sponsorMat);
    sponsorDecal.position.set(side * 0.303, 0.2, 0.10);
    sponsorDecal.rotation.y = side * Math.PI / 2;
    bikeBody.add(sponsorDecal);

    const sideNumber = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.105), numberMat);
    sideNumber.position.set(side * 0.296, 0.28, 0.42);
    sideNumber.rotation.y = side * Math.PI / 2;
    bikeBody.add(sideNumber);
  }

  const radiatorSlotGeo = new THREE.BoxGeometry(0.075, 0.012, 0.004);
  for (const side of [-1, 1]) {
    for (let slot = 0; slot < 4; slot++) {
      const radiatorSlot = new THREE.Mesh(radiatorSlotGeo, carbonMat);
      radiatorSlot.position.set(side * 0.296, -0.015 + slot * 0.032, -0.19);
      radiatorSlot.rotation.y = side * Math.PI / 2;
      bikeBody.add(radiatorSlot);
    }
  }

  const numberGeo = new THREE.PlaneGeometry(0.18, 0.14);
  const frontNum = new THREE.Mesh(numberGeo, numberMat);
  frontNum.position.set(0, 0.50, 0.67);
  frontNum.rotation.x = -0.4;
  bikeBody.add(frontNum);

  // 5. EXHAUST SYSTEM
  // Side Akrapovic Titanium Silencer
  const exhaustGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.45, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustMesh = new THREE.Mesh(exhaustGeo, exhaustMat);
  exhaustMesh.position.set(0.285, 0.10, -0.42);
  exhaustMesh.rotation.set(0.22, -0.12, 0.05);
  bikeBody.add(exhaustMesh);

  // Tail underseat exhaust tip
  const tailExhaustGeo = new THREE.CylinderGeometry(0.025, 0.03, 0.15, 10);
  tailExhaustGeo.rotateX(Math.PI / 2);
  const tailExhaust = new THREE.Mesh(tailExhaustGeo, exhaustMat);
  tailExhaust.position.set(0, 0.42, -0.82);
  bikeBody.add(tailExhaust);

  // 6. FRONT FORK & STEERING ASSEMBLY
  const steerAssembly = new THREE.Group();
  steerAssembly.position.set(0, steerAssemblyYOffset, frontWheelCenterZ - frontWheelYOffset * Math.sin(forkRake));
  steerAssembly.rotation.x = forkRake; // Rake angle ~22°
  bikeBody.add(steerAssembly);

  // Fork tubes (Golden upside-down Ohlins)
  const forkTubeGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.55, 10);
  const leftFork = new THREE.Mesh(forkTubeGeo, goldForkMat);
  leftFork.position.set(0.1, -0.18, 0);
  steerAssembly.add(leftFork);

  const rightFork = new THREE.Mesh(forkTubeGeo, goldForkMat);
  rightFork.position.set(-0.1, -0.18, 0);
  steerAssembly.add(rightFork);

  // Handlebars / Clip-ons
  const barGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.48, 8);
  barGeo.rotateZ(Math.PI / 2);
  const barMesh = new THREE.Mesh(barGeo, carbonMat);
  barMesh.position.set(0, 0.12, -0.02);
  steerAssembly.add(barMesh);

  // TFT Dash screen
  const dashGeo = new THREE.BoxGeometry(0.12, 0.07, 0.02);
  const dashMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
  const dashMesh = new THREE.Mesh(dashGeo, dashMat);
  dashMesh.position.set(0, 0.14, -0.05);
  dashMesh.rotation.x = -0.6;
  steerAssembly.add(dashMesh);

  // 7. FRONT WHEEL
  const frontWheelGroup = new THREE.Group();
  frontWheelGroup.position.set(0, frontWheelYOffset, 0);
  frontWheelGroup.rotation.x = -forkRake;
  steerAssembly.add(frontWheelGroup);
  const frontWheelSpinGroup = new THREE.Group();
  frontWheelGroup.add(frontWheelSpinGroup);

  const frontTireGeo = buildTireGeometry(frontTireProfile, 16, 32);
  const frontTire = new THREE.Mesh(frontTireGeo, tireMat);
  frontTire.rotation.y = Math.PI / 2;
  frontWheelSpinGroup.add(frontTire);
  if (selectedTire === 'rain') {
    const frontRainTread = new THREE.Mesh(
      buildRainTreadGeometry(frontTireProfile.majorRadius, frontTireProfile.tubeRadius, 24, frontTireProfile.axialScale),
      rainGrooveMat
    );
    frontRainTread.rotation.y = Math.PI / 2;
    frontWheelSpinGroup.add(frontRainTread);
  }

  // 17-inch front rim, with a plausible race wheel width.
  const rimRadius = MOTOGP_BIKE_DIMENSIONS.rimDiameter * 0.5;
  const rimGeo = new THREE.CylinderGeometry(rimRadius, rimRadius, 0.10, 16);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  frontWheelSpinGroup.add(rimMesh);
  frontWheelSpinGroup.add(createSpokeSet(rimRadius, 0.10, spokeMat, 10));
  const frontHub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.12, 16).rotateZ(Math.PI / 2),
    rimMat
  );
  frontWheelSpinGroup.add(frontHub);

  // Dual Brembo front brake discs
  const discGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.01, 16);
  discGeo.rotateZ(Math.PI / 2);
  const leftDisc = new THREE.Mesh(discGeo, brakeDiscMat);
  leftDisc.position.x = 0.065;
  frontWheelSpinGroup.add(leftDisc);

  const rightDisc = new THREE.Mesh(discGeo, brakeDiscMat);
  rightDisc.position.x = -0.065;
  frontWheelSpinGroup.add(rightDisc);

  // Brembo brake calipers
  const caliperGeo = new THREE.BoxGeometry(0.035, 0.09, 0.07);
  const leftCaliper = new THREE.Mesh(caliperGeo, brakeCaliperMat);
  leftCaliper.name = 'front-caliper-left';
  leftCaliper.position.set(0.085, 0.07, -0.12);
  frontWheelGroup.add(leftCaliper);

  const rightCaliper = new THREE.Mesh(caliperGeo, brakeCaliperMat);
  rightCaliper.name = 'front-caliper-right';
  rightCaliper.position.set(-0.085, 0.07, -0.12);
  frontWheelGroup.add(rightCaliper);

  // 8. REAR SWINGARM & REAR WHEEL
  const swingarmGroup = new THREE.Group();
  swingarmGroup.position.set(0, swingarmYOffset, rearSwingarmZ);
  bikeBody.add(swingarmGroup);

  const swingarmGeo = new THREE.BoxGeometry(0.26, 0.06, 0.62);
  const swingarmMesh = new THREE.Mesh(swingarmGeo, carbonMat);
  swingarmMesh.position.set(0, -0.08, -0.32);
  swingarmMesh.rotation.x = -0.14;
  swingarmGroup.add(swingarmMesh);

  // Rear Mono-shock
  const shockGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.22, 10);
  const shockMat = new THREE.MeshStandardMaterial({ color: 0xffd700, roughness: 0.3, metalness: 0.8 });
  const shockMesh = new THREE.Mesh(shockGeo, shockMat);
  shockMesh.position.set(0, 0.04, -0.12);
  shockMesh.rotation.x = 0.45;
  swingarmGroup.add(shockMesh);

  // Rear Wheel
  const rearWheelGroup = new THREE.Group();
  rearWheelGroup.position.set(0, rearWheelYOffset, rearWheelZ);
  swingarmGroup.add(rearWheelGroup);

  const rearTireGeo = buildTireGeometry(rearTireProfile, 16, 32);
  const rearTire = new THREE.Mesh(rearTireGeo, tireMat);
  rearTire.rotation.y = Math.PI / 2;
  rearWheelGroup.add(rearTire);
  if (selectedTire === 'rain') {
    const rearRainTread = new THREE.Mesh(
      buildRainTreadGeometry(rearTireProfile.majorRadius, rearTireProfile.tubeRadius, 28, rearTireProfile.axialScale),
      rainGrooveMat
    );
    rearRainTread.rotation.y = Math.PI / 2;
    rearWheelGroup.add(rearRainTread);
  }

  const rearRimGeo = new THREE.CylinderGeometry(rimRadius, rimRadius, 0.16, 16);
  rearRimGeo.rotateZ(Math.PI / 2);
  const rearRim = new THREE.Mesh(rearRimGeo, rimMat);
  rearWheelGroup.add(rearRim);
  rearWheelGroup.add(createSpokeSet(rimRadius, 0.16, spokeMat, 12));
  const rearHubGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.18, 16);
  rearHubGeo.rotateZ(Math.PI / 2);
  rearWheelGroup.add(new THREE.Mesh(rearHubGeo, rimMat));

  // Rear Sprocket
  const sprocketGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.015, 16);
  sprocketGeo.rotateZ(Math.PI / 2);
  const sprocketMesh = new THREE.Mesh(sprocketGeo, goldForkMat);
  sprocketMesh.position.x = 0.09;
  rearWheelGroup.add(sprocketMesh);

  // 9. Rider rig: a 1:1-sized adult tucked over the tank with arms reaching the real grips.
  const riderGroup = new THREE.Group();
  riderGroup.name = `rider_${team.number}`;
  riderGroup.position.set(0, 0.42, -0.08);
  riderGroup.userData.dimensionsMeters = { ...MOTOGP_RIDER_DIMENSIONS };
  riderGroup.userData.pose = 'race-tuck';
  bikeBody.add(riderGroup);

  const suitMat = new THREE.MeshPhysicalMaterial({
    color: suitColor,
    roughness: 0.52,
    metalness: 0.04,
    clearcoat: 0.36,
    clearcoatRoughness: 0.38
  });
  const suitAccentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.48,
    metalness: 0.08
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x171a1e,
    roughness: 0.38,
    metalness: 0.22
  });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: createHelmetGraphicsTexture(team),
    roughness: 0.2,
    metalness: 0.16,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x101820,
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.92,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    side: THREE.DoubleSide
  });

  // Pelvis rests on the saddle; articulated legs fold around the tank and rearsets.
  const pelvisGeo = new THREE.SphereGeometry(1, 16, 12);
  pelvisGeo.scale(0.18, 0.12, 0.22);
  const pelvisMesh = new THREE.Mesh(pelvisGeo, suitMat);
  pelvisMesh.position.set(0, -0.015, -0.025);
  pelvisMesh.castShadow = true;
  riderGroup.add(pelvisMesh);

  const torsoGroup = new THREE.Group();
  torsoGroup.name = 'rider-torso-pivot';
  torsoGroup.position.set(0, 0.015, 0.015);
  torsoGroup.rotation.x = 0.68;
  riderGroup.add(torsoGroup);

  const torsoGeo = new THREE.CapsuleGeometry(0.155, MOTOGP_RIDER_DIMENSIONS.torsoLength - 0.31, 6, 14);
  const torsoMesh = new THREE.Mesh(torsoGeo, suitMat);
  torsoMesh.name = 'rider-torso-0.54m';
  torsoMesh.position.set(0, MOTOGP_RIDER_DIMENSIONS.torsoLength * 0.5, 0.005);
  torsoMesh.castShadow = true;
  torsoGroup.add(torsoMesh);

  // Chest protector, speed hump, and shaped shoulder armor follow the torso's tuck angle.
  const chestProtector = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), armorMat);
  chestProtector.scale.set(0.145, 0.15, 0.045);
  chestProtector.position.set(0, 0.30, 0.139);
  chestProtector.castShadow = true;
  torsoGroup.add(chestProtector);

  const chestNumber = new THREE.Mesh(
    new THREE.PlaneGeometry(0.14, 0.12),
    new THREE.MeshBasicMaterial({ map: numberTex, transparent: true, side: THREE.DoubleSide })
  );
  chestNumber.position.set(0, 0.30, 0.184);
  torsoGroup.add(chestNumber);

  const humpGeo = new THREE.CapsuleGeometry(0.085, 0.22, 5, 10);
  const humpMesh = new THREE.Mesh(humpGeo, carbonMat);
  humpMesh.position.set(0, 0.30, -0.12);
  humpMesh.rotation.x = -0.18;
  torsoGroup.add(humpMesh);

  const shoulderGeo = new THREE.SphereGeometry(1, 14, 10);
  shoulderGeo.scale(0.105, 0.11, 0.14);
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Mesh(shoulderGeo, armorMat);
    shoulder.position.set(side * MOTOGP_RIDER_DIMENSIONS.shoulderWidth * 0.5, 0.455, 0.015);
    shoulder.castShadow = true;
    torsoGroup.add(shoulder);

    const shoulderStripe = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), suitAccentMat);
    shoulderStripe.scale.set(0.045, 0.08, 0.12);
    shoulderStripe.position.set(side * 0.205, 0.47, 0.08);
    torsoGroup.add(shoulderStripe);
  }

  // Neck and full-size 28 cm helmet, with a curved visor rather than a block-shaped faceplate.
  const neckMesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.03, Math.max(0.001, MOTOGP_RIDER_DIMENSIONS.neckLength - 0.06), 4, 10),
    suitMat
  );
  neckMesh.position.set(0, MOTOGP_RIDER_DIMENSIONS.torsoLength + 0.015, 0.005);
  torsoGroup.add(neckMesh);

  const headGroup = new THREE.Group();
  headGroup.name = 'rider-helmet-pivot';
  headGroup.position.set(0, MOTOGP_RIDER_DIMENSIONS.torsoLength + 0.045, 0.025);
  headGroup.rotation.x = -0.24;
  torsoGroup.add(headGroup);

  const helmetGeo = new THREE.SphereGeometry(0.14, 24, 18);
  helmetGeo.scale(0.78, 1.0, 0.98);
  const helmetMesh = new THREE.Mesh(helmetGeo, helmetMat);
  helmetMesh.name = 'helmet-0.28m';
  helmetMesh.castShadow = true;
  helmetMesh.receiveShadow = true;
  headGroup.add(helmetMesh);

  const chinGeo = new THREE.SphereGeometry(0.102, 16, 12);
  chinGeo.scale(0.88, 0.64, 0.92);
  const chin = new THREE.Mesh(chinGeo, helmetMat);
  chin.position.set(0, -0.065, 0.066);
  headGroup.add(chin);

  const visorGeo = new THREE.SphereGeometry(0.143, 24, 16, 0.82, 1.50, 0.88, 0.78);
  const visorMesh = new THREE.Mesh(visorGeo, visorMat);
  visorMesh.position.z = 0.001;
  headGroup.add(visorMesh);

  const crownStripe = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, 0.19), suitAccentMat);
  crownStripe.position.set(0, 0.135, -0.018);
  crownStripe.rotation.x = -0.12;
  headGroup.add(crownStripe);

  // Real-length upper arms and forearms, articulated every frame to the steering grips.
  const upperArms = [];
  const forearms = [];
  const gloves = [];
  const cuffs = [];
  for (const side of [-1, 1]) {
    upperArms.push(createLimbSegment(
      MOTOGP_RIDER_DIMENSIONS.upperArmLength, 0.058, suitMat, `upper-arm-${side}`, riderGroup
    ));
    forearms.push(createLimbSegment(
      MOTOGP_RIDER_DIMENSIONS.forearmLength, 0.052, suitMat, `forearm-${side}`, riderGroup
    ));
    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.085, 0.14), armorMat);
    glove.name = `racing-glove-${side}`;
    glove.castShadow = true;
    riderGroup.add(glove);
    gloves.push(glove);

    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.10, 10), suitAccentMat);
    riderGroup.add(cuff);
    cuffs.push(cuff);
  }

  // Real-length thighs and shins, boots and knee sliders. The inside knee moves out on lean.
  const upperLegs = [];
  const lowerLegs = [];
  const kneePads = [];
  const boots = [];
  const kneeSliders = [];
  const bootGeo = new THREE.BoxGeometry(0.14, 0.16, MOTOGP_RIDER_DIMENSIONS.bootLength);
  for (const side of [-1, 1]) {
    upperLegs.push(createLimbSegment(
      MOTOGP_RIDER_DIMENSIONS.thighLength, 0.083, suitMat, `thigh-${side}`, riderGroup
    ));
    lowerLegs.push(createLimbSegment(
      MOTOGP_RIDER_DIMENSIONS.shinLength, 0.060, suitMat, `shin-${side}`, riderGroup
    ));

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), armorMat);
    kneePad.scale.set(0.075, 0.065, 0.085);
    kneePad.castShadow = true;
    riderGroup.add(kneePad);
    kneePads.push(kneePad);

    const boot = new THREE.Mesh(bootGeo, armorMat);
    boot.castShadow = true;
    riderGroup.add(boot);
    boots.push(boot);

    const slider = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), suitAccentMat);
    slider.scale.set(1.15, 0.72, 0.9);
    riderGroup.add(slider);
    kneeSliders.push(slider);
  }

  const frontAirIntakeShape = new THREE.Shape();
  frontAirIntakeShape.moveTo(-0.067, 0.016);
  frontAirIntakeShape.lineTo(-0.045, 0.040);
  frontAirIntakeShape.lineTo(0.045, 0.040);
  frontAirIntakeShape.lineTo(0.067, 0.016);
  frontAirIntakeShape.lineTo(0.038, -0.026);
  frontAirIntakeShape.lineTo(-0.038, -0.026);
  frontAirIntakeShape.closePath();
  const intake = new THREE.Mesh(
    new THREE.ShapeGeometry(frontAirIntakeShape),
    new THREE.MeshBasicMaterial({ color: 0x080a0d, side: THREE.DoubleSide })
  );
  intake.name = 'front-ram-air-intake';
  intake.position.set(0, 0.52, noseTipZ - 0.10);
  bikeBody.add(intake);

  const poseRiderArms = () => {
    const inverseRiderRotation = riderGroup.quaternion.clone().invert();
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const localGrip = new THREE.Vector3(side * 0.205, 0.12, -0.02)
        .applyQuaternion(steerAssembly.quaternion)
        .add(steerAssembly.position)
        .sub(riderGroup.position)
        .applyQuaternion(inverseRiderRotation);
      const shoulder = new THREE.Vector3(side * MOTOGP_RIDER_DIMENSIONS.shoulderWidth * 0.5, 0.455, 0.015)
        .applyQuaternion(torsoGroup.quaternion)
        .add(torsoGroup.position);
      const elbow = findElbowPoint(
        shoulder,
        localGrip,
        MOTOGP_RIDER_DIMENSIONS.upperArmLength,
        MOTOGP_RIDER_DIMENSIONS.forearmLength,
        side
      );
      poseLimbSegment(upperArms[index], shoulder, elbow);
      poseLimbSegment(forearms[index], elbow, localGrip);
      gloves[index].position.copy(localGrip);
      gloves[index].quaternion.copy(steerAssembly.quaternion);
      cuffs[index].position.copy(localGrip).lerp(elbow, 0.16);
      cuffs[index].quaternion.copy(forearms[index].quaternion);
    }
  };

  const poseRiderLegs = (leanNorm = 0, brake = 0, speedKmh = 0) => {
    const absLean = Math.abs(leanNorm);
    const footOutSide = leanNorm > 0 ? 1 : -1;
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const footOut = brake > 0.65 && speedKmh > 35 && side === footOutSide ? 1 : 0;
      const hip = new THREE.Vector3(side * 0.12, -0.035, -0.035);
      const thighDx = side * (0.14 + absLean * 0.10);
      const thighDy = -0.115;
      const thighDz = Math.sqrt(Math.max(0.01,
        MOTOGP_RIDER_DIMENSIONS.thighLength ** 2 - thighDx ** 2 - thighDy ** 2));
      const knee = hip.clone().add(new THREE.Vector3(thighDx, thighDy, thighDz));
      const shinOffset = new THREE.Vector3(-side * 0.12, -0.11, 0).setZ(
        -Math.sqrt(Math.max(0.01,
          MOTOGP_RIDER_DIMENSIONS.shinLength ** 2 - 0.12 ** 2 - 0.11 ** 2))
      );
      if (footOut) shinOffset.applyAxisAngle(UP_AXIS, -side * 0.45);
      const ankle = knee.clone().add(shinOffset);
      const bootCenter = ankle.clone().add(new THREE.Vector3(0, -0.025, -0.075));

      poseLimbSegment(upperLegs[index], hip, knee);
      poseLimbSegment(lowerLegs[index], knee, ankle);
      kneePads[index].position.copy(knee);
      kneePads[index].position.x += side * 0.015;
      kneeSliders[index].position.copy(kneePads[index].position);
      kneeSliders[index].position.x += side * 0.015;
      boots[index].position.copy(bootCenter);
      boots[index].rotation.y = side * footOut * 0.16;
      boots[index].rotation.x = 0.08;
    }
  };

  torsoGroup.rotation.x = 0.68;
  poseRiderArms();
  poseRiderLegs();

  // Sparks particle system for knee slider dragging
  const sparkGeo = new THREE.BufferGeometry();
  const sparkCount = 18;
  const sparkPositions = new Float32Array(sparkCount * 3);
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparkMat = new THREE.PointsMaterial({
    color: 0xffaa22,
    size: 0.08,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.visible = false;
  root.add(sparkPoints);

  // Separate, deterministic particle buffers make a fall readable without external textures.
  const crashSparkCount = 38;
  const crashSparkGeometry = new THREE.BufferGeometry();
  crashSparkGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(crashSparkCount * 3), 3));
  const crashSparkMaterial = new THREE.PointsMaterial({
    color: 0xffc34d,
    size: 0.12,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const crashSparks = new THREE.Points(crashSparkGeometry, crashSparkMaterial);
  crashSparks.name = 'crash-sparks';
  crashSparks.visible = false;
  root.add(crashSparks);

  const crashDustCount = 22;
  const crashDustGeometry = new THREE.BufferGeometry();
  crashDustGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(crashDustCount * 3), 3));
  const crashDustMaterial = new THREE.PointsMaterial({
    color: 0x85888a,
    size: 0.26,
    transparent: true,
    opacity: 0.28,
    depthWrite: false
  });
  const crashDust = new THREE.Points(crashDustGeometry, crashDustMaterial);
  crashDust.name = 'crash-dust';
  crashDust.visible = false;
  root.add(crashDust);

  const crashSeeds = Array.from({ length: Math.max(crashSparkCount, crashDustCount) }, () => ({
    angle: Math.random() * Math.PI * 2,
    speed: 0.65 + Math.random() * 1.75,
    delay: Math.random() * 0.16,
    height: 0.03 + Math.random() * 0.28
  }));

  return {
    root,
    bikeBody,
    steerAssembly,
    frontWheelGroup,
    frontWheelSpinGroup,
    rearWheelGroup,
    riderGroup,
    torsoGroup,
    headGroup,
    upperArms,
    forearms,
    upperLegs,
    lowerLegs,
    sparkPoints,
    crashSparks,
    crashDust,
    brakeLightMat,
    team,
    isPlayer,
    currentLean: 0,
    currentPitch: 0,
    currentTuckAngle: 0.68,
    wheelRot: 0,
    crashAnimation: { active: false, recovering: false, elapsed: 0, recoveryElapsed: 0, side: 1 },

    startCrash(side = 1) {
      this.crashAnimation = {
        active: true,
        recovering: false,
        elapsed: 0,
        recoveryElapsed: 0,
        side: Math.sign(side) || 1
      };
      this.crashSparks.visible = true;
      this.crashDust.visible = true;
    },

    updateCrashParticles(elapsed, side) {
      const sparkPositions = this.crashSparks.geometry.attributes.position.array;
      const dustPositions = this.crashDust.geometry.attributes.position.array;
      for (let i = 0; i < crashSparkCount; i++) {
        const seed = crashSeeds[i];
        const age = elapsed - seed.delay;
        if (age < 0 || age > 0.86) {
          sparkPositions[i * 3] = 0;
          sparkPositions[i * 3 + 1] = 0;
          sparkPositions[i * 3 + 2] = 0;
          continue;
        }
        const distance = seed.speed * age;
        sparkPositions[i * 3] = side * (0.34 + Math.cos(seed.angle) * distance);
        sparkPositions[i * 3 + 1] = 0.035 + seed.height * 0.28 + Math.sin(seed.angle) * distance * 0.34 - age * 0.12;
        sparkPositions[i * 3 + 2] = -0.18 + Math.sin(seed.angle) * distance;
      }
      for (let i = 0; i < crashDustCount; i++) {
        const seed = crashSeeds[i];
        const age = elapsed - seed.delay * 1.5;
        if (age < 0 || age > 1.2) {
          dustPositions[i * 3] = 0;
          dustPositions[i * 3 + 1] = 0;
          dustPositions[i * 3 + 2] = 0;
          continue;
        }
        const spread = seed.speed * age * 0.42;
        dustPositions[i * 3] = side * (0.28 + Math.cos(seed.angle) * spread);
        dustPositions[i * 3 + 1] = 0.04 + seed.height + age * 0.16;
        dustPositions[i * 3 + 2] = -0.22 + Math.sin(seed.angle) * spread;
      }
      this.crashSparks.geometry.attributes.position.needsUpdate = true;
      this.crashDust.geometry.attributes.position.needsUpdate = true;
      this.crashSparks.material.opacity = THREE.MathUtils.clamp(1 - elapsed / 0.86, 0, 0.95);
      this.crashDust.material.opacity = THREE.MathUtils.clamp((1 - elapsed / 1.2) * 0.32, 0, 0.32);
      this.crashSparks.visible = elapsed < 0.86;
      this.crashDust.visible = elapsed < 1.2;
    },

    updateCrashAnimation(dt, physics) {
      const animation = this.crashAnimation;
      if (!animation.active || !physics) return false;
      const step = THREE.MathUtils.clamp(Number(dt) || 0.016, 0, 0.1);
      const side = animation.side;
      const yaw = physics.yaw;
      const lateralX = Math.cos(yaw) * side;
      const lateralZ = -Math.sin(yaw) * side;
      const forwardX = Math.sin(yaw);
      const forwardZ = Math.cos(yaw);

      if (physics.crashed) {
        animation.recovering = false;
        animation.recoveryElapsed = 0;
        animation.elapsed += step;
        const fall = THREE.MathUtils.smoothstep(animation.elapsed, 0, 0.38);
        const slide = THREE.MathUtils.smoothstep(animation.elapsed, 0.04, 0.78);
        const wobble = Math.sin(animation.elapsed * 24) * Math.exp(-animation.elapsed * 2.8);
        const slideDistance = 2.15 * slide;
        const forwardSlide = -0.62 * slide;
        this.root.position.set(
          physics.pos.x + lateralX * slideDistance + forwardX * forwardSlide,
          physics.pos.y + 0.035 + Math.abs(wobble) * 0.035,
          physics.pos.z + lateralZ * slideDistance + forwardZ * forwardSlide
        );
        this.bikeBody.rotation.z = -side * (1.43 + 0.11 * fall + wobble * 0.025);
        this.bikeBody.rotation.x = this.currentPitch + side * 0.11 * Math.exp(-animation.elapsed * 5);
        this.riderGroup.position.set(side * (0.12 + 0.16 * fall), 0.42 - 0.17 * fall, -0.08 - 0.11 * fall);
        this.riderGroup.rotation.z = side * (0.12 + 0.24 * fall);
        this.torsoGroup.rotation.x = this.currentTuckAngle + 0.22 * fall;
        this.headGroup.rotation.z = -side * 0.08 * fall;
        this.updateCrashParticles(animation.elapsed, side);
        return true;
      }

      if (!animation.recovering) {
        animation.recovering = true;
        animation.recoveryElapsed = 0;
      }
      animation.recoveryElapsed += step;
      const blend = 1 - THREE.MathUtils.smoothstep(animation.recoveryElapsed, 0, 0.48);
      if (blend <= 0) {
        animation.active = false;
        this.root.position.copy(physics.pos);
        this.bikeBody.rotation.set(this.currentPitch, 0, 0);
        this.riderGroup.position.set(0, 0.42, -0.08);
        this.riderGroup.rotation.set(0, 0, 0);
        this.torsoGroup.rotation.set(this.currentTuckAngle, 0, 0);
        this.headGroup.rotation.z = 0;
        this.crashSparks.visible = false;
        this.crashDust.visible = false;
        return false;
      }

      const slideDistance = 2.15 * blend;
      const forwardSlide = -0.62 * blend;
      this.root.position.set(
        physics.pos.x + lateralX * slideDistance + forwardX * forwardSlide,
        physics.pos.y + 0.035 * blend,
        physics.pos.z + lateralZ * slideDistance + forwardZ * forwardSlide
      );
      this.bikeBody.rotation.z = -side * 1.54 * blend;
      this.bikeBody.rotation.x = this.currentPitch;
      this.riderGroup.position.set(side * 0.28 * blend, 0.42 - 0.17 * blend, -0.08 - 0.11 * blend);
      this.riderGroup.rotation.z = side * 0.36 * blend;
      this.torsoGroup.rotation.x = this.currentTuckAngle + 0.22 * blend;
      this.headGroup.rotation.z = -side * 0.08 * blend;
      this.crashSparks.visible = false;
      this.crashDust.visible = false;
      return true;
    },

    update(leanAngleRad, steerAngleRad, speedKmh, throttle, brake, isSparking = false) {
      // 1. Roll / Lean angle for bike and rider
      this.bikeBody.rotation.z = -leanAngleRad;

      // 2. Front wheel steering
      this.steerAssembly.rotation.y = steerAngleRad * 0.4;

      // 3. Wheel rotation proportional to forward speed
      const rearTireRadius = MOTOGP_BIKE_DIMENSIONS.rearTireDiameter * 0.5;
      const rotDelta = (speedKmh / 3.6) * 0.016 / rearTireRadius; // v = w * r
      this.wheelRot += rotDelta;
      this.frontWheelSpinGroup.rotation.x = this.wheelRot;
      this.rearWheelGroup.rotation.x = this.wheelRot;

      // 4. Suspension dive on braking & squat on acceleration
      const pitchTarget = (brake * 0.08) - (throttle * 0.04);
      this.currentPitch += (pitchTarget - this.currentPitch) * 0.15;
      this.bikeBody.rotation.x = this.currentPitch;
      this.brakeLightMat.emissiveIntensity = brake > 0.18 ? 2.4 : 0.35;

      // 5. The rider hangs farther inside the turn, counter-steadying the helmet and torso.
      const leanNorm = Math.max(-1, Math.min(1, leanAngleRad / 1.15));
      this.riderGroup.position.x = leanNorm * 0.16;
      this.riderGroup.rotation.z = leanNorm * 0.16;
      this.torsoGroup.rotation.z = -leanNorm * 0.045;
      this.headGroup.rotation.z = -leanNorm * 0.075;

      // 6. Ease between a compact aero tuck and the more upright braking posture.
      const tuckTarget = speedKmh > 120 && throttle > 0.4
        ? 0.92
        : (brake > 0.3 ? 0.52 : (speedKmh > 35 ? 0.76 : 0.68));
      this.currentTuckAngle += (tuckTarget - this.currentTuckAngle) * 0.14;
      this.torsoGroup.rotation.x = this.currentTuckAngle;
      this.headGroup.rotation.x = -0.22 - Math.min(0.12, speedKmh / 1800);
      poseRiderArms();
      poseRiderLegs(leanNorm, brake, speedKmh);

      // 7. Knee slider sparks when dragging knee on tarmac
      if (isSparking && Math.abs(leanNorm) > 0.7) {
        this.sparkPoints.visible = true;
        const positions = this.sparkPoints.geometry.attributes.position.array;
        const side = leanNorm > 0 ? 1 : -1;
        const originX = side * 0.38;
        const originY = 0.08;
        const originZ = -0.15;
        for (let i = 0; i < sparkCount; i++) {
          positions[i * 3 + 0] = originX + (Math.random() - 0.5) * 0.12;
          positions[i * 3 + 1] = originY + Math.random() * 0.08;
          positions[i * 3 + 2] = originZ - Math.random() * 0.4;
        }
        this.sparkPoints.geometry.attributes.position.needsUpdate = true;
      } else {
        this.sparkPoints.visible = false;
      }
    }
  };
}

// Génère une texture de dossard / numéro de course
function createNumberTexture(num, textColorHex, bgHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Border
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  // Number text with thick outline
  ctx.fillStyle = textColorHex;
  ctx.font = 'bold 120px Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 16;
  ctx.strokeText(num.toString(), canvas.width / 2, canvas.height / 2);
  ctx.fillText(num.toString(), canvas.width / 2, canvas.height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createSponsorDecalTexture(team) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#111317';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = team.color;
  ctx.fillRect(0, 0, 20, canvas.height);
  ctx.fillStyle = team.accentColor;
  ctx.fillRect(canvas.width - 18, 0, 18, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 58px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(team.sponsor || team.name, canvas.width / 2, canvas.height / 2, 450);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createHelmetGraphicsTexture(team) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = team.helmetColor || team.color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = team.accentColor;
  ctx.fillRect(0, 42, canvas.width, 24);
  ctx.fillRect(0, 190, canvas.width, 20);
  ctx.fillStyle = team.color;
  ctx.fillRect(0, 82, canvas.width, 74);
  ctx.fillStyle = team.numberColor || '#ffffff';
  ctx.font = '900 72px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(team.number), canvas.width / 2, 119);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.fillText(team.sponsor || team.name, canvas.width / 2, 224, 460);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
