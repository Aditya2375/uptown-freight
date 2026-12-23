/* ============================================================================
   UPTOWN  —  freight for the town above you
   ----------------------------------------------------------------------------
   The world is a ring. You drive on the inside of it, so the far side of the
   valley hangs directly over your head. Gravity points outward, away from the
   ring's axis, which is the only reason any of this works.

   Speed makes you light: lift = k * v^2, pushing you toward the axis. Past
   about 140 km/h you leave the road, cross the middle of the ring, and come
   down on the ceiling. That is Uptown. That is the delivery.

   Holding SPIN bolts you back down: it cancels lift entirely and doubles grip,
   which is the only way to brake, corner, or abort a bad take-off.

   Three.js r150, no build step, no external assets. Everything below is
   generated: terrain, textures, houses, trees, the truck, the sound.
   ========================================================================== */

(function () {
  'use strict';

  // ---------------------------------------------------------------- config --
  var R          = 96;          // ring radius, metres (inside surface)
  var BAND       = 62;          // half-width of the drivable valley, metres
  var ROAD_HALF  = 7.2;         // road half width
  var G          = 26;          // gravity, outward from the axis, m/s^2
  var LIFT_C     = 0.00067;     // lift: a = C*v^3 toward the axis, per unit mass
  var V_MAX      = 52;          // engine ceiling, m/s (~184 km/h)
  var ACCEL      = 13;
  var BRAKE      = 21;
  var AIR_YAW    = 0.55;        // rad/s you can bend the flight path
  var KICK       = 0.9;         // how hard lightness throws you off the road
  var SPIN_GRIP  = 2.0;         // "you weigh double"

  var GORGE_TH   = 6.90;        // the viaduct, between the depot and the Cut
  var CUT_TH     = 2.05;        // the Cut: a chasm the road stops at
  var GAP_HALF   = 0.26;        // half width of the Cut, radians (~50 m of nothing)
  var ROAD_TH0   = CUT_TH + GAP_HALF + 0.03; // the road runs the long way round...
  var ROAD_TH1   = ROAD_TH0 + Math.PI * 2 - 2 * (GAP_HALF + 0.03); // ...and stops at both lips
  var DEPOT_TH   = -0.62;       // where the run starts, radians
  var UPTOWN_TH  = Math.PI;     // the ceiling. the drop-off.

  // ------------------------------------------------------------- utilities --
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(e0, e1, x) {
    var t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function angDiff(a, b) {
    var d = (a - b) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  // ------------------------------------------------------------------ art --
  var PAL = {
    haze: 0xe8dcc6, grassA: 0xa8b98a, grassB: 0x93a678, grassC: 0xbcc9a2,
    fieldWheat: 0xe2d5ac, fieldOchre: 0xd3c193, fieldPale: 0xccd6b4,
    fieldGreen: 0x8ba36b, fieldRust: 0xc9a97a, rock: 0xb5a894, rockDark: 0x9a8d79,
    water: 0x5f9e9c, waterDeep: 0x3f7d7c, road: 0x6d6a64, roadEdge: 0xcfc4a4,
    wallA: 0xe9dfc8, wallB: 0xe7dcc2, wallC: 0xece1c8, wallD: 0xdfd2b6,
    roofA: 0xc46248, roofB: 0xb2543c, roofC: 0xd47a5a, roofSlate: 0x6b6f74,
    timber: 0x6b5236, leafA: 0x6f8447, leafB: 0x5c7440, leafC: 0x86985a,
    truckRed: 0xb8402c, truckCream: 0xf0e7d2, chrome: 0xc8cfd2, tyre: 0x2b2825,
    hay: 0xd9c489, cowWhite: 0xf2ecdd, cowBlack: 0x33302c, window: 0x8fa6ab,
    yellow: 0xf2c14e, stone: 0xbfb49b, stoneDark: 0x9c9179
  };

  // --------------------------------------------------------------- renderer --
  var canvas = document.getElementById('c');
  var renderer, scene, camera;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    document.getElementById('boot').classList.add('hidden');
    document.getElementById('fatal').classList.remove('hidden');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;

  scene = new THREE.Scene();
  scene.background = (function () {
    var cv = document.createElement('canvas');
    cv.width = 4; cv.height = 256;
    var g = cv.getContext('2d');
    var grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0.00, '#b9cbdb');
    grd.addColorStop(0.34, '#d6ddda');
    grd.addColorStop(0.62, '#eddfc6');
    grd.addColorStop(1.00, '#f6ead2');
    g.fillStyle = grd; g.fillRect(0, 0, 4, 256);
    var t = new THREE.CanvasTexture(cv);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    return t;
  })();
  scene.fog = new THREE.FogExp2(0xf0e2c9, 0.0021);

  camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.4, 2400);

  // ------------------------------------------------------------------ light --
  var hemi = new THREE.HemisphereLight(0xffeed2, 0x55613a, 0.55);
  scene.add(hemi);

  var sun = new THREE.DirectionalLight(0xfff2d0, 1.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 320;
  sun.shadow.camera.left = -62;
  sun.shadow.camera.right = 62;
  sun.shadow.camera.top = 62;
  sun.shadow.camera.bottom = -62;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.5;
  scene.add(sun);
  scene.add(sun.target);

  var rim = new THREE.DirectionalLight(0xc8d8e8, 0.25);
  scene.add(rim);

  // ------------------------------------------------------------- toon ramp --
  var rampTex = (function () {
    var steps = new Uint8Array([70, 132, 192, 235]);
    var t = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat);
    t.minFilter = THREE.NearestFilter;
    t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  })();
  function toonMat(color, opts) {
    opts = opts || {};
    var m = new THREE.MeshToonMaterial({ color: color, gradientMap: rampTex });
    if (opts.flat) m.flatShading = true;
    if (opts.side) m.side = opts.side;
    if (opts.transparent) { m.transparent = true; m.opacity = opts.opacity == null ? 1 : opts.opacity; }
    if (opts.vertexColors) m.vertexColors = true;
    return m;
  }

  // ============================================================== the land ==
  var TOWNS = [
    { th: DEPOT_TH, z: 0, r: 34, flat: 1 },
    { th: UPTOWN_TH, z: 0, r: 42, flat: 1 },
    { th: DEPOT_TH + 0.6, z: -32, r: 16, flat: 0.6 },
    { th: UPTOWN_TH - 0.75, z: 28, r: 20, flat: 0.7 }
  ];

  function heightAt(th, z) {
    var u = th * R;
    var az = Math.abs(z);
    var h = 0;
    h += 2.7 * Math.sin(u * 0.0185 + 0.8);
    h += 2.0 * Math.sin(u * 0.0405 - 1.4);
    h += 1.25 * Math.sin(u * 0.0822 + 2.1);
    h += 1.7 * Math.sin(z * 0.0605 + u * 0.0125);
    h += 1.15 * Math.sin(z * 0.129 - u * 0.0071);
    h = 5.4 + h * 0.82;
    h *= smoothstep(8.6, 33, az);
    h += Math.pow(smoothstep(40, BAND, az), 1.7) * 31;
    var g = Math.exp(-Math.pow((angDiff(th, GORGE_TH) * R) / 16.5, 2));
    h -= 16.5 * g * smoothstep(ROAD_HALF + 0.3, ROAD_HALF + 6.5, az);

    // the Cut: a chasm clean across the valley. jump it or lose the load.
    var dc = Math.abs(angDiff(th, CUT_TH));
    h -= 95 * (1 - smoothstep(GAP_HALF - 0.025, GAP_HALF + 0.004, dc));

    var flat = 0;
    for (var i = 0; i < TOWNS.length; i++) {
      var t = TOWNS[i];
      var dth = angDiff(th, t.th) * R;
      var dz = z - t.z;
      var d = Math.sqrt(dth * dth + dz * dz);
      var f = (1 - smoothstep(t.r * 0.55, t.r, d)) * t.flat;
      if (f > flat) flat = f;
    }
    return lerp(h, 0, flat);
  }

  // outward surface normal at (th,z), on the inside of the ring
  var _n1 = new THREE.Vector3(), _n2 = new THREE.Vector3();
  function surfaceNormal(th, z, out) {
    var e = 0.45;
    var hu = (heightAt(th + e / R, z) - heightAt(th - e / R, z)) / (2 * e);
    var hz = (heightAt(th, z + e) - heightAt(th, z - e)) / (2 * e);
    // clamp the tilt. at a cliff edge the true normal goes horizontal, which
    // collapses the truck's frame and pins it to the spot.
    var gm = Math.sqrt(hu * hu + hz * hz);
    if (gm > 0.55) { hu *= 0.55 / gm; hz *= 0.55 / gm; }
    var r = R - heightAt(th, z);
    var ct = Math.cos(th), st = Math.sin(th);
    _n1.set(-hu * ct - r * st / R, -hu * st + r * ct / R, 0);
    _n2.set(-hz * ct, -hz * st, 1);
    out.crossVectors(_n1, _n2).normalize();
    if (out.x * ct + out.y * st < 0) out.multiplyScalar(-1);
    return out;
  }

  // farmland: six distinct tones so the ground reads as fields, not a surface
  var FIELD_TONES = [0xcbb867, 0x9fb073, 0x7f9a5e, 0xd8c793, 0xb6c48b, 0xa8a06a];
  function fieldColor(u, z) {
    var fu = Math.floor(u / 13), fz = Math.floor((z + BAND) / 10.5);
    var hsh = Math.abs(Math.sin(fu * 12.9898 + fz * 78.233) * 43758.5453) % 1;
    return FIELD_TONES[Math.floor(hsh * FIELD_TONES.length) % FIELD_TONES.length];
  }

  // ---------------------------------------------------------- terrain mesh --
  var NT = 560, NZ = 56;
  var terrain = (function () {
    var geo = new THREE.BufferGeometry();
    var count = (NT + 1) * (NZ + 1);
    var pos = new Float32Array(count * 3);
    var col = new Float32Array(count * 3);
    var uvs = new Float32Array(count * 2);
    var idx = new Uint32Array(NT * NZ * 6);
    var c = new THREE.Color(), tmp = new THREE.Color();
    var rnd = mulberry32(90210);
    var p = 0, q = 0;
    for (var i = 0; i <= NT; i++) {
      var th = (i / NT) * Math.PI * 2;
      var u = th * R;
      var ct = Math.cos(th), st = Math.sin(th);
      for (var j = 0; j <= NZ; j++) {
        var z = -BAND + (j / NZ) * (BAND * 2);
        var r = R - heightAt(th, z);
        var k = p * 3;
        pos[k] = r * ct; pos[k + 1] = r * st; pos[k + 2] = z;
        uvs[p * 2] = u / 9; uvs[p * 2 + 1] = z / 9;
        var az = Math.abs(z);
        // farmland: one colour per field, with a plough grain inside each one
        c.setHex(fieldColor(u, z));
        var fu = u / 13, fz = (z + BAND) / 10.5;
        var cellHash = Math.abs(Math.sin(Math.floor(fu) * 27.13 + Math.floor(fz) * 51.7) * 971.3) % 1;
        c.offsetHSL(0, -0.02, -0.05 + cellHash * 0.10);
        // hedged boundary between fields
        var edge = Math.min(Math.abs(fu - Math.round(fu)), Math.abs(fz - Math.round(fz)));
        if (edge < 0.09) c.lerp(tmp.setHex(0x6f8a52), 0.72);
        // verge along the road
        var verge = 1 - smoothstep(ROAD_HALF, 15, az);
        c.lerp(tmp.setHex(PAL.grassB), verge * 0.85);
        // rock on the valley walls and in the gorge
        var rockF = smoothstep(37, 53, az);
        c.lerp(tmp.setHex(PAL.rock), rockF * 0.88);
        var gorgeF = Math.exp(-Math.pow((angDiff(th, GORGE_TH) * R) / 16.5, 2)) * smoothstep(1, 13, az);
        c.lerp(tmp.setHex(PAL.rockDark), gorgeF * 0.72);
        var e2 = 0.7;
        var gu = (heightAt(th + e2 / R, z) - heightAt(th - e2 / R, z)) / (2 * e2);
        var gz2 = (heightAt(th, z + e2) - heightAt(th, z - e2)) / (2 * e2);
        var shade = 1 - Math.min(0.52, Math.sqrt(gu * gu + gz2 * gz2) * 0.40);
        var n = (0.94 + rnd() * 0.12) * shade;
        col[k] = c.r * n; col[k + 1] = c.g * n; col[k + 2] = c.b * n;
        p++;
      }
    }
    for (var i2 = 0; i2 < NT; i2++) {
      for (var j2 = 0; j2 < NZ; j2++) {
        var a = i2 * (NZ + 1) + j2;
        var b = (i2 + 1) * (NZ + 1) + j2;
        idx[q++] = a; idx[q++] = a + 1; idx[q++] = b;
        idx[q++] = b; idx[q++] = a + 1; idx[q++] = b + 1;
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    var terrMat = toonMat(0xffffff, { vertexColors: true });
    terrMat.map = makeGroundTex();
    var mesh = new THREE.Mesh(geo, terrMat);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  })();

  // -------------------------------------------------------------- textures --
  function canvasTex(w, h, draw, opts) {
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var g = cv.getContext('2d');
    draw(g, w, h);
    var t = new THREE.CanvasTexture(cv);
    t.anisotropy = 4;
    if (opts && opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opts.repeat[0], opts.repeat[1]); }
    if (opts && opts.wrapT) { t.wrapT = THREE.RepeatWrapping; }
    return t;
  }

  function makeGroundTex() {
    return canvasTex(128, 128, function (g, w, h) {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    for (var i = 0; i < 5200; i++) {
      var v = Math.random();
      g.fillStyle = v > 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(120,110,80,' + (0.05 + Math.random() * 0.14) + ')';
      var sz = 1 + Math.random() * 2.4;
      g.fillRect(Math.random() * w, Math.random() * h, sz, sz);
    }
    // faint plough lines
    g.strokeStyle = 'rgba(120,110,80,0.07)'; g.lineWidth = 1;
    for (var y = 0; y < h; y += 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  }, { repeat: [1, 1] });
  }

  var roadTex = canvasTex(128, 256, function (g, w, h) {
    g.fillStyle = '#6f6b64'; g.fillRect(0, 0, w, h);
    // asphalt grain
    for (var i = 0; i < 2600; i++) {
      var a = Math.random() * 0.10;
      g.fillStyle = 'rgba(' + (Math.random() > 0.5 ? '255,255,255,' : '0,0,0,') + a + ')';
      g.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6);
    }
    // worn cream edges
    g.fillStyle = 'rgba(207,196,164,0.85)';
    g.fillRect(0, 0, 5, h); g.fillRect(w - 5, 0, 5, h);
    g.fillStyle = 'rgba(60,56,50,0.35)';
    g.fillRect(5, 0, 3, h); g.fillRect(w - 8, 0, 3, h);
    // centre dashes
    g.fillStyle = 'rgba(233,222,190,0.72)';
    g.fillRect(w / 2 - 2.5, 20, 5, 96);
  }, { repeat: [1, 1], wrapT: true });

  var hayTex = canvasTex(128, 128, function (g, w, h) {
    g.fillStyle = '#d9c489'; g.fillRect(0, 0, w, h);
    for (var i = 0; i < 700; i++) {
      g.strokeStyle = 'rgba(' + (Math.random() > 0.5 ? '190,168,110' : '246,232,190') + ',' + (0.15 + Math.random() * 0.4) + ')';
      g.lineWidth = 1;
      var x = Math.random() * w, y = Math.random() * h;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 6 + Math.random() * 10, y + (Math.random() - 0.5) * 3); g.stroke();
    }
  }, { repeat: [3, 2] });

  var targetTex = canvasTex(512, 512, function (g, w, h) {
    g.clearRect(0, 0, w, h);
    var cx = w / 2, cy = h / 2;
    var rings = [[250, 'rgba(242,232,213,0.92)'], [206, 'rgba(184,64,44,0.9)'], [160, 'rgba(242,232,213,0.92)'],
                 [112, 'rgba(184,64,44,0.9)'], [64, 'rgba(242,193,78,0.95)']];
    for (var i = 0; i < rings.length; i++) {
      g.beginPath(); g.arc(cx, cy, rings[i][0], 0, Math.PI * 2); g.fillStyle = rings[i][1]; g.fill();
    }
    // scuffs
    for (var k = 0; k < 400; k++) {
      g.fillStyle = 'rgba(90,74,50,' + (Math.random() * 0.16) + ')';
      g.fillRect(Math.random() * w, Math.random() * h, 4, 4);
    }
  });

  // ------------------------------------------------------------------ road --
  var ROAD_SEGS = 760;
  var road = (function () {
    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array((ROAD_SEGS + 1) * 2 * 3);
    var uv = new Float32Array((ROAD_SEGS + 1) * 2 * 2);
    var idx = new Uint32Array(ROAD_SEGS * 6);
    var lift = 0.05;
    for (var i = 0; i <= ROAD_SEGS; i++) {
      var th = ROAD_TH0 + (i / ROAD_SEGS) * (ROAD_TH1 - ROAD_TH0);
      var r = R - lift;
      var ct = Math.cos(th), st = Math.sin(th);
      var k = i * 6;
      pos[k] = r * ct; pos[k + 1] = r * st; pos[k + 2] = -ROAD_HALF;
      pos[k + 3] = r * ct; pos[k + 4] = r * st; pos[k + 5] = ROAD_HALF;
      var v = (i / ROAD_SEGS) * ((ROAD_TH1 - ROAD_TH0) * R / 14);
      uv[i * 4] = 0; uv[i * 4 + 1] = v;
      uv[i * 4 + 2] = 1; uv[i * 4 + 3] = v;
    }
    for (var i2 = 0; i2 < ROAD_SEGS; i2++) {
      var a = i2 * 2;
      idx[i2 * 6] = a; idx[i2 * 6 + 1] = a + 1; idx[i2 * 6 + 2] = a + 2;
      idx[i2 * 6 + 3] = a + 1; idx[i2 * 6 + 4] = a + 3; idx[i2 * 6 + 5] = a + 2;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    var mat = new THREE.MeshToonMaterial({ map: roadTex, gradientMap: rampTex });
    mat.map.repeat.set(1, 1);
    var m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    scene.add(m);
    return m;
  })();

  // ----------------------------------------------------------------- river --
  (function () {
    var geo = new THREE.PlaneGeometry(1, 1, 24, 24);
    var mat = new THREE.MeshToonMaterial({ color: PAL.water, gradientMap: rampTex, transparent: true, opacity: 0.94 });
    var water = new THREE.Mesh(geo, mat);
    var th = GORGE_TH;
    var ct = Math.cos(th), st = Math.sin(th);
    water.position.set((R + 11.5) * ct, (R + 11.5) * st, 0);
    water.scale.set(30, 130, 1);
    water.lookAt(water.position.clone().add(new THREE.Vector3(-ct, -st, 0)));
    water.rotateZ(Math.PI / 2);
    water.receiveShadow = false;
    scene.add(water);
  })();

  // ---------------------------------------------------------------- batches --
  function Batch(geo, mat, cast, receive) {
    this.geo = geo; this.mat = mat; this.cast = cast !== false; this.receive = receive !== false;
    this.m = []; this.q = []; this.s = [];
  }
  Batch.prototype.add = function (pos, quat, scale) {
    this.m.push(pos.clone()); this.q.push(quat.clone()); this.s.push(scale.clone());
  };
  Batch.prototype.build = function () {
    if (!this.m.length) return null;
    var mesh = new THREE.InstancedMesh(this.geo, this.mat, this.m.length);
    var mtx = new THREE.Matrix4();
    for (var i = 0; i < this.m.length; i++) {
      mtx.compose(this.m[i], this.q[i], this.s[i]);
      mesh.setMatrixAt(i, mtx);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = this.cast;
    mesh.receiveShadow = this.receive;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };

  // local frame on the ring surface: +X lateral, +Y up (toward the axis), -Z forward
  var _up = new THREE.Vector3(), _fwd = new THREE.Vector3(), _right = new THREE.Vector3();
  var _basis = new THREE.Matrix4();
  function surfaceQuat(th, z, yaw) {
    surfaceNormal(th, z, _up);
    var ct = Math.cos(th), st = Math.sin(th);
    _fwd.set(-st, ct, 0);                 // tangential, direction of travel
    _right.set(0, 0, 1);                  // lateral
    _up.multiplyScalar(-1);               // up = toward the axis
    // orthonormalise
    _fwd.addScaledVector(_up, -_fwd.dot(_up)).normalize();
    _right.crossVectors(_fwd, _up).normalize();
    _basis.makeBasis(_right, _up, _fwd.clone().multiplyScalar(-1));
    var q = new THREE.Quaternion().setFromRotationMatrix(_basis);
    if (yaw) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    return q;
  }
  function groundPoint(th, z, lift) {
    var r = R - heightAt(th, z) - (lift || 0);
    return new THREE.Vector3(r * Math.cos(th), r * Math.sin(th), z);
  }

  // -------------------------------------------------------------- geometry --
  var boxGeo = (function () { var g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; })();
  var roofGeo = (function () {
    // a gable prism, unit footprint, apex at y=1
    var g = new THREE.BufferGeometry();
    var v = new Float32Array([
      -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,   // base
      -0.5, 1, 0, 0.5, 1, 0                                       // ridge
    ]);
    var i = [0, 1, 4, 1, 5, 4, 1, 2, 5, 2, 3, 5, 3, 0, 4, 3, 4, 5, 0, 3, 2, 0, 2, 1];
    g.setAttribute('position', new THREE.BufferAttribute(v, 3));
    g.setIndex(i);
    g.computeVertexNormals();
    return g;
  })();
  var blobGeo = new THREE.IcosahedronGeometry(1, 1);   // rounder canopy
  var coneGeo = new THREE.ConeGeometry(1, 1, 7);
  var cylGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
  cylGeo.translate(0, 0.5, 0);   // sit on the ground, not through it
  var baleGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
  baleGeo.rotateZ(Math.PI / 2);
  var discGeo = new THREE.CircleGeometry(1, 40);

  var B = {
    wallA: new Batch(boxGeo, toonMat(PAL.wallA)),
    wallB: new Batch(boxGeo, toonMat(PAL.wallB)),
    wallC: new Batch(boxGeo, toonMat(PAL.wallC)),
    wallD: new Batch(boxGeo, toonMat(PAL.wallD)),
    roofA: new Batch(roofGeo, toonMat(PAL.roofA, { flat: true, side: THREE.DoubleSide })),
    roofB: new Batch(roofGeo, toonMat(PAL.roofB, { flat: true, side: THREE.DoubleSide })),
    roofC: new Batch(roofGeo, toonMat(PAL.roofC, { flat: true, side: THREE.DoubleSide })),
    roofS: new Batch(roofGeo, toonMat(PAL.roofSlate, { flat: true, side: THREE.DoubleSide })),
    win: new Batch(boxGeo, toonMat(PAL.window)),
    trunk: new Batch(cylGeo, toonMat(PAL.timber)),
    leafA: new Batch(blobGeo, toonMat(PAL.leafA, { flat: true })),
    leafB: new Batch(blobGeo, toonMat(PAL.leafB, { flat: true })),
    leafC: new Batch(blobGeo, toonMat(PAL.leafC, { flat: true })),
    pine: new Batch(coneGeo, toonMat(PAL.leafB, { flat: true })),
    leafTop: new Batch(blobGeo, toonMat(0xa9bd77, { flat: true })),
    pole: new Batch(cylGeo, toonMat(PAL.timber)),
    arm: new Batch(boxGeo, toonMat(PAL.timber)),
    bale: new Batch(baleGeo, toonMat(0xffffff, { flat: true })),
    cowW: new Batch(boxGeo, toonMat(PAL.cowWhite)),
    cowB: new Batch(boxGeo, toonMat(PAL.cowBlack)),
    stone: new Batch(boxGeo, toonMat(PAL.stone, { flat: true })),
    hedge: new Batch(boxGeo, toonMat(PAL.leafB, { flat: true })),
    chimney: new Batch(boxGeo, toonMat(PAL.roofB, { flat: true })),
    fence: new Batch(boxGeo, toonMat(PAL.wallD, { flat: true }))
  };
  B.bale.mat = new THREE.MeshToonMaterial({ map: hayTex, gradientMap: rampTex });

  // --------------------------------------------------------------- villages --
  var wallBatches = [B.wallA, B.wallB, B.wallC, B.wallD];
  var roofBatches = [B.roofA, B.roofB, B.roofC, B.roofS];

  function addHouse(th, z, rnd, scale) {
    var s = scale || 1;
    var w = (5.2 + rnd() * 2.6) * s;
    var d = (4.6 + rnd() * 2.2) * s;
    var hgt = (3.4 + rnd() * 1.9) * s;
    var q = surfaceQuat(th, z, (rnd() - 0.5) * 0.16);
    var p = groundPoint(th, z, 0);
    wallBatches[Math.floor(rnd() * 4)].add(p, q, new THREE.Vector3(w, hgt, d));
    var roofH = (2.0 + rnd() * 1.1) * s;
    var rp = p.clone().add(new THREE.Vector3(0, 0, 0));
    // move roof up in the house's local frame
    var up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    rp.addScaledVector(up, hgt);
    roofBatches[Math.floor(rnd() * 4)].add(rp, q, new THREE.Vector3(w * 1.12, roofH, d * 1.08));
    // chimney on the bigger ones
    if (rnd() < 0.55) {
      var chimP = rp.clone().addScaledVector(up, roofH * 0.75);
      var rightV = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      chimP.addScaledVector(rightV, (rnd() - 0.5) * w * 0.5);
      B.chimney.add(chimP, q, new THREE.Vector3(0.55 * s, roofH * 0.95, 0.55 * s));
    }
    // a short fence in front of some of them
    if (rnd() < 0.4) {
      var fwdF = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      var rightF = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      var fp = p.clone().addScaledVector(fwdF, d * 0.62).addScaledVector(up, 0.42);
      B.fence.add(fp, q, new THREE.Vector3(w * 0.9, 0.8, 0.12));
    }
    // windows on the road-facing side
    var nWin = 1 + Math.floor(rnd() * 3);
    for (var i = 0; i < nWin; i++) {
      var off = (i - (nWin - 1) / 2) * (w / (nWin + 0.4));
      var right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      var fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      var wp = p.clone().addScaledVector(right, off).addScaledVector(fwd, d * 0.5).addScaledVector(up, hgt * 0.52);
      B.win.add(wp, q, new THREE.Vector3(w * 0.17, hgt * 0.3, 0.18));
    }
  }

  function addTree(th, z, rnd) {
    var q = surfaceQuat(th, z, rnd() * 6.28);
    var p = groundPoint(th, z, 0);
    var up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    var s = 0.85 + rnd() * 0.9;
    if (rnd() < 0.22) {
      B.trunk.add(p, q, new THREE.Vector3(0.18 * s, 1.5 * s, 0.18 * s));
      var cp = p.clone().addScaledVector(up, 3.1 * s);
      B.pine.add(cp, q, new THREE.Vector3(1.45 * s, 4.2 * s, 1.45 * s));
    } else {
      B.trunk.add(p, q, new THREE.Vector3(0.2 * s, 2.3 * s, 0.2 * s));
      var bp = p.clone().addScaledVector(up, 2.95 * s);
      var batch = rnd() < 0.34 ? B.leafA : (rnd() < 0.5 ? B.leafB : B.leafC);
      // a dark mass with a lighter crown sitting on it, so the canopy has two tones
      batch.add(bp, q, new THREE.Vector3(2.05 * s, 1.7 * s, 2.05 * s));
      B.leafTop.add(bp.clone().addScaledVector(up, 0.85 * s), q,
        new THREE.Vector3(1.45 * s, 1.15 * s, 1.45 * s));
      if (rnd() < 0.45) {
        var right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
        var bp2 = bp.clone().addScaledVector(right, 1.1 * s).addScaledVector(up, -0.5 * s);
        batch.add(bp2, q, new THREE.Vector3(1.3 * s, 1.1 * s, 1.3 * s));
      }
    }
  }

  function addCow(th, z, rnd) {
    var q = surfaceQuat(th, z, rnd() * 6.28);
    var p = groundPoint(th, z, 0);
    var up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    B.cowW.add(p.clone().addScaledVector(up, 0.95), q, new THREE.Vector3(0.78, 0.95, 1.75));
    var fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    B.cowB.add(p.clone().addScaledVector(up, 1.35).addScaledVector(fwd, 0.55), q, new THREE.Vector3(0.82, 0.5, 0.62));
  }

  // ---------------------------------------------------------- the two towns --
  var townSeed = mulberry32(4242);

  function populateTown(th, z, count, spread, opts) {
    opts = opts || {};
    var placed = 0, guard = 0;
    while (placed < count && guard < count * 40) {
      guard++;
      var a = (townSeed() - 0.5) * spread * 2 / R;
      var dz = (townSeed() - 0.5) * spread * 2;
      if (opts.keepRoad && Math.abs(dz) < 11) continue;
      var t = th + a;
      if (Math.abs(dz) > BAND - 12) continue;
      addHouse(t, dz, townSeed, 0.85 + townSeed() * 0.4);
      placed++;
    }
  }

  populateTown(DEPOT_TH, 0, 16, 40, { keepRoad: true });
  populateTown(DEPOT_TH + 0.6, -32, 8, 13);
  populateTown(UPTOWN_TH, 0, 30, 44, { keepRoad: true });
  populateTown(UPTOWN_TH - 0.75, 28, 10, 14);
  populateTown(UPTOWN_TH + 0.9, -30, 9, 15);

  // trees and fields
  (function scatter() {
    var rnd = mulberry32(777);
    var n = 0, guard = 0;
    while (n < 460 && guard < 20000) {
      guard++;
      var th = rnd() * Math.PI * 2;
      var z = (rnd() - 0.5) * 2 * (BAND - 6);
      var az = Math.abs(z);
      if (az < 11) continue;                                  // keep the road clear
      if (Math.abs(angDiff(th, DEPOT_TH)) * R < 26 && az < 30) continue;
      if (Math.abs(angDiff(th, UPTOWN_TH)) * R < 30 && az < 32) continue;
      var u = th * R;
      if (Math.abs(angDiff(th, GORGE_TH)) * R < 26) continue;  // keep the gorge clear
      if (Math.abs(angDiff(th, CUT_TH)) * R < 36) continue;    // and the Cut
      // hedge-ish clumping
      var clump = Math.sin(u * 0.09 + 1.2) * Math.cos(z * 0.11 - 0.4);
      if (clump < 0.30 && rnd() < 0.78) continue;
      // trees line the field boundaries, which is what a real valley looks like
      var fu2 = u / 13, fz2 = (z + BAND) / 10.5;
      var edge2 = Math.min(Math.abs(fu2 - Math.round(fu2)), Math.abs(fz2 - Math.round(fz2)));
      if (edge2 > 0.07 && rnd() < 0.55) continue;
      addTree(th, z, rnd);
      n++;
    }
    // cows
    for (var c = 0; c < 22; c++) {
      var th2 = rnd() * Math.PI * 2;
      var z2 = (rnd() - 0.5) * 2 * (BAND - 22);
      if (Math.abs(z2) < 14) continue;
      if (Math.abs(angDiff(th2, DEPOT_TH)) * R < 24) continue;
      addCow(th2, z2, rnd);
    }
    // bales in the wheat fields
    for (var b = 0; b < 46; b++) {
      var th3 = rnd() * Math.PI * 2;
      var z3 = (rnd() - 0.5) * 2 * (BAND - 20);
      if (Math.abs(z3) < 15) continue;
      if (Math.abs(angDiff(th3, UPTOWN_TH)) * R < 34) continue;
      var q3 = surfaceQuat(th3, z3, rnd() * 6.28);
      B.bale.add(groundPoint(th3, z3, 0.0), q3, new THREE.Vector3(1.5, 1.5, 1.35));
    }
    // hedgerows along field edges
    for (var hgi = 0; hgi < 260; hgi++) {
      var th4 = rnd() * Math.PI * 2;
      var z4 = (rnd() - 0.5) * 2 * (BAND - 14);
      if (Math.abs(z4) < 13) continue;
      if (Math.abs(angDiff(th4, UPTOWN_TH)) * R < 36) continue;
      var q4 = surfaceQuat(th4, z4, 0);
      B.hedge.add(groundPoint(th4, z4, 0), q4, new THREE.Vector3(0.9, 1.15, 3.6 + rnd() * 4));
    }
  })();

  // telegraph poles + wires
  (function poles() {
    var wires = [];
    var step = 0.28;
    for (var th = ROAD_TH0 + 0.1; th < ROAD_TH1 - 0.1; th += step) {
      if (Math.abs(angDiff(th, GORGE_TH)) < 0.10) continue;
      var z = ROAD_HALF + 2.4;
      var q = surfaceQuat(th, z, 0);
      var p = groundPoint(th, z, 0);
      var up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      B.pole.add(p, q, new THREE.Vector3(0.16, 6.4, 0.16));
      var armP = p.clone().addScaledVector(up, 6.1);
      B.arm.add(armP, q, new THREE.Vector3(1.7, 0.14, 0.14));
      wires.push(armP.clone().addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(q), 0.7));
    }
    var pts = [];
    for (var i = 0; i < wires.length - 1; i++) {
      var a = wires[i], b = wires[i + 1];
      if (a.distanceTo(b) > 40) continue;
      var mid = a.clone().add(b).multiplyScalar(0.5);
      mid.multiplyScalar(1 + 0.005);
      pts.push(a, mid, mid, b);
    }
    var g = new THREE.BufferGeometry().setFromPoints(pts);
    var l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x4a4038, transparent: true, opacity: 0.55 }));
    scene.add(l);
  })();

  // ------------------------------------------------------------- the viaduct --
  (function viaduct() {
    var span = 26;
    var nArch = 3;
    for (var i = -nArch; i <= nArch; i++) {
      var th = GORGE_TH + (i / nArch) * span * 0.62 / R;
      // piers, from the deck down to the gorge floor
      var floorR = R - heightAt(th, ROAD_HALF + 8);
      var deckR = R - 0.4;
      var height = floorR - deckR;
      if (height < 2) continue;
      var q = surfaceQuat(th, 0, 0);
      var p = new THREE.Vector3(deckR * Math.cos(th), deckR * Math.sin(th), 0);
      var up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      var base = p.clone().addScaledVector(up, -height);
      B.stone.add(base, q, new THREE.Vector3(2.6, height, ROAD_HALF * 2 + 1.4));
      // arch spandrel blocks
      B.stone.add(p.clone().addScaledVector(up, -0.6), q, new THREE.Vector3(1.4, 0.9, ROAD_HALF * 2 + 2.2));
    }
    // parapet walls along the whole bridge
    for (var dd = -span; dd <= span; dd += 2.2) {
      var thh = GORGE_TH + dd / R;
      var qq = surfaceQuat(thh, 0, 0);
      var pp = groundPoint(thh, 0, 0);
      var upv = new THREE.Vector3(0, 1, 0).applyQuaternion(qq);
      for (var s = -1; s <= 1; s += 2) {
        var wallP = pp.clone().addScaledVector(upv, 0.9);
        var right = new THREE.Vector3(1, 0, 0).applyQuaternion(qq);
        wallP.addScaledVector(right, s * (ROAD_HALF + 0.5));
        B.stone.add(wallP, qq, new THREE.Vector3(0.5, 1.5, 2.3));
      }
    }
  })();

  // ============================================================== the truck ==
  function buildTruck() {
    var g = new THREE.Group();
    var red = toonMat(PAL.truckRed);
    var cream = toonMat(PAL.truckCream);
    var chrome = new THREE.MeshToonMaterial({ color: PAL.chrome, gradientMap: rampTex });
    var dark = toonMat(PAL.tyre);
    var glass = new THREE.MeshToonMaterial({ color: 0x5d6f73, gradientMap: rampTex });

    function box(w, h, d, x, y, z, mat, parent) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true;
      (parent || g).add(m);
      return m;
    }

    // chassis rails
    box(2.3, 0.3, 9.6, 0, 0.92, 0.2, dark);

    // cab
    var cab = box(2.42, 2.5, 2.5, 0, 2.25, -2.6, red);
    box(2.3, 0.34, 2.4, 0, 3.62, -2.6, cream);              // roof band
    box(2.44, 1.0, 0.16, 0, 2.75, -3.86, glass);            // windscreen
    box(0.16, 0.9, 1.5, 1.22, 2.7, -2.9, glass);
    box(0.16, 0.9, 1.5, -1.22, 2.7, -2.9, glass);
    box(1.9, 0.72, 0.2, 0, 1.62, -3.9, chrome);             // grille
    box(2.5, 0.34, 0.5, 0, 1.28, -4.0, red);                // bumper
    box(0.42, 0.3, 0.14, 0.92, 2.06, -4.0, cream);          // lamps
    box(0.42, 0.3, 0.14, -0.92, 2.06, -4.0, cream);
    box(0.22, 1.5, 0.22, 1.24, 2.9, -1.4, chrome);          // exhaust stack
    box(0.6, 0.5, 0.5, 0, 3.95, -2.3, red);                 // roof light pod

    // flatbed
    box(2.5, 0.22, 6.6, 0, 1.18, 1.9, red);
    for (var i = 0; i < 5; i++) {
      box(0.12, 0.62, 0.12, 1.16, 1.5, -1.0 + i * 1.55, chrome);
      box(0.12, 0.62, 0.12, -1.16, 1.5, -1.0 + i * 1.55, chrome);
    }
    box(2.4, 0.5, 0.16, 0, 1.4, 5.15, red);                 // tailgate

    // wheels
    var wheels = [];
    var wgeo = new THREE.CylinderGeometry(0.62, 0.62, 0.42, 14);
    wgeo.rotateZ(Math.PI / 2);
    var positions = [[-1.2, -2.7], [1.2, -2.7], [-1.15, 1.3], [1.15, 1.3], [-1.15, 2.7], [1.15, 2.7], [-1.15, 4.0], [1.15, 4.0]];
    for (var w = 0; w < positions.length; w++) {
      var wm = new THREE.Mesh(wgeo, dark);
      wm.position.set(positions[w][0], 0.62, positions[w][1]);
      wm.castShadow = true;
      g.add(wm);
      wheels.push(wm);
      var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.46, 10), cream);
      hub.rotation.z = Math.PI / 2;
      wm.add(hub);
    }

    // the load: a two storey house, strapped down
    var load = new THREE.Group();
    load.position.set(0, 1.29, 2.1);
    g.add(load);
    var wallM = box(2.9, 2.5, 3.4, 0, 1.25, 0, toonMat(PAL.wallC), load);
    box(3.02, 0.18, 3.52, 0, 2.55, 0, cream, load);
    var roof = new THREE.Mesh(roofGeo, toonMat(PAL.roofA, { flat: true }));
    roof.scale.set(3.2, 1.5, 3.7);
    roof.position.set(0, 2.64, 0);
    roof.castShadow = true;
    load.add(roof);
    box(0.8, 1.5, 0.12, 0, 0.78, -1.76, toonMat(PAL.timber), load);   // door
    for (var wi = 0; wi < 3; wi++) {
      box(0.55, 0.6, 0.1, -0.85 + wi * 0.85, 1.75, -1.74, glass, load);
      box(0.55, 0.6, 0.1, -0.85 + wi * 0.85, 0.95, -1.74, glass, load);
    }
    // orange straps
    var strapMat = toonMat(0xd07a3c);
    for (var s = -1; s <= 1; s += 2) {
      var st = box(0.12, 3.9, 0.12, s * 1.42, 1.5, 0, strapMat, load);
      st.rotation.z = s * 0.16;
    }
    box(0.12, 0.12, 3.5, 1.42, 3.2, 0, strapMat, load);
    box(0.12, 0.12, 3.5, -1.42, 3.2, 0, strapMat, load);

    g.userData.wheels = wheels;
    g.userData.load = load;
    g.userData.cab = cab;
    return g;
  }

  var truckMesh = buildTruck();
  scene.add(truckMesh);

  // ============================================================ the drop-off ==
  var padMesh, beaconLamp, padCenter = new THREE.Vector3(), padRadius = 24;
  (function buildPad() {
    var th = UPTOWN_TH, z = 0;
    var p = groundPoint(th, z, 0);
    var q = surfaceQuat(th, z, 0);
    padCenter.copy(p);
    var disc = new THREE.Mesh(discGeo, new THREE.MeshToonMaterial({ map: targetTex, gradientMap: rampTex, transparent: true }));
    disc.scale.set(padRadius, padRadius, 1);
    disc.position.copy(p).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(q), 0.12);
    disc.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      new THREE.Vector3(1, 0, 0).applyQuaternion(q),
      new THREE.Vector3(0, 0, -1).applyQuaternion(q),
      new THREE.Vector3(0, 1, 0).applyQuaternion(q)
    ));
    disc.receiveShadow = true;
    scene.add(disc);
    padMesh = disc;

    // hay bales ringing the pad
    for (var i = 0; i < 26; i++) {
      var a = (i / 26) * Math.PI * 2;
      var rad = padRadius + 2.5;
      var right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      var fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
      var bp = p.clone().addScaledVector(right, Math.cos(a) * rad).addScaledVector(fwd, Math.sin(a) * rad);
      B.bale.add(bp, q, new THREE.Vector3(1.9, 1.9, 1.7));
    }

    // beacon mast
    var up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 16, 8), toonMat(PAL.stoneDark));
    mast.position.copy(p).addScaledVector(up, 8);
    mast.castShadow = true;
    scene.add(mast);
    beaconLamp = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd76e }));
    beaconLamp.position.copy(p).addScaledVector(up, 16.6);
    scene.add(beaconLamp);
  })();

  // ================================================================ the sign ==
  (function signpost() {
    var th = DEPOT_TH + 0.115;
    var z = ROAD_HALF + 3.6;
    var q = surfaceQuat(th, z, -0.25);
    var p = groundPoint(th, z, 0);
    var tex = canvasTex(512, 160, function (g, w, h) {
      g.fillStyle = '#2f4632'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#e8dcc2'; g.lineWidth = 5; g.strokeRect(7, 7, w - 14, h - 14);
      g.fillStyle = '#f2ece0';
      g.font = 'bold 58px Inter, Arial, sans-serif';
      g.fillText('UPTOWN', 34, 100);
      g.font = 'bold 40px Inter, Arial, sans-serif';
      g.fillStyle = '#f2c14e';
      g.fillText('\u2192', 300, 96);
      g.fillStyle = '#f2ece0';
      g.fillText('20 MIN', 356, 96);
    });
    var board = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 2.3),
      new THREE.MeshToonMaterial({ map: tex, gradientMap: rampTex, side: THREE.DoubleSide }));
    var up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    board.position.copy(p).addScaledVector(up, 4.4);
    board.quaternion.copy(q);
    board.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5));
    scene.add(board);
    var postM = toonMat(PAL.timber);
    for (var s = -1; s <= 1; s += 2) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 5.4, 6), postM);
      var right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      post.position.copy(p).addScaledVector(up, 2.7).addScaledVector(right, s * 2.9);
      post.castShadow = true;
      scene.add(post);
    }
  })();

  // ------------------------------------------------------------ the warning --
  (function cutSign() {
    var th = CUT_TH - GAP_HALF - 0.075;
    var z = ROAD_HALF + 3.4;
    var q = surfaceQuat(th, z, -0.22);
    var p = groundPoint(th, z, 0);
    var tex = canvasTex(512, 190, function (g, w, h) {
      g.fillStyle = '#b8402c'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f2e8d5'; g.fillRect(8, 8, w - 16, h - 16);
      g.fillStyle = '#221f1a';
      g.font = 'bold 62px Anton, Impact, sans-serif';
      g.fillText('THE CUT', 30, 78);
      g.font = 'bold 34px Inter, Arial, sans-serif';
      g.fillText('35 M OF NOTHING', 30, 126);
      g.font = 'bold 30px Inter, Arial, sans-serif';
      g.fillStyle = '#b8402c';
      g.fillText('KEEP IT LIGHT', 30, 168);
    });
    var board = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.7),
      new THREE.MeshToonMaterial({ map: tex, gradientMap: rampTex, side: THREE.DoubleSide }));
    var up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    board.position.copy(p).addScaledVector(up, 4.2);
    board.quaternion.copy(q);
    board.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5));
    scene.add(board);
    for (var s2 = -1; s2 <= 1; s2 += 2) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 5.2, 6), toonMat(PAL.timber));
      post.position.copy(p).addScaledVector(up, 2.6)
        .addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(q), s2 * 2.7);
      post.castShadow = true;
      scene.add(post);
    }
  })();

  // -------------------------------------------------------------- build all --
  Object.keys(B).forEach(function (k) { B[k].build(); });

  // ============================================================== physics ====
  var tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3();
  var tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4();

  var truck = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    fwd: new THREE.Vector3(),
    up: new THREE.Vector3(),
    right: new THREE.Vector3(),
    grounded: true,
    spin: false,
    integrity: 100,
    airTime: 0,
    topAir: 0,
    wheelSpin: 0,
    steerVis: 0,
    pitch: 0,
    roll: 0,
    damageFlash: 0,
    lastThud: 0
  };

  function groundRadiusAt(th, z) {
    return R - heightAt(th, z);
  }

  function speed() { return truck.vel.length(); }

  function weightOf(v) {
    var m = curJob ? curJob.mass : 1;
    var f = clamp(LIFT_C * v * v * v / (G * m), 0, 1);
    if (truck.spin) return Math.min(2, 1 + (1 - f));
    return 1 - f;
  }

  function placeTruckAtDepot() {
    var th = DEPOT_TH;
    var p = groundPoint(th, 0, 0);
    truck.pos.copy(p);
    var ct = Math.cos(th), st = Math.sin(th);
    truck.fwd.set(-st, ct, 0).normalize();
    truck.up.set(-ct, -st, 0);
    truck.right.crossVectors(truck.fwd, truck.up).normalize();
    truck.vel.set(0, 0, 0);
    truck.grounded = true;
    truck.integrity = 100;
    truck.airTime = 0;
    truck.topAir = 0;
  }

  function truckQuat(out) {
    tmpM.makeBasis(truck.right, truck.up, tmpV.copy(truck.fwd).multiplyScalar(-1));
    out.setFromRotationMatrix(tmpM);
    return out;
  }

  function applyDamage(amount, why) {
    amount *= (curJob ? curJob.fragility : 1);
    if (amount <= 0) return;
    truck.integrity = clamp(truck.integrity - amount, 0, 100);
    truck.damageFlash = Math.min(1, truck.damageFlash + amount / 26);
    if (amount > 1.4) {
      var now = performance.now();
      if (now - truck.lastThud > 90) { truck.lastThud = now; if (window.__sfx) window.__sfx.thud(clamp(amount / 22, 0.15, 1)); }
    }
  }

  var PHYS_DT = 1 / 120;
  var acc = 0;

  function stepPhysics(dt, input) {
    truck.spin = !!input.spin;
    var th = Math.atan2(truck.pos.y, truck.pos.x);
    var z = truck.pos.z;
    var rad = Math.sqrt(truck.pos.x * truck.pos.x + truck.pos.y * truck.pos.y);
    var ct = Math.cos(th), st = Math.sin(th);
    tmpV.set(ct, st, 0);                             // r_hat, outward
    var v = truck.vel.length();
    var massF = curJob ? curJob.mass : 1;
    var liftA = LIFT_C * v * v * v / massF;
    var gRad = groundRadiusAt(th, z);

    if (truck.grounded && gRad > rad + 0.7) {
      truck.grounded = false;                       // the ground just fell away
    }
    if (truck.grounded) {
      // --- surface contact ------------------------------------------------
      truck.pos.set(gRad * ct, gRad * st, z);
      rad = gRad;
      var vRad = truck.vel.dot(tmpV);
      truck.vel.addScaledVector(tmpV, -vRad);

      // orientation follows the surface
      surfaceNormal(th, z, tmpV2);
      truck.up.copy(tmpV2).multiplyScalar(-1).normalize();
      truck.fwd.addScaledVector(truck.up, -truck.fwd.dot(truck.up)).normalize();
      truck.right.crossVectors(truck.fwd, truck.up).normalize();

      var grip = truck.spin ? 1 : clamp(1 - liftA / G, 0, 1);
      var vAlong = truck.vel.dot(truck.fwd);
      var vLat = truck.vel.dot(truck.right);

      // slope pull
      tmpV2.set(ct, st, 0).multiplyScalar(G);
      var nDot = tmpV2.dot(truck.up.clone().multiplyScalar(-1));
      var slope = tmpV2.clone().addScaledVector(truck.up, -tmpV2.dot(truck.up));
      // cap the pull. an unclamped gradient turns a cliff edge into a wall and
      // stops the truck dead a metre before the jump it was aiming at.
      var sm = slope.length();
      if (sm > 7.5) slope.multiplyScalar(7.5 / sm);
      truck.vel.addScaledVector(slope, dt);

      var along = truck.vel.dot(truck.fwd);
      var lat = truck.vel.dot(truck.right);

      var power = input.throttle ? ACCEL * (1 - Math.pow(clamp(Math.abs(along) / V_MAX, 0, 1), 6)) : 0;
      if (truck.spin) power *= 0.7;
      along += power * dt;
      if (input.brake) along -= BRAKE * (truck.spin ? 1 : grip) * dt * Math.sign(along || 1);
      // rolling + aero drag
      along -= (0.45 + 0.0011 * along * along) * dt * Math.sign(along || 1);
      var offroad = smoothstep(ROAD_HALF + 0.4, ROAD_HALF + 6, Math.abs(z));
      along -= offroad * (2.4 + 0.09 * Math.abs(along)) * dt * Math.sign(along || 1);
      if (Math.abs(along) < 0.06 && !input.throttle) along = 0;

      // lateral grip
      var gripK = 9.5 * grip * (1 - offroad * 0.45);
      lat *= Math.exp(-gripK * dt);

      // steering
      var turn = 1.5 * (0.22 + 0.78 * grip) / (1 + Math.abs(along) * 0.032);
      // truck.up points inward here, so ground yaw must oppose the input sign.
      var yaw = -input.steer * turn * dt;
      if (yaw) {
        truck.fwd.applyAxisAngle(truck.up, yaw).normalize();
        truck.right.crossVectors(truck.fwd, truck.up).normalize();
      }
      truck.vel.copy(truck.fwd).multiplyScalar(along).addScaledVector(truck.right, lat);

      // integrate along the surface. without this the speedo climbs and the
      // truck sits still, which is not a truck.
      truck.pos.addScaledVector(truck.vel, dt);
      var thN = Math.atan2(truck.pos.y, truck.pos.x);
      var gN = groundRadiusAt(thN, truck.pos.z);
      var rN = Math.sqrt(truck.pos.x * truck.pos.x + truck.pos.y * truck.pos.y);
      if (gN > rN + 0.7) {
        // drove off an edge. do NOT snap down it, or the truck rides the cliff
        // face into the Cut instead of jumping. light enough and the lip throws
        // you; heavy and you drop like a brick.
        truck.grounded = false;
        if (!truck.spin && liftA > G) {
          truck.vel.addScaledVector(tmpV, -Math.min(KICK * (liftA - G), 30));
        }
      } else {
        truck.pos.set(gN * Math.cos(thN), gN * Math.sin(thN), truck.pos.z);
      }

      // drift adds a little slip speed back into the heading on grip
      truck.wheelSpin += (Math.abs(along) / 0.62) * dt * (truck.spin ? 3.2 : 1);

      // leave the ground? the lighter you are, the harder it throws you.
      if (!truck.spin && liftA > G * 0.995) {
        truck.grounded = false;
        var kick = Math.min(KICK * (liftA - G), 30);
        truck.vel.addScaledVector(tmpV, -kick);
        if (window.__sfx) window.__sfx.thud(0.25);
      }
    } else {
      // --- airborne -------------------------------------------------------
      // in the air the truck is a thrown object: gravity, and nothing else.
      // holding SPIN drops it faster, which is how you shorten a jump.
      var vRad2 = truck.vel.dot(tmpV);
      var aRad = G * (truck.spin ? 2.2 : 1);
      aRad -= 0.0006 * vRad2 * Math.abs(vRad2);
      truck.vel.addScaledVector(tmpV, aRad * dt);

      // air steering: yaw the flight path about the radial axis.
      // this is the whole flight skill: aim the arc at the lamp.
      if (input.steer) truck.vel.applyAxisAngle(tmpV, input.steer * AIR_YAW * dt);

      // the truck points where it is going
      tmpV2.copy(truck.vel).addScaledVector(tmpV, -truck.vel.dot(tmpV));
      if (tmpV2.lengthSq() > 1.2) truck.fwd.lerp(tmpV2.normalize(), 1 - Math.exp(-3.4 * dt)).normalize();
      truck.up.lerp(tmpV3.copy(tmpV).multiplyScalar(-1), 1 - Math.exp(-2.0 * dt)).normalize();
      truck.right.crossVectors(truck.fwd, truck.up);
      if (truck.right.lengthSq() < 1e-6) truck.right.set(0, 0, 1);
      truck.right.normalize();
      truck.fwd.crossVectors(truck.up, truck.right).normalize();

      truck.pos.addScaledVector(truck.vel, dt);
      truck.airTime += dt;
      var rad2 = Math.sqrt(truck.pos.x * truck.pos.x + truck.pos.y * truck.pos.y);
      truck.topAir = Math.max(truck.topAir, R - rad2);

      var th2 = Math.atan2(truck.pos.y, truck.pos.x);
      var g2 = groundRadiusAt(th2, truck.pos.z);
      if (rad2 >= g2) {
        // touchdown
        var impact = truck.vel.dot(tmpV);
        truck.pos.set(g2 * Math.cos(th2), g2 * Math.sin(th2), truck.pos.z);
        truck.vel.addScaledVector(tmpV, -impact);
        truck.grounded = true;
        var onPad = truck.pos.distanceTo(padCenter) < padRadius * 1.02;
        if (impact > 30) applyDamage(clamp((impact - 30) * 1.4, 0, 34), 'landing');
        if (window.__sfx) window.__sfx.thud(clamp(impact / 40, 0.2, 1));
        onLanding(onPad);
      }
    }

    // walls of the valley
    if (Math.abs(truck.pos.z) > BAND - 5) {
      var over = Math.abs(truck.pos.z) - (BAND - 5);
      truck.pos.z -= Math.sign(truck.pos.z) * over;
      truck.vel.z *= -0.25;
      applyDamage(over * 1.6, 'wall');
    }
  }

  // ================================================================ traffic ==
  var traffic = [];
  function buildTraffic(n) {
    for (var i = 0; i < traffic.length; i++) scene.remove(traffic[i].mesh);
    traffic = [];
    var rnd = mulberry32(31337);
    var colors = [0x7d8f6a, 0xc9b273, 0x8fa6ab, 0xd9c489, 0xb8402c, 0x6b6f74];
    for (var k = 0; k < n; k++) {
      var th = rnd() * Math.PI * 2;
      var dir = rnd() < 0.5 ? 1 : -1;
      var lane = dir > 0 ? -3.1 : 3.1;
      var g = new THREE.Group();
      var bodyMat = toonMat(colors[Math.floor(rnd() * colors.length)]);
      var body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 4.4), bodyMat);
      body.position.y = 1.15; body.castShadow = true; g.add(body);
      var cabm = new THREE.Mesh(new THREE.BoxGeometry(1.95, 1.15, 1.9), toonMat(PAL.wallC));
      cabm.position.set(0, 2.3, -0.4); cabm.castShadow = true; g.add(cabm);
      var wg = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 8); wg.rotateZ(Math.PI / 2);
      for (var w2 = 0; w2 < 4; w2++) {
        var wm = new THREE.Mesh(wg, toonMat(PAL.tyre));
        wm.position.set(w2 % 2 ? 1.0 : -1.0, 0.42, w2 < 2 ? -1.4 : 1.5);
        g.add(wm);
      }
      scene.add(g);
      traffic.push({ th: th, z: lane, dir: dir, speed: 7 + rnd() * 7, mesh: g, len: 4.4 });
    }
  }

  var _tq = new THREE.Quaternion();
  function updateTraffic(dt) {
    for (var i = 0; i < traffic.length; i++) {
      var t = traffic[i];
      t.th += (t.speed * t.dir / R) * dt;
      if (t.th > ROAD_TH1 - 0.25) t.th = ROAD_TH0 + 0.25;
      if (t.th < ROAD_TH0 + 0.25) t.th = ROAD_TH1 - 0.25;
      var p = groundPoint(t.th, t.z, 0);
      t.mesh.position.copy(p);
      var q = surfaceQuat(t.th, t.z, t.dir > 0 ? 0 : Math.PI);
      t.mesh.quaternion.copy(q);
      // collision with the player
      if (state === 'play') {
        var d = p.distanceTo(truck.pos);
        if (d < 3.4) {
          var rel = truck.vel.length();
          applyDamage(clamp(rel * 0.5, 2, 34), 'traffic');
          var push = truck.pos.clone().sub(p).normalize().multiplyScalar(6);
          truck.vel.add(push);
          truck.vel.addScaledVector(truck.fwd, -Math.min(rel * 0.4, 12));
          if (window.__sfx) window.__sfx.thud(0.8);
        }
      }
    }
  }

  // ================================================================= camera ==
  var camUp = new THREE.Vector3(0, 0, 1);
  var outroT = 0;
  var camPos = new THREE.Vector3();
  var camLook = new THREE.Vector3();
  var shake = 0;
  var menuT = 0;

  function updateCamera(dt) {
    var upTarget = tmpV.copy(truck.up).normalize();
    camUp.lerp(upTarget, 1 - Math.exp(-3.0 * dt)).normalize();

    if (state === 'menu' || state === 'boot') {
      menuT += dt * 0.020;
      var th = DEPOT_TH + menuT % (Math.PI * 2);
      var z = 10 * Math.sin(menuT * 1.3);
      var p = groundPoint(th, 0, 7);
      var ct = Math.cos(th), st = Math.sin(th);
      camPos.copy(p)
        .addScaledVector(new THREE.Vector3(-st, ct, 0), -16)
        .addScaledVector(new THREE.Vector3(0, 0, 1), z * 0.5);
      camera.position.lerp(camPos, 1 - Math.exp(-2.4 * dt));
      var look = groundPoint(th + 0.75, 0, 30);
      camLook.lerp(look, 1 - Math.exp(-2.4 * dt));
      camera.up.copy(new THREE.Vector3(-ct, -st, 0));
      camera.lookAt(camLook);
      camera.fov = lerp(camera.fov, 60, 1 - Math.exp(-2 * dt));
      camera.updateProjectionMatrix();
      return;
    }

    var sp = truck.vel.length();
    var back = 16.5 + sp * 0.06;
    var high = 8.4 + sp * 0.016;
    var lookFwd = 16, lookUp = 1.2;
    if (!truck.grounded) {
      // in the air, frame the far side of the ring, not the hole below it
      back += 6.5; high += 3.2;
      lookFwd = 30; lookUp = 11;
    }
    if (state === 'outro') { back += 11; high += 6; lookFwd = 6; lookUp = 5; }
    camPos.copy(truck.pos)
      .addScaledVector(truck.fwd, -back)
      .addScaledVector(truck.up, high);
    camera.position.lerp(camPos, 1 - Math.exp(-9 * dt));

    camLook.copy(truck.pos)
      .addScaledVector(truck.fwd, lookFwd)
      .addScaledVector(truck.up, lookUp);
    camera.up.copy(camUp);
    camera.lookAt(camLook);

    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake * 0.9;
      camera.position.y += (Math.random() - 0.5) * shake * 0.9;
      camera.position.z += (Math.random() - 0.5) * shake * 0.9;
      shake *= Math.exp(-6 * dt);
    }
    var targetFov = 54 + clamp(sp, 0, 55) * 0.19;
    camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-3 * dt));
    camera.updateProjectionMatrix();
  }

  // ================================================================== audio ==
  var sfx = (function () {
    var ctx = null, master = null, engGain = null, eng1 = null, eng2 = null, filt = null, windGain = null, windSrc = null;
    var enabled = false;
    function init() {
      if (ctx) return;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.0; master.connect(ctx.destination);
      // engine
      filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420; filt.Q.value = 3;
      engGain = ctx.createGain(); engGain.gain.value = 0.0;
      eng1 = ctx.createOscillator(); eng1.type = 'sawtooth'; eng1.frequency.value = 42;
      eng2 = ctx.createOscillator(); eng2.type = 'square'; eng2.frequency.value = 21;
      eng1.connect(filt); eng2.connect(filt); filt.connect(engGain); engGain.connect(master);
      eng1.start(); eng2.start();
      // wind
      var buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
      windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
      var wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 900; wf.Q.value = 0.7;
      windGain = ctx.createGain(); windGain.gain.value = 0;
      windSrc.connect(wf); wf.connect(windGain); windGain.connect(master);
      windSrc.start();
    }
    function on() { init(); if (!ctx) return; enabled = true; if (ctx.state === 'suspended') ctx.resume(); master.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 0.6); }
    function off() { enabled = false; if (master) master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3); }
    function update(v, throttle, airborne) {
      if (!ctx || !enabled) return;
      var t = ctx.currentTime;
      var sp = clamp(v / 50, 0, 1);
      eng1.frequency.setTargetAtTime(38 + sp * 118 + (throttle ? 14 : 0), t, 0.09);
      eng2.frequency.setTargetAtTime(19 + sp * 59, t, 0.09);
      filt.frequency.setTargetAtTime(300 + sp * 1500, t, 0.12);
      engGain.gain.setTargetAtTime(0.10 + sp * 0.12 + (throttle ? 0.05 : 0), t, 0.1);
      windGain.gain.setTargetAtTime(airborne ? 0.16 + sp * 0.2 : sp * 0.05, t, 0.2);
    }
    function thud(amount) {
      if (!ctx || !enabled) return;
      var t = ctx.currentTime;
      var o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(120 + Math.random() * 40, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.24);
      var g2 = ctx.createGain(); g2.gain.setValueAtTime(0.34 * amount, t);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g2); g2.connect(master); o.start(t); o.stop(t + 0.32);
      var buf = ctx.createBuffer(1, 2200, ctx.sampleRate);
      var dd = buf.getChannelData(0);
      for (var i = 0; i < dd.length; i++) dd[i] = (Math.random() * 2 - 1) * (1 - i / dd.length);
      var ns = ctx.createBufferSource(); ns.buffer = buf;
      var ng = ctx.createGain(); ng.gain.value = 0.22 * amount;
      ns.connect(ng); ng.connect(master); ns.start(t);
    }
    function horn() {
      if (!ctx || !enabled) return;
      var t = ctx.currentTime;
      [220, 277].forEach(function (f) {
        var o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
        var g2 = ctx.createGain(); g2.gain.setValueAtTime(0.0, t);
        g2.gain.linearRampToValueAtTime(0.08, t + 0.03);
        g2.gain.linearRampToValueAtTime(0, t + 0.42);
        o.connect(g2); g2.connect(master); o.start(t); o.stop(t + 0.45);
      });
    }
    return { on: on, off: off, update: update, thud: thud, horn: horn, isOn: function () { return enabled; } };
  })();
  window.__sfx = sfx;

  // ================================================================== input ==
  var input = { throttle: false, brake: false, steer: 0, spin: false };
  var keys = {};
  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    keys[e.code] = true;
    if (e.code === 'KeyM') { toggleSound(); }
    if (e.code === 'KeyR' && (state === 'play')) restartJob();
    if (e.code === 'Escape' && state === 'play') { state = 'menu'; showMenu(); }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) e.preventDefault();
  }, { passive: false });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });

  function readInput() {
    var k = keys;
    input.throttle = !!(k['KeyW'] || k['ArrowUp']);
    input.brake = !!(k['KeyS'] || k['ArrowDown']);
    input.spin = !!(k['Space'] || k['ShiftLeft']);
    var s = 0;
    if (k['KeyA'] || k['ArrowLeft']) s -= 1;
    if (k['KeyD'] || k['ArrowRight']) s += 1;
    input.steer = s;
    if (touch.steer) input.steer = touch.steer;
    if (touch.gas) input.throttle = true;
    if (touch.brake) input.brake = true;
    if (touch.spin) input.spin = true;
  }

  // touch
  var touch = { steer: 0, gas: false, brake: false, spin: false };
  function bindHold(id, on, off) {
    var el = document.getElementById(id);
    if (!el) return;
    var down = function (e) { e.preventDefault(); on(); };
    var up = function (e) { e.preventDefault(); off(); };
    el.addEventListener('touchstart', down, { passive: false });
    el.addEventListener('touchend', up, { passive: false });
    el.addEventListener('touchcancel', up, { passive: false });
    el.addEventListener('mousedown', down);
    el.addEventListener('mouseup', up);
    el.addEventListener('mouseleave', up);
  }
  bindHold('tgas', function () { touch.gas = true; }, function () { touch.gas = false; });
  bindHold('tbrake', function () { touch.brake = true; }, function () { touch.brake = false; });
  bindHold('tspin', function () { touch.spin = true; }, function () { touch.spin = false; });
  bindHold('tleft', function () { touch.steer = -1; }, function () { if (touch.steer < 0) touch.steer = 0; });
  bindHold('tright', function () { touch.steer = 1; }, function () { if (touch.steer > 0) touch.steer = 0; });
  var isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

  // ==================================================================== jobs ==
  var JOBS = [
    { client: 'THE HARDYS', cargo: 'a house', time: 195, mass: 1.0, fragility: 1.0, traffic: 5,
      line: 'A HOUSE FOR THE <span class="hl">HARDYS</span>', sub: 'THE TOWN ABOVE YOU IS THE DROP-OFF' },
    { client: 'THE SCHOOL', cargo: 'a piano', time: 180, mass: 0.94, fragility: 1.5, traffic: 7,
      line: 'A PIANO FOR THE <span class="hl">SCHOOL HALL</span>', sub: 'IT HAS TO ARRIVE IN TUNE' },
    { client: 'THE WATER BOARD', cargo: 'a water tower', time: 165, mass: 1.12, fragility: 0.85, traffic: 8,
      line: 'A WATER TOWER, <span class="hl">UPTOWN</span>', sub: 'HEAVY CARGO, SAME RING' },
    { client: 'THE NIGHT SHIFT', cargo: 'a greenhouse', time: 150, mass: 1.0, fragility: 2.0, traffic: 9,
      line: 'A GREENHOUSE, <span class="hl">NO SCRATCHES</span>', sub: 'GLASS. REMEMBER THE GLASS.' },
    { client: 'THE CHAPEL', cargo: 'a bell', time: 150, mass: 1.06, fragility: 1.2, traffic: 10,
      line: 'A BELL FOR THE <span class="hl">CHAPEL</span>', sub: 'IT SHOULD NOT RING ON ARRIVAL' },
    { client: 'THE LAST HOUSE', cargo: 'the last house', time: 140, mass: 1.14, fragility: 1.3, traffic: 12,
      line: 'THE LAST HOUSE ON THE <span class="hl">RING</span>', sub: 'NOBODY IS WATCHING. DRIVE WELL.' }
  ];
  var jobIndex = 0;
  var curJob = JOBS[0];
  var state = 'boot';
  var timeLeft = 0;
  var runTime = 0;

  // ===================================================================== HUD ==
  var el = {
    boot: document.getElementById('boot'), bootfill: document.getElementById('bootfill'), bootnote: document.getElementById('bootnote'),
    menu: document.getElementById('menu'), hud: document.getElementById('hud'), card: document.getElementById('card'),
    result: document.getElementById('result'), touch: document.getElementById('touch'),
    clock: document.getElementById('clock'), hudJob: document.getElementById('hudJob'),
    weightbar: document.getElementById('weightbar'), weightval: document.getElementById('weightval'), weightstate: document.getElementById('weightstate'),
    speednum: document.getElementById('speednum'), cargobar: document.getElementById('cargobar'), cargopct: document.getElementById('cargopct'),
    hint: document.getElementById('hint'), toast: document.getElementById('toast'), clockWrap: document.querySelector('.hud-clock'),
    cardKicker: document.getElementById('cardKicker'), cardLine1: document.getElementById('cardLine1'),
    cardLine2: document.getElementById('cardLine2'), cardTip: document.getElementById('cardTip'),
    resKicker: document.getElementById('resKicker'), resTitle: document.getElementById('resTitle'), resBody: document.getElementById('resBody'),
    resTime: document.getElementById('resTime'), resCond: document.getElementById('resCond'), resAir: document.getElementById('resAir'),
    againSub: document.getElementById('againSub'), bestline: document.getElementById('bestline'),
    targetmark: document.getElementById('targetmark')
  };

  var best = {};
  try { best = JSON.parse(localStorage.getItem('uptown.best') || '{}'); } catch (e) { best = {}; }
  function saveBest() { try { localStorage.setItem('uptown.best', JSON.stringify(best)); } catch (e) {} }
  function bestLine() {
    var keys2 = Object.keys(best);
    if (!keys2.length) return 'no deliveries on record';
    var tot = 0; keys2.forEach(function (k) { tot += best[k].t; });
    return keys2.length + ' delivered \u00b7 best ' + fmt(Math.min.apply(null, keys2.map(function (k) { return best[k].t; })));
  }
  function fmt(s) {
    s = Math.max(0, Math.round(s));
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  var toastTimer = 0;
  function toast(html, ms) {
    el.toast.innerHTML = html;
    el.toast.classList.add('on');
    toastTimer = (ms || 1500) / 1000;
  }

  // =============================================================== flow ====
  function showMenu() {
    state = 'menu';
    el.menu.classList.remove('hidden');
    el.hud.classList.add('hidden');
    el.result.classList.add('hidden');
    el.card.classList.add('hidden');
    el.touch.classList.add('hidden');
    el.bestline.textContent = bestLine();
  }

  function startJob(i) {
    jobIndex = clamp(i, 0, JOBS.length - 1);
    curJob = JOBS[jobIndex];
    placeTruckAtDepot();
    timeLeft = curJob.time;
    runTime = 0;
    delivered = false;
    truck.topAir = 0;
    truck.airTime = 0;
    buildTraffic(curJob.traffic);
    state = 'brief';
    el.menu.classList.add('hidden');
    el.result.classList.add('hidden');
    el.hud.classList.remove('hidden');
    el.touch.classList.toggle('hidden', !isTouch);
    el.card.classList.remove('hidden');
    el.cardKicker.textContent = 'JOB ' + String(jobIndex + 1).padStart(2, '0') + ' \u00b7 ' + curJob.client;
    el.cardLine1.innerHTML = curJob.line;
    el.cardLine2.textContent = curJob.sub;
    el.cardTip.innerHTML = 'hold <b>SPACE</b> to stay heavy \u00b7 let go to float';
    el.hudJob.textContent = 'JOB ' + String(jobIndex + 1).padStart(2, '0') + ' \u2014 ' + curJob.client;
    if (window.__sfx) window.__sfx.horn();
    setTimeout(function () {
      if (state !== 'brief') return;
      el.card.classList.add('hidden');
      state = 'play';
    }, 2600);
  }

  function restartJob() { startJob(jobIndex); }

  function onLanding(onPad) {
    if (state !== 'play') return;
    if (onPad) { deliver(); }
    else if (truck.airTime > 0.6) { toast('DOWN. NOT ON THE <span class="hl">PAD</span>', 1600); }
  }

  var delivered = false;
  var pending = null;
  function deliver() {
    if (delivered) return;
    delivered = true;
    // let the world finish turning over before the card covers it
    state = 'outro';
    outroT = 2.6;
    pending = true;
    showResultCard();
  }

  function showResultCard() {
    var cond = Math.round(truck.integrity);
    var key = String(jobIndex + 1);
    var rec = best[key];
    if (!rec || runTime < rec.t) { best[key] = { t: runTime, c: cond }; saveBest(); }
    el.resKicker.textContent = 'DELIVERED';
    el.resTitle.textContent = curJob.client.charAt(0) + curJob.client.slice(1).toLowerCase() + ' are in.';
    var lines = [
      'House intact. Nobody saw you cry.',
      'Signed for at the pad. The town above you is now below you.',
      'Down on the ceiling, upright, and paid.'
    ];
    el.resBody.textContent = cond > 92 ? lines[2] : (cond > 60 ? lines[1] : 'It arrived. Most of it.');
    el.resTime.textContent = fmt(runTime);
    el.resCond.textContent = cond + '%';
    el.resAir.textContent = truck.airTime.toFixed(1) + 's';
    el.touch.classList.add('hidden');
    var next = jobIndex + 1;
    if (next < JOBS.length) {
      el.againSub.textContent = 'job ' + (next + 1) + ' \u00b7 ' + JOBS[next].client.toLowerCase();
      el.againSub.parentElement.dataset.mode = 'next';
    } else {
      el.againSub.textContent = 'from the top';
      el.againSub.parentElement.dataset.mode = 'loop';
    }
    if (window.__sfx) window.__sfx.horn();
  }

  function openResult() {
    el.result.classList.remove('hidden');
    pending = null;
  }

  function fail(why) {
    if (state === 'result') return;
    state = 'result';
    el.resKicker.textContent = 'RUN OVER';
    el.resTitle.textContent = why.title;
    el.resBody.textContent = why.body;
    el.resTime.textContent = fmt(runTime);
    el.resCond.textContent = Math.round(truck.integrity) + '%';
    el.resAir.textContent = truck.airTime.toFixed(1) + 's';
    el.result.classList.remove('hidden');
    el.touch.classList.add('hidden');
    el.againSub.textContent = 'try job ' + (jobIndex + 1) + ' again';
    el.againSub.parentElement.dataset.mode = 'retry';
    if (window.__sfx) window.__sfx.thud(1);
  }

  document.getElementById('playbtn').addEventListener('click', function () {
    if (!sfx.isOn()) { sfx.on(); document.getElementById('soundbtn').textContent = 'SOUND: ON'; }
    startJob(0);
  });
  document.getElementById('againbtn').addEventListener('click', function () {
    var mode = this.dataset.mode || 'next';
    if (mode === 'next') startJob(jobIndex + 1);
    else if (mode === 'loop') startJob(0);
    else startJob(jobIndex);
  });
  document.getElementById('menubtn').addEventListener('click', function () { showMenu(); });
  function toggleSound() {
    if (sfx.isOn()) { sfx.off(); document.getElementById('soundbtn').textContent = 'SOUND: OFF'; }
    else { sfx.on(); document.getElementById('soundbtn').textContent = 'SOUND: ON'; }
  }
  document.getElementById('soundbtn').addEventListener('click', toggleSound);

  // =================================================================== loop ==
  var last = performance.now();
  var hudAcc = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;

    readInput();

    if (state === 'play' || state === 'brief' || state === 'outro') {
      if (!window.__pause) { acc += dt; }
      var steps = 0;
      var liveInput = state === 'play' ? input : { throttle: false, brake: true, steer: 0, spin: false };
      while (!window.__pause && acc >= PHYS_DT && steps < 8) {
        stepPhysics(PHYS_DT, liveInput);
        acc -= PHYS_DT;
        steps++;
      }
      if (acc > PHYS_DT * 8) acc = 0;
      if (state === 'play') {
        timeLeft -= dt;
        runTime += dt;
        if (truck.integrity <= 0.5) {
          fail({ title: 'The house is firewood.', body: 'Somewhere between the road and the ceiling, the load came apart. The Hardys are not going to be happy, and the Hardys are the easy ones.' });
        } else if (Math.sqrt(truck.pos.x * truck.pos.x + truck.pos.y * truck.pos.y) > R + 26) {
          fail({ title: 'Straight into the Cut.', body: 'Thirty five metres of nothing, and you found the bottom of it. The house is somewhere down there with the last three lorries.' });
        } else if (timeLeft <= 0) {
          fail({ title: 'Uptown closed at six.', body: 'The gate shuts on the dot. You were still on the ring when it did.' });
        }
        var d = truck.pos.distanceTo(padCenter);
        if (truck.grounded && d < padRadius && truck.vel.length() < 26) deliver();
      }
    } else {
      // idle physics so the truck settles
      acc += dt;
      var s2 = 0;
      while (acc >= PHYS_DT && s2 < 4) { stepPhysics(PHYS_DT, { throttle: false, brake: true, steer: 0, spin: true }); acc -= PHYS_DT; s2++; }
    }

    if (state === 'outro') {
      outroT -= dt;
      if (outroT <= 0) { state = 'result'; if (pending) openResult(); }
    }

    // visuals
    updateTraffic(dt);
    truckMesh.position.copy(truck.pos);
    truckQuat(tmpQ);
    truckMesh.quaternion.slerp(tmpQ, 1 - Math.exp(-14 * dt));
    var wh = truckMesh.userData.wheels;
    for (var i = 0; i < wh.length; i++) wh[i].rotation.x = -truck.wheelSpin;
    var lean = clamp(truck.vel.dot(truck.right) * 0.012, -0.12, 0.12);
    truckMesh.rotateZ(-lean);

    // sun follows the truck so shadows stay tight
    var nrm = tmpV3.copy(truck.up).multiplyScalar(-1);
    sun.position.copy(truck.pos).addScaledVector(nrm, 52).addScaledVector(truck.fwd, 62);
    sun.target.position.copy(truck.pos);
    sun.target.updateMatrixWorld();
    rim.position.copy(truck.pos).addScaledVector(nrm, 40).addScaledVector(truck.fwd, -50);

    updateCamera(dt);

    // HUD
    hudAcc += dt;
    if (hudAcc > 0.05 && (state === 'play' || state === 'brief')) {
      hudAcc = 0;
      var v = truck.vel.length();
      var w = weightOf(v);
      el.speednum.textContent = Math.round(v * 3.6);
      el.weightval.textContent = w.toFixed(2);
      el.weightbar.style.transform = 'scaleX(' + clamp(w / 2, 0.02, 1) + ')';
      var st = truck.spin ? 'spinning' : (w > 0.72 ? 'planted' : (w > 0.32 ? 'getting light' : 'nearly weightless'));
      el.weightstate.textContent = st;
      el.clock.textContent = fmt(timeLeft);
      el.clockWrap.classList.toggle('low', timeLeft < 30);
      el.cargobar.style.transform = 'scaleX(' + clamp(truck.integrity / 100, 0, 1) + ')';
      el.cargobar.classList.toggle('warn', truck.integrity < 45);
      el.cargopct.textContent = Math.round(truck.integrity);
      var lift = LIFT_C * v * v * v / (curJob.mass || 1);
      if (v > 0.5) {
        if (truck.spin) el.hint.textContent = 'spinning: weight doubled, brakes live';
        else if (lift > G) el.hint.textContent = 'AIRBORNE \u00b7 steer with A and D';
        else if (lift > G * 0.7) el.hint.textContent = 'nearly light \u00b7 let go to lift off';
        else el.hint.textContent = 'hold SPACE to stay on the road';
      }
      var toPad = truck.pos.distanceTo(padCenter);
      el.targetmark.classList.toggle('on', !truck.grounded);
      if (!truck.grounded) el.targetmark.innerHTML = '<span></span>UPTOWN ' + Math.round(toPad) + ' M';
    }
    if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) el.toast.classList.remove('on'); }

    if (sfx.isOn()) sfx.update(truck.vel.length(), input.throttle, !truck.grounded);

    renderer.render(scene, camera);
  }

  // =================================================================== boot ==
  function resize() {
    var w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  placeTruckAtDepot();
  buildTraffic(4);
  camera.position.copy(groundPoint(DEPOT_TH + 0.5, 20, 12));
  camLook.copy(groundPoint(DEPOT_TH + 0.9, 0, 0));
  camera.lookAt(camLook);

  var bootP = 0;
  var bootTimer = setInterval(function () {
    bootP += 0.18 + Math.random() * 0.14;
    el.bootfill.style.width = Math.min(100, bootP * 100) + '%';
    if (bootP >= 1) {
      clearInterval(bootTimer);
      setTimeout(function () {
        el.boot.classList.add('hidden');
        showMenu();
      }, 260);
    }
  }, 110);

  requestAnimationFrame(function (t) { last = t; frame(t); });
  window.__uptown = {
    truck: truck, get state() { return state; }, jobs: JOBS, startJob: startJob,
    camera: camera, scene: scene, pad: padCenter, R: R,
    sim: function (secs, inp) {
      var n = Math.round(secs / PHYS_DT), out = [];
      inp = inp || { throttle: false, brake: false, steer: 0, spin: false };
      for (var i = 0; i < n; i++) {
        stepPhysics(PHYS_DT, inp);
        if (i % 30 === 0) out.push({
          t: +(i * PHYS_DT).toFixed(1),
          th: +Math.atan2(truck.pos.y, truck.pos.x).toFixed(2),
          kmh: Math.round(truck.vel.length() * 3.6),
          g: truck.grounded, hp: Math.round(truck.integrity),
          r: Math.round(Math.sqrt(truck.pos.x * truck.pos.x + truck.pos.y * truck.pos.y))
        });
      }
      return out;
    }
  };
})();
