/**
 * The console output the host sees at startup: which URL friends should open, a QR code
 * for it, and what to check if nobody can connect.
 */
import { DEV_CLIENT_PORT, GAME_TITLE } from '@overclock/shared';
// qrcode-terminal is an old CommonJS package. Under ESM only its default export (the whole
// module.exports object) is reliably available, so a default import is used here.
import qrcode from 'qrcode-terminal';
import type { LanAddress } from './lan';

// ANSI color codes. Windows Terminal, PowerShell 7 and the VS Code terminal all support them.
const bold = (s: string) => `\x1b[1m${s}\x1b[22m`;
const cyan = (s: string) => `\x1b[36m${s}\x1b[39m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[39m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[22m`;

export interface BannerInfo {
  serverPort: number;
  devMode: boolean;
  servesClient: boolean;
  addresses: LanAddress[];
}

function renderQr(text: string): Promise<string> {
  return new Promise((resolve) => qrcode.generate(text, { small: true }, resolve));
}

export async function printBanner(info: BannerInfo): Promise<void> {
  // In dev mode players open Vite's port; in host mode they open the game server itself.
  const playPort = info.devMode ? DEV_CLIENT_PORT : info.serverPort;
  const real = info.addresses.filter((a) => !a.likelyVirtual);
  const virtual = info.addresses.filter((a) => a.likelyVirtual);
  const best = real[0];
  const lines: string[] = [];

  lines.push('');
  lines.push(bold(cyan(`  ${GAME_TITLE}`)) + dim(info.devMode ? '  (dev mode)' : '  (host mode)'));
  lines.push('');

  if (best) {
    lines.push(`  ${bold('Players join at:')}  ${cyan(`http://${best.address}:${playPort}`)}`);
    lines.push(dim(`                     (${best.interfaceName})`));
    for (const other of real.slice(1)) {
      lines.push(
        `  Also try:          http://${other.address}:${playPort}  ${dim(`(${other.interfaceName})`)}`,
      );
    }
  } else {
    lines.push(yellow('  No Wi-Fi/Ethernet address found. Is this laptop connected to a network?'));
  }
  for (const v of virtual) {
    lines.push(
      dim(
        `  Ignore:            http://${v.address}:${playPort}  (${v.interfaceName}, virtual/VPN adapter)`,
      ),
    );
  }
  lines.push(`  This laptop:       http://localhost:${playPort}`);
  lines.push(
    `  Health check:      http://${best?.address ?? 'localhost'}:${info.serverPort}/healthz`,
  );

  if (info.devMode) {
    lines.push('');
    lines.push(
      dim(
        `  Game server (Socket.IO) on port ${info.serverPort}; Vite serves the page on ${DEV_CLIENT_PORT}.`,
      ),
    );
  } else if (!info.servesClient) {
    lines.push('');
    lines.push(yellow('  client/dist not found: run "npm run host" (it builds the client first).'));
  }

  if (best) {
    lines.push('');
    lines.push(dim('  Scan with a phone camera to check the URL is reachable:'));
    lines.push(await renderQr(`http://${best.address}:${playPort}`));
  }

  lines.push(
    dim("  Friends can't connect? Check the Windows Firewall rule and that your Wi-Fi is"),
  );
  lines.push(dim('  set to "Private" (see README > LAN troubleshooting).'));
  lines.push(dim('  Press Ctrl+C to stop the server.'));
  lines.push('');

  console.log(lines.join('\n'));
}
