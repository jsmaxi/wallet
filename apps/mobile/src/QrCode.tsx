// Shows a QR code made by the engine. The engine draws it as an SVG and the browser displays it
// as one image: no drawing library is needed.
// A native build cannot show an SVG this way and will need a drawing library or plain views.
import { useMemo } from 'react';
import { Image } from 'react-native';
import { encodeQr, qrSvg } from '@jayx/core';
import { colors, radius, space } from './theme';

/** Black on white whatever the app's colours are: scanners expect a dark code on a light ground. */
export function QrCode({ text, label, maxSize = 296 }: { text: string; label: string; maxSize?: number }) {
  // Base64, not the "utf8," form: the image component rewrites that form and would encode it twice.
  // The drawing is plain ASCII, so btoa is enough.
  const uri = useMemo(() => `data:image/svg+xml;base64,${(globalThis as any).btoa(qrSvg(encodeQr(text)))}`, [text]);
  return (
    <Image
      source={{ uri }} accessibilityLabel={label} resizeMode="contain"
      style={{ width: '100%', maxWidth: maxSize, aspectRatio: 1, alignSelf: 'center', borderRadius: radius.l, marginTop: space.xs, backgroundColor: colors.white }}
    />
  );
}
