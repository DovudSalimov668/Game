import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { listLanAddresses } from './lan';

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    netmask: '255.255.255.0',
    family: 'IPv4',
    mac: '00:00:00:00:00:00',
    internal,
    cidr: `${address}/24`,
  };
}

function ipv6(address: string): NetworkInterfaceInfo {
  return {
    address,
    netmask: 'ffff:ffff:ffff:ffff::',
    family: 'IPv6',
    mac: '00:00:00:00:00:00',
    internal: false,
    cidr: `${address}/64`,
    scopeid: 0,
  };
}

describe('listLanAddresses', () => {
  it('puts the real Wi-Fi adapter first on a typical Windows laptop', () => {
    const result = listLanAddresses({
      'vEthernet (WSL)': [ipv4('172.20.112.1')],
      'Ethernet 3': [ipv4('192.168.56.1')], // VirtualBox host-only often looks like this
      'VirtualBox Host-Only Network': [ipv4('192.168.99.1')],
      'Wi-Fi': [ipv6('fe80::1'), ipv4('192.168.1.42')],
      'Loopback Pseudo-Interface 1': [ipv4('127.0.0.1', true)],
    });
    expect(result[0]?.address).toBe('192.168.1.42');
    expect(result[0]?.interfaceName).toBe('Wi-Fi');
    expect(result[0]?.likelyVirtual).toBe(false);
  });

  it('marks WSL, VirtualBox, Docker and VPN adapters as virtual and sorts them last', () => {
    const result = listLanAddresses({
      'vEthernet (WSL)': [ipv4('172.20.112.1')],
      'VirtualBox Host-Only Network': [ipv4('192.168.99.1')],
      docker0: [ipv4('172.17.0.1')],
      Tailscale: [ipv4('100.101.102.103')],
      'Wi-Fi': [ipv4('10.0.0.5')],
    });
    expect(result[0]?.address).toBe('10.0.0.5');
    const virtualNames = result.filter((a) => a.likelyVirtual).map((a) => a.interfaceName);
    expect(virtualNames).toEqual(
      expect.arrayContaining([
        'vEthernet (WSL)',
        'VirtualBox Host-Only Network',
        'docker0',
        'Tailscale',
      ]),
    );
  });

  it('treats a 100.64/10 address as VPN even with a neutral adapter name', () => {
    const [entry] = listLanAddresses({ 'Local Area Connection': [ipv4('100.64.1.2')] });
    expect(entry?.likelyVirtual).toBe(true);
  });

  it('skips loopback, IPv6 and 169.254.x.x (failed DHCP) addresses', () => {
    const result = listLanAddresses({
      lo: [ipv4('127.0.0.1', true)],
      'Wi-Fi': [ipv6('fe80::abcd'), ipv4('169.254.10.20')],
    });
    expect(result).toEqual([]);
  });

  it('prefers Wi-Fi over Ethernet when both are real', () => {
    const result = listLanAddresses({
      eth0: [ipv4('192.168.0.10')],
      wlan0: [ipv4('192.168.0.11')],
    });
    expect(result.map((a) => a.interfaceName)).toEqual(['wlan0', 'eth0']);
  });

  it('handles adapters with undefined info lists', () => {
    expect(listLanAddresses({ ghost: undefined })).toEqual([]);
  });
});
