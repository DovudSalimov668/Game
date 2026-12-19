/**
 * Builds a short label like "Edge on Windows" from the browser's user-agent string, so the
 * Phase 0 device list shows which laptop is which. (From Phase 2 players type a real name.)
 *
 * Order matters: Edge's user agent also contains "Chrome", and Chrome's contains "Safari",
 * so the more specific browsers are checked first.
 */
export function deviceLabelFromUserAgent(userAgent: string): string {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\/|Opera/.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : 'Browser';

  const os = /Windows/.test(userAgent)
    ? 'Windows'
    : /Android/.test(userAgent)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(userAgent)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(userAgent)
          ? 'macOS'
          : /CrOS/.test(userAgent)
            ? 'ChromeOS'
            : /Linux/.test(userAgent)
              ? 'Linux'
              : 'unknown OS';

  return `${browser} on ${os}`;
}
