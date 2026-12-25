import type { CompiledWaveform, InkWaveDocument } from "../types.js";

export function generatePythonScript(doc: InkWaveDocument, compiled: CompiledWaveform): string {
  const bpT = compiled.breakpoints.map((b) => Number(b.t_us.toFixed(4)));
  const bpV = compiled.breakpoints.map((b) => Number(b.v.toFixed(4)));
  const engine = doc.physics?.engine ?? "bogy-talke-1d";
  const escapedName = compiled.name.replace(/"/g, '\\"');

  if (engine === "lem-helmholtz") {
    const lem = doc.physics?.lem;
    const f_res = lem?.f_res_khz ?? 180;
    const zeta = lem?.zeta ?? 0.18;
    const gain = lem?.gain ?? 1.6;
    const p_cap = lem?.p_cap_v ?? 15.0;
    const tau_n = lem?.tau_n_us ?? 0.45;
    const vol_scale = lem?.volume_scale_pl_per_v_us ?? 0.18;

    return `"""InkWave Standalone Reproduction Script (Offline Simulation Only).
Generated from waveform: ${compiled.name} (${compiled.mode} | engine: lem-helmholtz)
Disclaimer: Theoretical Helmholtz LEM modeling only; not certified for hardware live-fire.
"""
import numpy as np
import matplotlib.pyplot as plt

bp_t_us = np.array(${JSON.stringify(bpT)}, dtype=np.float64)
bp_v = np.array(${JSON.stringify(bpV)}, dtype=np.float64)

dt_us = 0.01
f_res_khz, zeta, gain, p_cap_v, tau_n_us, vol_scale = ${f_res}, ${zeta}, ${gain}, ${p_cap}, ${tau_n}, ${vol_scale}
w0 = 2.0 * np.pi * (f_res_khz * 1e-3)
period_us = 1000.0 / f_res_khz
t_drive_end = float(bp_t_us[-1])
t_end_us = t_drive_end + min(3.0, max(2.0 * dt_us, 2.0 * tau_n_us, 0.5 * period_us))

t = np.arange(0.0, t_end_us + 0.5 * dt_us, dt_us, dtype=np.float64)
v = np.interp(t, bp_t_us, bp_v, right=${compiled.baseline_v})

# Helmholtz RLC Lumped-Element Model integrated with 4th-order Runge-Kutta
p = np.zeros_like(t)
sub_steps = max(1, int(np.ceil((w0 * dt_us) / 0.05)))
h = dt_us / sub_steps
p_state, dp_state = 0.0, 0.0
for k in range(len(t)):
    p[k] = p_state
    dvdt = (v[k] - v[k - 1]) / dt_us if k > 0 else 0.0
    forcing = -gain * w0 * dvdt
    for _ in range(sub_steps):
        def acc(pp, dpp):
            return forcing - 2.0 * zeta * w0 * dpp - (w0 ** 2) * pp
        k1p, k1dp = dp_state, acc(p_state, dp_state)
        k2p, k2dp = dp_state + 0.5 * h * k1dp, acc(p_state + 0.5 * h * k1p, dp_state + 0.5 * h * k1dp)
        k3p, k3dp = dp_state + 0.5 * h * k2dp, acc(p_state + 0.5 * h * k2p, dp_state + 0.5 * h * k2dp)
        k4p, k4dp = dp_state + h * k3dp, acc(p_state + h * k3p, dp_state + h * k3dp)
        p_state += (h / 6.0) * (k1p + 2.0 * k2p + 2.0 * k3p + k4p)
        dp_state += (h / 6.0) * (k1dp + 2.0 * k2dp + 2.0 * k3dp + k4dp)

# Inertial-capillary nozzle outflow integration (accumulates all positive lobes)
q = np.zeros_like(t)
q_state, vol_imp, lobe_imp = 0.0, 0.0, 0.0
jetting = False
subdrops_pl = []
for k in range(len(t)):
    if not jetting:
        if p[k] > p_cap_v:
            jetting = True
        else:
            continue
    q_state += ((p[k] - p_cap_v) - q_state) * (dt_us / tau_n_us)
    if q_state > 0.0:
        q[k] = q_state
        vol_imp += q_state * dt_us
        lobe_imp += q_state * dt_us
    else:
        if lobe_imp >= 1e-4:
            subdrops_pl.append(lobe_imp * vol_scale)
        lobe_imp, q_state, jetting = 0.0, 0.0, False
if lobe_imp >= 1e-4:
    subdrops_pl.append(lobe_imp * vol_scale)
drop_vol_pl = vol_imp * vol_scale
print(f"Predicted drop volume: {drop_vol_pl:.3f} pL ({len(subdrops_pl)} lobe(s): {[round(x, 3) for x in subdrops_pl]})")

fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(8, 5), sharex=True, dpi=300)
ax1.plot(t, v, color="#0072B2", lw=1.8, label="Drive Voltage V(t)")
ax1.set_ylabel("Voltage (V)")
ax1.set_title("${escapedName} (Helmholtz LEM)")
ax1.grid(True, alpha=0.25)
ax1.legend(loc="upper right")

ax2.plot(t, p, color="#009E73", lw=1.6, label="Acoustic Pressure p(t)")
ax2.fill_between(t, 0.0, q, color="#E69F00", alpha=0.3, label=f"Outflow q(t) -> {drop_vol_pl:.2f} pL")
ax2.axhline(p_cap_v, color="#D55E00", ls="--", lw=1.1, label="P_cap threshold")
ax2.set_xlabel("Time (us)")
ax2.set_ylabel("Pressure (V-eq)")
ax2.grid(True, alpha=0.25)
ax2.legend(loc="upper right")

plt.tight_layout()
plt.savefig("inkwave_reproduction.png", dpi=300)
plt.show()
`;
  }

  const bt = doc.physics?.bogyTalke;
  const t_a = bt?.t_a_us ?? 2.2;
  const r_ref = bt?.r_ref ?? 0.72;
  const p_cap = bt?.p_cap_v ?? 15.0;
  const tau_n = bt?.tau_n_us ?? 0.45;
  const tau_r = bt?.tau_r_us ?? 0.12;
  const vol_scale = bt?.volume_scale_pl_per_v_us ?? 0.18;

  return `"""InkWave Standalone Reproduction Script (Offline Simulation Only).
Generated from waveform: ${compiled.name} (${compiled.mode} | engine: bogy-talke-1d)
Disclaimer: Theoretical 1D acoustic modeling only; not certified for hardware live-fire.
"""
import numpy as np
import matplotlib.pyplot as plt

bp_t_us = np.array(${JSON.stringify(bpT)}, dtype=np.float64)
bp_v = np.array(${JSON.stringify(bpV)}, dtype=np.float64)

dt_us = 0.01
t_a_us, r_ref, p_cap_v, tau_n_us, tau_r_us, vol_scale = ${t_a}, ${r_ref}, ${p_cap}, ${tau_n}, ${tau_r}, ${vol_scale}
t_drive_end = float(bp_t_us[-1])
t_end_us = t_drive_end + min(3.0, max(2.0 * dt_us, 2.0 * tau_n_us, 0.75 * t_a_us))

t = np.arange(0.0, t_end_us + 0.5 * dt_us, dt_us, dtype=np.float64)
v = np.interp(t, bp_t_us, bp_v, right=${compiled.baseline_v})

# 1D Bogy-Talke open-open acoustic reflection model
p = np.zeros_like(t)
dv = np.diff(np.concatenate([[${compiled.baseline_v}], v]))
for idx in np.where(np.abs(dv) > 1e-9)[0]:
    te = t[idx]
    amp = -dv[idx]
    for m in range(8):
        t0 = te + m * t_a_us
        if t0 > t_end_us:
            break
        mask = t >= t0
        step = amp if m == 0 else amp * ((-1.0) ** m) * (r_ref ** (m - 1)) * (1.0 + r_ref)
        p[mask] += step * (1.0 - np.exp(-(t[mask] - t0) / tau_r_us))

# Inertial-capillary nozzle outflow integration (accumulates all positive lobes)
q = np.zeros_like(t)
q_state, vol_imp, lobe_imp = 0.0, 0.0, 0.0
jetting = False
subdrops_pl = []
for k in range(len(t)):
    if not jetting:
        if p[k] > p_cap_v:
            jetting = True
        else:
            continue
    q_state += ((p[k] - p_cap_v) - q_state) * (dt_us / tau_n_us)
    if q_state > 0.0:
        q[k] = q_state
        vol_imp += q_state * dt_us
        lobe_imp += q_state * dt_us
    else:
        if lobe_imp >= 1e-4:
            subdrops_pl.append(lobe_imp * vol_scale)
        lobe_imp, q_state, jetting = 0.0, 0.0, False
if lobe_imp >= 1e-4:
    subdrops_pl.append(lobe_imp * vol_scale)
drop_vol_pl = vol_imp * vol_scale
print(f"Predicted drop volume: {drop_vol_pl:.3f} pL ({len(subdrops_pl)} lobe(s): {[round(x, 3) for x in subdrops_pl]})")

fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(8, 5), sharex=True, dpi=300)
ax1.plot(t, v, color="#0072B2", lw=1.8, label="Drive Voltage V(t)")
ax1.set_ylabel("Voltage (V)")
ax1.set_title("${escapedName} (Bogy-Talke 1D)")
ax1.grid(True, alpha=0.25)
ax1.legend(loc="upper right")

ax2.plot(t, p, color="#009E73", lw=1.6, label="Acoustic Pressure p(t)")
ax2.fill_between(t, 0.0, q, color="#E69F00", alpha=0.3, label=f"Outflow q(t) -> {drop_vol_pl:.2f} pL")
ax2.axhline(p_cap_v, color="#D55E00", ls="--", lw=1.1, label="P_cap threshold")
ax2.set_xlabel("Time (us)")
ax2.set_ylabel("Pressure (V-eq)")
ax2.grid(True, alpha=0.25)
ax2.legend(loc="upper right")

plt.tight_layout()
plt.savefig("inkwave_reproduction.png", dpi=300)
plt.show()
`;
}
