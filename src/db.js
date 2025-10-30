import pg from "pg";
import dotenv from "dotenv";
dotenv.config();

const { Pool } = pg;
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

export async function query(q, params) {
  const res = await pool.query(q, params);
  return res;
}

export async function initDb() {
  const statements = [
    `create extension if not exists "pgcrypto";`,

    `create table if not exists users (
      id uuid primary key default gen_random_uuid(),
      email text unique not null,
      password_hash text not null,
      created_at timestamptz not null default now()
    );`,

    `create table if not exists homes (
      id uuid primary key default gen_random_uuid(),
      user_id uuid references users(id) on delete cascade,
      name text not null,
      created_at timestamptz not null default now()
    );`,

    `create table if not exists devices (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      device_password_hash text not null,
      pi_serial text,
      location_label text,
      location_lat double precision,
      location_lng double precision,
      last_seen_at timestamptz,
      created_at timestamptz not null default now()
    );`,

    `create table if not exists device_claims (
      id uuid primary key default gen_random_uuid(),
      device_id uuid references devices(id) on delete cascade,
      user_id uuid references users(id) on delete cascade,
      home_id uuid references homes(id) on delete set null,
      created_at timestamptz not null default now(),
      unique(device_id, user_id)
    );`,

    `create table if not exists device_tokens (
      id uuid primary key default gen_random_uuid(),
      device_id uuid references devices(id) on delete cascade,
      token_jti uuid not null,
      revoked boolean not null default false,
      created_at timestamptz not null default now(),
      last_used_at timestamptz
    );`,

    `create table if not exists device_configs (
      id uuid primary key default gen_random_uuid(),
      device_id uuid references devices(id) on delete cascade,
      food_category text default 'general',
      temp_threshold_c numeric default 30,
      humidity_threshold numeric default 80,
      gas_ppm_threshold numeric default 300,
      weight_min_g numeric default 10,
      updated_at timestamptz not null default now(),
      unique(device_id)
    );`,

    `create table if not exists dht11_readings (
      id bigserial primary key,
      device_id uuid references devices(id) on delete cascade,
      ts timestamptz not null,
      temperature_c numeric not null,
      humidity numeric not null
    );`,

    `create table if not exists mq2_readings (
      id bigserial primary key,
      device_id uuid references devices(id) on delete cascade,
      ts timestamptz not null,
      gas_ppm numeric,
      raw_adc numeric
    );`,

    `create table if not exists hx711_readings (
      id bigserial primary key,
      device_id uuid references devices(id) on delete cascade,
      ts timestamptz not null,
      weight_g numeric,
      raw_value numeric,
      calibrated boolean default true
    );`,

    `create table if not exists webcam_analyses (
      id bigserial primary key,
      device_id uuid references devices(id) on delete cascade,
      ts timestamptz not null,
      is_spoilt boolean,
      summary text,
      image_url text
    );`,

    `create table if not exists outputs (
      id bigserial primary key,
      device_id uuid references devices(id) on delete cascade,
      ts timestamptz not null,
      led_on boolean,
      buzzer_on boolean,
      spoilage_score numeric
    );`,

    `create table if not exists items (
      id uuid primary key default gen_random_uuid(),
      device_id uuid references devices(id) on delete cascade,
      name text not null,
      brand text,
      barcode text,
      mfd date,
      expd date,
      quantity numeric default 1,
      unit text default 'unit',
      status text default 'ok', -- ok | expiring_soon | expired | consumed | spoilt
      source text default 'manual', -- manual | barcode | vision
      notes text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );`,

    `create index if not exists idx_readings_device_ts on dht11_readings(device_id, ts desc);`,
    `create index if not exists idx_mq2_device_ts on mq2_readings(device_id, ts desc);`,
    `create index if not exists idx_hx_device_ts on hx711_readings(device_id, ts desc);`,
    `create index if not exists idx_webcam_device_ts on webcam_analyses(device_id, ts desc);`,
    `create index if not exists idx_outputs_device_ts on outputs(device_id, ts desc);`,
    `create index if not exists idx_items_device on items(device_id);`,
    `create index if not exists idx_items_device_status on items(device_id, status);`,
    `create index if not exists idx_items_device_expd on items(device_id, expd);`,

    `drop view if exists device_latest_snapshot;`,
    `create view device_latest_snapshot as
      select
        d.id as device_id,
        d.name,
        d.location_label, d.location_lat, d.location_lng,
        d.last_seen_at,
        dc.food_category, dc.temp_threshold_c, dc.humidity_threshold, dc.gas_ppm_threshold, dc.weight_min_g,
        dht.ts as dht_ts, dht.temperature_c, dht.humidity,
        mq.ts as mq2_ts, mq.gas_ppm, mq.raw_adc,
        hx.ts as hx_ts, hx.weight_g, hx.raw_value, hx.calibrated,
        cam.ts as cam_ts, cam.is_spoilt, cam.summary as cam_summary, cam.image_url,
        outp.ts as out_ts, outp.led_on, outp.buzzer_on, outp.spoilage_score
      from devices d
      left join device_configs dc on dc.device_id = d.id
      left join lateral (
        select * from dht11_readings r
        where r.device_id = d.id
        order by r.ts desc
        limit 1
      ) dht on true
      left join lateral (
        select * from mq2_readings r
        where r.device_id = d.id
        order by r.ts desc
        limit 1
      ) mq on true
      left join lateral (
        select * from hx711_readings r
        where r.device_id = d.id
        order by r.ts desc
        limit 1
      ) hx on true
      left join lateral (
        select * from webcam_analyses r
        where r.device_id = d.id
        order by r.ts desc
        limit 1
      ) cam on true
      left join lateral (
        select * from outputs r
        where r.device_id = d.id
        order by r.ts desc
        limit 1
      ) outp on true;`,
  ];

  for (const s of statements) {
    try {
      await pool.query(s);
    } catch (e) {
      console.error("Migration failed for statement:", s.split("\n")[0]);
      throw e;
    }
  }
}
