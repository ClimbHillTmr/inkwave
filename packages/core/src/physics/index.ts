import type { CompiledWaveform, PhysicsConfig, SimulationResult } from "../types.js";
import { simulateBogyTalke1D } from "./bogyTalke.js";
import { simulateHelmholtzLEM } from "./lem.js";

export function runPhysicsSimulation(
  compiled: CompiledWaveform,
  physics?: PhysicsConfig
): SimulationResult {
  const engine = physics?.engine ?? "bogy-talke-1d";
  if (engine === "lem-helmholtz") {
    return simulateHelmholtzLEM(compiled, physics?.lem);
  }
  return simulateBogyTalke1D(compiled, physics?.bogyTalke);
}

export * from "./bogyTalke.js";
export * from "./lem.js";
export * from "./sweep.js";
export * from "./calibrate.js";
export * from "./fluidics.js";
export * from "./crosstalk.js";
export * from "./meniscusLatency.js";
