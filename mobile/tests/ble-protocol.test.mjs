import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asciiFromBase64, decodeFrame, makeBraceletParser } from '../src/ble-protocol.ts';

test('signed SOS can be assembled from BLE notification chunks', () => {
  const parse = makeBraceletParser();
  const payload = 'v1:TEST-DEVICE:' + '9'.repeat(32) + ':sos';
  const signature = '12'.repeat(72);
  const message = '^' + payload + '.' + signature + '\n';
  const chunks = message.match(/[\s\S]{1,18}/g);
  const found = chunks.flatMap((chunk) => parse(asciiFromBase64(Buffer.from(chunk).toString('base64'))));
  assert.deepEqual(found, [{ type: 'signed', frame: { payload, signature } }]);
});

test('CSV telemetry is demo only and invalid signed frames are discarded', () => {
  const parse = makeBraceletParser();
  assert.deepEqual(parse('89,98,85'), [{ type: 'demo', readings: '89,98,85' }]);
  assert.equal(decodeFrame('v1:demo:event:sos.1234'), null);
  assert.deepEqual(parse('^unfinished\n'), []);
});
