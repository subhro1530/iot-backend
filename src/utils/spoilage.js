export function computeSpoilageScore({
  tempC,
  humidity,
  gasPpm,
  weightG,
  isSpoiltImg,
  config,
}) {
  const {
    temp_threshold_c = 30,
    humidity_threshold = 80,
    gas_ppm_threshold = 300,
    weight_min_g = 10,
  } = config || {};
  let score = 0;

  if (tempC != null) score += Math.max(0, tempC - temp_threshold_c) * 2;
  if (humidity != null)
    score += Math.max(0, humidity - humidity_threshold) * 1.5;
  if (gasPpm != null) score += Math.max(0, gasPpm - gas_ppm_threshold) * 0.5;
  if (weightG != null && weightG < weight_min_g) score += 5;
  if (isSpoiltImg === true) score += 20;

  // clamp
  score = Math.min(100, Math.max(0, Math.round(score)));
  return score;
}

export function scoreToAlerts(score) {
  return {
    led_on: score >= 40,
    buzzer_on: score >= 70,
  };
}

export function classifyExpiry(expd) {
  if (!expd) return { status: "ok", daysDiff: null };
  const d = new Date(expd);
  const today = new Date();
  const diffDays = Math.floor(
    (d.setHours(0, 0, 0, 0) - today.setHours(0, 0, 0, 0)) /
      (1000 * 60 * 60 * 24)
  );
  if (diffDays < 0) return { status: "expired", daysDiff: diffDays };
  if (diffDays <= 2) return { status: "expiring_soon", daysDiff: diffDays };
  return { status: "ok", daysDiff: diffDays };
}
