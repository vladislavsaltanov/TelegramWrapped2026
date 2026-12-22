import thresholdsJson from "../config/thresholds.json" with { type: "json" };

export const thresholds = thresholdsJson;

export type Thresholds = typeof thresholdsJson;
