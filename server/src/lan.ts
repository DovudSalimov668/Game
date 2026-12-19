/**
 * Finds the address other laptops on the Wi-Fi should type to reach this server.
 *
 * A laptop often has several network adapters: real Wi-Fi, Ethernet, plus virtual ones from
 * WSL, Hyper-V, VirtualBox, Docker or a VPN. Friends can only reach the REAL Wi-Fi/Ethernet
 * address, so we rank the candidates and print the most likely one first. Picking a virtual
 * adapter's IP is the #1 cause of "my friend can't connect".
 */
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';

export interface LanAddress {
  /** OS name of the adapter, e.g. "Wi-Fi", "Ethernet 2", "vEthernet (WSL)", "wlan0". */
  interfaceName: string;
  address: string;
  /** True when the adapter looks like a VM/container/VPN adapter friends can't reach. */
  likelyVirtual: boolean;
  /** Higher means more likely to be the right address. Used only for sorting. */
  score: number;
}

const VIRTUAL_ADAPTER =
  /(vethernet|virtualbox|vbox|vmware|vmnet|hyper-v|wsl|docker|podman|veth|^br-|virbr|tailscale|zerotier|hamachi|wireguard|^wg\d|^tun|^tap|^utun|vpn|npcap|loopback)/i;
const WIFI_ADAPTER = /(wi-?fi|wlan|wireless|^wl)/i;
const ETHERNET_ADAPTER = /(ethernet|^eth\d|^en)/i;

function parseIpv4(address: string): number[] | null {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null;
  }
  return parts;
}

/** 169.254.x.x means "DHCP failed": nobody can reach it, so it's never shown. */
function isLinkLocal(octets: number[]): boolean {
  return octets[0] === 169 && octets[1] === 254;
}

/** 100.64.0.0/10 is carrier-grade NAT, which VPNs like Tailscale use. */
function isCarrierGradeNat(octets: number[]): boolean {
  const [a = 0, b = 0] = octets;
  return a === 100 && b >= 64 && b <= 127;
}

function privateRangeBonus(octets: number[]): number {
  const [a = 0, b = 0] = octets;
  if (a === 192 && b === 168) return 2; // the typical home-router range
  if (a === 10) return 1;
  if (a === 172 && b >= 16 && b <= 31) return 1; // also used by Docker/WSL, so a smaller bonus
  return 0;
}

export function scoreAddress(interfaceName: string, octets: number[]): LanAddress['score'] {
  let score = privateRangeBonus(octets);
  if (WIFI_ADAPTER.test(interfaceName)) score += 3;
  else if (ETHERNET_ADAPTER.test(interfaceName)) score += 2;
  if (VIRTUAL_ADAPTER.test(interfaceName) || isCarrierGradeNat(octets)) score -= 10;
  return score;
}

/**
 * Lists the reachable IPv4 addresses, best guess first.
 * The `interfaces` parameter exists so tests can pass fake adapters.
 */
export function listLanAddresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): LanAddress[] {
  const result: LanAddress[] = [];
  for (const [interfaceName, infos] of Object.entries(interfaces)) {
    for (const info of infos ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const octets = parseIpv4(info.address);
      if (!octets || isLinkLocal(octets)) continue;
      const score = scoreAddress(interfaceName, octets);
      result.push({
        interfaceName,
        address: info.address,
        likelyVirtual: VIRTUAL_ADAPTER.test(interfaceName) || isCarrierGradeNat(octets),
        score,
      });
    }
  }
  // Array.prototype.sort is stable, so equal scores keep the OS's adapter order.
  return result.sort((a, b) => b.score - a.score);
}
