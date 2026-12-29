import {
  calibrateFrequencyResponse,
  calibratePhysicsModel,
  parseCalibrationCsv,
  parseFrequencySweepCsv,
  runParameterSweep1D,
  runParameterSweep2D,
  type CalibrationResult,
  type FrequencyCalibrationResult,
  type InkWaveDocument,
  type PhysicsConfig,
  type PhysicsEngineId,
  type Sweep1DPoint,
  type Sweep2DResult,
  type SweepTargetSpec
} from "@inkwave/core";

export type WorkerRequest =
  | {
      id: number;
      type: "sweep";
      doc: InkWaveDocument;
      physics: PhysicsConfig | undefined;
      timingMin: number;
      timingMax: number;
      voltScaleMin: number;
      voltScaleMax: number;
      target?: SweepTargetSpec;
      nozzleDiameter_um?: number;
    }
  | {
      id: number;
      type: "calibrate";
      doc: InkWaveDocument;
      csvText: string;
      engine: PhysicsEngineId;
      fitTauN?: boolean;
      waveformsById?: Record<string, InkWaveDocument>;
    }
  | {
      id: number;
      type: "calibrateFreq";
      csvText: string;
      mode?: "strict" | "coupled";
      dampedFrequency?: boolean;
      nPulses?: number;
      fHBounds_khz?: [number, number];
      qBounds?: [number, number];
    };

export type WorkerResponse =
  | {
      id: number;
      type: "sweepResult";
      sweep1D: Sweep1DPoint[];
      sweep2D: Sweep2DResult;
    }
  | {
      id: number;
      type: "calibrateProgress";
      pct: number;
    }
  | {
      id: number;
      type: "calibrateResult";
      result: CalibrationResult;
    }
  | {
      id: number;
      type: "calibrateFreqResult";
      result: FrequencyCalibrationResult;
    }
  | {
      id: number;
      type: "error";
      message: string;
    };

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === "sweep") {
      const sweepOpts =
        msg.target || msg.nozzleDiameter_um !== undefined
          ? { target: msg.target, nozzleDiameter_um: msg.nozzleDiameter_um }
          : undefined;
      const sweep1D = runParameterSweep1D(
        msg.doc,
        msg.physics,
        "timing",
        msg.timingMin,
        msg.timingMax,
        28,
        sweepOpts
      );
      const sweep2D = runParameterSweep2D(
        msg.doc,
        msg.physics,
        msg.timingMin,
        msg.timingMax,
        18,
        msg.voltScaleMin,
        msg.voltScaleMax,
        14,
        sweepOpts
      );
      const res: WorkerResponse = { id: msg.id, type: "sweepResult", sweep1D, sweep2D };
      self.postMessage(res);
    } else if (msg.type === "calibrate") {
      const points = parseCalibrationCsv(msg.csvText);
      const calEngine: "bogy-talke-1d" | "lem-helmholtz" =
        msg.engine === "lem-helmholtz" ? "lem-helmholtz" : "bogy-talke-1d";
      const result = calibratePhysicsModel(msg.doc, points, calEngine, {
        fitTauN: msg.fitTauN ?? true,
        waveformsById: msg.waveformsById,
        onProgress: (pct) => {
          self.postMessage({ id: msg.id, type: "calibrateProgress", pct } satisfies WorkerResponse);
        }
      });
      self.postMessage({ id: msg.id, type: "calibrateResult", result } satisfies WorkerResponse);
    } else if (msg.type === "calibrateFreq") {
      const points = parseFrequencySweepCsv(msg.csvText);
      const result = calibrateFrequencyResponse(points, {
        mode: msg.mode ?? "strict",
        dampedFrequency: msg.dampedFrequency ?? true,
        nPulses: msg.nPulses,
        fHBounds_khz: msg.fHBounds_khz,
        qBounds: msg.qBounds,
        onProgress: (pct) => {
          self.postMessage({ id: msg.id, type: "calibrateProgress", pct } satisfies WorkerResponse);
        }
      });
      self.postMessage({ id: msg.id, type: "calibrateFreqResult", result } satisfies WorkerResponse);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({ id: msg.id, type: "error", message } satisfies WorkerResponse);
  }
};
