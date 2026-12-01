export const BRACELET_SERVICE = '7b110001-6e23-4a8c-9d51-123456789abc';
export const BRACELET_CHARACTERISTIC = '7b110002-6e23-4a8c-9d51-123456789abc';

export type EventFrame = { payload: string; signature: string };
export type BraceletMessage = { type: 'demo'; readings: string } | { type: 'signed'; frame: EventFrame };

export function asciiFromBase64(value: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let data = 0;
  let bits = 0;
  let decoded = '';
  for (const char of value) {
    if (char === '=') break;
    const digit = alphabet.indexOf(char);
    if (digit < 0) return '';
    data = (data << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      decoded += String.fromCharCode((data >> bits) & 255);
    }
  }
  return decoded;
}

export function decodeFrame(raw: string): EventFrame | null {
  const separator = raw.lastIndexOf('.');
  if (separator < 0) return null;
  const payload = raw.slice(0, separator);
  const signature = raw.slice(separator + 1);
  if (!/^v1:[A-Za-z0-9_-]{1,100}:[a-f0-9]{32}:(sos|sample:[0-9.,]+)$/.test(payload)
      || !/^[a-f0-9]{128,160}$/.test(signature)) return null;
  return { payload, signature };
}

export function makeBraceletParser() {
  let buffered = '';
  let collecting = false;

  return (chunk: string): BraceletMessage[] => {
    if (!collecting && /^\d{1,3},\d{1,3}(?:\.\d+)?,\d{1,3}$/.test(chunk.trim())) {
      return [{ type: 'demo', readings: chunk.trim() }];
    }
    const results: BraceletMessage[] = [];
    for (const char of chunk) {
      if (char === '^') {
        collecting = true;
        buffered = '';
      } else if (collecting && char === '\n') {
        const frame = decodeFrame(buffered);
        if (frame) results.push({ type: 'signed', frame });
        collecting = false;
        buffered = '';
      } else if (collecting) {
        buffered += char;
        if (buffered.length > 420) {
          collecting = false;
          buffered = '';
        }
      }
    }
    return results;
  };
}
