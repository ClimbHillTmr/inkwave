import {
  calibratePhysicsModel,
  parseCalibrationCsv,
  runParameterSweep1D,
  runParameterSweep2D,
  type CalibrationResult,
  type InkWaveDocument,
  type PhysicsConfig,
  type PhysicsEngineId,
  type Sweep1DPoint,
  type Sweep2DResult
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
    }
  | {
      id: number;
      type: "calibrate";
      doc: InkWaveDocument;
      csvText: string;
      engine: PhysicsEngineId;
      fitTauN?: boolean;
      waveformsById?: Record<string, InkWaveDocument>;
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
      type: "error";
      message: string;
    };

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === "sweep") {
      const sweep1D = runParameterSweep1D(
        msg.doc,
        msg.physics,
        "timing",
        msg.timingMin,
        msg.timingMax,
        28
      );
      const sweep2D = runParameterSweep2D(
        msg.doc,
        msg.physics,
        msg.timingMin,
        msg.timingMax,
        18,
        msg.voltScaleMin,
        msg.voltScaleMax,
        14
      );
      const res: WorkerResponse = { id: msg.id, type: "sweepResult", sweep1D, sweep2D };
      self.postMessage(res);
    } else if (msg.type === "calibrate") {
      const points = parseCalibrationCsv(msg.csvText);
      const result = calibratePhysicsModel(msg.doc, points, msg.engine, {
        fitTauN: msg.fitTauN ?? true,
        waveformsById: msg.waveformsById,
        onProgress: (pct) => {
          self.postMessage({ id: msg.id, type: "calibrateProgress", pct } satisfies WorkerResponse);
        }
      });
      self.postMessage({ id: msg.id, type: "calibrateResult", result } satisfies WorkerResponse);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({ id: msg.id, type: "error", message } satisfies WorkerResponse);
  }
};
