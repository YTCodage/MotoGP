// Générateur procédural de circuits 3D MotoGP (Le Mans, Mugello, Valencia)
import * as THREE from 'three';

export class Circuit {
  constructor(definition, weatherPreset) {
    this.def = definition;
    this.weather = weatherPreset;
    this.scale = definition.scale || 3.0;
    this.roadWidth = definition.roadWidth || 14.0;
    this.curbWidth = 2.2;
    this.runoffWidth = 6.0;
    this.gravelWidth = 14.0;

    this.group = new THREE.Group();
    this.startLights = [];
    this.rainPoints = null;
    this.roadMaterial = null;
    this.curve = null;
    this.totalLength = 0;
    this.samples = [];
    this.numSamples = 600;

    this.initCurve();
    this.buildTrackGeometry();
    this.buildScenery();
    this.buildStartGantry();
    this.buildPitGarages();
    this.buildGrandstands();
    this.buildBrakeMarkers();
    this.buildSponsorBridges();
    if (this.weather.rain || this.weather.variable) {
      this.buildRainSystem();
    }
  }

  initCurve() {
    // Scale definition points
    const vectors = this.def.points.map(p => {
      return new THREE.Vector3(p[0] * this.scale, p[1] * this.scale, p[2] * this.scale);
    });

    this.curve = new THREE.CatmullRomCurve3(vectors, true, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();

    // Pre-sample evenly spaced points along track
    this.samples = [];
    for (let i = 0; i <= this.numSamples; i++) {
      const u = i / this.numSamples;
      const point = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u).normalize();
      const up = new THREE.Vector3(0, 1, 0);

      // Compute banking and normal vectors
      const binormal = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const normal = new THREE.Vector3().crossVectors(binormal, tangent).normalize();

      // Curvature estimate (angle between previous and next tangent)
      const uNext = Math.min(1, u + 0.01);
      const tNext = this.curve.getTangentAt(uNext).normalize();
      const curvature = tangent.angleTo(tNext) * 100;

      this.samples.push({
        u,
        dist: u * this.totalLength,
        point,
        tangent,
        binormal,
        normal,
        curvature
      });
    }
  }

  buildTrackGeometry() {
    // 1. Asphalt Road Texture
    const roadTexture = this.createRoadTexture();
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTexture,
      roughness: this.weather.rain ? 0.25 : 0.8,
      metalness: this.weather.rain ? 0.4 : 0.05
    });
    this.roadMaterial = roadMat;

    // 2. Curb Texture (Red and White alternating teeth)
    const curbTexture = this.createCurbTexture();
    const curbMat = new THREE.MeshStandardMaterial({
      map: curbTexture,
      roughness: 0.6,
      metalness: 0.1
    });

    // 3. Gravel Texture
    const gravelTexture = this.createGravelTexture();
    const gravelMat = new THREE.MeshStandardMaterial({
      map: gravelTexture,
      roughness: 0.95,
      metalness: 0.05
    });

    // 4. AstroTurf / Runoff Texture
    const runoffMat = new THREE.MeshStandardMaterial({
      color: 0x1d5c22,
      roughness: 0.85,
      metalness: 0.05
    });

    // Build ribbon meshes along sampled points
    const segCount = this.numSamples;
    const roadGeom = new THREE.BufferGeometry();
    const curbGeomL = new THREE.BufferGeometry();
    const curbGeomR = new THREE.BufferGeometry();
    const gravelGeom = new THREE.BufferGeometry();

    const roadVerts = [];
    const roadUVs = [];
    const roadNorms = [];

    const curbLVerts = [];
    const curbLUVs = [];
    const curbRVerts = [];
    const curbRUVs = [];

    const gravelVerts = [];
    const gravelUVs = [];

    const halfW = this.roadWidth * 0.5;
    const curbW = this.curbWidth;
    const gravW = this.gravelWidth;

    for (let i = 0; i < segCount; i++) {
      const s0 = this.samples[i];
      const s1 = this.samples[(i + 1) % segCount];

      const v0_cL = s0.point.clone().addScaledVector(s0.binormal, -halfW);
      const v0_cR = s0.point.clone().addScaledVector(s0.binormal, halfW);
      const v1_cL = s1.point.clone().addScaledVector(s1.binormal, -halfW);
      const v1_cR = s1.point.clone().addScaledVector(s1.binormal, halfW);

      // Road quad (2 triangles)
      roadVerts.push(
        v0_cL.x, v0_cL.y, v0_cL.z,
        v0_cR.x, v0_cR.y, v0_cR.z,
        v1_cL.x, v1_cL.y, v1_cL.z,

        v1_cL.x, v1_cL.y, v1_cL.z,
        v0_cR.x, v0_cR.y, v0_cR.z,
        v1_cR.x, v1_cR.y, v1_cR.z
      );

      const uvU0 = i * 0.5;
      const uvU1 = (i + 1) * 0.5;
      roadUVs.push(
        0, uvU0,
        1, uvU0,
        0, uvU1,

        0, uvU1,
        1, uvU0,
        1, uvU1
      );

      const n0 = s0.normal;
      const n1 = s1.normal;
      roadNorms.push(
        n0.x, n0.y, n0.z,
        n0.x, n0.y, n0.z,
        n1.x, n1.y, n1.z,
        n1.x, n1.y, n1.z,
        n0.x, n0.y, n0.z,
        n1.x, n1.y, n1.z
      );

      // Curbs on corners
      const hasCurb = s0.curvature > 0.4 || s1.curvature > 0.4;
      if (hasCurb) {
        // Left Curb
        const v0_curbL = v0_cL.clone().addScaledVector(s0.binormal, -curbW).add(new THREE.Vector3(0, 0.08, 0));
        const v1_curbL = v1_cL.clone().addScaledVector(s1.binormal, -curbW).add(new THREE.Vector3(0, 0.08, 0));

        curbLVerts.push(
          v0_curbL.x, v0_curbL.y, v0_curbL.z,
          v0_cL.x, v0_cL.y, v0_cL.z,
          v1_curbL.x, v1_curbL.y, v1_curbL.z,

          v1_curbL.x, v1_curbL.y, v1_curbL.z,
          v0_cL.x, v0_cL.y, v0_cL.z,
          v1_cL.x, v1_cL.y, v1_cL.z
        );
        curbLUVs.push(0, uvU0 * 2, 1, uvU0 * 2, 0, uvU1 * 2, 0, uvU1 * 2, 1, uvU0 * 2, 1, uvU1 * 2);

        // Right Curb
        const v0_curbR = v0_cR.clone().addScaledVector(s0.binormal, curbW).add(new THREE.Vector3(0, 0.08, 0));
        const v1_curbR = v1_cR.clone().addScaledVector(s1.binormal, curbW).add(new THREE.Vector3(0, 0.08, 0));

        curbRVerts.push(
          v0_cR.x, v0_cR.y, v0_cR.z,
          v0_curbR.x, v0_curbR.y, v0_curbR.z,
          v1_cR.x, v1_cR.y, v1_cR.z,

          v1_cR.x, v1_cR.y, v1_cR.z,
          v0_curbR.x, v0_curbR.y, v0_curbR.z,
          v1_curbR.x, v1_curbR.y, v1_curbR.z
        );
        curbRUVs.push(0, uvU0 * 2, 1, uvU0 * 2, 0, uvU1 * 2, 0, uvU1 * 2, 1, uvU0 * 2, 1, uvU1 * 2);
      }

      // Gravel Traps on outer zone
      const v0_gL = v0_cL.clone().addScaledVector(s0.binormal, -(curbW + gravW));
      const v1_gL = v1_cL.clone().addScaledVector(s1.binormal, -(curbW + gravW));
      const v0_gR = v0_cR.clone().addScaledVector(s0.binormal, (curbW + gravW));
      const v1_gR = v1_cR.clone().addScaledVector(s1.binormal, (curbW + gravW));

      gravelVerts.push(
        v0_gL.x, v0_gL.y - 0.05, v0_gL.z,
        v0_cL.x, v0_cL.y - 0.05, v0_cL.z,
        v1_gL.x, v1_gL.y - 0.05, v1_gL.z,

        v1_gL.x, v1_gL.y - 0.05, v1_gL.z,
        v0_cL.x, v0_cL.y - 0.05, v0_cL.z,
        v1_cL.x, v1_cL.y - 0.05, v1_cL.z,

        v0_cR.x, v0_cR.y - 0.05, v0_cR.z,
        v0_gR.x, v0_gR.y - 0.05, v0_gR.z,
        v1_cR.x, v1_cR.y - 0.05, v1_cR.z,

        v1_cR.x, v1_cR.y - 0.05, v1_cR.z,
        v0_gR.x, v0_gR.y - 0.05, v0_gR.z,
        v1_gR.x, v1_gR.y - 0.05, v1_gR.z
      );

      gravelUVs.push(
        0, uvU0 * 0.4, 1, uvU0 * 0.4, 0, uvU1 * 0.4,
        0, uvU1 * 0.4, 1, uvU0 * 0.4, 1, uvU1 * 0.4,
        0, uvU0 * 0.4, 1, uvU0 * 0.4, 0, uvU1 * 0.4,
        0, uvU1 * 0.4, 1, uvU0 * 0.4, 1, uvU1 * 0.4
      );
    }

    roadGeom.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
    roadGeom.setAttribute('uv', new THREE.Float32BufferAttribute(roadUVs, 2));
    roadGeom.setAttribute('normal', new THREE.Float32BufferAttribute(roadNorms, 3));
    this.group.add(new THREE.Mesh(roadGeom, roadMat));

    if (curbLVerts.length > 0) {
      curbGeomL.setAttribute('position', new THREE.Float32BufferAttribute(curbLVerts, 3));
      curbGeomL.setAttribute('uv', new THREE.Float32BufferAttribute(curbLUVs, 2));
      curbGeomL.computeVertexNormals();
      this.group.add(new THREE.Mesh(curbGeomL, curbMat));
    }

    if (curbRVerts.length > 0) {
      curbGeomR.setAttribute('position', new THREE.Float32BufferAttribute(curbRVerts, 3));
      curbGeomR.setAttribute('uv', new THREE.Float32BufferAttribute(curbRUVs, 2));
      curbGeomR.computeVertexNormals();
      this.group.add(new THREE.Mesh(curbGeomR, curbMat));
    }

    if (gravelVerts.length > 0) {
      gravelGeom.setAttribute('position', new THREE.Float32BufferAttribute(gravelVerts, 3));
      gravelGeom.setAttribute('uv', new THREE.Float32BufferAttribute(gravelUVs, 2));
      gravelGeom.computeVertexNormals();
      this.group.add(new THREE.Mesh(gravelGeom, gravelMat));
    }

    // Continuous safety walls with alternating red/white panels outside the gravel.
    const barrierPositions = [];
    const barrierColors = [];
    const barrierOffset = halfW + curbW + this.runoffWidth + gravW + 0.8;
    const whiteBarrier = new THREE.Color(0xe8e7e1);
    const redBarrier = new THREE.Color(0xd62828);
    for (let i = 0; i < segCount; i++) {
      const s0 = this.samples[i];
      const s1 = this.samples[i + 1];
      const color = Math.floor(s0.dist / 8) % 2 === 0 ? whiteBarrier : redBarrier;
      for (const side of [-1, 1]) {
        const b0 = s0.point.clone().addScaledVector(s0.binormal, side * barrierOffset);
        const b1 = s1.point.clone().addScaledVector(s1.binormal, side * barrierOffset);
        const bottom0 = [b0.x, b0.y - 1.55, b0.z];
        const top0 = [b0.x, b0.y + 1.1, b0.z];
        const bottom1 = [b1.x, b1.y - 1.55, b1.z];
        const top1 = [b1.x, b1.y + 1.1, b1.z];
        barrierPositions.push(...bottom0, ...bottom1, ...top0, ...top0, ...bottom1, ...top1);
        for (let vertex = 0; vertex < 6; vertex++) {
          barrierColors.push(color.r, color.g, color.b);
        }
      }
    }
    const barrierGeom = new THREE.BufferGeometry();
    barrierGeom.setAttribute('position', new THREE.Float32BufferAttribute(barrierPositions, 3));
    barrierGeom.setAttribute('color', new THREE.Float32BufferAttribute(barrierColors, 3));
    barrierGeom.computeVertexNormals();
    const barrierMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.7,
      metalness: 0.08,
      side: THREE.DoubleSide
    });
    const barrierMesh = new THREE.Mesh(barrierGeom, barrierMat);
    barrierMesh.castShadow = true;
    barrierMesh.receiveShadow = true;
    this.group.add(barrierMesh);
  }

  createRoadTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');

    // Asphalt grey base
    ctx.fillStyle = '#232526';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Fine asphalt grain noise
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const n = (Math.random() - 0.5) * 22;
      data[i] = Math.max(0, Math.min(255, data[i] + n));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n));
    }
    ctx.putImageData(imgData, 0, 0);

    // Only the white edge lines remain: no artificial center stripe or longitudinal lane bands.
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(16, 0, 10, canvas.height);
    ctx.fillRect(canvas.width - 26, 0, 10, canvas.height);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(canvas.width * 0.04, 0, 3, canvas.height);
    ctx.fillRect(canvas.width * 0.96, 0, 3, canvas.height);

    const texture = new THREE.CanvasTexture(canvas);

    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1, 8);
    texture.anisotropy = 8;
    return texture;
  }

  createCurbTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    // Alternating red and white curb stripes
    for (let y = 0; y < canvas.height; y += 64) {
      ctx.fillStyle = '#d32f2f'; // Red
      ctx.fillRect(0, y, canvas.width, 32);
      ctx.fillStyle = '#ffffff'; // White
      ctx.fillRect(0, y + 32, canvas.width, 32);
    }

    // Bevel highlights
    const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.4)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const texture = new THREE.CanvasTexture(canvas);

    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1, 12);
    return texture;
  }

  createGravelTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#a89476'; // Light beige gravel
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Noise pebbles
    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * canvas.width;
      const y = Math.random() * canvas.height;
      const r = 1 + Math.random() * 2.5;
      const shade = Math.floor(130 + Math.random() * 80);
      ctx.fillStyle = `rgb(${shade + 20}, ${shade}, ${shade - 20})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);

    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 16);
    return texture;
  }

  findTrackProjectionXZ(x, z) {
    let minDistSq = Infinity;
    let bestA = this.samples[0];
    let bestB = this.samples[1];
    let bestT = 0;

    for (let i = 0; i < this.numSamples; i++) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      const dx = b.point.x - a.point.x;
      const dz = b.point.z - a.point.z;
      const lengthSq = dx * dx + dz * dz;
      const t = lengthSq > 1e-8
        ? THREE.MathUtils.clamp(((x - a.point.x) * dx + (z - a.point.z) * dz) / lengthSq, 0, 1)
        : 0;
      const nearestX = a.point.x + dx * t;
      const nearestZ = a.point.z + dz * t;
      const offsetX = x - nearestX;
      const offsetZ = z - nearestZ;
      const distSq = offsetX * offsetX + offsetZ * offsetZ;

      if (distSq < minDistSq) {
        minDistSq = distSq;
        bestA = a;
        bestB = b;
        bestT = t;
      }
    }

    const centerPoint = bestA.point.clone().lerp(bestB.point, bestT);
    const tangent = bestA.tangent.clone().lerp(bestB.tangent, bestT).normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
    const distanceToTrack = Math.sqrt(minDistSq);
    const lateralOffset = (x - centerPoint.x) * binormal.x + (z - centerPoint.z) * binormal.z;
    let distOnTrack = bestA.dist + (bestB.dist - bestA.dist) * bestT;
    if (distOnTrack >= this.totalLength) distOnTrack -= this.totalLength;

    return {
      centerPoint,
      tangent,
      binormal,
      curvature: bestA.curvature + (bestB.curvature - bestA.curvature) * bestT,
      distanceToTrack,
      lateralOffset,
      distOnTrack,
      trackElevation: centerPoint.y
    };
  }

  getTerrainHeightAt(x, z, projection = null) {
    const baseHill = Math.sin(x * 0.0023) * Math.cos(z * 0.0021) * 22 +
      Math.sin((x + z) * 0.0045) * 7 + Math.cos(z * 0.006) * 2;
    const naturalGround = Math.max(-10, baseHill - 9);
    const nearest = projection || this.findTrackProjectionXZ(x, z);
    const roadSafeGround = nearest.trackElevation - 1.5;
    const trackClearance = THREE.MathUtils.smoothstep(nearest.distanceToTrack, 42, 185);
    return THREE.MathUtils.lerp(roadSafeGround, naturalGround, trackClearance);
  }

  buildScenery() {
    // Fit the landscape to the selected circuit instead of leaving tracks outside a fixed plane.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.numSamples; i += 3) {
      const point = this.samples[i].point;
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    const width = Math.max(3500, maxX - minX + 1200);
    const depth = Math.max(3500, maxZ - minZ + 1200);
    const segments = 128;
    const terrainGeo = new THREE.PlaneGeometry(width, depth, segments, segments);
    terrainGeo.rotateX(-Math.PI / 2);

    const positions = terrainGeo.attributes.position;
    const colors = new Float32Array(positions.count * 3);
    const groundTint = new THREE.Color(this.def.groundColor || 0x335528);
    const lowlandTint = new THREE.Color(0x263e24);
    const highlandTint = new THREE.Color(0x77745c);
    const vertexColor = new THREE.Color();
    for (let i = 0; i < positions.count; i++) {
      const worldX = positions.getX(i) + centerX;
      const worldZ = positions.getZ(i) + centerZ;
      const height = this.getTerrainHeightAt(worldX, worldZ);
      positions.setY(i, height);

      const altitudeBlend = THREE.MathUtils.smoothstep(height, 3, 20);
      vertexColor.copy(lowlandTint).lerp(groundTint, 0.65).lerp(highlandTint, altitudeBlend * 0.48);
      const noise = 0.93 + 0.07 * Math.sin(worldX * 0.031 + Math.cos(worldZ * 0.027));
      vertexColor.multiplyScalar(noise);
      colors[i * 3] = vertexColor.r;
      colors[i * 3 + 1] = vertexColor.g;
      colors[i * 3 + 2] = vertexColor.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.position.set(centerX, 0, centerZ);
    terrainMesh.receiveShadow = true;
    this.group.add(terrainMesh);

    // Place varied roadside trees along the actual circuit, never on the racing surface.
    const treeGeo = new THREE.ConeGeometry(3.6, 13, 8);
    const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, 4.5, 8);
    const foliageMaterials = [
      new THREE.MeshStandardMaterial({ color: 0x244b23, roughness: 0.88 }),
      new THREE.MeshStandardMaterial({ color: 0x315a2b, roughness: 0.88 }),
      new THREE.MeshStandardMaterial({ color: 0x466a33, roughness: 0.9 })
    ];
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x49321e, roughness: 0.95 });
    const outerTrackEdge = this.roadWidth * 0.5 + this.curbWidth + this.runoffWidth + this.gravelWidth;

    for (let i = 0; i < 300; i++) {
      const sampleIndex = Math.floor(Math.random() * this.numSamples);
      const sample = this.samples[sampleIndex];
      const side = Math.random() < 0.5 ? -1 : 1;
      const offset = outerTrackEdge + 35 + Math.random() * 180;
      const x = sample.point.x + sample.binormal.x * side * offset;
      const z = sample.point.z + sample.binormal.z * side * offset;
      const groundY = this.getTerrainHeightAt(x, z);

      const tree = new THREE.Group();
      tree.position.set(x, groundY, z);
      tree.rotation.y = Math.random() * Math.PI * 2;
      const scale = 0.72 + Math.random() * 0.82;
      tree.scale.set(scale, scale, scale);

      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 2.25;
      tree.add(trunk);

      const foliage = new THREE.Mesh(treeGeo, foliageMaterials[Math.floor(Math.random() * foliageMaterials.length)]);
      foliage.position.y = 8.7;
      tree.add(foliage);
      this.group.add(tree);
    }
  }

  getStartGridSlot(slotIndex) {
    const requestedSlot = Number.isFinite(Number(slotIndex)) ? Math.trunc(Number(slotIndex)) : 0;
    const slot = THREE.MathUtils.clamp(requestedSlot, 0, 7);
    const row = Math.floor(slot / 2);
    const column = slot % 2;
    const lateralOffset = column === 0 ? 2.5 : -2.5;
    const backDistance = slot === 0 ? 0 : row * 10 + 4;
    const startDistance = (this.totalLength - backDistance) % this.totalLength;
    const u = startDistance / this.totalLength;
    const point = this.curve.getPointAt(u);
    const tangent = this.curve.getTangentAt(u).normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
    const normal = new THREE.Vector3().crossVectors(binormal, tangent).normalize();
    const position = point.clone().addScaledVector(binormal, lateralOffset);
    return { slot, row, column, lateralOffset, backDistance, startDistance, point, tangent, binormal, normal, position };
  }

  getStartGridLayout(slotCount = 8) {
    const count = THREE.MathUtils.clamp(Math.trunc(slotCount), 0, 8);
    return Array.from({ length: count }, (_, slot) => this.getStartGridSlot(slot));
  }

  buildStartGridMarkings() {
    const positions = [];
    const lineHalfWidth = 0.055;
    const halfBoxWidth = 1.38;
    const halfBoxLength = 2.25;

    const pushQuad = (a, b, c, d) => {
      positions.push(
        a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z,
        c.x, c.y, c.z, b.x, b.y, b.z, d.x, d.y, d.z
      );
    };

    const addStripe = (start, end, perpendicular, up) => {
      const half = perpendicular.clone().normalize().multiplyScalar(lineHalfWidth);
      const lift = up.clone().multiplyScalar(0.035);
      const a = start.clone().add(half).add(lift);
      const b = end.clone().add(half).add(lift);
      const c = start.clone().sub(half).add(lift);
      const d = end.clone().sub(half).add(lift);
      pushQuad(a, b, c, d);
    };

    for (const slot of this.getStartGridLayout()) {
      const center = slot.position;
      const up = slot.normal;
      const forwardHalf = slot.tangent.clone().multiplyScalar(halfBoxLength);
      const lateralHalf = slot.binormal.clone().multiplyScalar(halfBoxWidth);
      const frontLeft = center.clone().add(forwardHalf).sub(lateralHalf);
      const frontRight = center.clone().add(forwardHalf).add(lateralHalf);
      const backLeft = center.clone().sub(forwardHalf).sub(lateralHalf);
      const backRight = center.clone().sub(forwardHalf).add(lateralHalf);

      addStripe(backLeft, frontLeft, slot.binormal, up);
      addStripe(backRight, frontRight, slot.binormal, up);
      addStripe(backLeft, backRight, slot.tangent, up);
      addStripe(frontLeft, frontRight, slot.tangent, up);

      const labelCanvas = document.createElement('canvas');
      labelCanvas.width = 128;
      labelCanvas.height = 128;
      const ctx = labelCanvas.getContext('2d');
      ctx.fillStyle = 'rgba(10, 12, 14, 0.8)';
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      ctx.strokeRect(5, 5, 118, 118);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 84px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(slot.slot + 1), 64, 66);
      const labelTexture = new THREE.CanvasTexture(labelCanvas);
      labelTexture.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(0.72, 0.72),
        new THREE.MeshBasicMaterial({ map: labelTexture, transparent: true, side: THREE.DoubleSide, depthWrite: false })
      );
      const roadBasis = new THREE.Matrix4().makeBasis(slot.binormal, slot.tangent, slot.normal);
      label.quaternion.setFromRotationMatrix(roadBasis);
      label.position.copy(center).addScaledVector(slot.tangent, 1.45).addScaledVector(up, 0.045);
      this.group.add(label);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const gridMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xf5f5f5, side: THREE.DoubleSide }));
    gridMesh.name = 'start-grid-boxes';
    gridMesh.renderOrder = 2;
    this.group.add(gridMesh);
  }

  buildStartGantry() {
    // Starting grid and Overhead digital gantry at index 0 (Start/Finish)
    const s0 = this.samples[0];
    const gantry = new THREE.Group();
    gantry.position.copy(s0.point);

    const fwd = s0.tangent;
    const up = new THREE.Vector3(0, 1, 0);
    const right = s0.binormal;

    // Checkered line across track
    const checkTex = this.createCheckeredTexture();
    const checkMat = new THREE.MeshBasicMaterial({ map: checkTex });
    const checkGeo = new THREE.PlaneGeometry(this.roadWidth, 1.8);
    checkGeo.rotateX(-Math.PI / 2);
    const checkMesh = new THREE.Mesh(checkGeo, checkMat);
    checkMesh.position.y = 0.02;
    checkMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), fwd);
    this.group.add(checkMesh);
    this.buildStartGridMarkings();

    // Starting Gantry Tower Pillars
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.8, roughness: 0.3 });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.9, roughness: 0.2 });

    const spanW = this.roadWidth + 8;
    const gantryHeight = 7.5;

    // Left Pillar
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, gantryHeight, 0.8), pillarMat);
    leftPillar.position.copy(s0.point).addScaledVector(right, -spanW * 0.5).add(new THREE.Vector3(0, gantryHeight * 0.5, 0));
    this.group.add(leftPillar);

    // Right Pillar
    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, gantryHeight, 0.8), pillarMat);
    rightPillar.position.copy(s0.point).addScaledVector(right, spanW * 0.5).add(new THREE.Vector3(0, gantryHeight * 0.5, 0));
    this.group.add(rightPillar);

    // Cross Beam
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(spanW, 1.2, 1.4), beamMat);
    crossBeam.position.copy(s0.point).add(new THREE.Vector3(0, gantryHeight, 0));
    crossBeam.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), right);
    this.group.add(crossBeam);

    // 5 Official MotoGP Red Starting Lights
    this.startLights = [];
    const lightHousingGeo = new THREE.BoxGeometry(4.0, 0.9, 0.3);
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x050505 });
    const housing = new THREE.Mesh(lightHousingGeo, housingMat);
    housing.position.copy(s0.point).add(new THREE.Vector3(0, gantryHeight - 0.2, 0)).addScaledVector(fwd, -0.8);
    housing.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), right);
    this.group.add(housing);

    const lightGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.08, 16);
    lightGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < 5; i++) {
      const offX = (i - 2) * 0.72;
      const offPos = housing.position.clone().addScaledVector(right, offX).addScaledVector(fwd, -0.16);

      const lightOffMat = new THREE.MeshBasicMaterial({ color: 0x220000 });
      const lightMesh = new THREE.Mesh(lightGeo, lightOffMat);
      lightMesh.position.copy(offPos);
      lightMesh.quaternion.copy(housing.quaternion);
      this.group.add(lightMesh);

      this.startLights.push({
        mesh: lightMesh,
        on: false,
        setOn(active) {
          this.on = active;
          this.mesh.material.color.setHex(active ? 0xff0000 : 0x220000);
        }
      });
    }

    // Sponsor Banner on Gantry
    const bannerTex = this.createSponsorBannerTexture('MOTOGP GRAND PRIX DE FRANCE');
    const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex });
    const bannerMesh = new THREE.Mesh(new THREE.PlaneGeometry(spanW - 2, 1.0), bannerMat);
    bannerMesh.position.copy(s0.point).add(new THREE.Vector3(0, gantryHeight + 0.9, 0)).addScaledVector(fwd, -0.7);
    bannerMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), fwd.clone().negate());
    this.group.add(bannerMesh);
  }

  buildPitGarages() {
    const start = this.samples[0];
    const horizontalForward = new THREE.Vector3(start.tangent.x, 0, start.tangent.z).normalize();
    const pitSide = new THREE.Vector3(start.binormal.x, 0, start.binormal.z).normalize();
    const trackEdge = this.roadWidth * 0.5 + this.curbWidth + this.runoffWidth + this.gravelWidth;
    const pitOffset = trackEdge + 13;
    const center = start.point.clone().addScaledVector(pitSide, pitOffset);
    const groundY = this.getTerrainHeightAt(center.x, center.z);
    const garageRow = new THREE.Group();
    garageRow.name = 'pit-garage-row';
    garageRow.position.set(center.x, groundY, center.z);
    garageRow.rotation.y = Math.atan2(horizontalForward.x, horizontalForward.z);
    garageRow.userData.pitEntryDistance = 0;
    garageRow.userData.sideOffset = pitOffset;

    const width = 18;
    const length = 74;
    const wallHeight = 5.4;
    const concrete = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.86, metalness: 0.08 });
    const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x171a1e, roughness: 0.52, metalness: 0.28 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(width + 1.5, 0.28, length + 2), concrete);
    floor.position.y = 0.14;
    floor.receiveShadow = true;
    garageRow.add(floor);

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, wallHeight, length), concrete);
    backWall.position.set(-width * 0.5, wallHeight * 0.5 + 0.28, 0);
    garageRow.add(backWall);
    for (const z of [-length * 0.5, length * 0.5]) {
      const endWall = new THREE.Mesh(new THREE.BoxGeometry(width, wallHeight, 0.55), concrete);
      endWall.position.set(0, wallHeight * 0.5 + 0.28, z);
      garageRow.add(endWall);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 1, 0.48, length + 1), roofMaterial);
    roof.position.set(0, wallHeight + 0.52, 0);
    roof.castShadow = true;
    garageRow.add(roof);

    const doorColors = [0xd50000, 0x1565c0, 0xffd600, 0xffffff, 0x00a86b, 0x5e35b1, 0xf57c00, 0x263238];
    const bayCount = 8;
    const baySpacing = (length - 4) / bayCount;
    for (let bay = 0; bay < bayCount; bay++) {
      const z = -length * 0.5 + 2 + baySpacing * (bay + 0.5);
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.48, baySpacing - 0.3),
        new THREE.MeshStandardMaterial({ color: doorColors[bay], roughness: 0.45, metalness: 0.22 }));
      fascia.position.set(width * 0.5 - 0.02, wallHeight - 0.2, z);
      garageRow.add(fascia);

      const door = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.7, baySpacing - 0.8), roofMaterial);
      door.name = `pit-garage-door-${bay + 1}`;
      door.position.set(width * 0.5 - 0.04, 2.15, z);
      garageRow.add(door);
      const divider = new THREE.Mesh(new THREE.BoxGeometry(0.38, wallHeight, 0.24), concrete);
      divider.position.set(width * 0.5 - 0.08, wallHeight * 0.5 + 0.28, z + baySpacing * 0.5);
      garageRow.add(divider);
    }

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(15, 1.4),
      new THREE.MeshBasicMaterial({ map: this.createSponsorBannerTexture('MOTOGP · PIT LANE / BOX'), side: THREE.DoubleSide })
    );
    sign.position.set(width * 0.5 + 0.22, wallHeight + 0.95, 0);
    sign.rotation.y = Math.PI / 2;
    garageRow.add(sign);
    this.group.add(garageRow);
  }

  setWeatherState(weatherState) {
    this.weather = { ...this.weather, ...weatherState };
    if (this.roadMaterial) {
      this.roadMaterial.roughness = this.weather.rain ? 0.25 : 0.8;
      this.roadMaterial.metalness = this.weather.rain ? 0.4 : 0.05;
      this.roadMaterial.needsUpdate = true;
    }
    if (this.rainPoints) this.rainPoints.visible = Boolean(this.weather.rain);
  }

  setStartLightsCount(count) {
    // count = 0 to 5 active red lights
    for (let i = 0; i < 5; i++) {
      if (this.startLights[i]) {
        this.startLights[i].setOn(i < count);
      }
    }
  }

  createCheckeredTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const size = 16;
    for (let x = 0; x < canvas.width; x += size) {
      for (let y = 0; y < canvas.height; y += size) {
        ctx.fillStyle = ((x / size + y / size) % 2 === 0) ? '#ffffff' : '#111111';
        ctx.fillRect(x, y, size, size);
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  createSponsorBannerTexture(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    // Gradient background
    const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
    grad.addColorStop(0, '#d50000');
    grad.addColorStop(0.5, '#111111');
    grad.addColorStop(1, '#d50000');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    const texture = new THREE.CanvasTexture(canvas);

    texture.colorSpace = THREE.SRGBColorSpace;

    return texture;
  }

  getGrandstandLayout(count = 20) {
    const roadEdge = this.roadWidth * 0.5 + this.curbWidth + this.runoffWidth + this.gravelWidth;
    return Array.from({ length: count }, (_, index) => {
      const u = (0.025 + (index / count)) % 1;
      const side = index % 2 === 0 ? 1 : -1;
      const point = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
      return { u, side, point, tangent, right, offset: roadEdge + 14 };
    });
  }

  buildGrandstands() {
    // Grandstands and thousands of individually posed fans alternate on both sides of the lap.
    const standMat = new THREE.MeshStandardMaterial({ color: 0x4a5568, roughness: 0.72 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x25272b, roughness: 0.48, metalness: 0.35 });
    const crowdMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
    const crowdPalette = [0xd71920, 0x1261a0, 0xf5ce00, 0xf1f2f3, 0x22252a, 0x16835b, 0x7b2cbf, 0xff7900];
    const bodyGeo = new THREE.CapsuleGeometry(0.17, 0.38, 3, 8);
    const headGeo = new THREE.SphereGeometry(0.14, 10, 8);
    const armGeo = new THREE.CapsuleGeometry(0.045, 0.23, 2, 6);
    const dummy = new THREE.Object3D();
    const suitTint = new THREE.Color();
    const skinTint = new THREE.Color();
    const flagPalette = [0xe10600, 0x1864ab, 0xf6c900, 0xf3f3f3, 0x1d8b57];
    const supportMat = new THREE.MeshStandardMaterial({ color: 0x53575c, roughness: 0.5, metalness: 0.65 });

    this.getGrandstandLayout().forEach(({ u, side, point, tangent, right, offset }, standIndex) => {
      const stand = new THREE.Group();
      stand.position.copy(point).addScaledVector(right, side * offset);
      stand.position.y = this.getTerrainHeightAt(stand.position.x, stand.position.z);
      const along = new THREE.Vector3(tangent.x, 0, tangent.z).normalize().multiplyScalar(side);
      const away = right.clone().multiplyScalar(side);
      stand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, new THREE.Vector3(0, 1, 0), away));

      const rows = 5;
      const columns = 22;
      const standLength = 46;
      for (let row = 0; row < rows; row++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(standLength, 1.05, 3.1), standMat);
        step.position.set(0, row * 1.15 + 0.52, row * 2.65);
        step.castShadow = true;
        step.receiveShadow = true;
        stand.add(step);
      }

      const spectatorCount = rows * columns;
      const spectators = new THREE.InstancedMesh(bodyGeo, crowdMat, spectatorCount);
      const heads = new THREE.InstancedMesh(headGeo, skinMat, spectatorCount);
      const arms = new THREE.InstancedMesh(armGeo, crowdMat, spectatorCount * 2);
      spectators.castShadow = false;
      heads.castShadow = false;
      arms.castShadow = false;
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const index = row * columns + column;
          const x = -standLength * 0.5 + 1.25 + column * 2.15 + (Math.random() - 0.5) * 0.3;
          const y = row * 1.15 + 1.18;
          const z = row * 2.65 + (Math.random() - 0.5) * 0.28;
          const scale = 0.78 + Math.random() * 0.38;
          const cheer = Math.random() < 0.36;

          dummy.position.set(x, y, z);
          dummy.rotation.set((Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.13);
          dummy.scale.set(scale, scale, scale);
          dummy.updateMatrix();
          spectators.setMatrixAt(index, dummy.matrix);
          suitTint.setHex(crowdPalette[Math.floor(Math.random() * crowdPalette.length)]);
          spectators.setColorAt(index, suitTint);

          dummy.position.set(x, y + 0.45, z);
          dummy.rotation.set(0, (Math.random() - 0.5) * 0.2, 0);
          dummy.scale.setScalar(scale);
          dummy.updateMatrix();
          heads.setMatrixAt(index, dummy.matrix);
          skinTint.setHSL(0.055 + Math.random() * 0.04, 0.22 + Math.random() * 0.24, 0.48 + Math.random() * 0.24);
          heads.setColorAt(index, skinTint);

          for (const armSide of [-1, 1]) {
            const armIndex = index * 2 + (armSide > 0 ? 1 : 0);
            dummy.position.set(x + armSide * 0.23, y + (cheer ? 0.48 : 0.12), z);
            dummy.rotation.set((Math.random() - 0.5) * 0.15, 0, cheer ? -armSide * (0.42 + Math.random() * 0.45) : armSide * 0.48);
            dummy.scale.setScalar(scale);
            dummy.updateMatrix();
            arms.setMatrixAt(armIndex, dummy.matrix);
            arms.setColorAt(armIndex, suitTint);
          }
        }
      }
      for (const mesh of [spectators, heads, arms]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      stand.add(spectators, heads, arms);

      // Steel roof, supports, and branded fascia.
      for (const x of [-standLength * 0.5, standLength * 0.5]) {
        const support = new THREE.Mesh(new THREE.BoxGeometry(0.38, 8.8, 0.38), supportMat);
        support.position.set(x, 4.4, 8.5);
        stand.add(support);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(standLength + 3, 0.55, 19), roofMat);
      roof.position.set(0, 9.2, 8.5);
      roof.rotation.x = 0.1;
      roof.castShadow = true;
      stand.add(roof);

      const fasciaText = standIndex === 0 ? this.def.name.toUpperCase() : 'MOTOGP';
      const fascia = new THREE.Mesh(
        new THREE.PlaneGeometry(standLength - 2, 1.3),
        new THREE.MeshBasicMaterial({ map: this.createSponsorBannerTexture(fasciaText), side: THREE.DoubleSide })
      );
      fascia.position.set(0, 8.25, -0.12);
      stand.add(fascia);

      // Color flags and poles add the noisy, festive silhouette of a race weekend.
      for (let flag = 0; flag < 4; flag++) {
        const flagX = -18 + flag * 12;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 5.6, 6), supportMat);
        pole.position.set(flagX, 6.4, 11.4);
        stand.add(pole);
        const flagMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(2.25, 3.1),
          new THREE.MeshBasicMaterial({ color: flagPalette[(standIndex + flag) % flagPalette.length], side: THREE.DoubleSide })
        );
        flagMesh.position.set(flagX + 1.2, 8.3, 11.4);
        flagMesh.rotation.y = 0.1 * (flag % 2 ? 1 : -1);
        stand.add(flagMesh);
      }

      this.group.add(stand);
    });
  }

  buildBrakeMarkers() {
    // 300m, 200m, 100m, 50m distance boards before heavy braking zones
    const brakingDistances = [0.18, 0.48, 0.74];
    const boardMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    brakingDistances.forEach(u => {
      [300, 200, 100, 50].forEach((dist, idx) => {
        const boardU = (u - (dist / this.totalLength) + 1.0) % 1.0;
        const pt = this.curve.getPointAt(boardU);
        const tangent = this.curve.getTangentAt(boardU).normalize();
        const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();

        const boardCanvas = document.createElement('canvas');
        boardCanvas.width = 128;
        boardCanvas.height = 128;
        const bCtx = boardCanvas.getContext('2d');
        bCtx.fillStyle = '#ffffff';
        bCtx.fillRect(0, 0, 128, 128);
        bCtx.strokeStyle = '#000000';
        bCtx.lineWidth = 10;
        bCtx.strokeRect(5, 5, 118, 118);
        bCtx.fillStyle = '#000000';
        bCtx.font = 'bold 58px Arial, sans-serif';
        bCtx.textAlign = 'center';
        bCtx.textBaseline = 'middle';
        bCtx.fillText(dist.toString(), 64, 64);

        const tex = new THREE.CanvasTexture(boardCanvas);

        tex.colorSpace = THREE.SRGBColorSpace;
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshBasicMaterial({ map: tex }));
        mesh.position.copy(pt).addScaledVector(right, (this.roadWidth * 0.5 + 4.5)).add(new THREE.Vector3(0, 1.4, 0));
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent.clone().negate());
        this.group.add(mesh);
      });
    });
  }

  buildSponsorBridges() {
    // Overhead sponsor bridges across the track
    const bridgeLocations = [
      { u: 0.22, sponsor: 'MICHELIN' },
      { u: 0.52, sponsor: 'BREMBO' },
      { u: 0.78, sponsor: 'MOTUL RACING' }
    ];

    bridgeLocations.forEach(item => {
      const pt = this.curve.getPointAt(item.u);
      const tangent = this.curve.getTangentAt(item.u).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();

      const spanW = this.roadWidth + 10;
      const bridgeH = 8.5;

      const g = new THREE.Group();
      g.position.copy(pt);

      const archGeo = new THREE.BoxGeometry(spanW, 2.2, 3.5);
      const archMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3, metalness: 0.7 });
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.y = bridgeH;
      g.add(arch);

      // Sponsor Text
      const tex = this.createSponsorBannerTexture(item.sponsor);
      const bannerGeo = new THREE.PlaneGeometry(spanW - 2, 1.8);
      const bannerFront = new THREE.Mesh(bannerGeo, new THREE.MeshBasicMaterial({ map: tex }));
      bannerFront.position.set(0, bridgeH, -1.8);
      bannerFront.rotation.y = Math.PI;
      g.add(bannerFront);

      const bannerBack = new THREE.Mesh(bannerGeo, new THREE.MeshBasicMaterial({ map: tex }));
      bannerBack.position.set(0, bridgeH, 1.8);
      g.add(bannerBack);

      g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), right);
      this.group.add(g);
    });
  }

  buildRainSystem() {
    // Rain particle system for Wet race
    const rainCount = 4000;
    const rainGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      positions[i * 3 + 0] = (Math.random() - 0.5) * 400;
      positions[i * 3 + 1] = Math.random() * 80;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 400;
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0x99bbdd,
      size: 0.22,
      transparent: true,
      opacity: 0.75
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = Boolean(this.weather.rain);
    this.group.add(this.rainPoints);
  }

  updateRain(playerPos) {
    if (!this.rainPoints || !this.weather.rain) return;
    const pos = this.rainPoints.geometry.attributes.position.array;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i + 1] -= 2.2; // Fall down rapidly
      if (pos[i + 1] < 0) {
        pos[i + 1] = 60 + Math.random() * 20;
        pos[i + 0] = playerPos.x + (Math.random() - 0.5) * 180;
        pos[i + 2] = playerPos.z + (Math.random() - 0.5) * 180;
      }
    }
    this.rainPoints.geometry.attributes.position.needsUpdate = true;
  }

  // Project horizontally so hills cannot make the bike snap to another part of a 3D loop.
  projectPoint(worldPos) {
    const nearest = this.findTrackProjectionXZ(worldPos.x, worldPos.z);
    const u = nearest.distOnTrack / this.totalLength;
    const absLat = Math.abs(nearest.lateralOffset);
    const halfW = this.roadWidth * 0.5;
    let surface = 'tarmac';

    if (absLat < halfW) {
      surface = 'tarmac';
    } else if (absLat < halfW + this.curbWidth) {
      surface = 'curb';
    } else if (absLat < halfW + this.curbWidth + this.runoffWidth) {
      surface = 'runoff';
    } else if (absLat < halfW + this.curbWidth + this.runoffWidth + this.gravelWidth) {
      surface = 'gravel';
    } else {
      surface = 'barrier';
    }

    let sector = 1;
    if (u > 0.66) sector = 3;
    else if (u > 0.33) sector = 2;

    return { ...nearest, u, surface, sector };
  }

  // Target racing line speed based on curvature (used for AI and Racing Line HUD guide)
  getIdealSpeedKmh(u) {
    const idx = Math.floor(u * this.numSamples) % this.numSamples;
    const c = this.samples[idx].curvature;
    if (c < 0.2) return 350; // Straight
    if (c < 0.5) return 260; // Fast sweeper
    if (c < 0.9) return 180; // Medium corner
    if (c < 1.4) return 130; // Chicanes
    return 95; // Hairpin
  }
}
