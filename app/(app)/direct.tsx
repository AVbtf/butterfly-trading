import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Easing,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { tradingService, ImpactCampaign } from '../../services/trading';
import { NgoLogo } from '../../components/NgoLogo';

type Mode = 'edit' | 'review' | 'submitting' | 'success' | 'error';

const gbp = (n: number) =>
  `£${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const parseAmount = (raw: string): number | null => {
  const cleaned = raw.replace(/[£,\s]/g, '');
  if (cleaned === '') return null;
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

interface FundedRow {
  campaign: ImpactCampaign;
  amount: number;
}

export default function DirectScreen() {
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [available, setAvailable] = useState(0);
  const [campaigns, setCampaigns] = useState<ImpactCampaign[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});

  const [mode, setMode] = useState<Mode>('edit');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [directedTotal, setDirectedTotal] = useState(0);
  const [funded, setFunded] = useState<FundedRow[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const accountId = await tradingService.getActiveAccountId();
        const data = await tradingService.getImpactOverview(accountId);
        if (!active) return;
        setAvailable(data.wallet.available);
        setCampaigns(data.campaigns);
        if (focus && data.wallet.available > 0 && data.campaigns.some((c) => c.campaignId === focus)) {
          setAmounts({ [focus]: data.wallet.available.toFixed(2) });
        }
      } catch (e) {
        if (active) setLoadError(e instanceof Error ? e.message : 'Could not load impact.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [focus]);

  const parsedAmounts: Record<string, number> = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of campaigns) {
      const n = parseAmount(amounts[c.campaignId] ?? '');
      if (n != null) out[c.campaignId] = r2(n);
    }
    return out;
  }, [amounts, campaigns]);

  const allocated = useMemo(
    () => r2(Object.values(parsedAmounts).reduce((s, n) => s + n, 0)),
    [parsedAmounts],
  );
  const remaining = r2(available - allocated);
  const over = remaining < -0.001;

  const canReview = allocated > 0 && !over;

  const fillMax = (campaignId: string) => {
    const others = r2(
      Object.entries(parsedAmounts)
        .filter(([cid]) => cid !== campaignId)
        .reduce((s, [, n]) => s + n, 0),
    );
    const max = r2(available - others);
    if (max <= 0) return;
    setAmounts((prev) => ({ ...prev, [campaignId]: max.toFixed(2) }));
  };

  const goReview = () => {
    const rows: FundedRow[] = campaigns
      .filter((c) => (parsedAmounts[c.campaignId] ?? 0) > 0)
      .map((c) => ({ campaign: c, amount: parsedAmounts[c.campaignId] }));
    setFunded(rows);
    setDirectedTotal(allocated);
    setMode('review');
  };

  const submit = async () => {
    setMode('submitting');
    setSubmitError(null);
    try {
      const accountId = await tradingService.getActiveAccountId();
      const payload = funded.map((f) => ({ campaignId: f.campaign.campaignId, amountGbp: f.amount }));
      const res = await tradingService.directImpact(accountId, payload);
      setDirectedTotal(res.directedTotal);
      setMode('success');
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Something went wrong directing your impact.');
      setMode('error');
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centered}>
          <ActivityIndicator color="#7C6FFF" />
        </View>
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.centered}>
          <Ionicons name="cloud-offline-outline" size={28} color="#9B9BB4" />
          <Text style={styles.errorText}>{loadError}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => router.back()}>
            <Text style={styles.retryText}>Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (mode === 'success') {
    return <SuccessView directedTotal={directedTotal} funded={funded} />;
  }

  if (mode === 'error') {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.resultWrap}>
          <View style={[styles.resultIcon, styles.resultIconError]}>
            <Ionicons name="close" size={32} color="#FF6B6B" />
          </View>
          <Text style={styles.resultTitle}>Nothing was directed</Text>
          <Text style={styles.resultBody}>{submitError}</Text>
          <TouchableOpacity
            style={[styles.primaryButton, styles.resultButton]}
            activeOpacity={0.85}
            onPress={() => setMode('review')}
          >
            <Text style={styles.primaryButtonText}>Try again</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.textButton} activeOpacity={0.7} onPress={() => router.back()}>
            <Text style={styles.textButtonLabel}>Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const reviewing = mode === 'review' || mode === 'submitting';

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.nav}>
          <TouchableOpacity
            onPress={() => (reviewing ? setMode('edit') : router.back())}
            hitSlop={12}
            activeOpacity={0.7}
            disabled={mode === 'submitting'}
          >
            <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>
          <Text style={styles.navTitle}>{reviewing ? 'Review' : 'Direct your impact'}</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.container}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Wallet summary / tracker */}
          <View style={styles.walletCard}>
            <Text style={styles.walletLabel}>
              {reviewing ? 'Directing' : `${gbp(available)} to direct`}
            </Text>
            {reviewing ? (
              <Text style={styles.walletAmount}>{gbp(directedTotal)}</Text>
            ) : (
              <Text style={styles.walletAmount}>{gbp(available)}</Text>
            )}
            {!reviewing && (
              <View style={styles.trackerRow}>
                <Text style={styles.trackerText}>
                  Allocated <Text style={styles.trackerStrong}>{gbp(allocated)}</Text>
                </Text>
                <Text style={styles.trackerDot}>·</Text>
                <Text style={[styles.trackerText, over && styles.trackerOver]}>
                  Remaining <Text style={[styles.trackerStrong, over && styles.trackerOver]}>{gbp(remaining)}</Text>
                </Text>
              </View>
            )}
            {reviewing && (
              <Text style={styles.walletSub}>
                Across {funded.length} {funded.length === 1 ? 'cause' : 'causes'}
              </Text>
            )}
          </View>

          {!reviewing ? (
            <>
              <Text style={styles.sectionHeader}>Causes</Text>
              <View style={styles.rowsGroup}>
                {campaigns.map((c) => (
                  <View key={c.campaignId} style={styles.row}>
                    <NgoLogo
                      logoUrl={c.ngo?.logoUrl ?? null}
                      name={c.ngo?.registeredName ?? c.title}
                      accentColor={c.ngo?.accentColor ?? null}
                      size={32}
                    />
                    <View style={styles.rowTitles}>
                      <Text style={styles.rowNgo} numberOfLines={1}>
                        {c.ngo?.registeredName ?? '—'}
                      </Text>
                      <Text style={styles.rowCampaign} numberOfLines={1}>{c.title}</Text>
                    </View>
                    <View style={styles.rowInputGroup}>
                      <View style={styles.rowInputWrap}>
                        <Text style={styles.rowCurrency}>£</Text>
                        <TextInput
                          style={styles.rowInput}
                          value={amounts[c.campaignId] ?? ''}
                          onChangeText={(t) => setAmounts((prev) => ({ ...prev, [c.campaignId]: t }))}
                          placeholder="0.00"
                          placeholderTextColor="#3D3D56"
                          keyboardType="decimal-pad"
                          returnKeyType="done"
                        />
                      </View>
                      <TouchableOpacity onPress={() => fillMax(c.campaignId)} hitSlop={8} activeOpacity={0.7}>
                        <Text style={styles.maxLink}>Max</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
              {over && (
                <Text style={styles.validationText}>
                  Allocation exceeds your available impact wallet.
                </Text>
              )}
            </>
          ) : (
            <>
              <Text style={styles.sectionHeader}>Summary</Text>
              <View style={styles.rowsGroup}>
                {funded.map((f) => (
                  <View key={f.campaign.campaignId} style={styles.row}>
                    <NgoLogo
                      logoUrl={f.campaign.ngo?.logoUrl ?? null}
                      name={f.campaign.ngo?.registeredName ?? f.campaign.title}
                      accentColor={f.campaign.ngo?.accentColor ?? null}
                      size={32}
                    />
                    <View style={styles.rowTitles}>
                      <Text style={styles.rowNgo} numberOfLines={1}>
                        {f.campaign.ngo?.registeredName ?? '—'}
                      </Text>
                      <Text style={styles.rowCampaign} numberOfLines={1}>{f.campaign.title}</Text>
                    </View>
                    <Text style={styles.reviewAmount}>{gbp(f.amount)}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.hintText}>
                Funds move from your impact wallet to each cause.
              </Text>
            </>
          )}
        </ScrollView>

        <View style={styles.footer}>
          {reviewing && (
            <TouchableOpacity
              style={styles.editButton}
              onPress={() => setMode('edit')}
              disabled={mode === 'submitting'}
              activeOpacity={0.7}
            >
              <Text style={styles.editButtonLabel}>Edit</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[
              styles.primaryButton,
              mode === 'submitting' && styles.primaryButtonBusy,
              !reviewing && !canReview && styles.primaryButtonDisabled,
            ]}
            activeOpacity={0.85}
            disabled={mode === 'submitting' || (!reviewing && !canReview)}
            onPress={() => (reviewing ? submit() : goReview())}
          >
            {mode === 'submitting' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>
                {reviewing ? 'Confirm & send' : 'Review'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SuccessView({ directedTotal, funded }: { directedTotal: number; funded: FundedRow[] }) {
  const scale = useRef(new Animated.Value(0)).current;
  const rowAnims = useRef(funded.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    Animated.spring(scale, {
      toValue: 1,
      friction: 5,
      tension: 80,
      useNativeDriver: true,
    }).start();
    Animated.stagger(
      90,
      rowAnims.map((v) =>
        Animated.timing(v, {
          toValue: 1,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ),
    ).start();
  }, [scale, rowAnims]);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.successWrap} showsVerticalScrollIndicator={false}>
        <Animated.View
          style={[
            styles.successIcon,
            { transform: [{ scale }] },
          ]}
        >
          <Ionicons name="checkmark" size={48} color="#3FD08A" />
        </Animated.View>

        <Text style={styles.successTitle}>{gbp(directedTotal)} on its way</Text>
        <Text style={styles.successSub}>
          Thank you — you directed to {funded.length} {funded.length === 1 ? 'cause' : 'causes'}.
        </Text>

        <View style={styles.successRows}>
          {funded.map((f, i) => (
            <Animated.View
              key={f.campaign.campaignId}
              style={[
                styles.successRow,
                {
                  opacity: rowAnims[i],
                  transform: [
                    {
                      translateY: rowAnims[i].interpolate({
                        inputRange: [0, 1],
                        outputRange: [8, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              <NgoLogo
                logoUrl={f.campaign.ngo?.logoUrl ?? null}
                name={f.campaign.ngo?.registeredName ?? f.campaign.title}
                accentColor={f.campaign.ngo?.accentColor ?? null}
                size={36}
              />
              <View style={styles.rowTitles}>
                <Text style={styles.rowNgo} numberOfLines={1}>
                  {f.campaign.ngo?.registeredName ?? '—'}
                </Text>
                <Text style={styles.rowCampaign} numberOfLines={1}>{f.campaign.title}</Text>
              </View>
              <Text style={styles.reviewAmount}>{gbp(f.amount)}</Text>
            </Animated.View>
          ))}
        </View>

        <TouchableOpacity
          style={[styles.primaryButton, styles.successButton]}
          activeOpacity={0.85}
          onPress={() => router.back()}
        >
          <Text style={styles.primaryButtonText}>Back to Impact</Text>
        </TouchableOpacity>
      </ScrollView>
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
    paddingBottom: 16,
  },
  navTitle: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },

  container: { padding: 20, paddingBottom: 40 },

  // Wallet summary
  walletCard: {
    backgroundColor: '#141420',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    padding: 20,
    marginBottom: 24,
  },
  walletLabel: { fontSize: 13, color: '#9B9BB4', marginBottom: 6 },
  walletAmount: { fontSize: 32, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.5 },
  walletSub: { fontSize: 13, color: '#C4C4D4', marginTop: 8 },
  trackerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  trackerText: { fontSize: 13, color: '#9B9BB4' },
  trackerStrong: { color: '#FFFFFF', fontWeight: '600' },
  trackerDot: { color: '#9B9BB4' },
  trackerOver: { color: '#FF6B6B' },

  sectionHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: '#9B9BB4',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 12,
  },

  // Rows
  rowsGroup: { gap: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#141420',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowTitles: { flex: 1, minWidth: 0 },
  rowNgo: { fontSize: 12, color: '#9B9BB4', marginBottom: 2 },
  rowCampaign: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },

  rowInputGroup: { alignItems: 'flex-end', gap: 4 },
  rowInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minWidth: 96,
  },
  rowCurrency: { fontSize: 14, color: '#9B9BB4', marginRight: 2 },
  rowInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
    paddingVertical: 2,
    textAlign: 'right',
  },
  maxLink: { fontSize: 11, fontWeight: '600', color: '#7C6FFF' },

  reviewAmount: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },

  validationText: { fontSize: 12, color: '#FF6B6B', lineHeight: 18, paddingHorizontal: 4, marginTop: 12 },
  hintText: { fontSize: 12, color: '#3D3D56', lineHeight: 18, paddingHorizontal: 4, marginTop: 12 },

  // Footer
  footer: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
    backgroundColor: '#0A0A0F',
  },
  primaryButton: {
    flex: 1,
    backgroundColor: '#7C6FFF',
    borderRadius: 14,
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryButtonBusy: { opacity: 0.7 },
  primaryButtonDisabled: { opacity: 0.4 },
  primaryButtonText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  editButton: {
    paddingHorizontal: 20,
    height: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  editButtonLabel: { fontSize: 15, fontWeight: '600', color: '#9B9BB4' },

  // Result (error)
  resultButton: { flex: 0, alignSelf: 'stretch' },
  resultWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  resultIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  resultIconError: { backgroundColor: 'rgba(255,107,107,0.12)' },
  resultTitle: { fontSize: 22, fontWeight: '700', color: '#FFFFFF', marginBottom: 10 },
  resultBody: { fontSize: 14, color: '#9B9BB4', textAlign: 'center', lineHeight: 20, marginBottom: 32 },
  textButton: { marginTop: 16, paddingVertical: 8 },
  textButtonLabel: { fontSize: 14, fontWeight: '600', color: '#9B9BB4' },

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

  // Success — the payoff
  successWrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 40,
    gap: 4,
  },
  successIcon: {
    width: 104,
    height: 104,
    borderRadius: 52,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(63,208,138,0.14)',
    marginBottom: 28,
  },
  successTitle: {
    fontSize: 30,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginBottom: 10,
  },
  successSub: {
    fontSize: 15,
    color: '#C4C4D4',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 28,
  },
  successRows: { alignSelf: 'stretch', gap: 10, marginBottom: 32 },
  successRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#141420',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  successButton: { alignSelf: 'stretch', flex: 0 },
});
