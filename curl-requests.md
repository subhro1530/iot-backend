# IoT Kitchen Shelf API - cURL Examples

Prerequisites

- curl and jq installed
- Set APP_BASE_URL env or edit BASE below

```bash
# Set base URL
BASE="${APP_BASE_URL:-http://localhost:4000}"
```

## 1) Register and Login

```bash
# Register (idempotent for example)
curl -s "$BASE/auth/register" -H "Content-Type: application/json" -d '{"email":"a@b.com","password":"secret123"}' || true

# Login and capture token
LOGIN=$(curl -s "$BASE/auth/login" -H "Content-Type: application/json" -d '{"email":"a@b.com","password":"secret123"}')
USER_TOKEN=$(echo "$LOGIN" | jq -r .token)
echo "USER_TOKEN=$USER_TOKEN"
```

## 2) Create Home

```bash
HOME=$(curl -s "$BASE/devices/homes" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"My Home"}')
HOME_ID=$(echo "$HOME" | jq -r .id)
echo "HOME_ID=$HOME_ID"
```

## 3) Device Bootstrap (from Raspberry Pi)

```bash
DEVICE=$(curl -s "$BASE/devices/bootstrap" -H "Content-Type: application/json" -d '{
  "name":"Pi-Kitchen-01",
  "devicePassword":"piPass!123",
  "piSerial":"ABC123",
  "location":{"label":"Kitchen A","lat":12.34,"lng":56.78}
}')
DEVICE_ID=$(echo "$DEVICE" | jq -r .device.id)
echo "DEVICE_ID=$DEVICE_ID"
```

## 4) Device Auth -> Device Token

```bash
DEV_AUTH=$(curl -s "$BASE/devices/$DEVICE_ID/auth" -H "Content-Type: application/json" -d '{"devicePassword":"piPass!123"}')
DEVICE_TOKEN=$(echo "$DEV_AUTH" | jq -r .token)
echo "DEVICE_TOKEN=$DEVICE_TOKEN"
```

## 5) Push Sensor Data

```bash
curl -s "$BASE/devices/$DEVICE_ID/dht11" \
  -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"temp":28.4,"humidity":65,"timestamp":"2025-01-01T10:00:00Z"}'

curl -s "$BASE/devices/$DEVICE_ID/mq2" \
  -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"gas_ppm":250,"raw_adc":512}'

curl -s "$BASE/devices/$DEVICE_ID/hx711" \
  -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"weight_g":420.5,"raw_value":838860}'
```

## 6) Webcam Analyze via Gemini and Store

```bash
curl -s "$BASE/devices/$DEVICE_ID/webcam/analyze" \
  -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"image_url":"https://example.com/food.jpg"}'
```

## 7) Evaluate Spoilage -> Store Outputs

```bash
curl -s "$BASE/devices/$DEVICE_ID/evaluate" \
  -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}'
```

## 8) User Claims Device into Home

```bash
curl -s "$BASE/devices/$DEVICE_ID/claim" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"devicePassword\":\"piPass!123\",\"homeId\":\"$HOME_ID\"}"
```

## 9) Get My Devices

```bash
curl -s "$BASE/devices" -H "Authorization: Bearer $USER_TOKEN"
```

## 10) Snapshot (DB View)

```bash
curl -s "$BASE/devices/$DEVICE_ID/snapshot" -H "Authorization: Bearer $USER_TOKEN"
```

## 11) Dashboard (AI Summary)

```bash
curl -s "$BASE/devices/$DEVICE_ID/dashboard" -H "Authorization: Bearer $USER_TOKEN"
```

## 12) Update Device Name and Password (Owner)

```bash
curl -s -X PATCH "$BASE/devices/$DEVICE_ID" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Kitchen Main","newDevicePassword":"NewPass!456"}'
```

## 13) Update Device Location (Owner or Device)

```bash
curl -s "$BASE/devices/$DEVICE_ID/location" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"label":"Home Kitchen","lat":11.11,"lng":22.22}'
```

## 14) Latest Outputs

```bash
curl -s "$BASE/devices/$DEVICE_ID/outputs/latest" -H "Authorization: Bearer $USER_TOKEN"
```
