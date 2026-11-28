import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReaderTextSelectionCursor } from './textCursor';

describe('reader text selection cursor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates a contrasting theme-aware SVG cursor with a centered hotspot and text fallback', () => {
    vi.stubGlobal('devicePixelRatio', 1);
    const cursor = createReaderTextSelectionCursor({
      accentColor: '#456C91',
      paperColor: '#FAF9F6',
      textColor: '#252525',
    });
    const [, encodedSvg] = cursor.match(/^url\("data:image\/svg\+xml,(.*)"\) 16 16, text$/) ?? [];
    const svg = decodeURIComponent(encodedSvg ?? '');

    expect(svg).toContain('width="32" height="32"');
    expect(svg).not.toContain('stroke-opacity');
    expect(svg).toContain('stroke="#456C91"');
    expect(svg).toContain('stroke="#FAF9F6"');
    expect(svg).toContain('stroke="#252525"');
  });

  it('shrinks the declared size so the rasterized cursor stays within the 32 physical pixel Windows limit', () => {
    vi.stubGlobal('devicePixelRatio', 1.25);
    const cursor = createReaderTextSelectionCursor({
      accentColor: '#456C91',
      paperColor: '#FAF9F6',
      textColor: '#252525',
    });
    const [, encodedSvg, hotspot] =
      cursor.match(/^url\("data:image\/svg\+xml,(.*)"\) (\d+) \2, text$/) ?? [];
    const svg = decodeURIComponent(encodedSvg ?? '');
    const [, width, height] = svg.match(/width="(\d+)" height="(\d+)"/) ?? [];

    expect(width).toBe('25');
    expect(height).toBe('25');
    expect(Number(width) * 1.25).toBeLessThanOrEqual(32);
    // Hotspot stays at the visual center of the scaled cursor.
    expect(hotspot).toBe('13');
    expect(svg).toContain('viewBox="0 0 32 32"');
  });
});
