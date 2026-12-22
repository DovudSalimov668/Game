import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { rankLanAddresses } from './lan';

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    family: 'IPv4',
    internal,
    netmask: '255.255.255.0',
    mac: '00:00:00:00:00:00',
    cidr: null,
  };
}

describe('rankLanAddresses', () => {
  it('puts Wi-Fi first and virtual adapters last (typical Windows laptop)', () => {
    const ranked = rankLanAddresses({
      'vEthernet (WSL)': [ipv4('172.29.80.1')],
      'Loopback Pseudo-Interface 1': [ipv4('127.0.0.1', true)],
      'VirtualBox Host-Only Network': [ipv4('192.168.56.1')],
      'Wi-Fi': [
        ipv4('192.168.1.42'),
        {
          address: 'fe80::1',
          family: 'IPv6',
          internal: false,
          netmask: 'ffff::',
          mac: '',
          cidr: null,
          scopeid: 0,
        },
      ],
      Ethernet: [ipv4('169.254.10.20')],
    });

    expect(ranked.map((a) => a.address)).toEqual([
      '192.168.1.42',
      '172.29.80.1',
      '192.168.56.1',
      '169.254.10.20',
    ]);
    expect(ranked[0]?.kind).toBe('wifi');
    expect(ranked.find((a) => a.address === '172.29.80.1')?.kind).toBe('virtual');
    expect(ranked.find((a) => a.address === '169.254.10.20')?.kind).toBe('link-local');
  });

  it('skips loopback and IPv6', () => {
    const ranked = rankLanAddresses({
      lo: [ipv4('127.0.0.1', true)],
      wlan0: [
        {
          address: '::1',
          family: 'IPv6',
          internal: false,
          netmask: '',
          mac: '',
          cidr: null,
          scopeid: 0,
        },
      ],
    });
    expect(ranked).toEqual([]);
  });

  it('recognises Linux and macOS adapter names', () => {
    const ranked = rankLanAddresses({
      docker0: [ipv4('172.17.0.1')],
      wlp2s0: [ipv4('10.0.0.5')],
      en0: [ipv4('10.0.0.6')],
    });
    expect(ranked[0]).toMatchObject({ address: '10.0.0.5', kind: 'wifi' });
    expect(ranked.at(-1)).toMatchObject({ address: '172.17.0.1', kind: 'virtual' });
  });
});
