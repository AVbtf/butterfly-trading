import { useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';

interface Props {
  logoUrl: string | null;
  name: string;
  accentColor: string | null;
  size?: number;
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

export function NgoLogo({ logoUrl, name, accentColor, size = 44 }: Props) {
  const [failed, setFailed] = useState(false);
  const bg = accentColor ?? '#7C6FFF';
  const radius = Math.round(size * 0.22);

  if (logoUrl && !failed) {
    return (
      <Image
        source={{ uri: logoUrl }}
        style={[styles.image, { width: size, height: size, borderRadius: radius }]}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <View
      style={[
        styles.monogram,
        { width: size, height: size, borderRadius: radius, backgroundColor: bg },
      ]}
    >
      <Text style={[styles.text, { fontSize: Math.round(size * 0.4) }]}>{initials(name)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: 'rgba(255,255,255,0.04)' },
  monogram: { alignItems: 'center', justifyContent: 'center' },
  text: { color: '#FFFFFF', fontWeight: '700', letterSpacing: 0.2 },
});
