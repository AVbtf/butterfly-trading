import { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  ActivityIndicator,
  Image,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { tradingService, CampaignDetail } from '../../../services/trading';
import { NgoLogo } from '../../../components/NgoLogo';

const gbp2 = (n: number) =>
  `£${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const gbp0 = (n: number) =>
  `£${n.toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;

export default function CampaignDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [contribution, setContribution] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const accountId = await tradingService.getActiveAccountId();
        const data = await tradingService.getCampaignDetail(id, accountId);
        if (!active) return;
        setCampaign(data.campaign);
        setContribution(data.yourContributionGbp);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Could not load this campaign.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [id]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centered}>
          <ActivityIndicator color="#7C6FFF" />
        </View>
      </SafeAreaView>
    );
  }

  if (error || !campaign) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.nav}>
          <TouchableOpacity onPress={() => router.back()} hitSlop={12} activeOpacity={0.7}>
            <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>
          <Text style={styles.navTitle}>Campaign</Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={styles.centered}>
          <Ionicons name="cloud-offline-outline" size={28} color="#9B9BB4" />
          <Text style={styles.errorText}>{error ?? 'Campaign not found.'}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const accent = campaign.ngo?.accentColor ?? '#7C6FFF';
  const target = campaign.targetAmountGbp;
  const raised = campaign.raisedAmountGbp;
  const pct = target > 0 ? Math.min(100, (raised / target) * 100) : 0;
  const pctLabel = Math.round(pct);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.nav}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={12} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.navTitle}>Campaign</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        {/* Hero */}
        <View style={[styles.hero, { backgroundColor: accent }]}>
          {campaign.imageUrl && !imageFailed ? (
            <Image
              source={{ uri: campaign.imageUrl }}
              style={styles.heroImage}
              onError={() => setImageFailed(true)}
            />
          ) : null}
        </View>

        {/* NGO block */}
        {campaign.ngo && (
          <View style={styles.ngoBlock}>
            <View style={styles.ngoHeader}>
              <NgoLogo
                logoUrl={campaign.ngo.logoUrl}
                name={campaign.ngo.registeredName}
                accentColor={campaign.ngo.accentColor}
                size={40}
              />
              <View style={styles.ngoHeaderText}>
                <Text style={styles.ngoName} numberOfLines={1}>
                  {campaign.ngo.registeredName}
                </Text>
                {campaign.ngo.verified && (
                  <View style={styles.verifiedBadge}>
                    <Ionicons name="checkmark-circle" size={12} color="#3FD08A" />
                    <Text style={styles.verifiedText}>Verified</Text>
                  </View>
                )}
              </View>
            </View>
            {campaign.ngo.mission && (
              <Text style={styles.mission}>{campaign.ngo.mission}</Text>
            )}
          </View>
        )}

        {/* Campaign title + description */}
        <Text style={styles.title}>{campaign.title}</Text>
        <Text style={styles.description}>{campaign.description}</Text>

        {/* Progress */}
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: accent }]} />
        </View>
        <Text style={styles.progressLabel}>
          {gbp0(raised)} of {gbp0(target)} ({pctLabel}%)
        </Text>

        {/* Your contribution */}
        {contribution > 0 && (
          <View style={styles.contribRow}>
            <Ionicons name="heart" size={14} color="#7C6FFF" />
            <Text style={styles.contribText}>
              You've directed <Text style={styles.contribStrong}>{gbp2(contribution)}</Text> to this cause
            </Text>
          </View>
        )}

        {/* SDGs */}
        {campaign.sdgTags.length > 0 && (
          <View style={styles.sdgRow}>
            {campaign.sdgTags.map((n) => (
              <View key={n} style={styles.sdgChip}>
                <Text style={styles.sdgText}>SDG {n}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.primaryButton}
          activeOpacity={0.85}
          onPress={() =>
            router.push({
              pathname: '/(app)/direct',
              params: { focus: campaign.campaignId },
            })
          }
        >
          <Ionicons name="heart" size={16} color="#FFFFFF" />
          <Text style={styles.primaryButtonText}>Direct to this campaign</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0F' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },

  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
  },
  navTitle: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },

  container: { padding: 20, paddingBottom: 40 },

  hero: { width: '100%', height: 180, borderRadius: 16, overflow: 'hidden', marginBottom: 20 },
  heroImage: { width: '100%', height: '100%' },

  ngoBlock: {
    backgroundColor: '#141420',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    padding: 14,
    marginBottom: 20,
  },
  ngoHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ngoHeaderText: { flex: 1, minWidth: 0 },
  ngoName: { fontSize: 15, fontWeight: '700', color: '#FFFFFF', marginBottom: 4 },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(63,208,138,0.12)',
    alignSelf: 'flex-start',
  },
  verifiedText: { fontSize: 11, fontWeight: '600', color: '#3FD08A' },
  mission: { fontSize: 13, color: '#9B9BB4', lineHeight: 19, marginTop: 12 },

  title: { fontSize: 24, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.3, marginBottom: 10 },
  description: { fontSize: 14, color: '#C4C4D4', lineHeight: 21, marginBottom: 20 },

  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.06)',
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: { height: '100%', borderRadius: 4 },
  progressLabel: { fontSize: 13, color: '#C4C4D4', marginBottom: 16 },

  contribRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(124,111,255,0.10)',
    marginBottom: 20,
  },
  contribText: { flex: 1, fontSize: 13, color: '#C4C4D4' },
  contribStrong: { color: '#FFFFFF', fontWeight: '700' },

  sdgRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sdgChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(124,111,255,0.12)',
  },
  sdgText: { fontSize: 11, fontWeight: '600', color: '#7C6FFF', letterSpacing: 0.2 },

  footer: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
    backgroundColor: '#0A0A0F',
  },
  primaryButton: {
    backgroundColor: '#7C6FFF',
    borderRadius: 14,
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryButtonText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },

  errorText: { fontSize: 14, color: '#9B9BB4', textAlign: 'center', lineHeight: 20 },
});
