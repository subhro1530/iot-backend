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

## NEW ENDPOINTS

These are proposed endpoints to extend the backend. Use USER_TOKEN for user-owned actions and DEVICE_TOKEN for device actions as indicated.

### Delete operations

Delete a device (owner only)

```bash
curl -s -X DELETE "$BASE/devices/{DEVICE_ID}" \
  -H "Authorization: Bearer $USER_TOKEN"

# Sample response:
# {
#   "deleted": true,
#   "deviceId": "{DEVICE_ID}",
#   "cascade": ["claims","configs","readings","outputs","items","tokens"]
# }
```

Delete a home (owner only)

```bash
curl -s -X DELETE "$BASE/devices/homes/{HOME_ID}" \
  -H "Authorization: Bearer $USER_TOKEN"

# Sample response:
# { "deleted": true, "homeId": "{HOME_ID}" }
```

Bulk delete readings for a device (owner or device; filter by type and optional before timestamp)

```bash
curl -s -X DELETE "$BASE/devices/{DEVICE_ID}/readings?type=dht11&before=2025-01-01T00:00:00Z" \
  -H "Authorization: Bearer $USER_TOKEN"

# Sample response:
# { "type": "dht11", "deletedCount": 42, "before": "2025-01-01T00:00:00.000Z" }
```

Delete a single inventory item from a device’s shelf (owner only)

```bash
curl -s -X DELETE "$BASE/devices/{DEVICE_ID}/items/{ITEM_ID}" \
  -H "Authorization: Bearer $USER_TOKEN"

# Sample response:
# { "deleted": true, "itemId": "{ITEM_ID}" }
```

### Inventory and barcodes

Scan barcode and auto-extract MFD/EXP; auto-buzzer if expired (device or owner)

```bash
curl -s -X POST "$BASE/devices/{DEVICE_ID}/items/barcode-scan" \
  -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "barcode": "8901030571234",
    "timestamp": "2025-01-02T10:00:00Z",
    "locationOverride": "Kitchen A"
  }'

# Sample response:
# {
#   "item": {
#     "id": "7f3f...a2",
#     "device_id": "{DEVICE_ID}",
#     "name": "Whole Milk 1L",
#     "brand": "Acme",
#     "barcode": "8901030571234",
#     "mfd": "2024-12-20",
#     "expd": "2025-01-05",
#     "quantity": 1,
#     "unit": "unit",
#     "source": "barcode",
#     "status": "ok",
#     "created_at": "2025-01-02T10:00:00.000Z"
#   },
#   "parsed": { "gtin": "08901030571234", "mfd": "2024-12-20", "expd": "2025-01-05" },
#   "expired": false,
#   "buzzerTriggered": false
# }
```

Add/update inventory item manually (owner)

```bash
curl -s -X POST "$BASE/devices/{DEVICE_ID}/items" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Tomatoes",
    "quantity": 500,
    "unit": "g",
    "mfd": "2025-01-01",
    "expd": "2025-01-06",
    "notes": "Salad batch",
    "barcode": null,
    "source": "manual"
  }'

# Sample response:
# {
#   "item": {
#     "id": "5ba1...ee",
#     "name": "Tomatoes",
#     "quantity": 500,
#     "unit": "g",
#     "mfd": "2025-01-01",
#     "expd": "2025-01-06",
#     "status": "ok",
#     "source": "manual"
#   }
# }
```

List all items in a device’s shelf (owner)

```bash
curl -s "$BASE/devices/{DEVICE_ID}/items" \
  -H "Authorization: Bearer $USER_TOKEN"

# Sample response:
# {
#   "items": [
#     { "id": "7f3f...a2", "name": "Whole Milk 1L", "expd": "2025-01-05", "status": "ok" },
#     { "id": "5ba1...ee", "name": "Tomatoes", "expd": "2025-01-06", "status": "ok" }
#   ],
#   "counts": { "ok": 2, "expiring_soon": 0, "expired": 0 }
# }
```

Update an item (status, quantity, rename, mark consumed/spoilt) (owner)

```bash
curl -s -X PATCH "$BASE/devices/{DEVICE_ID}/items/{ITEM_ID}" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"status":"consumed","quantity":0}'

# Sample response:
# { "updated": true, "item": { "id": "{ITEM_ID}", "status": "consumed", "quantity": 0 } }
```

Record items via vision detection (device or owner)

```bash
curl -s -X POST "$BASE/devices/{DEVICE_ID}/items/vision" \
  -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "image_url": "https://example.com/shelf.jpg",
    "items": [
      { "name": "Bananas", "quantity": 4, "unit": "pcs" },
      { "name": "Yogurt Cup", "quantity": 2, "unit": "pcs", "expd": "2025-01-03" }
    ]
}'

# Sample response:
# {
#   "image_url": "https://example.com/shelf.jpg",
#   "created": [
#     { "id":"9d2...1", "name":"Bananas", "quantity":4, "unit":"pcs", "status":"ok" },
#     { "id":"9d2...2", "name":"Yogurt Cup", "quantity":2, "unit":"pcs", "status":"expiring_soon" }
#   ],
#   "aiSummary": "2 items added. Yogurt expiring in 1 day."
# }
```

Quick expiry check across items; will toggle buzzer if any expired (owner)

```bash
curl -s -X POST "$BASE/devices/{DEVICE_ID}/items/check-expiries" \
  -H "Authorization: Bearer $USER_TOKEN"

# Sample response:
# {
#   "expired": [
#     { "id":"7f3f...a2","name":"Whole Milk 1L","expd":"2025-01-01" }
#   ],
#   "buzzerTriggered": true,
#   "outputs": { "led_on": true, "buzzer_on": true, "spoilage_score": 85 }
# }
```

### Agent: LLM-style inventory Q&A and automations

Ask about kitchen items and status; get smart guidance (owner)

```bash
curl -s -X POST "$BASE/devices/{DEVICE_ID}/agent/query" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "What items are in the kitchen and how is the milk?",
    "actions": ["check_expiry", "suggest_recipe"]
  }'

# Sample response:
# {
#   "answer": "You have Whole Milk (fresh, expiring in 3 days), Tomatoes (ok), and Yogurt (use today). The milk is fine now.",
#   "facts": {
#     "items_count": 3,
#     "expiring_soon": ["Yogurt"]
#   },
#   "actions_taken": ["check_expiry"],
#   "suggestions": [
#     "Make a tomato-yogurt salad tonight.",
#     "Set a reminder for milk in 2 days."
#   ]
# }
```

Optional: get proactive suggestions (owner)

```bash
curl -s "$BASE/devices/{DEVICE_ID}/agent/suggestions" \
  -H "Authorization: Bearer $USER_TOKEN"

# Sample response:
# {
#   "tips": [
#     "Consume Yogurt today to avoid waste.",
#     "Refill milk within 3 days based on weight trend."
#   ],
#   "shopping_list": ["Milk 1L"]
# }
```
