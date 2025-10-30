import express from "express";
import { query } from "../db.js";
import {
  requireDeviceOrOwner,
  ensureDeviceOwnership,
  requireUser,
} from "../auth.js";

export const outputsRouter = express.Router();

// Manual push (true/false) and optional score override
outputsRouter.post("/:id/outputs", requireDeviceOrOwner, async (req, res) => {
  const { id } = req.params;
  const { led_on, buzzer_on, spoilage_score, timestamp } = req.body || {};
  const ts = timestamp ? new Date(timestamp) : new Date();
  await query(
    "insert into outputs(device_id, ts, led_on, buzzer_on, spoilage_score) values($1,$2,$3,$4,$5)",
    [id, ts, !!led_on, !!buzzer_on, spoilage_score ?? null]
  );
  res.json({ ok: true });
});

outputsRouter.get(
  "/:id/outputs/latest",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const { rows } = await query(
      "select * from outputs where device_id=$1 order by ts desc limit 1",
      [id]
    );
    res.json(rows[0] || null);
  }
);
