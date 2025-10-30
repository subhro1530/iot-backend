import express from "express";
import { query } from "../db.js";
import { requireDeviceOrOwner } from "../auth.js";
import { computeSpoilageScore, scoreToAlerts } from "../utils/spoilage.js";
import { analyzeImageUrl } from "../services/gemini.js";

export const sensorsRouter = express.Router();

// DHT11
sensorsRouter.post("/:id/dht11", requireDeviceOrOwner, async (req, res) => {
  const { id } = req.params;
  if (req.deviceIdAuth && req.deviceIdAuth !== id)
    return res.status(403).json({ error: "wrong device" });
  const { timestamp, temp, humidity } = req.body || {};
  const ts = timestamp ? new Date(timestamp) : new Date();
  await query(
    "insert into dht11_readings(device_id, ts, temperature_c, humidity) values($1,$2,$3,$4)",
    [id, ts, temp, humidity]
  );
  await query("update devices set last_seen_at=now() where id=$1", [id]);
  res.json({ ok: true });
});

// MQ-2
sensorsRouter.post("/:id/mq2", requireDeviceOrOwner, async (req, res) => {
  const { id } = req.params;
  if (req.deviceIdAuth && req.deviceIdAuth !== id)
    return res.status(403).json({ error: "wrong device" });
  const { timestamp, gas_ppm, raw_adc } = req.body || {};
  const ts = timestamp ? new Date(timestamp) : new Date();
  await query(
    "insert into mq2_readings(device_id, ts, gas_ppm, raw_adc) values($1,$2,$3,$4)",
    [id, ts, gas_ppm, raw_adc]
  );
  await query("update devices set last_seen_at=now() where id=$1", [id]);
  res.json({ ok: true });
});

// HX711
sensorsRouter.post("/:id/hx711", requireDeviceOrOwner, async (req, res) => {
  const { id } = req.params;
  if (req.deviceIdAuth && req.deviceIdAuth !== id)
    return res.status(403).json({ error: "wrong device" });
  const { timestamp, weight_g, raw_value, calibrated } = req.body || {};
  const ts = timestamp ? new Date(timestamp) : new Date();
  await query(
    "insert into hx711_readings(device_id, ts, weight_g, raw_value, calibrated) values($1,$2,$3,$4,$5)",
    [id, ts, weight_g, raw_value, calibrated ?? true]
  );
  await query("update devices set last_seen_at=now() where id=$1", [id]);
  res.json({ ok: true });
});

// Webcam: store result directly
sensorsRouter.post("/:id/webcam", requireDeviceOrOwner, async (req, res) => {
  const { id } = req.params;
  if (req.deviceIdAuth && req.deviceIdAuth !== id)
    return res.status(403).json({ error: "wrong device" });
  const { timestamp, isSpoilt, summary, image_url } = req.body || {};
  const ts = timestamp ? new Date(timestamp) : new Date();
  await query(
    "insert into webcam_analyses(device_id, ts, is_spoilt, summary, image_url) values($1,$2,$3,$4,$5)",
    [id, ts, isSpoilt, summary, image_url || null]
  );
  res.json({ ok: true });
});

// Webcam: analyze image via Gemini, store
sensorsRouter.post(
  "/:id/webcam/analyze",
  requireDeviceOrOwner,
  async (req, res) => {
    const { id } = req.params;
    if (req.deviceIdAuth && req.deviceIdAuth !== id)
      return res.status(403).json({ error: "wrong device" });
    const { image_url, timestamp } = req.body || {};
    if (!image_url)
      return res.status(400).json({ error: "image_url required" });
    const ai = await analyzeImageUrl(image_url);
    const ts = timestamp ? new Date(timestamp) : new Date();
    await query(
      "insert into webcam_analyses(device_id, ts, is_spoilt, summary, image_url) values($1,$2,$3,$4,$5)",
      [id, ts, ai.isSpoilt, ai.summary, image_url]
    );
    res.json({ ok: true, ai });
  }
);

// Compute and store outputs (LED/Buzzer) automatically based on latest data
sensorsRouter.post("/:id/evaluate", requireDeviceOrOwner, async (req, res) => {
  const { id } = req.params;
  if (req.deviceIdAuth && req.deviceIdAuth !== id)
    return res.status(403).json({ error: "wrong device" });

  const [dht, mq2, hx, cam, cfg] = await Promise.all([
    query(
      "select * from dht11_readings where device_id=$1 order by ts desc limit 1",
      [id]
    ),
    query(
      "select * from mq2_readings where device_id=$1 order by ts desc limit 1",
      [id]
    ),
    query(
      "select * from hx711_readings where device_id=$1 order by ts desc limit 1",
      [id]
    ),
    query(
      "select * from webcam_analyses where device_id=$1 order by ts desc limit 1",
      [id]
    ),
    query("select * from device_configs where device_id=$1", [id]),
  ]);
  const snapshot = {
    tempC: dht.rows[0]?.temperature_c,
    humidity: dht.rows[0]?.humidity,
    gasPpm: mq2.rows[0]?.gas_ppm,
    weightG: hx.rows[0]?.weight_g,
    isSpoiltImg: cam.rows[0]?.is_spoilt,
    config: cfg.rows[0] || {},
  };
  const spoilage_score = computeSpoilageScore(snapshot);
  const alerts = scoreToAlerts(spoilage_score);
  const ts = new Date();
  await query(
    "insert into outputs(device_id, ts, led_on, buzzer_on, spoilage_score) values($1,$2,$3,$4,$5)",
    [id, ts, alerts.led_on, alerts.buzzer_on, spoilage_score]
  );
  res.json({ spoilage_score, ...alerts, ts });
});
