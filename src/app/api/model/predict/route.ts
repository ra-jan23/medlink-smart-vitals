import { handle, json, readJson, HttpError } from "@/lib/api";
import { explainPrediction, getActiveModel } from "@/lib/ml/model-store";
import type { Vitals } from "@/lib/clinical";

export const dynamic = "force-dynamic";

/** POST /api/model/predict — Model-Lab playground classification + explanation. */
export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson<{
      heartRate?: number; spo2?: number; systolic?: number; diastolic?: number;
      temperature?: number; glucose?: number;
      risk?: "LOW" | "MEDIUM" | "HIGH";
      diabetic?: boolean;
    }>(req);

    const num = (x: unknown): number | null => (typeof x === "number" && !Number.isNaN(x) ? x : null);
    const vitals: Vitals = {
      heartRate: num(body.heartRate), spo2: num(body.spo2),
      systolic: num(body.systolic), diastolic: num(body.diastolic),
      temperature: num(body.temperature), glucose: num(body.glucose),
    };
    const hr = vitals.heartRate;
    const spo2 = vitals.spo2;
    if (hr === null && spo2 === null) throw new HttpError(400, "Provide at least heart rate or SpO2");

    const model = await getActiveModel();
    // Fixed population resting baseline — so deltas/slopes reflect how far the
    // entered vitals deviate from a typical patient rather than from themselves.
    const result = await explainPrediction(
      vitals,
      { hr: 72, spo2: 97, sys: 122, dia: 76, temp: 36.6, glu: 105 },
      body.risk ?? "MEDIUM",
      body.diabetic ?? false,
    );

    return json({
      ...result,
      activeModel: model ? `${model.name} ${model.version}` : "clinical rules",
    });
  });
}
