import type { NetworkInterfaceInfo } from 'node:os';

/**
 * Finds the addresses other laptops can use to reach this one.
 *
 * A laptop usually has several network adapters: Wi-Fi, Ethernet, plus
 * VIRTUAL ones created by VirtualBox, VMware, WSL/Hyper-V ("vEthernet"),
 * Docker or VPNs. Friends on your Wi-Fi can only reach the Wi-Fi (or Ethernet)
 * address. Picking a virtual one is the #1 reason "my friend can't connect",
 * so we rank addresses and label the suspicious ones.
 */

export type LanAddressKind = 'wifi' | 'ethernet' | 'virtual' | 'link-local' | 'other';

export interface LanAddress {
  address: string;
  interfaceName: string;
  kind: LanAddressKind;
}

const VIRTUAL_ADAPTER =
  /vethernet|virtualbox|vbox|vmware|vmnet|hyper-?v|wsl|docker|br-|virbr|veth|tailscale|zerotier|hamachi|radmin|openvpn|wireguard|wg\d|tun\d|tap\d|utun|vpn|npcap|loopback/i;
const WIFI_ADAPTER = /wi-?fi|wlan|wireless|^wl|airport/i;
const ETHERNET_ADAPTER = /ethernet|^eth\d|^en[op]\d|^enx|^en\d|lan/i;

function classify(interfaceName: string, address: string): LanAddressKind {
  // 169.254.x.x means "no DHCP answer": the adapter isn't really connected.
  if (address.startsWith('169.254.')) return 'link-local';
  if (VIRTUAL_ADAPTER.test(interfaceName)) return 'virtual';
  if (WIFI_ADAPTER.test(interfaceName)) return 'wifi';
  if (ETHERNET_ADAPTER.test(interfaceName)) return 'ethernet';
  return 'other';
}

const KIND_ORDER: Record<LanAddressKind, number> = {
  wifi: 0,
  ethernet: 1,
  other: 2,
  virtual: 3,
  'link-local': 4,
};

/**
 * Pure function (takes the output of `os.networkInterfaces()`), so it can be
 * unit-tested with fake adapters.
 */
export function rankLanAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): LanAddress[] {
  const found: LanAddress[] = [];
  for (const [interfaceName, infos] of Object.entries(interfaces)) {
    for (const info of infos ?? []) {
      // IPv4 only: everyone types 192.168.x.x, not long IPv6 addresses.
      // `internal` is the loopback adapter (127.0.0.1), which only reaches yourself.
      if (info.family !== 'IPv4' || info.internal) continue;
      found.push({
        address: info.address,
        interfaceName,
        kind: classify(interfaceName, info.address),
      });
    }
  }
  return found.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

/** Human-readable label for the console banner. */
export function describeKind(kind: LanAddressKind): string {
  switch (kind) {
    case 'wifi':
      return 'Wi-Fi  <- give this one to your friends';
    case 'ethernet':
      return 'Ethernet cable';
    case 'virtual':
      return 'virtual/VPN adapter, friends probably CANNOT use this';
    case 'link-local':
      return 'not connected (no DHCP), ignore';
    case 'other':
      return 'unknown adapter, try it if Wi-Fi is missing';
  }
}
