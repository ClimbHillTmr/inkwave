import type { CompiledWaveform, InkWaveDocument } from "../types.js";

export function generatePythonScript(doc: InkWaveDocument, compiled: CompiledWaveform): string {
  const bpT = compiled.breakpoints.map((b) => Number(b.t_us.toFixed(4)));
  const bpV = compiled.breakpoints.map((b) => Number(b.v.toFixed(4)));
  const bt = doc.physics?.bogyTalke;
  const t_a = bt?.t_a_us ?? 2.2;
  const r_ref = bt?.r_ref ?? 0.72;
  const p_cap = bt?.p_cap_v ?? 15.0;
  const tau_n = bt?.tau_n_us ?? 0.45;
  const tau_r = bt?.tau_r_us ?? 0.12;

  return `"""InkWave Standalone Reproduction Script (Offline Simulation Only).
Generated from waveform: ${compiled.name} (${compiled.mode})
Disclaimer: Theoretical 1D acoustic modeling only; not certified for hardware live-fire.
"""
import numpy as np
import matplotlib.pyplot as plt

bp_t_us = np.array(${JSON.stringify(bpT)}, dtype=np.float64)
bp_v = np.array(${JSON.stringify(bpV)}, dtype=np.float64)

dt_us = 0.01
t_end_us = float(bp_t_us[-1])
t = np.arange(0.0, t_end_us + 0.5 * dt_us, dt_us, dtype=np.float64)
v = np.interp(t, bp_t_us, bp_v)

# 1D Bogy-Talke open-open acoustic reflection model
t_a_us, r_ref, p_cap_v, tau_n_us, tau_r_us = ${t_a}, ${r_ref}, ${p_cap}, ${tau_n}, ${tau_r}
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

fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(8, 5), sharex=True, dpi=300)
ax1.plot(t, v, color="#205b6d", lw=1.8, label="Drive Voltage V(t)")
ax1.set_ylabel("Voltage (V)")
ax1.set_title("${compiled.name.replace(/"/g, '\\"')}")
ax1.grid(True, alpha=0.25)
ax1.legend(loc="upper right")

ax2.plot(t, p, color="#3e6965", lw=1.6, label="Acoustic Pressure p(t)")
ax2.axhline(p_cap_v, color="#d55e00", ls="--", lw=1.1, label="P_cap threshold")
ax2.set_xlabel("Time (us)")
ax2.set_ylabel("Pressure (V-eq)")
ax2.grid(True, alpha=0.25)
ax2.legend(loc="upper right")

plt.tight_layout()
plt.savefig("inkwave_reproduction.png", dpi=300)
plt.show()
`;
}
