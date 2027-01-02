(function (global) {
  "use strict";
  var THREE = global.THREE;

  function noop() {}
  var API = {
    ready: false,
    init: function () {
      return false;
    },
    resize: noop,
    setCandlesLit: noop,
    blowOut: noop,
    cut: function (o) {
      if (o && o.onDone) o.onDone();
    },
    beginCutting: function (o) {
      if (o && o.onDone) o.onDone();
    },
    reset: noop,
    setAge: noop,
    onCandleTap: null,
    onCandleSwipeUp: null,
  };
  global.Cake3D = API;
  if (!THREE) {
    console.warn("Cake3D: three.js not loaded");
    return;
  }

  /* ---------- dimensions ---------- */
  var TAU = Math.PI * 2,
    HALF_PI = Math.PI / 2;
  var BASE_Y = 0.05; // the cake sits on the plate
  var TIERS = [
    { r: 1.75, h: 1.1 },
    { r: 1.1, h: 0.95 },
  ];
  var TOP1 = BASE_Y + TIERS[0].h; // top of the big tier
  var TOP2 = TOP1 + TIERS[1].h; // top of the small tier

  // The slice that gets cut out. Angles are measured from the front (towards
  // the viewer), + = to the right.
  var WEDGE_W = TAU / 9; // 40 degrees
  var W0 = (TAU / 45) * 4;
  var W1 = W0 + WEDGE_W;
  var WEDGE_C = W0 + WEDGE_W / 2;
  var SLICE_BIAS = 0.8; // slice is shown to the right, so the knife is seen side-on
  var SLIDE = 0.7; // how far the slice slides out
  var ROTATE = false; // true brings back drag-to-rotate, zoom and the idle spin
  var KN = { up: TOP2 + 0.4, down: BASE_Y, out: 1.62, inn: 0.15 }; // knife heights / radii

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }
  function easeOut(p) {
    return 1 - Math.pow(1 - p, 3);
  }
  function easeIn(p) {
    return p * p * p;
  }
  function easeInOut(p) {
    return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  }
  function lerp(a, b, p) {
    return a + (b - a) * p;
  }
  function norm(t) {
    return ((t % TAU) + TAU) % TAU;
  }
  function wrapPi(a) {
    return ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  }
  function inWedge(t) {
    t = norm(t);
    return t >= W0 - 1e-6 && t <= W1 + 1e-6;
  }

  /* ---------- canvas textures ---------- */
  function mkCanvas(w, h) {
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  function mkTex(canvas) {
    var t = new THREE.CanvasTexture(canvas);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }
  function glowTexture(rgb) {
    var c = mkCanvas(128, 128),
      x = c.getContext("2d");
    var g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(" + rgb + ",.85)");
    g.addColorStop(0.4, "rgba(" + rgb + ",.25)");
    g.addColorStop(1, "rgba(" + rgb + ",0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    return mkTex(c);
  }
  // cut face: chocolate sponge with cream and raspberry layers
  function faceTexture() {
    var W = 512,
      Hh = 256,
      c = mkCanvas(W, Hh),
      x = c.getContext("2d"),
      i;
    var sd = 3;
    function r() {
      sd = (sd * 16807) % 2147483647;
      return (sd - 1) / 2147483646;
    }
    var g = x.createLinearGradient(0, 0, 0, Hh);
    g.addColorStop(0, "#5b2f1b");
    g.addColorStop(1, "#3b1b0d");
    x.fillStyle = g;
    x.fillRect(0, 0, W, Hh);
    for (i = 0; i < 800; i++) {
      // crumb
      x.globalAlpha = 0.35;
      x.fillStyle = r() < 0.5 ? "#2a1208" : "#7a4a2c";
      x.beginPath();
      x.arc(r() * W, r() * Hh, 0.7 + r() * 1.6, 0, TAU);
      x.fill();
    }
    x.globalAlpha = 1;
    function band(y0, y1, c0, c1) {
      var gg = x.createLinearGradient(0, y0 * Hh, 0, y1 * Hh);
      gg.addColorStop(0, c0);
      gg.addColorStop(1, c1 || c0);
      x.fillStyle = gg;
      x.fillRect(0, y0 * Hh, W, (y1 - y0) * Hh + 1);
    }
    band(0.24, 0.31, "#fbe4ea", "#eeaec2"); // pink cream
    band(0.31, 0.325, "#2b1209"); // ganache line
    band(0.52, 0.59, "#ee8aa6", "#d9507a"); // raspberry layer
    band(0.59, 0.605, "#2b1209");
    band(0.78, 0.85, "#fbe4ea", "#eeaec2"); // pink cream
    band(0.85, 0.865, "#2b1209");
    x.fillStyle = "rgba(255,255,255,.35)"; // little seeds in the jam
    for (i = 0; i < 40; i++) {
      x.beginPath();
      x.arc(r() * W, (0.53 + r() * 0.05) * Hh, 1.1, 0, TAU);
      x.fill();
    }
    return mkTex(c);
  }
  // painted studio environment so the chocolate glaze shows real highlights
  function envTexture() {
    var c = mkCanvas(1024, 512),
      g = c.getContext("2d");
    var gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, "#dfe8f3");
    gr.addColorStop(0.5, "#7c8591");
    gr.addColorStop(1, "#2b2420");
    g.fillStyle = gr;
    g.fillRect(0, 0, 1024, 512);
    g.fillStyle = "#ffffff";
    g.fillRect(100, 80, 200, 110);
    g.fillStyle = "#fff1dc";
    g.fillRect(600, 60, 260, 80);
    g.fillStyle = "#cfe0ff";
    g.fillRect(430, 140, 70, 190);
    g.fillStyle = "#ffffff";
    g.fillRect(900, 120, 60, 150);
    var t = new THREE.CanvasTexture(c);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.encoding = THREE.sRGBEncoding;
    return t;
  }

  /* ============================================================ */
  var S = null; // all state lives here once initialised

  // a decoration at angle a (x = cos a, z = sin a) goes with the slice or with the rest
  function sideOf(a) {
    return inWedge(HALF_PI - a) ? S.wedge : S.rest;
  }

  /* ---------- build the whole scene ---------- */
  function buildScene(renderer, mobile) {
    var scene = (S.scene = new THREE.Scene());
    var root = (S.root = new THREE.Group());
    scene.add(root);
    var cake = (S.cake = new THREE.Group());
    root.add(cake);
    S.rest = new THREE.Group();
    S.wedge = new THREE.Group();
    cake.add(S.rest, S.wedge);

    var seed = 11;
    function rnd() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }
    function sm(a, b, x) {
      var t = clamp((x - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    }
    function V(x, y) {
      return new THREE.Vector2(x, y);
    }
    function mesh(g, m, cast) {
      var o = new THREE.Mesh(g, m);
      o.castShadow = cast !== false;
      o.receiveShadow = true;
      return o;
    }
    function segs(n, len) {
      return Math.max(3, Math.ceil((n * len) / TAU));
    }
    var i, k;

    /* studio reflections */
    try {
      var pm = new THREE.PMREMGenerator(renderer);
      scene.environment = pm.fromEquirectangular(envTexture()).texture;
      pm.dispose();
    } catch (e) {
      console.warn("Cake3D: no environment map", e);
    }

    /* lights */
    var key = new THREE.DirectionalLight(0xfff0dd, 1.1);
    key.position.set(5, 9, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    key.shadow.bias = mobile ? -0.0012 : -0.0004;
    if (mobile) key.shadow.normalBias = 0.02; // smaller shadow map on phones needs a little more bias
    var sc = key.shadow.camera;
    sc.left = -4.6;
    sc.right = 4.6;
    sc.top = 5;
    sc.bottom = -4;
    sc.near = 1;
    sc.far = 26;
    scene.add(key);
    var rim = new THREE.DirectionalLight(0x9fc4ff, 0.7);
    rim.position.set(-6, 5, -6);
    scene.add(rim);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x554438, 0.35));

    /* shadow catcher */
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.ShadowMaterial({ opacity: 0.3 }),
    );
    ground.rotation.x = -HALF_PI;
    ground.position.y = -0.002;
    ground.receiveShadow = true;
    scene.add(ground);

    /* materials */
    var choc = new THREE.MeshPhysicalMaterial({
      color: 0x4a2514,
      roughness: 0.3,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.15,
      side: THREE.DoubleSide,
    });
    var dark = new THREE.MeshPhysicalMaterial({
      color: 0x2e160b,
      roughness: 0.35,
      clearcoat: 0.8,
      clearcoatRoughness: 0.15,
      side: THREE.DoubleSide,
    });
    var pinkCream = new THREE.MeshPhysicalMaterial({
      color: 0xe2728f,
      roughness: 0.25,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.1,
      side: THREE.DoubleSide,
    });
    var gold = new THREE.MeshStandardMaterial({
      color: 0xd8ac4e,
      metalness: 1,
      roughness: 0.22,
      side: THREE.DoubleSide,
    });
    var china = new THREE.MeshPhysicalMaterial({
      color: 0xf7f3ee,
      roughness: 0.25,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
    });
    var faceMat = new THREE.MeshStandardMaterial({
      map: faceTexture(),
      roughness: 0.8,
      side: THREE.DoubleSide,
    });

    /* plate */
    var platePts = [
      V(0.001, 0),
      V(1.7, 0),
      V(1.95, 0.02),
      V(2.3, 0.09),
      V(2.6, 0.17),
      V(2.62, 0.2),
      V(2.58, 0.21),
      V(2.3, 0.13),
      V(1.95, 0.07),
      V(1.7, 0.05),
      V(0.001, 0.05),
    ];
    var plate = mesh(new THREE.LatheGeometry(platePts, 128), china);
    root.add(plate);

    /* instanced decorations: split between the slice and the rest by angle */
    var bags = [];
    function bag(geo, mat, colored) {
      var b = { geo: geo, mat: mat, colored: colored, rest: [], wedge: [] };
      b.add = function (a, p, s, rot, order, c) {
        (inWedge(HALF_PI - a) ? b.wedge : b.rest).push({
          p: p,
          s: s,
          r: rot,
          order: order,
          c: c,
        });
      };
      bags.push(b);
      return b;
    }
    function fillBag(b, list, parent) {
      if (!list.length) return;
      var m = new THREE.InstancedMesh(b.geo, b.mat, list.length),
        d = new THREE.Object3D(),
        col = new THREE.Color();
      list.forEach(function (it, n) {
        d.position.set(it.p[0], it.p[1], it.p[2]);
        d.rotation.order = it.order || "XYZ";
        d.rotation.set(
          it.r ? it.r[0] : 0,
          it.r ? it.r[1] : 0,
          it.r ? it.r[2] : 0,
        );
        var s = it.s;
        if (typeof s === "number") d.scale.set(s, s, s);
        else if (s) d.scale.set(s[0], s[1], s[2]);
        else d.scale.set(1, 1, 1);
        d.updateMatrix();
        m.setMatrixAt(n, d.matrix);
        if (b.colored) {
          col.set(it.c);
          m.setColorAt(n, col);
        }
      });
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      parent.add(m);
    }

    // a swept object (made with a phi range) goes into both the cake and the slice
    function swept(make, mat) {
      var a = mesh(make(W1, TAU - WEDGE_W), mat),
        b = mesh(make(W0, WEDGE_W), mat);
      S.rest.add(a);
      S.wedge.add(b);
      return [a, b];
    }

    /* tier body with softly rounded edges */
    function tierGeo(r, h, ps, pl) {
      var R = 0.08,
        n = 8,
        p = [V(0.001, 0)],
        q,
        a;
      for (q = 0; q <= n; q++) {
        a = -HALF_PI + (q / n) * HALF_PI;
        p.push(V(r - R + Math.cos(a) * R, R + Math.sin(a) * R));
      }
      for (q = 0; q <= n; q++) {
        a = (q / n) * HALF_PI;
        p.push(V(r - R + Math.cos(a) * R, h - R + Math.sin(a) * R));
      }
      p.push(V(0.001, h));
      return new THREE.LatheGeometry(p, segs(160, pl), ps, pl);
    }
    // cream that flows over the edge: smooth lobes, tapered to merge with the wall
    function lenFn(th, ph, maxL) {
      var s =
        Math.sin(5 * th + ph) * 0.5 +
        Math.sin(8 * th + ph * 1.7) * 0.36 +
        Math.sin(13 * th + ph * 0.6) * 0.26 +
        Math.sin(21 * th + ph) * 0.1;
      return Math.min(maxL, 0.14 + 0.5 * Math.pow(Math.max(0, s + 0.12), 1.35));
    }
    function skirt(r, topY, ph, maxL, ts, tl) {
      var g = new THREE.CylinderGeometry(
          r,
          r,
          1,
          segs(200, tl),
          30,
          true,
          ts,
          tl,
        ),
        pos = g.attributes.position;
      for (var n = 0; n < pos.count; n++) {
        var x = pos.getX(n),
          y = pos.getY(n),
          z = pos.getZ(n),
          th = Math.atan2(z, x),
          v = 0.5 - y;
        var off =
          -0.011 * (1 - sm(0, 0.1, v)) +
          0.03 * sm(0.04, 0.3, v) * (1 - sm(0.8, 1, v));
        var rr = r + off;
        pos.setXYZ(
          n,
          Math.cos(th) * rr,
          topY - v * lenFn(th, ph, maxL),
          Math.sin(th) * rr,
        );
      }
      g.computeVertexNormals();
      return g;
    }

    var uSph = new THREE.SphereGeometry(1, 14, 10);
    var pearlPink = bag(uSph, pinkCream),
      pearlDark = bag(uSph, dark);
    var goldBead = bag(uSph, gold),
      darkBead = bag(uSph, dark);
    var garPink = bag(uSph, pinkCream),
      garGold = bag(uSph, gold);

    var y = BASE_Y,
      tops = [];
    TIERS.forEach(function (t, ti) {
      var yb = y;
      swept(function (ps, pl) {
        return tierGeo(t.r, t.h, ps, pl);
      }, choc).forEach(function (m) {
        m.position.y = yb;
      });
      var ph = ti * 1.9 + 0.4,
        topY = yb + t.h - 0.04,
        maxL = t.h * 0.62;
      swept(function (ps, pl) {
        return skirt(t.r, topY, ph, maxL, ps, pl);
      }, pinkCream);

      // droplet beads at the tips of the longest drips
      var N = 720,
        L = [];
      for (k = 0; k < N; k++) L.push(lenFn((k / N) * TAU - Math.PI, ph, maxL));
      for (k = 0; k < N; k++) {
        var a0 = L[(k + N - 1) % N],
          b0 = L[k],
          c0 = L[(k + 1) % N];
        if (b0 > 0.28 && b0 > a0 && b0 >= c0 && b0 < maxL - 0.001) {
          var th = (k / N) * TAU - Math.PI,
            bead = mesh(new THREE.SphereGeometry(0.055, 20, 14), pinkCream);
          bead.scale.y = 1.15;
          bead.position.set(
            Math.cos(th) * (t.r + 0.008),
            topY - b0 + 0.035,
            Math.sin(th) * (t.r + 0.008),
          );
          sideOf(th).add(bead);
        }
      }
      // chocolate pearls at the base
      var n = Math.round((TAU * t.r) / 0.17);
      for (k = 0; k < n; k++) {
        var an = (k / n) * TAU;
        (k % 3 === 0 ? pearlPink : pearlDark).add(
          an,
          [
            Math.cos(an) * (t.r + 0.005),
            yb + 0.07,
            Math.sin(an) * (t.r + 0.005),
          ],
          [0.078, 0.078 * 0.85, 0.078],
        );
      }
      // gold bead garlands on the side
      var ns = Math.round(t.r * 8),
        sw,
        bi;
      for (sw = 0; sw < ns; sw++) {
        for (bi = 0; bi < 8; bi++) {
          var s2 = bi / 8,
            ang = ((sw + s2) / ns) * TAU,
            yy = yb + t.h * 0.26 - Math.sin(Math.PI * s2) * 0.09;
          var pos3 = [
            Math.cos(ang) * (t.r + 0.012),
            yy,
            Math.sin(ang) * (t.r + 0.012),
          ];
          if (bi % 4 === 0) garPink.add(ang, pos3, 0.04);
          else garGold.add(ang, pos3, 0.026);
        }
      }
      y += t.h;
      tops.push(y);
    });

    /* cut faces showing the layers (one on each side of the slice) */
    function face(theta, ti, parent) {
      var t = TIERS[ti],
        yb = ti ? TOP1 : BASE_Y,
        w = t.r - 0.012;
      var m = new THREE.Mesh(new THREE.PlaneGeometry(w, t.h), faceMat);
      m.position.set(
        (Math.sin(theta) * w) / 2,
        yb + t.h / 2,
        (Math.cos(theta) * w) / 2,
      );
      m.rotation.y = theta - HALF_PI;
      m.receiveShadow = true;
      parent.add(m);
    }
    [0, 1].forEach(function (ti) {
      face(W0, ti, S.wedge);
      face(W1, ti, S.wedge);
      face(W0, ti, S.rest);
      face(W1, ti, S.rest);
    });

    /* gold flakes and sprinkles */
    var flakeBag = bag(new THREE.CircleGeometry(1, 5), gold);
    function flakes(count, r0, r1, yy) {
      for (var f = 0; f < count; f++) {
        var a = rnd() * TAU,
          r = r0 + rnd() * (r1 - r0),
          s = 0.018 + rnd() * 0.03;
        flakeBag.add(a, [Math.cos(a) * r, yy + 0.004, Math.sin(a) * r], s, [
          -HALF_PI,
          0,
          rnd() * 6,
        ]);
      }
    }
    var SPC = [0xff6f9c, 0x7fdcc0, 0xffd54a, 0x7fb2ff, 0xffffff];
    var sprBag = bag(
      new THREE.CylinderGeometry(0.011, 0.011, 0.07, 6),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
      true,
    );
    function sprinkles(count, r0, r1, yy) {
      for (var s = 0; s < count; s++) {
        var a = rnd() * TAU,
          r = r0 + rnd() * (r1 - r0);
        sprBag.add(
          a,
          [Math.cos(a) * r, yy + 0.012, Math.sin(a) * r],
          1,
          [0, rnd() * 6, HALF_PI],
          "YXZ",
          SPC[s % SPC.length],
        );
      }
    }

    /* toppings */
    var MAC = [0xf6a1bd, 0x9fe0c4, 0xc6a8ee, 0xffd36e].map(function (c) {
      return new THREE.MeshPhysicalMaterial({
        color: c,
        roughness: 0.45,
        clearcoat: 0.3,
      });
    });
    var cream = new THREE.MeshPhysicalMaterial({
      color: 0xfff0f3,
      roughness: 0.4,
      clearcoat: 0.5,
    });
    var sbGeo = new THREE.LatheGeometry(
      [
        V(0.001, 0),
        V(0.03, 0.02),
        V(0.065, 0.07),
        V(0.095, 0.13),
        V(0.1, 0.18),
        V(0.08, 0.215),
        V(0.001, 0.225),
      ],
      20,
    );
    var sbMat = new THREE.MeshPhysicalMaterial({
      color: 0xd7143a,
      roughness: 0.3,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
    });
    var rbGeo = new THREE.IcosahedronGeometry(0.095, 1);
    var rbMat = new THREE.MeshPhysicalMaterial({
      color: 0xc0123f,
      roughness: 0.4,
      clearcoat: 0.5,
      flatShading: true,
    });
    var leafMat = new THREE.MeshStandardMaterial({
      color: 0x3f9a5c,
      roughness: 0.6,
    });
    var leafGeo = new THREE.SphereGeometry(0.06, 10, 8);
    var macSph = new THREE.SphereGeometry(0.12, 24, 14),
      macMid = new THREE.CylinderGeometry(0.108, 0.108, 0.05, 24);
    function macaron(r, a, yy, m) {
      var g = new THREE.Group();
      var s1 = mesh(macSph, m);
      s1.scale.y = 0.42;
      s1.position.y = -0.065;
      g.add(s1);
      var s2 = mesh(macSph, m);
      s2.scale.y = 0.42;
      s2.position.y = 0.065;
      g.add(s2);
      g.add(mesh(macMid, cream));
      g.rotation.set(0, -a, -HALF_PI);
      g.position.set(Math.cos(a) * r, yy + 0.125, Math.sin(a) * r);
      sideOf(a).add(g);
    }
    function strawberry(r, a, yy) {
      var g = new THREE.Group();
      g.add(mesh(sbGeo, sbMat));
      var lf = mesh(leafGeo, leafMat, false);
      lf.scale.set(1, 0.22, 1);
      lf.position.y = 0.222;
      g.add(lf);
      g.rotation.set(0, rnd() * 6, 1.35);
      g.position.set(Math.cos(a) * r, yy + 0.1, Math.sin(a) * r);
      sideOf(a).add(g);
    }
    function raspberry(r, a, yy) {
      var b = mesh(rbGeo, rbMat);
      b.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      b.position.set(Math.cos(a) * r, yy + 0.09, Math.sin(a) * r);
      sideOf(a).add(b);
    }
    var rosParts = [
      [0.1, 0.035, 0.035],
      [0.075, 0.034, 0.08],
      [0.05, 0.03, 0.118],
      [0.025, 0.026, 0.145],
    ].map(function (p) {
      return { geo: new THREE.TorusGeometry(p[0], p[1], 10, 28), y: p[2] };
    });
    var rosTip = new THREE.SphereGeometry(0.03, 12, 10);
    function rosette(r, a, yy) {
      var g = new THREE.Group();
      rosParts.forEach(function (p) {
        var tq = mesh(p.geo, pinkCream);
        tq.rotation.x = HALF_PI;
        tq.position.y = p.y;
        g.add(tq);
      });
      var tip = mesh(rosTip, pinkCream);
      tip.position.y = 0.17;
      g.add(tip);
      g.position.set(Math.cos(a) * r, yy, Math.sin(a) * r);
      sideOf(a).add(g);
    }
    var curlGeo = new THREE.CylinderGeometry(
      0.06,
      0.06,
      0.3,
      16,
      1,
      true,
      0,
      3.3,
    );
    var Tb = tops[0],
      T = tops[1],
      a,
      a2;

    // big tier crown
    flakes(110, 1.2, 1.7, Tb);
    sprinkles(170, 1.2, 1.62, Tb);
    for (k = 0; k < 14; k++) {
      a = (k / 14) * TAU;
      macaron(1.42, a, Tb, MAC[k % 4]);
      if (k % 2) raspberry(1.42, a + Math.PI / 14, Tb);
      else strawberry(1.42, a + Math.PI / 14, Tb);
    }
    for (k = 0; k < 44; k++) {
      a = (k / 44) * TAU;
      (k % 2 ? goldBead : darkBead).add(
        a,
        [Math.cos(a) * 1.66, Tb + 0.05, Math.sin(a) * 1.66],
        0.05,
      );
    }

    // small tier crown: curls, macarons, rosettes
    flakes(60, 0.4, 1.0, T);
    sprinkles(120, 0.4, 1.0, T);
    for (k = 0; k < 40; k++) {
      a = (k / 40) * TAU;
      (k % 2 ? goldBead : darkBead).add(
        a,
        [Math.cos(a) * 1.0, T + 0.05, Math.sin(a) * 1.0],
        0.05,
      );
    }
    // (the standing chocolate shards that used to surround the candles are gone, so the candles stand clear)
    for (k = 0; k < 12; k++) {
      a2 = (k / 12) * TAU + 0.2;
      var cu = mesh(curlGeo, choc);
      cu.rotation.set(0, 0, HALF_PI);
      var cp = new THREE.Group();
      cp.add(cu);
      cp.position.set(Math.cos(a2) * 0.74, T + 0.06, Math.sin(a2) * 0.74);
      cp.rotation.set(rnd() * 0.5, rnd() * 6, rnd() * 0.5);
      sideOf(a2).add(cp);
    }
    for (k = 0; k < 8; k++) macaron(0.88, ((k + 0.5) / 8) * TAU, T, MAC[k % 4]);
    for (k = 0; k < 9; k++) {
      var rA = ((k + 0.5) / 9) * TAU;
      rosette(0.56, rA, T);
      raspberry(0.56, rA, T + 0.13);
    }

    bags.forEach(function (b) {
      fillBag(b, b.rest, S.rest);
      fillBag(b, b.wedge, S.wedge);
    });

    /* candles: thick and tall (they sit on the top tier and are not part of the slice) */
    var CH = (S.candleH = 0.85),
      CR = 0.07,
      CRING = 0.17;
    var cg = (S.candles = new THREE.Group());
    cg.position.y = T;
    root.add(cg);
    S.flames = [];
    var candleCols = [0xf6a1bd, 0x9fe0c4, 0xffd36e],
      glowTex = glowTexture("255,196,96");
    for (k = 0; k < 3; k++) {
      var ca = (k / 3) * TAU + HALF_PI,
        cx = Math.cos(ca) * CRING,
        cz = Math.sin(ca) * CRING;
      var cd = mesh(
        new THREE.CylinderGeometry(CR, CR, CH, 28),
        new THREE.MeshStandardMaterial({
          color: candleCols[k],
          roughness: 0.45,
        }),
      );
      cd.position.set(cx, CH / 2, cz);
      cg.add(cd);
      var wk = mesh(
        new THREE.CylinderGeometry(0.011, 0.011, 0.1, 6),
        new THREE.MeshBasicMaterial({ color: 0x111111 }),
        false,
      );
      wk.position.set(cx, CH + 0.04, cz);
      cg.add(wk);
      var fl = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xffc24d }),
      );
      fl.position.set(cx, CH + 0.12, cz);
      fl.scale.set(0.0001, 0.0001, 0.0001);
      fl.visible = false;
      cg.add(fl);
      var gs = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      gs.position.set(cx, CH + 0.2, cz);
      gs.scale.set(0.0001, 0.0001, 1);
      gs.visible = false;
      cg.add(gs);
      S.flames.push({
        mesh: fl,
        glow: gs,
        phase: k * 1.7,
        x: cx,
        z: cz,
        top: CH + 0.05,
      });
    }
    S.glow = new THREE.PointLight(0xffb15a, 0, 5.5);
    S.glow.position.set(0, CH + 0.35, 0);
    cg.add(S.glow);
    S.hit = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 1.6, 12),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    S.hit.position.y = 0.8;
    cg.add(S.hit);
    S.smokeTex = glowTexture("235,235,250");

    /* knife + score lines used by the cut animation */
    var knife = (S.knife = new THREE.Group());
    knife.visible = false;
    var steel = new THREE.MeshStandardMaterial({
      color: 0xdfe2ee,
      metalness: 0.9,
      roughness: 0.22,
    });
    var KL = 1.8,
      blade = new THREE.Shape();
    blade.moveTo(0, 0);
    blade.lineTo(0.15, 0.3);
    blade.lineTo(0.15, KL);
    blade.lineTo(-0.15, KL);
    blade.lineTo(-0.15, 0.3);
    blade.lineTo(0, 0);
    var bm = new THREE.Mesh(
      new THREE.ExtrudeGeometry(blade, { depth: 0.025, bevelEnabled: false }),
      steel,
    );
    bm.position.z = -0.0125;
    bm.castShadow = true;
    knife.add(bm);
    var guard = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, 0.09), steel);
    guard.position.y = KL + 0.03;
    knife.add(guard);
    var handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.065, 0.8, 14),
      new THREE.MeshStandardMaterial({ color: 0x7a4a28, roughness: 0.55 }),
    );
    handle.position.y = KL + 0.45;
    handle.castShadow = true;
    knife.add(handle);
    root.add(knife);

    S.creases = []; // [side][tier]
    [W0, W1].forEach(function (th) {
      var row = [];
      [
        [TOP1, TIERS[0].r - 0.03],
        [TOP2, TIERS[1].r - 0.02],
      ].forEach(function (cfg) {
        var m = new THREE.Mesh(
          new THREE.PlaneGeometry(1, 0.03),
          new THREE.MeshBasicMaterial({
            color: 0xffe3b8,
            transparent: true,
            opacity: 0.75,
            depthWrite: false,
          }),
        );
        m.geometry.translate(-0.5, 0, 0);
        m.position.x = cfg[1];
        m.rotation.x = -HALF_PI;
        m.visible = false;
        var holder = new THREE.Group();
        holder.rotation.y = th - HALF_PI;
        holder.position.y = cfg[0] + 0.006;
        holder.add(m);
        root.add(holder);
        row.push(m);
      });
      S.creases.push(row);
    });
  }

  /* ---------- tiny tween engine ---------- */
  function tween(dur, fn, o) {
    o = o || {};
    S.tweens.push({
      t: -(o.delay || 0),
      dur: dur,
      fn: fn,
      ease: o.ease || easeOut,
      done: o.done,
    });
  }
  function stepTweens(dt) {
    for (var i = S.tweens.length - 1; i >= 0; i--) {
      var w = S.tweens[i];
      w.t += dt;
      if (w.t < 0) continue;
      var p = clamp(w.t / w.dur, 0, 1);
      w.fn(w.ease(p), p);
      if (p >= 1) {
        S.tweens.splice(i, 1);
        if (w.done) w.done();
      }
    }
  }

  /* ---------- candle effects ---------- */
  function setLit(on) {
    S.lit = on;
    if (on) {
      S.autoRotate = false;
      var from = S.flameAmt;
      tween(
        0.35,
        function (p) {
          S.flameAmt = lerp(from, 1, p);
        },
        { ease: easeOut },
      );
    }
  }
  function puffSmoke() {
    S.flames.forEach(function (f, i) {
      for (var k = 0; k < 2; k++) {
        (function (k) {
          var sp = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: S.smokeTex,
              transparent: true,
              depthWrite: false,
              opacity: 0,
            }),
          );
          sp.userData.smoke = true;
          sp.position.set(f.x, f.top + 0.1, f.z);
          S.candles.add(sp);
          var dx = (k ? 1 : -1) * 0.12 * (1 + i * 0.3);
          tween(
            2.2,
            function (p) {
              sp.position.set(f.x + dx * p, f.top + 0.1 + p * 0.9, f.z);
              var s = 0.12 + p * 0.55;
              sp.scale.set(s, s, 1);
              sp.material.opacity =
                (p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85) * 0.6;
            },
            {
              delay: k * 0.35 + i * 0.08,
              ease: function (p) {
                return p;
              },
              done: function () {
                S.candles.remove(sp);
                sp.material.dispose();
              },
            },
          );
        })(k);
      }
    });
  }
  // gently turn the cake so the slice faces the viewer (and nudge the camera up a little)
  function turn(dur, delay, soft) {
    var dy = 0,
      dp = 0,
      last = 0,
      started = false;
    tween(
      dur,
      function (e) {
        if (!started) {
          started = true;
          if (soft && S.dragging) return;
          dy = wrapPi(-WEDGE_C + SLICE_BIAS - S.yaw);
          dp = clamp(S.pitch, 0.34, 0.9) - S.pitch;
          S.yawVel = 0;
        }
        var d = e - last;
        last = e;
        S.yaw += dy * d;
        S.pitch += dp * d;
      },
      { delay: delay || 0, ease: easeInOut },
    );
  }
  function blow() {
    if (!S.lit) return;
    var from = S.flameAmt;
    S.autoRotate = false;
    tween(
      0.25,
      function (p) {
        S.flameAmt = from * (1 - p);
      },
      {
        ease: easeIn,
        done: function () {
          S.lit = false;
          S.flameAmt = 0;
        },
      },
    );
    puffSmoke();
    if (ROTATE) turn(1.1, 0.5, true);
  }

  /* ---------- cutting ---------- */
  function setCreases(idx, rad) {
    var a = S.creases[idx][0],
      b = S.creases[idx][1];
    var l0 = clamp(TIERS[0].r - 0.03 - rad, 0, TIERS[0].r - TIERS[1].r - 0.02);
    var l1 = clamp(TIERS[1].r - 0.02 - rad, 0, TIERS[1].r - 0.12);
    a.visible = l0 > 0.002;
    if (a.visible) a.scale.x = l0;
    b.visible = l1 > 0.002;
    if (b.visible) b.scale.x = l1;
  }
  function hideCreases() {
    S.creases.forEach(function (row) {
      row.forEach(function (c) {
        c.visible = false;
      });
    });
  }
  function cut(o) {
    o = o || {};
    if (S.cutting || S.cutDone) {
      if (o.onDone) o.onDone();
      return;
    }
    S.cutting = true;
    S.autoRotate = false;
    S.lit = false;

    // face the slice first if the cake was turned away
    var dy = Math.abs(wrapPi(-WEDGE_C + SLICE_BIAS - S.yaw));
    var pre =
      dy > 0.06 || Math.abs(clamp(S.pitch, 0.34, 0.9) - S.pitch) > 0.03
        ? clamp(0.25 + dy * 0.12, 0.25, 0.5)
        : 0;
    if (pre) turn(pre, 0);
    var K = 0.8;
    function at(x) {
      return pre + x * K;
    }
    function dur(x) {
      return x * K;
    }

    // candles shrink away
    tween(
      dur(0.35),
      function (p) {
        S.candles.scale.setScalar(Math.max(0.001, 1 - p));
        S.flameAmt = 0;
      },
      {
        delay: pre,
        done: function () {
          S.candles.visible = false;
        },
      },
    );

    var tipUp = TOP2 + 0.6,
      tipDown = BASE_Y,
      rOut = 1.62,
      rIn = 0.15;
    function place(theta, rad, tipY) {
      S.knife.position.set(Math.sin(theta) * rad, tipY, Math.cos(theta) * rad);
      S.knife.rotation.set(0, theta - HALF_PI, 0); // blade plane along the radial line
    }
    place(W0, rOut, tipUp);
    tween(0.01, function () {}, {
      delay: at(0.05),
      done: function () {
        S.knife.visible = true;
      },
    });

    function edge(theta, idx, t0, impact) {
      tween(
        dur(0.24),
        function (p) {
          place(theta, rOut, lerp(tipUp, tipDown, p));
        },
        {
          delay: at(t0),
          ease: easeIn,
          done: function () {
            if (impact && o.onImpact) o.onImpact();
          },
        },
      );
      tween(
        dur(0.3),
        function (p) {
          var rad = lerp(rOut, rIn, p);
          place(theta, rad, tipDown);
          setCreases(idx, rad);
        },
        { delay: at(t0 + 0.24), ease: easeInOut },
      );
      tween(
        dur(0.22),
        function (p) {
          place(theta, rIn, lerp(tipDown, tipUp, p));
        },
        { delay: at(t0 + 0.54), ease: easeOut },
      );
    }
    edge(W0, 0, 0.12, true);
    // swing across between the two cuts
    tween(
      dur(0.24),
      function (p) {
        place(lerp(W0, W1, p), lerp(rIn, rOut, p), tipUp);
      },
      { delay: at(0.88), ease: easeInOut },
    );
    edge(W1, 1, 1.12, false);

    // the slice slides out
    var slideAt = 1.95;
    tween(0.01, function () {}, {
      delay: at(1.9),
      done: function () {
        S.knife.visible = false;
      },
    });
    tween(0.01, function () {}, {
      delay: at(slideAt),
      done: function () {
        if (o.onSlice) o.onSlice();
      },
    });
    tween(
      dur(0.9),
      function (p) {
        var d = SLIDE * p;
        S.wedge.position.set(
          Math.sin(WEDGE_C) * d,
          0.09 * p,
          Math.cos(WEDGE_C) * d,
        );
      },
      {
        delay: at(slideAt),
        ease: easeOut,
        done: function () {
          S.cutDone = true;
          S.cutting = false;
          S.knife.visible = false;
          hideCreases();
          if (o.onDone) o.onDone();
        },
      },
    );
    tween(0.01, function () {}, {
      delay: at(slideAt + 0.04),
      done: hideCreases,
    });
  }

  function resetAll() {
    S.tweens.length = 0;
    S.lit = false;
    S.flameAmt = 0;
    S.cutting = false;
    S.cutDone = false;
    S.wedge.position.set(0, 0, 0);
    S.candles.visible = true;
    S.candles.scale.setScalar(1);
    S.knife.visible = false;
    hideCreases();
    S.candles.children.slice().forEach(function (ch) {
      if (ch.userData && ch.userData.smoke) {
        S.candles.remove(ch);
        if (ch.material) ch.material.dispose();
      }
    });
    S.autoRotate = ROTATE && !S.touched && !S.reduceMotion;
    S.cutMode = null;
  }

  /* ---------- camera / rendering ---------- */
  function applyCamera() {
    var d = S.dist,
      p = S.pitch;
    S.camera.position.set(0, S.target.y + Math.sin(p) * d, Math.cos(p) * d);
    S.camera.lookAt(S.target);
    S.root.rotation.y = S.yaw;
  }
  function fitDist() {
    var a = S.w / Math.max(1, S.h),
      half = 3.2;
    var d =
      half /
      (Math.tan(THREE.MathUtils.degToRad(S.camera.fov / 2)) * Math.min(1, a));
    S.baseDist = Math.max(9, d);
    S.dist = clamp(S.dist || S.baseDist, 5.5, 16);
    if (!S.zoomed) S.dist = S.baseDist;
  }
  function resize() {
    if (!S) return;
    var w = S.host.clientWidth,
      h = S.host.clientHeight;
    if (!w || !h) return;
    if (w === S.w && h === S.h) return;
    S.w = w;
    S.h = h;
    S.renderer.setPixelRatio(
      Math.min(global.devicePixelRatio || 1, S.mobile ? 1.75 : 2),
    );
    S.renderer.setSize(w, h, false);
    S.camera.aspect = w / h;
    S.camera.updateProjectionMatrix();
    fitDist();
    applyCamera();
  }
  function update(dt) {
    stepTweens(dt);
    S.time += dt;
    // rotation: inertia + gentle idle spin
    if (!S.dragging) {
      if (Math.abs(S.yawVel) > 0.0005) {
        S.yaw += S.yawVel * dt;
        S.yawVel *= Math.exp(-3.2 * dt);
      } else if (S.autoRotate) S.yaw += 0.22 * dt;
    }
    // flames
    var amt = S.flameAmt || 0,
      any = amt > 0.001,
      t = S.time;
    S.flames.forEach(function (f) {
      var m = f.mesh,
        p = f.phase;
      m.visible = any;
      f.glow.visible = any;
      if (!any) return;
      var sy = (1.5 + Math.sin(t * 9 + p) * 0.18) * amt,
        sx = (0.8 + Math.sin(t * 7 + p) * 0.05) * amt;
      m.scale.set(sx, sy, sx);
      m.position.y = S.candleH + 0.03 + 0.085 * sy; // grows up from the wick
      var gsz = 1.15 * amt * (1 + Math.sin(t * 13 + p) * 0.06);
      f.glow.scale.set(gsz, gsz, 1);
      f.glow.position.y = S.candleH + 0.14 + 0.05 * sy;
      f.glow.material.opacity = 0.9 * amt;
    });
    S.glow.intensity = any
      ? amt * (1.05 + Math.sin(t * 11) * 0.12 + Math.sin(t * 17) * 0.06)
      : 0;
    // knife waiting above the cake: gentle bob, and the line to cut pulses
    var cm = S.cutMode;
    if (cm && cm.idle) {
      S.knife.position.y = KN.up + Math.sin(t * 3) * 0.06;
      S.creases[cm.step].forEach(function (c) {
        c.material.opacity = 0.45 + 0.25 * Math.sin(t * 4);
      });
    }
    applyCamera();
  }
  function render() {
    S.renderer.render(S.scene, S.camera);
  }

  var last = 0;
  function loop(ts) {
    S.raf = global.requestAnimationFrame(loop);
    var dt = Math.min(0.05, (ts - last) / 1000 || 0.016);
    last = ts;
    if (global.document && global.document.hidden) return;
    if (!S.host.clientWidth) return; // chapter not on screen
    resize();
    update(dt);
    render();
  }

  /* ---------- interactive cutting: she drags the knife down, twice ---------- */
  function knifePlace(theta, rad, tipY) {
    S.knife.position.set(Math.sin(theta) * rad, tipY, Math.cos(theta) * rad);
    S.knife.rotation.set(0, theta - HALF_PI, 0); // blade plane along the radial line
  }
  function showGuides(idx) {
    // the line to cut, drawn on the cake
    S.creases[idx].forEach(function (c, ti) {
      c.visible = true;
      c.material.opacity = 0.5;
      c.scale.x = ti ? TIERS[1].r - 0.12 : TIERS[0].r - TIERS[1].r - 0.02;
    });
  }
  function knifeDrag(m) {
    knifePlace(
      m.step ? W1 : W0,
      KN.out,
      lerp(KN.up, KN.down, easeInOut(m.prog)),
    );
  }
  function armKnife(step) {
    var m = S.cutMode;
    m.step = step;
    m.prog = 0;
    m.busy = false;
    m.idle = true;
    m.drag = false;
    knifePlace(step ? W1 : W0, KN.out, KN.up);
    showGuides(step);
    if (m.o.onStep) m.o.onStep(step);
  }
  function cutBack() {
    // not far enough: knife springs back up
    var m = S.cutMode,
      from = m.prog;
    m.busy = true;
    tween(
      0.12 + 0.2 * from,
      function (p) {
        m.prog = from * (1 - p);
        knifeDrag(m);
      },
      {
        done: function () {
          m.prog = 0;
          m.busy = false;
          m.idle = true;
        },
      },
    );
  }
  function slideOut(o) {
    S.knife.visible = false;
    if (o.onSlice) o.onSlice();
    tween(0.04, function () {}, { done: hideCreases });
    tween(
      0.75,
      function (p) {
        var d = SLIDE * p;
        S.wedge.position.set(
          Math.sin(WEDGE_C) * d,
          0.09 * p,
          Math.cos(WEDGE_C) * d,
        );
      },
      {
        ease: easeOut,
        done: function () {
          S.cutDone = true;
          S.cutting = false;
          S.cutMode = null;
          hideCreases();
          if (o.onDone) o.onDone();
        },
      },
    );
  }
  function cutFinish() {
    // far enough: the knife finishes the line by itself
    var m = S.cutMode,
      o = m.o,
      idx = m.step,
      th = idx ? W1 : W0,
      from = m.prog;
    m.busy = true;
    m.idle = false;
    m.drag = false;
    var startTip = lerp(KN.up, KN.down, easeInOut(from));
    S.creases[idx].forEach(function (c) {
      c.material.opacity = 0.9;
    });
    tween(
      0.06 + 0.14 * (1 - from),
      function (p) {
        knifePlace(th, KN.out, lerp(startTip, KN.down, p));
      },
      {
        ease: easeIn,
        done: function () {
          if (o.onImpact) o.onImpact(idx);
          tween(
            0.3,
            function (p) {
              var rad = lerp(KN.out, KN.inn, p);
              knifePlace(th, rad, KN.down);
              setCreases(idx, rad);
            },
            {
              ease: easeInOut,
              done: function () {
                tween(
                  0.22,
                  function (p) {
                    knifePlace(th, KN.inn, lerp(KN.down, KN.up, p));
                  },
                  {
                    ease: easeOut,
                    done: function () {
                      if (idx === 0) {
                        tween(
                          0.35,
                          function (p) {
                            knifePlace(
                              lerp(W0, W1, p),
                              lerp(KN.inn, KN.out, p),
                              KN.up,
                            );
                          },
                          {
                            ease: easeInOut,
                            done: function () {
                              armKnife(1);
                            },
                          },
                        );
                      } else slideOut(o);
                    },
                  },
                );
              },
            },
          );
        },
      },
    );
  }
  function beginCutting(o) {
    if (S.cutting || S.cutDone) return;
    S.cutting = true;
    S.autoRotate = false;
    S.lit = false;
    S.flameAmt = 0;
    var m = (S.cutMode = {
      o: o || {},
      step: 0,
      busy: true,
      idle: false,
      drag: false,
      prog: 0,
    });
    tween(
      0.35,
      function (p) {
        S.candles.scale.setScalar(Math.max(0.001, 1 - p));
      },
      {
        done: function () {
          S.candles.visible = false;
        },
      },
    );
    S.knife.visible = true;
    knifePlace(W0, KN.out, KN.up + 1.2);
    tween(
      0.5,
      function (p) {
        knifePlace(W0, KN.out, lerp(KN.up + 1.2, KN.up, p));
      },
      {
        ease: easeOut,
        done: function () {
          m.busy = false;
          m.idle = true;
        },
      },
    );
    showGuides(0);
    if (m.o.onStep) m.o.onStep(0);
  }

  /* ---------- pointer + keyboard controls ---------- */
  function bindControls(el) {
    var ray = new THREE.Raycaster(),
      ndc = new THREE.Vector2();
    var ptrs = {},
      mode = null,
      sx = 0,
      sy = 0,
      lx = 0,
      ly = 0,
      lt = 0,
      pinch0 = 0,
      dist0 = 0;
    function count() {
      return Object.keys(ptrs).length;
    }
    function hitsCandle(e) {
      if (!S.candles.visible) return false;
      var r = el.getBoundingClientRect();
      ndc.set(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      );
      ray.setFromCamera(ndc, S.camera);
      return ray.intersectObject(S.hit, false).length > 0;
    }
    function startOrbit() {
      mode = "orbit";
      S.dragging = true;
      S.touched = true;
      S.autoRotate = false;
      S.yawVel = 0;
      el.style.cursor = "grabbing";
    }
    el.addEventListener("pointerdown", function (e) {
      el.setPointerCapture && el.setPointerCapture(e.pointerId);
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (S.cutMode) {
        // cutting: drag the knife down
        if (!S.cutMode.busy && count() === 1) {
          mode = "cut";
          sy = e.clientY;
          S.cutMode.drag = true;
          S.cutMode.idle = false;
        }
        return;
      }
      if (ROTATE && count() === 2) {
        var k = Object.keys(ptrs).map(function (i) {
          return ptrs[i];
        });
        pinch0 = Math.hypot(k[0].x - k[1].x, k[0].y - k[1].y);
        dist0 = S.dist;
        mode = "pinch";
        S.dragging = true;
        return;
      }
      sx = lx = e.clientX;
      sy = ly = e.clientY;
      lt = performance.now();
      if (!S.cutDone && !S.cutting && hitsCandle(e)) mode = "candle";
      else if (ROTATE) startOrbit();
    });
    el.addEventListener("pointermove", function (e) {
      if (!ptrs[e.pointerId]) return;
      ptrs[e.pointerId].x = e.clientX;
      ptrs[e.pointerId].y = e.clientY;
      if (mode === "cut") {
        var m = S.cutMode;
        if (!m || m.busy) return;
        m.prog = clamp((e.clientY - sy) / (S.h * 0.28), 0, 1);
        knifeDrag(m);
        return;
      }
      if (mode === "pinch" && count() === 2) {
        var k = Object.keys(ptrs).map(function (i) {
          return ptrs[i];
        });
        var d = Math.hypot(k[0].x - k[1].x, k[0].y - k[1].y);
        S.dist = clamp((dist0 * pinch0) / Math.max(10, d), 5.5, 16);
        S.zoomed = true;
        return;
      }
      if (mode === "candle") {
        var dx0 = e.clientX - sx,
          dy0 = e.clientY - sy;
        if (ROTATE && Math.abs(dx0) > 12 && Math.abs(dx0) > Math.abs(dy0)) {
          startOrbit();
          lx = e.clientX;
          ly = e.clientY;
          lt = performance.now();
        }
        return;
      }
      if (mode === "orbit") {
        var now = performance.now(),
          dx = e.clientX - lx,
          dy = e.clientY - ly,
          dts = Math.max(0.008, (now - lt) / 1000);
        S.yaw += dx * 0.011;
        S.pitch = clamp(S.pitch + dy * 0.006, 0.08, 1.3);
        S.yawVel = lerp(S.yawVel, (dx * 0.011) / dts, 0.5);
        lx = e.clientX;
        ly = e.clientY;
        lt = now;
      }
    });
    function up(e) {
      if (!ptrs[e.pointerId]) return;
      delete ptrs[e.pointerId];
      if (mode === "cut") {
        var cm = S.cutMode;
        mode = null;
        if (cm && !cm.busy) {
          cm.drag = false;
          if (cm.prog >= 0.6) cutFinish();
          else cutBack();
        }
        return;
      }
      if (mode === "candle") {
        var upd = sy - e.clientY,
          moved = Math.hypot(e.clientX - sx, e.clientY - sy);
        if (upd > 40) {
          if (API.onCandleSwipeUp) API.onCandleSwipeUp();
        } else if (moved < 14) {
          if (API.onCandleTap) API.onCandleTap();
        }
      }
      if (count() === 0) {
        mode = null;
        S.dragging = false;
        el.style.cursor = ROTATE ? "grab" : "default";
        if (performance.now() - lt > 90) S.yawVel = 0; // held still before letting go
      } else if (ROTATE && count() === 1) {
        mode = "orbit";
        var p = ptrs[Object.keys(ptrs)[0]];
        lx = p.x;
        ly = p.y;
        lt = performance.now();
      }
    }
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    if (ROTATE)
      el.addEventListener(
        "wheel",
        function (e) {
          if (!e.ctrlKey) return; // plain wheel keeps scrolling the page
          e.preventDefault();
          S.dist = clamp(S.dist * (1 + e.deltaY * 0.01), 5.5, 16);
          S.zoomed = true;
        },
        { passive: false },
      );
    // keyboard: Enter / Space lights the candles, blows them out, then makes each cut
    el.tabIndex = 0;
    el.addEventListener("keydown", function (e) {
      var kk = e.key;
      if (ROTATE && kk === "ArrowLeft") S.yaw -= 0.12;
      else if (ROTATE && kk === "ArrowRight") S.yaw += 0.12;
      else if (ROTATE && kk === "ArrowUp")
        S.pitch = clamp(S.pitch + 0.06, 0.08, 1.3);
      else if (ROTATE && kk === "ArrowDown")
        S.pitch = clamp(S.pitch - 0.06, 0.08, 1.3);
      else if (kk === "Enter" || kk === " ") {
        if (S.cutMode) {
          if (S.cutMode.busy) return;
          S.cutMode.prog = 1;
          cutFinish();
        } else if (!S.cutDone && !S.cutting && S.candles.visible) {
          if (S.lit) {
            if (API.onCandleSwipeUp) API.onCandleSwipeUp();
          } else if (API.onCandleTap) API.onCandleTap();
        } else return;
      } else return;
      e.preventDefault();
    });
    el.style.cursor = ROTATE ? "grab" : "default";
    // let a finger scroll the page, except while cutting or swiping a lit candle
    el.style.touchAction = "pan-y";
    el.addEventListener(
      "touchmove",
      function (e) {
        if (mode === "cut" || (mode === "candle" && S.lit)) e.preventDefault();
      },
      { passive: false },
    );
  }

  /* ---------- public API ---------- */
  API.init = function (host, opts) {
    opts = opts || {};
    if (S && S.renderer) {
      API.ready = true;
      return true;
    }
    try {
      var reduce = !!(
        global.matchMedia &&
        global.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
      S = {
        host: host,
        mobile: !!opts.mobile,
        tweens: [],
        time: 0,
        yaw: -WEDGE_C + SLICE_BIAS,
        yawVel: 0,
        pitch: 0.42,
        target: new THREE.Vector3(0, 1.5, 0),
        dist: 0,
        zoomed: false,
        autoRotate: ROTATE && !reduce,
        reduceMotion: reduce,
        touched: false,
        flameAmt: 0,
        lit: false,
        cutting: false,
        cutDone: false,
        w: 0,
        h: 0,
      };
      var rend = (S.renderer = new THREE.WebGLRenderer({
        antialias: !opts.mobile,
        alpha: true,
        canvas: opts.canvas,
        context: opts.context,
        powerPreference: "high-performance",
      }));
      rend.outputEncoding = THREE.sRGBEncoding;
      rend.toneMapping = THREE.ACESFilmicToneMapping;
      rend.toneMappingExposure = 1.15;
      rend.setClearColor(0x000000, 0);
      rend.shadowMap.enabled = true;
      rend.shadowMap.type = THREE.PCFSoftShadowMap;
      var cv = rend.domElement;
      cv.style.width = "100%";
      cv.style.height = "100%";
      cv.style.display = "block";
      cv.setAttribute &&
        cv.setAttribute(
          "aria-label",
          "3D chocolate birthday cake - tap the candles to light them, then drag down to cut",
        );
      S.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
      buildScene(rend, S.mobile);
      if (!opts.noDom) {
        host.appendChild(cv);
        bindControls(cv);
      }
      if (opts.w) {
        S.w = 0;
        host = { clientWidth: opts.w, clientHeight: opts.h };
        S.host = host;
      }
      resize();
      API.ready = true;
      API._S = S;
      API._update = update;
      API._render = render;
      API._resize = resize;
      if (!opts.noLoop) {
        S.raf = global.requestAnimationFrame(loop);
      }
      if (global.addEventListener) global.addEventListener("resize", resize);
      if (global.ResizeObserver && !opts.noDom)
        new ResizeObserver(resize).observe(host);
      return true;
    } catch (err) {
      console.warn("Cake3D: could not start WebGL", err);
      API.ready = false;
      S = null;
      return false;
    }
  };
  API.resize = resize;
  API.setCandlesLit = function (on) {
    if (S) setLit(!!on);
  };
  API.blowOut = function () {
    if (S) blow();
  };
  API.cut = function (o) {
    if (S) cut(o);
    else if (o && o.onDone) o.onDone();
  };
  API.beginCutting = function (o) {
    if (S) beginCutting(o);
    else if (o && o.onDone) o.onDone();
  };
  API.reset = function () {
    if (S) resetAll();
  };
  API.setAge = noop; // the chocolate cake carries no number; kept so script.js can still call it
})(typeof window !== "undefined" ? window : globalThis);
