(async function iniciarBarberia() {
'use strict';
// Escena 3D de la barbería: modelo de Blender con la luz horneada en Cycles (assets/barberia.glb) y reflejos de un
// panorama 360° del interior (assets/entorno.hdr). La cámara entra al local según el scroll y, en la reserva, va a la
// silla del barbero que se elige (evento «reserva» de app.js).
// Fuente editable: assets-src/barberia.blend. Si WebGL o la carga fallan, la página sigue igual sin 3D.
let renderer;
const THREE = window.MotorBarberia;
if (!THREE || !window.archivosBarberia) { sin3d(); return; }
const { GLTFLoader, DRACOLoader, RGBELoader, Reflector, EffectComposer, RenderPass, UnrealBloomPass, OutputPass } = THREE;

const canvas = document.getElementById('escena');
const carga = document.getElementById('carga');
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
const liviano = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
const { smoothstep, clamp } = THREE.MathUtils;


try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  console.warn('Sin WebGL, la página sigue sin 3D.', e);
  sin3d();
}
if (renderer) {
  try {
    await iniciar();
  } catch (e) {
    console.warn('No se pudo cargar la escena 3D.', e);
    sin3d();
  }
}

// sin escena queda encendido el cartel de la carga
function sin3d() {
  document.documentElement.classList.add('sin3d');
  const aviso = document.getElementById('aviso-3d');
  if (aviso) {
    aviso.hidden = false;
    aviso.querySelector('span').textContent = !window.MotorBarberia || !window.archivosBarberia && !renderer
      ? 'Faltan archivos de la escena 3D. Abre la versión HTML completa.'
      : !renderer ? 'El navegador no pudo iniciar WebGL 2. Activa la aceleración gráfica y reinícialo.'
      : 'No se pudo iniciar la escena 3D. Recarga para volver a intentarlo.';
    aviso.querySelector('button').onclick = () => { aviso.hidden = true; };
  }
}

async function iniciar() {
  canvas.addEventListener('webglcontextlost', (evento) => {
    evento.preventDefault();
    document.documentElement.classList.remove('listo');
    sin3d();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    document.documentElement.classList.remove('sin3d');
    document.documentElement.classList.add('listo');
    document.getElementById('aviso-3d').hidden = true;
    invalidarEspejos = true;
    solicitar();
  });
  renderer.toneMapping = THREE.AgXToneMapping; // el mismo tono que Blender
  renderer.toneMappingExposure = 1.0;

  const escena = new THREE.Scene();
  escena.background = new THREE.Color(0x030405);
  escena.fog = new THREE.Fog(0x030405, 18, 42);
  const camara = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.05, 80);

  const progreso = { glb: 0, hdr: 0 };
  const pct = (clave) => (e) => {
    if (e.total) progreso[clave] = Math.min(1, e.loaded / e.total);
    carga?.style.setProperty('--c', (progreso.glb * 0.85 + progreso.hdr * 0.15).toFixed(3));
  };
  // El modelo, el entorno y Draco se distribuyen juntos en modelo.js.
  // Los blobs se crean en este documento, incluso si se abre con doble clic.
  const urls = new Map();
  const gestor = new THREE.LoadingManager();
  gestor.setURLModifier((ruta) => {
    const clave = ruta.split('?')[0];
    const contenido = window.archivosBarberia[clave];
    if (typeof contenido !== 'string') return ruta;
    if (!urls.has(clave)) {
      const bytes = typeof Uint8Array.fromBase64 === 'function'
        ? Uint8Array.fromBase64(contenido)
        : Uint8Array.from(atob(contenido), c => c.charCodeAt(0));
      const type = clave.endsWith('.js') ? 'text/javascript' : clave.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
      urls.set(clave, URL.createObjectURL(new Blob([bytes], { type })));
    }
    return urls.get(clave);
  });
  const draco = new DRACOLoader(gestor).setDecoderPath('assets/motor/').setWorkerLimit(liviano ? 2 : 4).preload();
  const [gltf, entorno] = await Promise.all([
    new GLTFLoader(gestor).setDRACOLoader(draco).loadAsync('assets/barberia.glb?v=5', pct('glb')),
    new RGBELoader(gestor).loadAsync('assets/entorno.hdr?v=5', pct('hdr')),
    document.fonts.load('600 64px "Grenze Gotisch"', window.CARTEL.texto).catch(() => {}), // los neones se dibujan con estas letras
    document.fonts.load('600 64px "Archivo"', 'Barbería').catch(() => {}),
  ]).finally(() => {
    draco.dispose();
    for (const url of urls.values()) URL.revokeObjectURL(url);
    delete window.archivosBarberia;
  });
  entorno.mapping = THREE.EquirectangularReflectionMapping;
  escena.environment = entorno;
  escena.add(gltf.scene);

  // ---------- luz del local ----------
  // La luz viene horneada en las texturas; esto la enciende por partes sin luces nuevas:
  // uCalle la fachada, uOnda el interior desde la puerta hacia el fondo, y uFoco (x, z, radio, fuerza) deja todo a media luz salvo una silla.
  const luz = { uCalle: { value: 0.08 }, uOnda: { value: 3 }, uFoco: { value: new THREE.Vector4(0, 0, 2.1, 0) } };
  function iluminar(m) {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, luz);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvLocal = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLocal;\nuniform float uCalle, uOnda;\nuniform vec4 uFoco;')
        .replace('#include <opaque_fragment>', `{
          float lejos = smoothstep(uFoco.z * 0.5, uFoco.z * 1.8, distance(vLocal.xz, uFoco.xy));
          float adentro = mix(0.02, 1.0, smoothstep(uOnda, uOnda + 2.5, vLocal.z)) * (1.0 - uFoco.w * 0.74 * lejos);
          outgoingLight *= vLocal.z > -0.06 ? uCalle : adentro;
        }
        #include <opaque_fragment>`);
    };
  }

  // ---------- ajustes sobre el modelo ----------
  const nodo = (n) => gltf.scene.getObjectByName(n);
  const vidrio = new THREE.MeshStandardMaterial({ color: 0xbfd2e0, roughness: 0.05, transparent: true, opacity: 0.05, depthWrite: false });
  const rayas = texturaPoste();
  const poste = new THREE.MeshStandardMaterial({ map: rayas, emissiveMap: rayas, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.25 });
  const materiales = new Set();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    // emisores de Cycles llegan muy fuertes (hasta 45): con el bloom en tiempo real se ven halos cuadrados
    if (m.emissiveIntensity > 5) m.emissiveIntensity = 5;
    if (m.name === 'vidrio') o.material = vidrio;
    // luz horneada; solo las superficies brillantes suman reflejo del entorno (en las mates ya viene en el horneado)
    else if (m.name.startsWith('B_')) {
      m.envMap = entorno; // sin envMap propio three ignora envMapIntensity y todo queda lechoso
      m.envMapIntensity = m.roughness < 0.5 && !m.name.startsWith('B_exterior') ? 0.5 : 0;
    } else if (m.name === 'poste') o.material = poste;
    materiales.add(o.material);
  });
  // cada lámpara colgante con su propio material, para subir solo la de la silla elegida
  const lamparas = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const o = nodo(`lampara_disco_${i}`);
    o.material = o.material.clone();
    materiales.add(o.material);
    return o.material;
  });
  // La luz del HDR contiene las lámparas de todo el local. Dar al cuero
  // una capa mate y ensanchar los brillos del metal evita los puntos blancos.
  const acabados = {
    cuero: [0.53, 0.88], cromo: [0.19, 0.78], oro: [0.26, 0.84],
    laton: [0.30, 0.85], acero: [0.25, 0.86], negro_brillo: [0.31, 0.84],
    B_muebles_cubierta: [0.23, 0.29], B_piso_piso_madera: [0.48, 0.34],
    B_muebles_mueble: [0.38, 0.24], azulejo_negro: [0.26, 0.72]
  };
  for (const m of materiales) {
    if (Object.hasOwn(acabados, m.name)) {
      const [rugosidad, intensidad] = acabados[m.name];
      m.envMap = entorno;
      m.envMapIntensity = intensidad;
      m.roughness = rugosidad;
    }
    if (m.name === 'cuero') { m.clearcoat = 0.12; m.clearcoatRoughness = 0.42; }
    iluminar(m);
  }

  // ---------- neones, dibujados con la letra de la página ----------
  for (const n of ['neon_cartel', 'neon_sub', 'neon_fondo']) nodo(n).visible = false;
  // em: alto de la letra en metros. `tubo`: solo el contorno y su halo, como un neón doblado; si no, letra llena y retroiluminada.
  function neon(texto, { em, color, borde = color, tubo = false, fuente = '600 1em "Grenze Gotisch"', espacio = 0 }) {
    const px = Math.min(260, 2600 / texto.length), aire = px * (tubo ? 0.75 : 0.4);
    const plano = (pintar) => {
      const c = document.createElement('canvas'), g = c.getContext('2d');
      const letra = () => { g.font = fuente.replace('1em', `${px}px`); if ('letterSpacing' in g) g.letterSpacing = `${espacio * px}px`; g.lineJoin = 'round'; };
      letra();
      const m = g.measureText(texto);
      c.width = Math.ceil(m.width + aire * 2);
      c.height = Math.ceil(px * (tubo ? 2.2 : 1.5)); // 1.5: igual que el line-height del cartel de la carga
      letra(); // cambiar el tamaño del canvas borra el estado
      const base = (c.height - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
      pintar(g, base, (ancho, estilo, x = aire) => { g.lineWidth = px * ancho; g.strokeStyle = estilo; g.strokeText(texto, x, base); });
      const mapa = new THREE.CanvasTexture(c);
      mapa.colorSpace = THREE.SRGBColorSpace;
      mapa.anisotropy = 8;
      const malla = new THREE.Mesh(new THREE.PlaneGeometry(c.width * em / px, c.height * em / px), new THREE.MeshBasicMaterial({ map: mapa, transparent: true, depthWrite: false, fog: false, blending: tubo ? THREE.AdditiveBlending : THREE.NormalBlending }));
      malla.userData.ancho = m.width * em / px;
      return malla;
    };
    const malla = plano((g, base, trazo) => {
      if (tubo) { trazo(0.05, borde); trazo(0.016, 'rgba(255, 255, 255, 0.8)'); } else { trazo(0.035, borde); g.fillStyle = color; g.fillText(texto, aire, base); }
    });
    if (tubo) {
      // El halo va dibujado (el bloom deja blancos los colores saturados) y en su propio plano a plena escala: a media fuerza se le notan los escalones.
      const halo = plano((g, base, trazo) => {
        g.shadowColor = borde;
        g.shadowOffsetX = 9999; // solo la sombra: la letra queda fuera del canvas
        for (const [difuso, fuerza] of [[0.42, 0.75], [0.16, 0.6]]) { g.shadowBlur = px * difuso; g.globalAlpha = fuerza; trazo(0.09, borde, aire - 9999); }
      });
      malla.add(halo);
      malla.userData.halo = halo.material;
    }
    escena.add(malla);
    return malla;
  }
  const brillo = (malla, v) => { malla.material.color.setScalar(v); malla.userData.halo?.color.setScalar(v * 0.42); malla.visible = v > 0.01; };

  const cartel = neon(window.CARTEL.texto, { em: window.CARTEL.em, color: '#ffe9bd', borde: '#ffb54d' });
  cartel.position.set(0, window.CARTEL.y, window.CARTEL.z);
  const bajada = neon('Barbería en Bellavista', { em: 0.2, color: '#d9f0ff', borde: '#6fc0ff', fuente: '600 1em "Archivo"', espacio: 0.04 });
  bajada.position.set(0, 2.9, 0.2);
  const fondo = neon('Te esperamos', { em: 0.62, borde: '#8fd0ff', tubo: true });
  fondo.position.set(-0.4, 2.45, -23.92);
  // placa de acrílico detrás: tapa el resplandor horneado del letrero que había antes en ese muro
  const placa = new THREE.MeshStandardMaterial({ color: 0x0c1015, roughness: 0.3, envMap: entorno, envMapIntensity: 0.35 });
  iluminar(placa);
  const acrilico = new THREE.Mesh(new THREE.BoxGeometry(fondo.userData.ancho + 0.4, 0.74, 0.02), placa);
  acrilico.position.set(-0.4, 2.45, -23.95);
  escena.add(acrilico);

  // «amor, constancia, disciplina» cuelgan del cielo, en los colores del poste
  const palabras = [
    { malla: neon('amor', { em: 0.95, borde: '#ff2018', tubo: true }), a: [-1.2, 2.64, -4.6], v: [0.02, 2.86, -4.6], ev: 0.72 },
    { malla: neon('constancia', { em: 0.95, borde: '#ffe2b0', tubo: true }), a: [0.15, 2.32, -6.3], v: [0.12, 2.66, -6.3], ev: 0.62 },
    { malla: neon('disciplina', { em: 1.1, borde: '#2f74ff', tubo: true }), a: [1.2, 1.68, -8.4], v: [0.2, 2.24, -8.4], ev: 0.72 },
  ];
  const cable = new THREE.MeshBasicMaterial({ color: 0x14171c });
  for (const p of palabras) {
    p.cables = [-1, 1].map((l) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 5), cable);
      p.malla.add(c);
      c.userData.lado = l;
      return c;
    });
  }
  function colgarPalabras(vertical) {
    for (const p of palabras) {
      const [x, y, z] = vertical ? p.v : p.a, k = vertical ? p.ev : 1;
      p.malla.position.set(x, y, z);
      p.malla.scale.setScalar(k);
      for (const c of p.cables) {
        const largo = (3.28 - y) / k;
        c.scale.y = largo;
        c.position.set(c.userData.lado * p.malla.userData.ancho * 0.36, largo / 2, -0.01);
      }
    }
  }

  // ---------- espejos ----------
  // Recortar el plano en coordenadas de cámara antes de proyectarlo evita
  // gastar un render de toda la pantalla en una franja de espejo.
  const espejos = [];
  let soloPoste = false, ultimoAvance = -1, invalidarEspejos = true;
  const vistaReflejada = new THREE.PerspectiveCamera();
  const planos = [p => p.w + p.z, p => p.w + p.x, p => p.w - p.x, p => p.w + p.y, p => p.w - p.y];
  function recorte(espejo, cam) {
    const { width, height } = espejo.geometry.parameters;
    let poligono = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j]) =>
      new THREE.Vector4(i * width / 2, j * height / 2, 0, 1)
        .applyMatrix4(espejo.matrixWorld).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix));
    for (const distancia of planos) {
      const salida = [];
      let a = poligono[poligono.length - 1], da = distancia(a);
      for (const b of poligono) {
        const db = distancia(b);
        if ((da < 0) !== (db < 0)) salida.push(a.clone().lerp(b, da / (da - db)));
        if (db >= 0) salida.push(b);
        a = b;
        da = db;
      }
      if (salida.length < 3) return null;
      poligono = salida;
    }
    const xs = poligono.map(p => p.x / p.w), ys = poligono.map(p => p.y / p.w);
    const izq = Math.min(...xs), der = Math.max(...xs), inf = Math.min(...ys), sup = Math.max(...ys);
    const rx = (der - izq) / 2 + 0.008, ry = (sup - inf) / 2 + 0.008;
    vistaReflejada.matrixWorld.copy(cam.matrixWorld);
    vistaReflejada.far = cam.far;
    // Al invertir el eje horizontal también se invierte el desplazamiento
    // del encuadre de Reserva. Mantenerlo estiraba el borde de la textura.
    const p = vistaReflejada.projectionMatrix.copy(cam.projectionMatrix).elements;
    p[0] /= rx;
    p[5] /= ry;
    p[8] = -(p[8] + (der + izq) / 2) / rx;
    p[9] = (p[9] + (sup + inf) / 2) / ry;
    const buffer = espejo.getRenderTarget();
    const calidad = rapido ? 0.5 : (liviano ? 0.78 : 1);
    const w = clamp(Math.ceil(rx * canvas.width * calidad), 4, buffer.width);
    const h = clamp(Math.ceil(ry * canvas.height * calidad), 4, buffer.height);
    buffer.viewport.set(0, 0, w, h);
    buffer.scissor.copy(buffer.viewport);
    buffer.scissorTest = true;
    espejo.material.uniforms.region.value.set(w / buffer.width, h / buffer.height, 1 / buffer.width, 1 / buffer.height);
    return vistaReflejada;
  }

  // Plata ligeramente fría. Comprimir luces muy intensas antes del bloom
  // evita que un tubo reflejado compita con el letrero principal.
  const plata = {
    ...Reflector.ReflectorShader,
    uniforms: { ...Reflector.ReflectorShader.uniforms, region: { value: new THREE.Vector4() } },
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec4 region;
      varying vec4 vUv;
      void main() {
        vec2 borde = 0.5 * region.zw;
        vec2 uv = clamp((vUv.xy / vUv.w) * region.xy, borde, region.xy - borde);
        // Difusión leve del vidrio. Ninguna muestra sale del recorte activo.
        vec2 d = region.zw * 0.47;
        vec2 a = max(borde, uv - d), b = min(region.xy - borde, uv + d);
        vec3 c = texture2D(tDiffuse, uv).rgb * 0.44;
        c += 0.14 * (texture2D(tDiffuse, a).rgb + texture2D(tDiffuse, b).rgb +
                     texture2D(tDiffuse, vec2(a.x,b.y)).rgb + texture2D(tDiffuse, vec2(b.x,a.y)).rgb);
        float pico = max(c.r, max(c.g, c.b));
        c *= vec3(0.68, 0.71, 0.74) / (1.0 + 0.28 * max(0.0, pico - 0.55));
        gl_FragColor = vec4(c + vec3(0.002, 0.003, 0.004), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  };
  const segundoRebote = new THREE.MeshStandardMaterial({
    color: 0x91979f, metalness: 1, roughness: 0.36, envMap: entorno, envMapIntensity: 0.40
  });
  iluminar(segundoRebote);
  for (const nombre of ['espejo_izq', 'espejo_der']) {
    const soporte = nodo(nombre);
    soporte.geometry.computeBoundingBox();
    const medidas = soporte.geometry.boundingBox.getSize(new THREE.Vector3());
    const espejo = new Reflector(new THREE.PlaneGeometry(medidas.x, medidas.z), {
      textureWidth: 1, textureHeight: 1, multisample: 0, clipBias: 0.001, shader: plata
    });
    espejo.rotation.y = soporte.position.x < 0 ? Math.PI / 2 : -Math.PI / 2;
    espejo.position.copy(soporte.position);
    espejo.name = nombre + '_plano';
    soporte.parent.add(espejo);
    soporte.visible = false;
    soporte.material = segundoRebote;
    espejos.push({ espejo, soporte });
    const reflejar = espejo.onBeforeRender;
    const poseAnterior = camara.matrixWorld.clone();
    const proyeccionAnterior = camara.projectionMatrix.clone();
    espejo.onBeforeRender = (motor, sala, cam) => {
      // El poste giratorio está en la calle, fuera del reflejo del salón.
      if (soloPoste && poseAnterior.equals(cam.matrixWorld) &&
          proyeccionAnterior.equals(cam.projectionMatrix)) return;
      const vista = recorte(espejo, cam);
      if (!vista) return;
      // El segundo espejo no debe llamar de nuevo al primero.
      const opuesto = espejos.find(x => x.espejo !== espejo);
      opuesto.espejo.visible = false;
      opuesto.soporte.visible = true;
      for (const { malla } of palabras) {
        malla.material.opacity = 0.09;
        malla.userData.halo.opacity = 0.045;
      }
      try {
        reflejar.call(espejo, motor, sala, vista);
        poseAnterior.copy(cam.matrixWorld);
        proyeccionAnterior.copy(cam.projectionMatrix);
      } finally {
        for (const { malla } of palabras) {
          malla.material.opacity = 1;
          malla.userData.halo.opacity = 1;
        }
        opuesto.soporte.visible = false;
        opuesto.espejo.visible = true;
      }
    };
  }
  const puertaIzq = nodo('puerta_izq'), puertaDer = nodo('puerta_der');

  // ---------- movimiento ----------
  let vivo = true; // hubo algo en movimiento en este cuadro
  // Sigue una meta con inercia: parte y llega suave (resorte con amortiguación crítica, solución exacta).
  function resorte(inicial, w) {
    const x = [...inicial], vel = x.map(() => 0);
    return {
      x,
      seguir(meta, dt, inmediato = false) {
        const e = Math.exp(-w * dt);
        for (let i = 0; i < x.length; i++) {
          const d = x[i] - meta[i];
          if (inmediato || quieto || (Math.abs(d) < 4e-4 && Math.abs(vel[i]) < 1e-3)) { if (d) vivo = true; x[i] = meta[i]; vel[i] = 0; continue; }
          const a = (vel[i] + w * d) * dt;
          x[i] = meta[i] + (d + a) * e;
          vel[i] = (vel[i] - w * a) * e;
          vivo = true;
        }
        return x;
      },
    };
  }

  // Sillas en el orden de reservas.js (1 a 4 a la izquierda, 5 y 6 a la derecha) con la lámpara que tienen encima.
  const sillas = [['silla_1', 0], ['silla_2', 1], ['silla_3', 2], ['silla_4', 3], ['silla_5', 5], ['silla_protagonista', 6]].map(([n, lampara]) => {
    const o = nodo(n), lado = o.position.x < 0 ? 1 : -1; // lado del pasillo desde donde se mira
    const frente = -lado * Math.PI / 2; // de cara a su espejo
    return { o, lado, lampara, frente, giro: resorte([frente], 2.6), vueltas: 0 };
  });
  const focoSilla = new THREE.SpotLight(0xe6f3ff, 0, 6, 0.5, 0.7, 1.5);
  escena.add(focoSilla, focoSilla.target);

  let reserva = window.reservaActual || { paso: '', silla: 0 };
  addEventListener('reserva', ({ detail }) => {
    if (detail.paso === 'listo' && reserva.paso !== 'listo') (sillas[detail.silla - 1] || sillas[5]).vueltas++; // una vuelta completa al confirmar
    reserva = detail;
    solicitar();
  });

  // ---------- recorrido de cámara (un punto por sección [data-cam]) ----------
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const camino = new THREE.CatmullRomCurve3([v(...window.CARTEL.camara), v(0, 1.62, -1.2), v(-1.1, 1.5, -4.3), v(-0.8, 1.7, -8.0), v(-0.5, 1.4, -7.1), v(0.2, 1.9, -13.4)], false, 'centripetal');
  const mirada = new THREE.CatmullRomCurve3([v(...window.CARTEL.mira), v(0.3, 1.45, -8), v(-2.55, 0.8, -6.0), v(1.35, 1.3, -12.6), v(1.0, 0.95, -9.8), v(0, 1.35, -24)], false, 'centripetal');
  // En «Servicios», hacia dónde se inclina la cámara con cada servicio (metros desde su punto)
  const HERRAMIENTAS = { corte: [-0.35, -0.2, -0.45, -0.3, 0.1, 0.15], barba: [-0.35, -0.2, -0.2, -0.3, 0.1, 0.45], 'corte-barba': [0.25, 0.15, 0.35, 0, 0, 0], afeitado: [-0.35, -0.2, 0, -0.3, 0.1, 0.8] };
  const NADA = [0, 0, 0, 0, 0, 0];
  const anclas = [...document.querySelectorAll('[data-cam]')];
  const tablero = document.querySelector('.tablero'), hojaReserva = document.querySelector('.reservar .hoja'), hojaMapa = document.querySelector('.ubicacion .hoja');
  if (anclas.length !== camino.points.length) console.warn('Secciones [data-cam] y puntos de cámara no coinciden.');
  let tops = [], hojas = { reserva: 0, mapa: 0 };
  // la cámara espera en cada parada mientras se lee la sección y viaja recién cuando su final entra en pantalla
  const medir = () => {
    solicitar();
    tops = anclas.map((el) => {
      const r = el.getBoundingClientRect();
      return { llega: r.top + scrollY, sale: r.top + scrollY + Math.max(0, r.height - innerHeight) };
    });
    hojas = { tablero: tablero.offsetTop / innerHeight, reserva: hojaReserva.offsetWidth, mapa: hojaMapa.offsetWidth, borde: hojaReserva.getBoundingClientRect().top + scrollY, bordeMapa: hojaMapa.getBoundingClientRect().top + scrollY };
  };
  function avance(y) {
    for (let i = 0; i < tops.length - 1; i++) {
      if (y <= tops[i].sale) return i;
      if (y < tops[i + 1].llega) return i + (y - tops[i].sale) / (tops[i + 1].llega - tops[i].sale);
    }
    return tops.length - 1;
  }

  // ---------- render ----------
  // Dos tamaños estables: no se reasignan texturas ni se cambia el tamaño
  // del canvas en pleno gesto. Ambos conservan la luz de los neones y el tono.
  function crearPase(samples) {
    const pase = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples }));
    pase.addPass(new RenderPass(escena, camara));
    pase.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.4, 1.0));
    pase.addPass(new OutputPass());
    return pase;
  }
  const detalle = crearPase(liviano ? 2 : 4);
  const movimiento = crearPase(0);
  let ancho = 0, alto = 0, vertical = false, escala = 0;
  let preparado = false, pendiente = false;
  function solicitar() {
    if (!preparado || pendiente || document.hidden) return;
    pendiente = true;
    requestAnimationFrame(cuadro);
  }
  function ajustar() {
    medir();
    invalidarEspejos = true;
    // 100lvh evita reasignar la escena al ocultarse la barra del celular.
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 1.75, Math.sqrt((liviano ? 1100000 : 2200000) / (w * h)));
    if (w === ancho && h === alto && escala === ratio) return;
    ancho = w;
    alto = h;
    escala = ratio;
    const x = Math.round(w * ratio), y = Math.round(h * ratio);
    renderer.setSize(x, y, false);
    detalle.setSize(x, y);
    movimiento.setSize(Math.round(x * 0.68), Math.round(y * 0.68));
    for (const { espejo } of espejos) {
      espejo.getRenderTarget().setSize(Math.min(x, liviano ? 448 : 960), Math.min(y, liviano ? 384 : 640));
    }
    camara.aspect = w / h;
    vertical = w < h;
    camara.fov = window.CARTEL.fov(vertical);
    // en vertical cabe menos a los lados: apunta directo a las herramientas y a la sala de lavado
    if (vertical) mirada.points[2].set(-3.05, 0.5, -5.4);
    else mirada.points[2].set(-2.55, 0.8, -6.0);
    mirada.points[3].x = vertical ? 1.9 : 1.35;
    colgarPalabras(vertical);
  }
  addEventListener('resize', ajustar);
  const observador = new ResizeObserver(medir);
  for (const el of anclas) observador.observe(el);
  addEventListener('pageshow', ajustar);
  ajustar();

  const raton = [0, 0], ratonSuave = resorte([0, 0], 4);
  if (!quieto && !liviano) addEventListener('pointermove', (e) => { raton[0] = e.clientX / innerWidth - 0.5; raton[1] = 0.5 - e.clientY / innerHeight; solicitar(); });

  // Dónde se para la cámara para mirar la silla n: al otro lado del pasillo, un poco más cerca de la puerta
  function poseSilla(n) {
    const s = sillas[n - 1], { x, z } = s.o.position;
    return vertical ? [s.lado * 0.8, 1.5, z + 2.5, x, 0.95, z] : [s.lado * 0.8, 1.36, z + 1.7, x, 0.92, z];
  }

  const pos = new THREE.Vector3(), obj = new THREE.Vector3(), tmp = new THREE.Vector3();
  const enReserva = resorte(poseSilla(reserva.silla || 6), 2.6);
  const inclina = resorte(NADA, 4);
  const foco = resorte([sillas[5].o.position.x, sillas[5].o.position.z, 0], 3.4);
  const encendidas = resorte(sillas.map(() => 0), 5);
  // El desplazamiento real (rueda, dedo, teclado, anclas o historial) es
  // el único reloj del recorrido. La velocidad solo regula el coste del dibujo.
  let anteriorY = scrollY, anteriorT = performance.now(), rapidoHasta = 0;
  let ultimoCuadro = 0, rapido = false, restaurar = 0;
  let lentos = 0;
  // No hace falta renderizar mientras se espera la recuperación de calidad.
  function recuperarDetalle() {
    const restante = rapidoHasta - performance.now();
    if (restante > 0) restaurar = setTimeout(recuperarDetalle, Math.ceil(restante));
    else { restaurar = 0; if (rapido) solicitar(); }
  }
  function desplazar() {
    const ahora = performance.now();
    const distancia = Math.abs(scrollY - anteriorY) / Math.max(1, innerHeight);
    const ms = clamp(ahora - anteriorT, 8, 60);
    // También al desplazarse despacio si el equipo no sostiene 30 fps.
    if (distancia > 0.12 || distancia * 1000 / ms > 1.35 || lentos >= 3) {
      rapidoHasta = ahora + 160;
      if (!restaurar) restaurar = setTimeout(recuperarDetalle, 160);
    }
    anteriorT = ahora;
    anteriorY = scrollY;
    solicitar();
  }
  addEventListener('scroll', desplazar, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { ultimoCuadro = 0; ajustar(); }
  });

  function cuadro() {
    pendiente = false;
    if (renderer.getContext().isContextLost()) return;
    const ahora = performance.now();
    const dt = ultimoCuadro ? clamp((ahora - ultimoCuadro) / 1000, 0, 0.1) : 1 / 60;
    if (ultimoCuadro && !rapido) {
      lentos = clamp(lentos + (dt > 0.034 ? 1 : -1), 0, 5);
    }
    ultimoCuadro = ahora;
    vivo = false;
    const y = scrollY;
    const f = avance(y);
    const u = f / (camino.points.length - 1);
    camino.getPoint(u, pos);
    mirada.getPoint(u, obj);

    // La fachada ya está encendida al abrir. La onda avanza hacia el
    // fondo al acercarse a la puerta y se repliega al volver a la calle.
    const entrada = smoothstep(f, 0, 0.94);
    brillo(cartel, 2.7);
    brillo(bajada, 2.4);
    luz.uCalle.value = 1 - 0.35 * smoothstep(f, 0.62, 1);
    luz.uOnda.value = quieto ? -30 : -9 - 21 * entrada;
    const lejos = 1 - smoothstep(f, 0.2, 0.65) + smoothstep(f, 1.6, 2.2);
    brillo(fondo, 1.6 * (0.12 + 0.88 * lejos));

    // Llegar de golpe a #lema muestra las tres palabras en ese mismo cuadro.
    // La última en encenderse es la primera en apagarse al retroceder.
    palabras.forEach((p, i) => {
      const inicio = 0.58 + 0.12 * i;
      const fin = 1.24 + 0.12 * i;
      const nivel = smoothstep(f, inicio, inicio + 0.13) * (1 - smoothstep(f, fin, fin + 0.24));
      brillo(p.malla, 1.5 * nivel);
    });

    // «Servicios»: se inclina hacia las herramientas del que se mira
    const cerca = clamp(1 - Math.abs(f - 2) / 0.6, 0, 1);
    const [ix, iy, iz, jx, jy, jz] = inclina.seguir((cerca > 0 && HERRAMIENTAS[reserva.herramienta]) || NADA, dt, !cerca);
    pos.add(tmp.set(ix, iy, iz).multiplyScalar(cerca));
    obj.add(tmp.set(jx, jy, jz).multiplyScalar(cerca));

    // «Reservar»: la cámara va a la silla, la única que queda a plena luz
    const pR = smoothstep(1 - Math.abs(f - 4), 0.15, 1);
    const n = reserva.silla || 6;
    const [cx, cy, cz, ox, oy, oz] = enReserva.seguir(poseSilla(n), dt, !pR);
    pos.lerp(tmp.set(cx, cy, cz), pR);
    obj.lerp(tmp.set(ox, oy, oz), pR);
    const s = sillas[n - 1].o.position;
    const [fx, fz, fw] = foco.seguir([s.x, s.z, reserva.silla ? 1 : 0], dt, !pR);
    luz.uFoco.value.set(fx, fz, 2.1, fw * pR);
    focoSilla.position.set(fx * 0.55, 3.2, fz + 0.9);
    focoSilla.target.position.set(fx, 0.6, fz);
    focoSilla.intensity = 26 * pR;
    const prendidas = encendidas.seguir(sillas.map((_, i) => (reserva.silla === i + 1 ? 1 : 0)), dt, !pR);
    sillas.forEach((x, i) => {
      const mira = i === n - 1 && reserva.elegida !== false; // al elegirla se da vuelta hacia ti
      const [px, , pz] = poseSilla(i + 1);
      const angulo = mira ? Math.atan2(px - x.o.position.x, pz - x.o.position.z) - x.lado * 0.5 : x.frente;
      const giro = x.giro.seguir([angulo + x.vueltas * 2 * Math.PI], dt, !pR)[0];
      x.o.rotation.set(0, x.frente + (giro - x.frente - x.vueltas * 2 * Math.PI) * pR, 0);
      lamparas[x.lampara].emissiveIntensity = 4 + 8 * prendidas[i] * pR;
    });

    const [rx, ry] = ratonSuave.seguir(raton, dt);
    obj.x += rx * 0.6;
    obj.y += ry * 0.3;
    camara.position.copy(pos);
    camara.lookAt(obj);

    // las hojas tapan media pantalla: corre el encuadre para que lo que importa quede en la parte libre
    const pU = smoothstep(f, 4.1, 5);
    const enPuerta = (1 - smoothstep(f, 0, 0.6)) * window.CARTEL.sube;
    const libre = (borde) => clamp((borde - y) / alto, 0.2, 0.5);
    const [dx, dy] = vertical || hojas.reserva >= ancho * 0.9
      ? [0, enPuerta + cerca * Math.max(0, 0.4 - hojas.tablero / 2) + pR * (0.46 - libre(hojas.borde) / 2) + pU * (0.46 - libre(hojas.bordeMapa) / 2)]
      : [(pR * hojas.reserva - pU * hojas.mapa) / 2 / ancho, enPuerta];
    camara.setViewOffset(ancho, alto, -dx * ancho, dy * alto, ancho, alto);

    const abierta = 1 - smoothstep(pos.z, 2.2, 6);
    puertaIzq.rotation.y = abierta * 1.3;
    puertaDer.rotation.y = -abierta * 1.3;
    if (!quieto && f < 0.8) { rayas.offset.y = (rayas.offset.y + dt * 0.25) % 1; vivo = true; }

    // Ambos espejos siguen el cuadro actual, también al cambiar de sentido.
    const aligerar = ahora < rapidoHasta;
    soloPoste = !invalidarEspejos && f < 0.8 && f === ultimoAvance && rapido === aligerar;
    invalidarEspejos = false;
    ultimoAvance = f;
    rapido = aligerar;
    (rapido ? movimiento : detalle).render();
    if (vivo) {
      pendiente = true;
      requestAnimationFrame(cuadro);
    } else ultimoCuadro = 0;
  }
  // Texturas y shaders de a poco: si todo se prepara en el primer cuadro, la página se congela cerca de un segundo.
  const respiro = () => new Promise((ok) => setTimeout(ok, 0));
  const texturas = new Set();
  escena.traverse((o) => { if (o.isMesh) for (const x of Object.values(o.material)) if (x?.isTexture) texturas.add(x); });
  let inicioLote = performance.now();
  for (const x of texturas) {
    renderer.initTexture(x);
    if (performance.now() - inicioLote > 5) {
      await respiro();
      inicioLote = performance.now();
    }
  }
  renderer.setRenderTarget(detalle.renderTarget1); // los shaders cambian según dónde se dibuja
  await renderer.compileAsync(escena, camara);
  renderer.setRenderTarget(null);
  await respiro();
  ajustar();
  preparado = true;
  cuadro();
  document.documentElement.classList.add('listo');
  setTimeout(() => carga?.remove(), 500);
}

// Rayas del poste de barbero, animadas desplazando la textura.
function texturaPoste() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const colores = ['#c8102e', '#f4f1ea', '#1f4fa3', '#f4f1ea'];
  for (let i = -4; i < 8; i++) {
    g.fillStyle = colores[((i % 4) + 4) % 4];
    g.beginPath();
    g.moveTo(i * 32, 0);
    g.lineTo(i * 32 + 32, 0);
    g.lineTo(i * 32 + 32 - 128, 128);
    g.lineTo(i * 32 - 128, 128);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 3.5);
  return t;
}

})();
