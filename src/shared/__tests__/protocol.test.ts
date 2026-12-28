import { describe, it, expect } from 'vitest';
import {
  PROTOCOL_VERSION,
  DEFAULT_PORT,
  MULTICAST_ADDR,
  CHUNK_SIZE_BYTES,
  MAX_TEXT_BYTES,
  DISCOVERY_INTERVAL_MS,
  PEER_TIMEOUT_MS,
  RESUME_TTL_MS,
  NONCE_TTL_MS,
  RECONNECT_WINDOW_MS,
  TEXT_PREVIEW_LEN,
  AUTH_HEADERS,
  validateDiscoveryBeacon,
} from '../protocol';

describe('protocol constants and validators', () => {
  it('matches spec constants verbatim', () => {
    expect(PROTOCOL_VERSION).toBe(1);
    expect(DEFAULT_PORT).toBe(53317);
    expect(MULTICAST_ADDR).toBe('224.0.0.167');
    expect(CHUNK_SIZE_BYTES).toBe(4_194_304);
    expect(MAX_TEXT_BYTES).toBe(10_485_760);
    expect(DISCOVERY_INTERVAL_MS).toBe(3_000);
    expect(PEER_TIMEOUT_MS).toBe(10_000);
    expect(RESUME_TTL_MS).toBe(86_400_000);
    expect(NONCE_TTL_MS).toBe(60_000);
    expect(RECONNECT_WINDOW_MS).toBe(30_000);
    expect(TEXT_PREVIEW_LEN).toBe(200);
    expect(AUTH_HEADERS).toEqual({
      DEVICE_ID: 'x-mlandrop-device-id',
      PUBKEY: 'x-mlandrop-pubkey',
      NONCE: 'x-mlandrop-nonce',
      SIGNATURE: 'x-mlandrop-signature',
      PIN_PROOF: 'x-mlandrop-pin-proof',
    });
  });

  it('validates well-formed announce and goodbye discovery beacons', () => {
    expect(
      validateDiscoveryBeacon({
        type: 'announce',
        protocol_version: 1,
        device_id: '0123456789abcdef',
        display_name: 'PC-VănPhòng',
        os: 'win32',
        tcp_port: 53317,
        pin_required: false,
        pubkey_short: 'abcd1234',
      })
    ).toBe(true);

    expect(
      validateDiscoveryBeacon({
        type: 'goodbye',
        protocol_version: 1,
        device_id: '0123456789abcdef',
        display_name: 'Laptop-Dev',
        os: 'win32',
        tcp_port: 53318,
        pin_required: true,
        pubkey_short: 'ef567890',
      })
    ).toBe(true);
  });

  it('rejects malformed discovery beacons', () => {
    const validBase = {
      type: 'announce',
      protocol_version: 1,
      device_id: '0123456789abcdef',
      display_name: 'PC-VănPhòng',
      os: 'win32',
      tcp_port: 53317,
      pin_required: false,
      pubkey_short: 'abcd1234',
    };

    expect(validateDiscoveryBeacon(null)).toBe(false);
    expect(validateDiscoveryBeacon(undefined)).toBe(false);
    expect(validateDiscoveryBeacon('announce')).toBe(false);
    expect(validateDiscoveryBeacon([])).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, type: 'ping' })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, protocol_version: 99 })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, protocol_version: '1' })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, tcp_port: 0 })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, tcp_port: 65536 })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, tcp_port: 53317.5 })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, tcp_port: '53317' })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, device_id: '' })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, display_name: '' })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, os: '' })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, pubkey_short: '' })).toBe(false);
    expect(validateDiscoveryBeacon({ ...validBase, pin_required: 'false' })).toBe(false);

    const { device_id: _omitted, ...missingField } = validBase;
    expect(validateDiscoveryBeacon(missingField)).toBe(false);
  });
});
