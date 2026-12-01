#include <Arduino.h>
#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <Preferences.h>
#include <esp_random.h>
#include <mbedtls/pk.h>
#include <mbedtls/sha256.h>
#include <mbedtls/version.h>

#if __has_include("local_config.h")
#include "local_config.h"
#endif

static constexpr char SERVICE_UUID[] = "7b110001-6e23-4a8c-9d51-123456789abc";
static constexpr char DATA_UUID[] = "7b110002-6e23-4a8c-9d51-123456789abc";
static constexpr char DEVICE_NAME[] = "SmartHealth Bracelet";

struct Readings {
  unsigned heartRate;
  float spo2;
  unsigned battery;
};

#if __has_include("sensor_driver.h")
#include "sensor_driver.h"
#else
static bool readBoardSensors(Readings &) {
  return false;
}
#endif

static BLECharacteristic *stream = nullptr;
static BLE2902 *subscription = nullptr;
static volatile bool connected = false;
static volatile bool restartAdvertising = false;
static String serialNumber;
static mbedtls_pk_context signingKey;
static bool canSign = false;
static String pendingSOS;
static unsigned long lastReading = 0;

class ConnectionCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *) override {
    connected = true;
  }

  void onDisconnect(BLEServer *) override {
    connected = false;
    restartAdvertising = true;
  }
};

static int randomBytes(void *, unsigned char *output, size_t length) {
  esp_fill_random(output, length);
  return 0;
}

static String hexBytes(const unsigned char *bytes, size_t length) {
  static constexpr char hexDigits[] = "0123456789abcdef";
  String result;
  result.reserve(length * 2);
  for (size_t index = 0; index < length; ++index) {
    result += hexDigits[bytes[index] >> 4];
    result += hexDigits[bytes[index] & 15];
  }
  return result;
}

static String signedFrame(const String &event) {
  if (!canSign) return "";
  unsigned char identifier[16];
  unsigned char digest[32];
  unsigned char signature[80];
  size_t signatureLength = 0;
  esp_fill_random(identifier, sizeof(identifier));
  const String payload = "v1:" + serialNumber + ":" + hexBytes(identifier, sizeof(identifier)) + ":" + event;
  if (mbedtls_sha256(reinterpret_cast<const unsigned char *>(payload.c_str()), payload.length(), digest, 0)) return "";
#if MBEDTLS_VERSION_NUMBER >= 0x03000000
  const int status = mbedtls_pk_sign(&signingKey, MBEDTLS_MD_SHA256, digest, sizeof(digest),
      signature, sizeof(signature), &signatureLength, randomBytes, nullptr);
#else
  const int status = mbedtls_pk_sign(&signingKey, MBEDTLS_MD_SHA256, digest, sizeof(digest),
      signature, &signatureLength, randomBytes, nullptr);
#endif
  if (status != 0) return "";
  return "^" + payload + "." + hexBytes(signature, signatureLength) + "\n";
}

static bool transmit(const String &frame) {
  if (frame.isEmpty() || !subscription->getNotifications()) return false;
  for (size_t offset = 0; offset < frame.length(); offset += 18) {
    if (!connected) return false;
    const String part = frame.substring(offset, offset + 18);
    stream->setValue(part.c_str());
    stream->notify();
    delay(25);
  }
  return true;
}

static void provisionedIdentity() {
  mbedtls_pk_init(&signingKey);
  Preferences store;
  if (!store.begin("smarthealth", true)) return;
  serialNumber = store.getString("serial");
  String pem = store.getString("signing_key");
  store.end();
  if (serialNumber.isEmpty() || pem.isEmpty()) return;

  for (size_t i = 0; i < serialNumber.length(); ++i) {
    const char value = serialNumber[i];
    if (!isAlphaNumeric(value) && value != '_' && value != '-') return;
  }

#if MBEDTLS_VERSION_NUMBER >= 0x03000000
  const int status = mbedtls_pk_parse_key(&signingKey, reinterpret_cast<const unsigned char *>(pem.c_str()),
      pem.length() + 1, nullptr, 0, randomBytes, nullptr);
#else
  const int status = mbedtls_pk_parse_key(&signingKey, reinterpret_cast<const unsigned char *>(pem.c_str()),
      pem.length() + 1, nullptr, 0);
#endif
  canSign = status == 0 && mbedtls_pk_can_do(&signingKey, MBEDTLS_PK_ECDSA);
  for (size_t i = 0; i < pem.length(); ++i) pem.setCharAt(i, '\0');
}

static void detectPhysicalButton() {
#if defined(SMARTHEALTH_SOS_PIN)
  static int previous = HIGH;
  static int stable = HIGH;
  static unsigned long changed = 0;
  const int reading = digitalRead(SMARTHEALTH_SOS_PIN);
  if (reading != previous) {
    previous = reading;
    changed = millis();
  }
  if (reading != stable && millis() - changed >= 50) {
    stable = reading;
    if (stable == LOW && pendingSOS.isEmpty()) {
      pendingSOS = signedFrame("sos");
#if defined(SMARTHEALTH_VIBE_PIN)
      if (!pendingSOS.isEmpty()) {
        digitalWrite(SMARTHEALTH_VIBE_PIN, HIGH);
        delay(140);
        digitalWrite(SMARTHEALTH_VIBE_PIN, LOW);
      }
#endif
    }
  }
#endif
}

void setup() {
  provisionedIdentity();
#if defined(SMARTHEALTH_SOS_PIN)
  pinMode(SMARTHEALTH_SOS_PIN, INPUT_PULLUP);
#endif
#if defined(SMARTHEALTH_VIBE_PIN)
  pinMode(SMARTHEALTH_VIBE_PIN, OUTPUT);
  digitalWrite(SMARTHEALTH_VIBE_PIN, LOW);
#endif
  BLEDevice::init(DEVICE_NAME);
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new ConnectionCallbacks());
  BLEService *service = server->createService(SERVICE_UUID);
  stream = service->createCharacteristic(DATA_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  subscription = new BLE2902();
  stream->addDescriptor(subscription);
  service->start();
  BLEAdvertising *advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(SERVICE_UUID);
  advertising->setScanResponse(true);
  advertising->start();
}

void loop() {
  detectPhysicalButton();
  if (restartAdvertising) {
    restartAdvertising = false;
    BLEDevice::startAdvertising();
  }
  if (connected && !pendingSOS.isEmpty() && transmit(pendingSOS)) pendingSOS = "";
  if (connected && subscription->getNotifications() && millis() - lastReading >= 10000) {
    lastReading = millis();
    Readings sample{};
    if (readBoardSensors(sample) && sample.heartRate > 0 && sample.spo2 >= 0 && sample.spo2 <= 100 && sample.battery <= 100) {
      transmit(signedFrame("sample:" + String(sample.heartRate) + "," + String(sample.spo2, 1) + "," + String(sample.battery)));
    }
#if defined(SMARTHEALTH_DEMO) && SMARTHEALTH_DEMO
    else {
      stream->setValue("89,98,85");
      stream->notify();
    }
#endif
  }
  delay(15);
}
