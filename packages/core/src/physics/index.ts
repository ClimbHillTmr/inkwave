import type { CompiledWaveform, PhysicsConfig, SimulationResult } from "../types.js";
import { simulateBogyTalke1D } from "./bogyTalke.js";
import { simulateHelmholtzLEM } from "./lem.js";
import { simulateNceViscothermal1D } from "./nceViscothermal.js";
import { simulateSpiceLadder } from "./spiceLadder.js";

export function runPhysicsSimulation(
  compiled: CompiledWaveform,
  physics?: PhysicsConfig
): SimulationResult {
  const engine = physics?.engine ?? "bogy-talke-1d";
  if (engine === "lem-helmholtz") {
    return simulateHelmholtzLEM(compiled, physics?.lem);
  }
  if (engine === "nce-viscothermal-1d") {
    return simulateNceViscothermal1D(compiled, physics?.nceViscothermal);
  }
  if (engine === "spice-ladder") {
    return simulateSpiceLadder(compiled, physics?.spiceLadder);
  }
  return simulateBogyTalke1D(compiled, physics?.bogyTalke);
}

export * from "./bogyTalke.js";
export * from "./lem.js";
export * from "./nceViscothermal.js";
export * from "./spiceLadder.js";
export * from "./nozzleJetting.js";
export * from "./sweep.js";
export * from "./calibrate.js";
export * from "./fluidics.js";
export * from "./crosstalk.js";
export * from "./meniscusLatency.js";
