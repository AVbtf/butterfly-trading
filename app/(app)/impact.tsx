import { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  Image,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { tradingService, ImpactOverview, ImpactCampaign } from '../../services/trading';
import { NgoLogo } from '../../components/NgoLogo';

const gbp2 = (n: number) =>
  `£${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const gbp0 = (n: number) =>
  `£${n.toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;

export default function ImpactScreen() {
  const [overview, setOverview] = useState<ImpactOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const accountId = await tradingService.getActiveAccountId();
      const data = await tradingService.getImpactOverview(accountId);
      setOverview(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load impact.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        await load();
        if (active) setLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centered}>
          <ActivityIndicator color="#7C6FFF" />
        </View>
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centered}>
          <Ionicons name="cloud-offline-outline" size={28} color="#9B9BB4" />
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => { setLoading(true); load().then(() => setLoading(false)); }}
          >
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const available = overview?.wallet.available ?? 0;
  const hasAvailable = available > 0;
  const campaigns = overview?.campaigns ?? [];

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#7C6FFF" />
        }
      >
        <Text style={styles.heading}>Impact</Text>

        {/* Wallet hero */}
        <View style={styles.walletCard}>
          {hasAvailable ? (
            <>
              <Text style={styles.walletLabel}>In your impact wallet</Text>
              <Text style={styles.walletAmount}>{gbp2(available)}</Text>
              <Text style={styles.walletSub}>
                Generated from your trades — ready to direct to a cause
              </Text>
              <View style={styles.walletBtnDisabled}>
                <Ionicons name="heart" size={14} color="rgba(255,255,255,0.55)" />
                <Text style={styles.walletBtnTextDisabled}>Direct your impact</Text>
                <View style={styles.soonPill}>
                  <Text style={styles.soonText}>Coming soon</Text>
                </View>
              </View>
            </>
          ) : (
            <>
              <Text style={styles.walletLabel}>In your impact wallet</Text>
              <Text style={styles.walletAmount}>{gbp2(0)}</Text>
              <Text style={styles.walletSub}>
                Make a profitable trade and Butterfly generates impact for you to direct
              </Text>
            </>
          )}
        </View>

        <Text style={styles.sectionTitle}>Causes</Text>

        {campaigns.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="leaf-outline" size={24} color="#9B9BB4" />
            <Text style={styles.emptyTitle}>No active causes yet</Text>
            <Text style={styles.emptyText}>
              Check back soon — new campaigns are added regularly.
            </Text>
          </View>
        ) : (
          <View style={styles.cardsGroup}>
            {campaigns.map((c) => <CampaignCard key={c.campaignId} campaign={c} />)}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function CampaignCard({ campaign }: { campaign: ImpactCampaign }) {
  const [imageFailed, setImageFailed] = useState(false);
  const accent = campaign.ngo?.accentColor ?? '#7C6FFF';
  const target = campaign.targetAmountGbp;
  const raised = campaign.raisedAmountGbp;
  const pct = target > 0 ? Math.min(100, (raised / target) * 100) : 0;
  const pctLabel = Math.round(pct);

  return (
    <View style={styles.card}>
      {/* Hero image / fallback */}
      <View style={[styles.hero, { backgroundColor: accent }]}>
        {campaign.imageUrl && !imageFailed ? (
          <Image
            source={{ uri: campaign.imageUrl }}
            style={styles.heroImage}
            onError={() => setImageFailed(true)}
          />
        ) : null}
      </View>

      <View style={styles.cardBody}>
        {/* NGO row */}
        {campaign.ngo ? (
          <View style={styles.ngoRow}>
            <NgoLogo
              logoUrl={campaign.ngo.logoUrl}
              name={campaign.ngo.registeredName}
              accentColor={campaign.ngo.accentColor}
              size={32}
            />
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
        ) : null}

        {/* Title + description */}
        <Text style={styles.campaignTitle}>{campaign.title}</Text>
        <Text style={styles.campaignDesc} numberOfLines={2}>
          {campaign.description}
        </Text>

        {/* Progress */}
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: accent }]} />
        </View>
        <Text style={styles.progressLabel}>
          {gbp0(raised)} of {gbp0(target)} ({pctLabel}%)
        </Text>

        {/* SDG tags */}
        {campaign.sdgTags.length > 0 && (
          <View style={styles.sdgRow}>
            {campaign.sdgTags.map((n) => (
              <View key={n} style={styles.sdgChip}>
                <Text style={styles.sdgText}>SDG {n}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0F' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },
  container: { padding: 24, paddingBottom: 48 },

  heading: { fontSize: 26, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.4, marginBottom: 18 },

  // Wallet hero
  walletCard: {
    backgroundColor: '#141420',
    borderRadius: 16,
    padding: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    marginBottom: 28,
  },
  walletLabel: { fontSize: 13, color: '#9B9BB4', marginBottom: 6 },
  walletAmount: { fontSize: 40, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.6 },
  walletSub: { fontSize: 13, color: '#C4C4D4', marginTop: 10, lineHeight: 19 },
  walletBtnDisabled: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 18,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: 'rgba(124,111,255,0.18)',
    alignSelf: 'flex-start',
    opacity: 0.75,
  },
  walletBtnTextDisabled: { fontSize: 14, fontWeight: '600', color: 'rgba(255,255,255,0.65)' },
  soonPill: {
    marginLeft: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  soonText: { fontSize: 10, fontWeight: '600', color: '#C4C4D4', letterSpacing: 0.3 },

  sectionTitle: { fontSize: 13, color: '#9B9BB4', marginBottom: 12, letterSpacing: 0.2 },

  // Campaign cards
  cardsGroup: { gap: 16 },
  card: {
    backgroundColor: '#141420',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    overflow: 'hidden',
  },
  hero: { width: '100%', height: 140 },
  heroImage: { width: '100%', height: '100%' },
  cardBody: { padding: 16 },

  ngoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  ngoName: { flex: 1, fontSize: 13, fontWeight: '600', color: '#C4C4D4' },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(63,208,138,0.12)',
  },
  verifiedText: { fontSize: 11, fontWeight: '600', color: '#3FD08A' },

  campaignTitle: { fontSize: 16, fontWeight: '700', color: '#FFFFFF', marginBottom: 6 },
  campaignDesc: { fontSize: 13, color: '#9B9BB4', lineHeight: 19, marginBottom: 14 },

  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.06)',
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: { height: '100%', borderRadius: 3 },
  progressLabel: { fontSize: 12, color: '#C4C4D4', marginBottom: 12 },

  sdgRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sdgChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(124,111,255,0.12)',
  },
  sdgText: { fontSize: 11, fontWeight: '600', color: '#7C6FFF', letterSpacing: 0.2 },

  // Empty
  emptyCard: {
    backgroundColor: '#141420',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: '#FFFFFF', marginTop: 2 },
  emptyText: { fontSize: 13, color: '#9B9BB4', textAlign: 'center', lineHeight: 19 },

  // Error
  errorText: { fontSize: 14, color: '#9B9BB4', textAlign: 'center', lineHeight: 20 },
  retryButton: {
    backgroundColor: '#141420',
    borderRadius: 12,
    paddingHorizontal: 20,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  retryText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
});
