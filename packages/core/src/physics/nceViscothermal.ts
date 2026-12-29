import type {
  CompiledWaveform,
  NceSegmentSpec,
  NceViscothermalParams,
  OffChannelSimulation,
  SimulationResult
} from "../types.js";

/**
 * Default synthetic 5-segment Beltman (1998) / Wijshoff (2010) viscothermal narrow-channel model.
 * Geometry uses generic textbook micro-channel dimensions (25 um orifice class, 8.0 cP fluid).
 *
 * Literature basis:
 *   W. M. Beltman et al., "Implementation of thermo-viscous acoustic equations in a finite element
 *   method", J. Sound Vib. 216(1), 159–185 (1998).
 *   H. Wijshoff, "The dynamics of the piezo inkjet printhead operation", Phys. Rep. 491, 77–177 (2010).
 *   S. Sivaramakrishnan & P. Boltryk, COMSOL Conference Cambridge (2014).
 */
export const DEFAULT_NCE_SEGMENTS: NceSegmentSpec[] = [
  { length_um: 320, height_um: 110, width_um: 110, active: false }, // 0: Supply manifold taper
  { length_um: 240, height_um: 62, width_um: 85, active: false }, // 1: Inlet restrictor throat
  { length_um: 1200, height_um: 48, width_um: 72, active: true }, // 2: Active piezo shear cavity
  { length_um: 240, height_um: 62, width_um: 85, active: false }, // 3: Outlet restrictor throat
  { length_um: 320, height_um: 110, width_um: 110, active: false } // 4: Return manifold taper
];

export const DEFAULT_NCE_PARAMS: NceViscothermalParams = {
  segments: DEFAULT_NCE_SEGMENTS,
  c0_m_s: 1300,
  viscosity_cp: 8.0,
  density_kg_m3: 1000,
  wall_compliance_pa_inv: 1.8e-10,
  piezo_alpha_v_inv: 2.6e-6,
  p_cap_v: 15.0,
  tau_n_us: 0.45,
  volume_scale_pl_per_v_us: 0.18,
  nozzle_diameter_um: 25.0,
  velocity_efficiency: 0.85,
  pa_per_v_eq: 1650
};

const MIN_SUBDROP_IMPULSE_V_US = 1e-4;

// --- Minimal zero-DOM complex float64 arithmetic helpers ---

interface Complex {
  re: number;
  im: number;
}

function cAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

function cSub(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

function cMul(a: Complex, b: Complex): Complex {
  return {
    re: a.re * b.re - a.im * b.im,
    im: a.re * b.im + a.im * b.re
  };
}

function cDiv(a: Complex, b: Complex): Complex {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-300) return { re: 0, im: 0 };
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom
  };
}

function cAbs(a: Complex): number {
  return Math.hypot(a.re, a.im);
}

/** Principal complex square root with Re(result) >= 0 */
function cSqrtPosReal(a: Complex): Complex {
  const r = Math.hypot(a.re, a.im);
  if (r === 0) return { re: 0, im: 0 };
  const re = Math.sqrt(Math.max(0, 0.5 * (r + a.re)));
  const imMag = Math.sqrt(Math.max(0, 0.5 * (r - a.re)));
  return { re, im: a.im >= 0 ? imMag : -imMag };
}

function cExp(a: Complex): Complex {
  const ea = Math.exp(Math.max(-700, Math.min(700, a.re)));
  return { re: ea * Math.cos(a.im), im: ea * Math.sin(a.im) };
}

function cTanh(a: Complex): Complex {
  if (a.re > 20) return { re: 1, im: 0 };
  if (a.re < -20) return { re: -1, im: 0 };
  const e2 = cExp({ re: 2 * a.re, im: 2 * a.im });
  return cDiv({ re: e2.re - 1, im: e2.im }, { re: e2.re + 1, im: e2.im });
}

/**
 * Planar-slit Womersley viscous factor B(w) = 1 - tanh(lambda_v) / lambda_v
 * with small-argument Taylor regularization to prevent NaN or division by zero near w -> 0.
 */
function computeViscothermalFactor(
  omega: number,
  heightM: number,
  viscosityPaS: number,
  densityKgM3: number
): Complex {
  const mu = Math.max(1e-5, viscosityPaS);
  // lambda_v^2 = i * omega * rho * (h/2)^2 / mu
  const z2: Complex = {
    re: 0,
    im: (omega * densityKgM3 * heightM * heightM) / (4 * mu)
  };
  const lam = cSqrtPosReal(z2);
  if (cAbs(lam) < 0.08) {
    // 1 - tanh(z)/z = z^2/3 - 2 z^4/15 + 17 z^6/315
    const z4 = cMul(z2, z2);
    const z6 = cMul(z4, z2);
    return {
      re: z2.re / 3 - (2 * z4.re) / 15 + (17 * z6.re) / 315,
      im: z2.im / 3 - (2 * z4.im) / 15 + (17 * z6.im) / 315
    };
  }
  const th = cTanh(lam);
  return cSub({ re: 1, im: 0 }, cDiv(th, lam));
}

/** Solve N x N complex linear system A * x = b via Gaussian elimination with partial pivoting. */
function solveComplexLinear(A: Complex[][], b: Complex[]): Complex[] {
  const n = b.length;
  const mat: Complex[][] = A.map((row) => row.map((v) => ({ re: v.re, im: v.im })));
  const rhs: Complex[] = b.map((v) => ({ re: v.re, im: v.im }));

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotMag = cAbs(mat[col][col]);
    for (let r = col + 1; r < n; r++) {
      const m = cAbs(mat[r][col]);
      if (m > pivotMag) {
        pivotMag = m;
        pivotRow = r;
      }
    }
    if (pivotMag < 1e-24) {
      // Tikhonov fallback if ill-conditioned at extreme frequency
      mat[col][col] = cAdd(mat[col][col], { re: 1e-18, im: 0 });
    } else if (pivotRow !== col) {
      const tmpRow = mat[col];
      mat[col] = mat[pivotRow];
      mat[pivotRow] = tmpRow;
      const tmpRhs = rhs[col];
      rhs[col] = rhs[pivotRow];
      rhs[pivotRow] = tmpRhs;
    }

    const diag = mat[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = cDiv(mat[r][col], diag);
      mat[r][col] = { re: 0, im: 0 };
      for (let c = col + 1; c < n; c++) {
        mat[r][c] = cSub(mat[r][c], cMul(factor, mat[col][c]));
      }
      rhs[r] = cSub(rhs[r], cMul(factor, rhs[col]));
    }
  }

  const x: Complex[] = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let sum = rhs[r];
    for (let c = r + 1; c < n; c++) {
      sum = cSub(sum, cMul(mat[r][c], x[c]));
    }
    x[r] = cDiv(sum, mat[r][r]);
  }
  return x;
}

/** In-place iterative Radix-2 Cooley-Tukey FFT (float64). Length must be a power of 2. */
function fftRadix2(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function nextPow2(x: number): number {
  let p = 1;
  while (p < x) p <<= 1;
  return p;
}

/**
 * Evaluate the 5-segment piecewise constant-property viscothermal transfer function
 * H(w) = p_mid(w) / U(w) using the attenuated wave basis:
 *   p_j(xi) = A_j * exp(-gamma_j * xi) + B_j * exp(-gamma_j * (L_j - xi)) + p_part_j
 * with Re(gamma_j) >= 0 everywhere to guarantee exponential boundedness at all frequencies.
 */
function solve5SegmentTransfer(
  omega: number,
  segments: NceSegmentSpec[],
  c0: number,
  mu: number,
  rho: number,
  beta: number,
  alpha: number
): Complex {
  if (omega <= 0) return { re: 0, im: 0 };
  const nSeg = segments.length;
  const invCeff2 = 1 / (c0 * c0) + rho * beta;
  const gamma: Complex[] = new Array(nSeg);
  const expGL: Complex[] = new Array(nSeg);
  const admY: Complex[] = new Array(nSeg);
  const pPart: Complex[] = new Array(nSeg);
  const lengthsM: number[] = new Array(nSeg);

  for (let j = 0; j < nSeg; j++) {
    const seg = segments[j];
    const L = Math.max(1e-6, seg.length_um * 1e-6);
    const H = Math.max(1e-6, seg.height_um * 1e-6);
    const W = Math.max(1e-6, seg.width_um * 1e-6);
    lengthsM[j] = L;

    const B = computeViscothermalFactor(omega, H, mu, rho);
    // gamma^2 = -(omega^2 * invCeff2) / B(omega)
    const g2 = cDiv({ re: -omega * omega * invCeff2, im: 0 }, B);
    const g = cSqrtPosReal(g2);
    gamma[j] = g;
    expGL[j] = cExp({ re: -g.re * L, im: -g.im * L });

    // Characteristic admittance Y_j = (W * H * B * gamma) / (i * omega * rho)
    const numY = cMul({ re: W * H, im: 0 }, cMul(B, g));
    admY[j] = cDiv(numY, { re: 0, im: omega * rho });

    // Particular solution in active segment (negative sign: +V expansion lowers pressure)
    pPart[j] = seg.active ? { re: -rho * alpha / invCeff2, im: 0 } : { re: 0, im: 0 };
  }

  const dim = 2 * nSeg;
  const A: Complex[][] = Array.from({ length: dim }, () =>
    Array.from({ length: dim }, () => ({ re: 0, im: 0 }))
  );
  const rhs: Complex[] = Array.from({ length: dim }, () => ({ re: 0, im: 0 }));

  // Row 0: Left manifold Dirichlet p_0(0) = 0
  A[0][0] = { re: 1, im: 0 };
  A[0][1] = expGL[0];
  rhs[0] = { re: -pPart[0].re, im: -pPart[0].im };

  // Internal junctions: pressure & volume-velocity continuity
  for (let j = 0; j < nSeg - 1; j++) {
    const rP = 1 + 2 * j;
    const rQ = rP + 1;
    const colA = 2 * j;
    const colB = colA + 1;
    const colAn = colA + 2;
    const colBn = colA + 3;

    // p_j(L_j) - p_{j+1}(0) = 0
    A[rP][colA] = expGL[j];
    A[rP][colB] = { re: 1, im: 0 };
    A[rP][colAn] = { re: -1, im: 0 };
    A[rP][colBn] = { re: -expGL[j + 1].re, im: -expGL[j + 1].im };
    rhs[rP] = cSub(pPart[j + 1], pPart[j]);

    // Q_j(L_j) - Q_{j+1}(0) = 0
    A[rQ][colA] = cMul(admY[j], expGL[j]);
    A[rQ][colB] = { re: -admY[j].re, im: -admY[j].im };
    A[rQ][colAn] = { re: -admY[j + 1].re, im: -admY[j + 1].im };
    A[rQ][colBn] = cMul(admY[j + 1], expGL[j + 1]);
    rhs[rQ] = { re: 0, im: 0 };
  }

  // Last row: Right manifold Dirichlet p_{n-1}(L) = 0
  const last = nSeg - 1;
  A[dim - 1][2 * last] = expGL[last];
  A[dim - 1][2 * last + 1] = { re: 1, im: 0 };
  rhs[dim - 1] = { re: -pPart[last].re, im: -pPart[last].im };

  const sol = solveComplexLinear(A, rhs);

  // Evaluate pressure at midpoint of the active segment (default segment 2)
  const midIdx = Math.min(nSeg - 1, Math.max(0, segments.findIndex((s) => s.active) >= 0 ? segments.findIndex((s) => s.active) : Math.floor(nSeg / 2)));
  const eHalf = cExp({ re: -gamma[midIdx].re * lengthsM[midIdx] * 0.5, im: -gamma[midIdx].im * lengthsM[midIdx] * 0.5 });
  const A_mid = sol[2 * midIdx];
  const B_mid = sol[2 * midIdx + 1];
  return cAdd(cAdd(cMul(A_mid, eHalf), cMul(B_mid, eHalf)), pPart[midIdx]);
}

function computeNcePressure(
  vSrc: Float64Array,
  baseline_v: number,
  duration_us: number,
  dt_us: number,
  params: NceViscothermalParams
): { tOut: Float64Array; pOut: Float64Array; tLastActive: number } {
  const segments =
    params.segments && params.segments.length >= 3 ? params.segments : DEFAULT_NCE_SEGMENTS;
  const c0 = Math.max(300, params.c0_m_s);
  const mu = Math.max(0.1, params.viscosity_cp) * 1e-3; // Pa·s
  const rho = Math.max(100, params.density_kg_m3);
  const beta = Math.max(0, params.wall_compliance_pa_inv);
  const alpha = Math.max(1e-9, params.piezo_alpha_v_inv);
  const paPerVEq = Math.max(1.0, params.pa_per_v_eq ?? DEFAULT_NCE_PARAMS.pa_per_v_eq!);

  const nSrc = vSrc.length;
  const tailExtendUs = Math.min(8.0, Math.max(4.0, 2.0 * params.tau_n_us));
  const simEndUs = duration_us + tailExtendUs;
  const nSim = Math.max(nSrc, Math.floor(simEndUs / dt_us) + 1);
  // Zero-pad substantially to eliminate FFT circular wrap-around
  const nFft = Math.min(16384, Math.max(2048, nextPow2(nSim * 4)));

  const uRe = new Float64Array(nFft);
  const uIm = new Float64Array(nFft);
  let lastActiveIdx = 0;
  let prevV = baseline_v;
  for (let i = 0; i < nSrc && i < nFft; i++) {
    const dv = vSrc[i] - baseline_v;
    uRe[i] = dv;
    if (Math.abs(vSrc[i] - prevV) > 1e-6) {
      lastActiveIdx = i;
      prevV = vSrc[i];
    }
  }
  const tLastActive = lastActiveIdx * dt_us;

  fftRadix2(uRe, uIm, false);

  const dtSec = dt_us * 1e-6;
  const df = 1 / (nFft * dtSec);
  const half = nFft >> 1;

  // Apply 5-segment viscothermal transfer function with conjugate symmetry
  const pRe = new Float64Array(nFft);
  const pIm = new Float64Array(nFft);
  pRe[0] = 0;
  pIm[0] = 0;

  for (let k = 1; k <= half; k++) {
    const omega = 2 * Math.PI * k * df;
    const H = solve5SegmentTransfer(omega, segments, c0, mu, rho, beta, alpha);
    const ur = uRe[k];
    const ui = uIm[k];
    // Mild high-frequency cosine roll-off above 3 MHz to prevent Gibbs ringing on hard digital edges
    const fMhz = (k * df) * 1e-6;
    const rolloff = fMhz > 3.0 ? Math.exp(-0.5 * ((fMhz - 3.0) / 1.5) ** 2) : 1.0;
    const pr = (H.re * ur - H.im * ui) * rolloff;
    const pi = (H.re * ui + H.im * ur) * rolloff;
    pRe[k] = pr;
    pIm[k] = pi;
    if (k < half) {
      pRe[nFft - k] = pr;
      pIm[nFft - k] = -pi;
    }
  }

  fftRadix2(pRe, pIm, true);

  // Also ensure causal baseline at t = 0 stays centered at 0
  const tOut = new Float64Array(nSim);
  const pOut = new Float64Array(nSim);
  for (let k = 0; k < nSim; k++) {
    tOut[k] = k * dt_us;
    const val = pRe[k] / paPerVEq;
    pOut[k] = Number.isFinite(val) ? val : 0;
  }

  return { tOut, pOut, tLastActive };
}

function integrateOutflow(
  tOut: Float64Array,
  pOut: Float64Array,
  dt: number,
  tRelUs: number,
  pCapV: number,
  tauNUs: number,
  volScale: number,
  nozzleDiameterUm: number,
  velocityEfficiency: number
): {
  qOut: Float64Array;
  volImpulse: number;
  qPeak: number;
  tJetUs: number;
  subdropVolumesPl: number[];
  subdropVelocitiesMS: number[];
  dropVelMS: number;
  subdropVelSpreadMS: number;
} {
  const nSim = tOut.length;
  const qOut = new Float64Array(nSim);
  let q = 0;
  let volImpulse = 0;
  let currentLobeImpulse = 0;
  let currentLobeQ2Impulse = 0;
  let qPeak = 0;
  let jetting = false;
  let tJetUs = 0;
  const subdropImpulses: number[] = [];
  const subdropQ2Impulses: number[] = [];

  for (let k = 0; k < nSim; k++) {
    if (tOut[k] < tRelUs) continue;
    if (!jetting) {
      if (pOut[k] > pCapV) jetting = true;
      else continue;
    }
    const drive = pOut[k] - pCapV;
    q += (drive - q) * (dt / tauNUs);
    if (q > 0) {
      qOut[k] = q;
      const dImp = q * dt;
      volImpulse += dImp;
      currentLobeImpulse += dImp;
      currentLobeQ2Impulse += q * q * dt;
      tJetUs += dt;
      if (q > qPeak) qPeak = q;
    } else {
      if (currentLobeImpulse >= MIN_SUBDROP_IMPULSE_V_US) {
        subdropImpulses.push(currentLobeImpulse);
        subdropQ2Impulses.push(currentLobeQ2Impulse);
      }
      currentLobeImpulse = 0;
      currentLobeQ2Impulse = 0;
      q = 0;
      jetting = false;
    }
  }
  if (currentLobeImpulse >= MIN_SUBDROP_IMPULSE_V_US) {
    subdropImpulses.push(currentLobeImpulse);
    subdropQ2Impulses.push(currentLobeQ2Impulse);
  }

  const areaUm2 = (Math.PI / 4) * nozzleDiameterUm * nozzleDiameterUm;
  const velFactor = velocityEfficiency * ((1000 * volScale) / areaUm2);
  const subdropVolumesPl = subdropImpulses.map((imp) => imp * volScale);
  const subdropVelocitiesMS = subdropImpulses.map((imp, idx) =>
    imp > 0 ? velFactor * (subdropQ2Impulses[idx] / imp) : 0
  );

  let weightedVelNum = 0;
  let totalSubVol = 0;
  let minVel = Infinity;
  let maxVel = -Infinity;
  for (let j = 0; j < subdropVolumesPl.length; j++) {
    const vj = subdropVolumesPl[j];
    const uj = subdropVelocitiesMS[j];
    weightedVelNum += vj * uj;
    totalSubVol += vj;
    if (uj < minVel) minVel = uj;
    if (uj > maxVel) maxVel = uj;
  }
  const dropVelMS = totalSubVol > 0 ? weightedVelNum / totalSubVol : 0;
  const subdropVelSpreadMS =
    subdropVelocitiesMS.length >= 2 ? Math.max(0, maxVel - minVel) : 0;

  return {
    qOut,
    volImpulse,
    qPeak,
    tJetUs,
    subdropVolumesPl,
    subdropVelocitiesMS,
    dropVelMS,
    subdropVelSpreadMS
  };
}

function findReleaseTimeUs(compiled: CompiledWaveform): number {
  if (compiled.mode === "pwl") {
    const relSeg = compiled.segments.find(
      (s) => s.phase === "release" || s.phase === "reinforce" || s.phase === "eject"
    );
    return relSeg ? relSeg.tStart_us : compiled.duration_us * 0.25;
  }
  const vSrc = compiled.v;
  let sawDraw = false;
  for (let i = 0; i < vSrc.length; i++) {
    if (vSrc[i] > 1e-6) sawDraw = true;
    else if (sawDraw && vSrc[i] <= 1e-6) {
      return i * compiled.dt_us;
    }
  }
  return 0;
}

/**
 * 5-Segment Beltman (1998) / Wijshoff (2010) viscothermal narrow-channel wave solver.
 * Solves the 10x10 complex boundary-continuity system in the frequency domain with
 * planar-slit Womersley damping factor B(w) = 1 - tanh(lambda_v)/lambda_v.
 */
export function simulateNceViscothermal1D(
  compiled: CompiledWaveform,
  paramsInput?: Partial<NceViscothermalParams>
): SimulationResult {
  const params: NceViscothermalParams = { ...DEFAULT_NCE_PARAMS, ...paramsInput };
  const pCapV = Math.max(0, params.p_cap_v);
  const tauNUs = Math.max(0.02, params.tau_n_us);
  const volScale = Math.max(0.001, params.volume_scale_pl_per_v_us ?? 0.18);
  const nozzleDiameterUm = Math.max(1.0, params.nozzle_diameter_um ?? 25.0);
  const velocityEfficiency = Math.max(0.05, Math.min(2.0, params.velocity_efficiency ?? 0.85));
  const dt = compiled.dt_us;

  const { tOut, pOut, tLastActive } = computeNcePressure(
    compiled.v,
    compiled.baseline_v,
    compiled.duration_us,
    dt,
    params
  );

  const tRelUs = findReleaseTimeUs(compiled);
  const outflow = integrateOutflow(
    tOut,
    pOut,
    dt,
    tRelUs,
    pCapV,
    tauNUs,
    volScale,
    nozzleDiameterUm,
    velocityEfficiency
  );

  let pPeak = 0;
  for (let k = 0; k < tOut.length; k++) {
    if (tOut[k] >= tRelUs && pOut[k] > pPeak) pPeak = pOut[k];
  }

  let sqSum = 0;
  let sqCount = 0;
  for (let k = 0; k < tOut.length; k++) {
    if (tOut[k] >= tLastActive) {
      sqSum += pOut[k] * pOut[k];
      sqCount++;
    }
  }
  const resRms = sqCount > 0 ? Math.sqrt(sqSum / sqCount) : 0;

  let offChannel: OffChannelSimulation | undefined;
  if (compiled.vOff) {
    let maxAbs = 0;
    for (let i = 0; i < compiled.vOff.length; i++) {
      const a = Math.abs(compiled.vOff[i]);
      if (a > maxAbs) maxAbs = a;
    }
    if (maxAbs < 1e-9) {
      offChannel = { p_peak_v_eq: 0, residual_rms_v_eq: 0, jetting_margin_v_eq: pCapV, drop_vol_pl: 0 };
    } else {
      const offP = computeNcePressure(compiled.vOff, 0, compiled.duration_us, dt, params);
      const offOut = integrateOutflow(
        offP.tOut,
        offP.pOut,
        dt,
        0,
        pCapV,
        tauNUs,
        volScale,
        nozzleDiameterUm,
        velocityEfficiency
      );
      let offPeak = 0;
      let offSq = 0;
      let offCnt = 0;
      for (let k = 0; k < offP.tOut.length; k++) {
        if (offP.pOut[k] > offPeak) offPeak = offP.pOut[k];
        if (offP.tOut[k] >= offP.tLastActive) {
          offSq += offP.pOut[k] * offP.pOut[k];
          offCnt++;
        }
      }
      offChannel = {
        p_peak_v_eq: offPeak,
        residual_rms_v_eq: offCnt > 0 ? Math.sqrt(offSq / offCnt) : 0,
        jetting_margin_v_eq: pCapV - offPeak,
        drop_vol_pl: offOut.volImpulse * volScale
      };
    }
  }

  return {
    engine: "nce-viscothermal-1d",
    t_us: tOut,
    p_v_eq: pOut,
    q_proxy: outflow.qOut,
    p_cap_v: pCapV,
    t_rel_us: tRelUs,
    p_peak_v_eq: pPeak,
    q_peak_proxy: outflow.qPeak,
    vol_impulse_v_us: outflow.volImpulse,
    drop_vol_pl: outflow.volImpulse * volScale,
    drop_vel_m_s: outflow.dropVelMS,
    subdrop_volumes_pl: outflow.subdropVolumesPl,
    subdrop_velocities_m_s: outflow.subdropVelocitiesMS,
    subdrop_vel_spread_m_s: outflow.subdropVelSpreadMS,
    subdrop_count: outflow.subdropVolumesPl.length,
    t_jet_us: outflow.tJetUs,
    residual_rms_v_eq: resRms,
    offChannel
  };
}
