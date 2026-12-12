import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  Modal,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  Dimensions,
  useWindowDimensions,
  PanResponder,
  Animated as RNAnimated,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  cancelAnimation,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  Easing,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useWorkspace } from '@/context/WorkspaceContext';
import { useLanguage } from '@/context/LanguageContext';
import { parseTransaction, askOtter, isAIAvailable, ParsedTransaction } from '@/lib/gemini';
import { formatRupiah } from '@/lib/utils';
import { Colors, CompactWidth, Shadows, Radius } from '@/constants/theme';
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame';
import { keyboardOverlap } from '@/lib/keyboardLayout';
import {
  evaluateCompanion,
  getQuickChips,
  MASCOT_IMAGES,
  calcBudgetUtilisation,
  calcMonthFigures,
  CompanionState,
  FinancialSnapshot,
  MascotMood,
  isTemplateChip,
  getFallbackChipResponse,
  getFallbackFreeResponse,
} from '@/lib/companion';
import {
  answerFromFacts,
  balanceOf,
  buildFacts,
  descriptionVocabulary,
  buildOtterSystemPrompt,
  classifyMessage,
  coversRange,
  formatFactsForPrompt,
  memberLabel,
  neededRange,
  parseQuestion,
  suggestFollowUps,
  ALL_TIME_START,
  type OtterChip,
  type OtterData,
  type OtterFacts,
  type OtterPlan,
  type OtterTx,
} from '@/lib/otterQuery';
import { fetchOtterExtras, fetchTransactionsInRange, type OtterExtras } from '@/lib/otterData';
import { categoriesFor } from '@/lib/transactionInput.cjs';

const MASCOT_SIZE = 54;
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export function MascotOverlay() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { activeWorkspace, transactions, summary, budgets, hasMoreTx } = useWorkspace();
  const { t, language } = useLanguage();

  const snap: FinancialSnapshot = useMemo(() => {
    const byCategory = transactions.reduce<Record<string, number>>((acc, t) => {
      acc[t.category] = (acc[t.category] ?? 0) + t.amount;
      return acc;
    }, {});
    // Ringkasan transaksi Lainnya yang punya deskripsi — dipakai Otter sebagai konteks
    const otherWithDesc = transactions
      .filter(t => t.category === 'Lainnya' && t.description?.trim())
      .slice(0, 5)
      .map(t => `${t.type === 'expense' ? '-' : '+'}Rp${t.amount.toLocaleString('id-ID')} (${t.description})`);
    const otherNoDesc = transactions.filter(t => t.category === 'Lainnya' && !t.description?.trim()).length;
    // Angka bulan berjalan untuk pemicu shock — `transactions` memuat riwayat
    // lintas bulan, jadi shock harus dinilai per bulan.
    const month = calcMonthFigures(transactions);
    return {
      income: summary.income,
      expense: summary.expense,
      balance: summary.balance,
      count: transactions.length,
      byCategory,
      otherWithDesc,
      otherNoDesc,
      budgetUtilisation: calcBudgetUtilisation(budgets, transactions),
      maxExpense: month.maxExpense,
      monthIncome: month.monthIncome,
    };
  }, [transactions, summary, budgets]);

  const companion: CompanionState = useMemo(() => evaluateCompanion(snap, language), [snap, language]);

  const [modalVisible, setModalVisible] = useState(false);
  const [speech, setSpeech] = useState<string>(companion.greeting);
  const [lastUserPrompt, setLastUserPrompt] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [parsedTx, setParsedTx] = useState<ParsedTransaction | null>(null);
  const [aiOnline, setAiOnline] = useState<boolean | null>(null);
  const [checkingAi, setCheckingAi] = useState(false);
  const keyboard = useKeyboardFrame();
  const [overlayHeight, setOverlayHeight] = useState(SCREEN_HEIGHT);
  // Wide web layout: the floating tooltip would sit on top of the dashboard cards.
  const wideLayout = windowWidth >= 900;
  // Edge-to-edge modal: lift by the covered part of the screen (keyboard + nav bar),
  // not by the reported keyboard height, which excludes the nav bar on Android.
  const keyboardLift = keyboard.visible ? keyboardOverlap(overlayHeight, keyboard.screenY) : 0;
  const [panicStopped, setPanicStopped] = useState(false); // stop getar setelah diklik

  const isMountedRef = useRef(true);
  const inFlightRef = useRef(false);
  // Conversation memory for follow-ups ("kalau bulan lalu?") and a short cache of
  // bills/goals/budgets so a burst of questions costs one round of reads.
  const [followUps, setFollowUps] = useState<OtterChip[]>([]);
  const lastPlanRef = useRef<OtterPlan | null>(null);
  const extrasRef = useRef<{ wsId: string; at: number; data: OtterExtras } | null>(null);

  const resetConversation = () => {
    lastPlanRef.current = null;
    setFollowUps([]);
    setChatHistory([]);
    setLastUserPrompt(null);
  };

  useEffect(() => {
    lastPlanRef.current = null;
    extrasRef.current = null;
    setFollowUps([]);
    setChatHistory([]);
  }, [activeWorkspace?.id]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const checkAiStatus = async () => {
    setCheckingAi(true);
    try {
      const ok = await isAIAvailable();
      setAiOnline(ok);
    } catch {
      setAiOnline(false);
    } finally {
      setCheckingAi(false);
    }
  };

  // Cek koneksi AI setiap kali modal dibuka
  useEffect(() => {
    if (modalVisible) {
      checkAiStatus();
    }
  }, [modalVisible]);

  // Tooltip mini auto-popup
  const [tooltipText, setTooltipText] = useState<string | null>(null);
  const prevMoodRef = useRef<MascotMood>(companion.mood);

  useEffect(() => {
    if (prevMoodRef.current !== companion.mood) {
      prevMoodRef.current = companion.mood;
      // Potong rapi di batas kata agar tidak memotong emoji / kata gantung
      const rawText = companion.greeting.replace(/\n.*/s, '');
      const cleanSnippet = rawText.length > 55
        ? rawText.slice(0, 55).replace(/\s+\S*$/, '') + '...'
        : rawText;
      setTooltipText(cleanSnippet);
      const timer = setTimeout(() => {
        if (isMountedRef.current) setTooltipText(null);
      }, 15000);
      // Reset panicStopped jika mood berubah (kondisi baru = user belum dismiss)
      if (companion.mood === 'PANIC' || companion.mood === 'WARNING') {
        setPanicStopped(false);
      }
      return () => clearTimeout(timer);
    }
  }, [companion.mood, companion.greeting]);

  // Track sisi dock secara reaktif agar tooltip tidak terpotong
  const [dockSide, setDockSide] = useState<'left' | 'right'>('right');

  // Posisi default kanan bawah: di atas bottom tab bar
  const defaultX = windowWidth - MASCOT_SIZE - 16;
  const defaultY = windowHeight - MASCOT_SIZE - 78 - Math.max(insets.bottom, 16);

  // PanResponder native RN (bebas dependency crash di RN 0.86)
  const pan = useRef(new RNAnimated.ValueXY({ x: defaultX, y: defaultY })).current;
  const panCurrent = useRef({ x: defaultX, y: defaultY });

  // Sinkronisasi posisi bila ukuran layar / viewport berubah (responsif di Web & orientasi)
  useEffect(() => {
    const maxX = windowWidth - MASCOT_SIZE - 16;
    const maxY = windowHeight - MASCOT_SIZE - 78 - Math.max(insets.bottom, 16);
    const minY = (insets.top || 20) + 12;

    const currentX = panCurrent.current.x;
    const currentY = panCurrent.current.y;

    const safeX = dockSide === 'left' ? 16 : maxX;
    const safeY = Math.min(Math.max(currentY, minY), maxY);

    pan.setValue({ x: safeX, y: safeY });
    panCurrent.current = { x: safeX, y: safeY };
  }, [windowWidth, windowHeight, insets.bottom, insets.top, dockSide]);

  useEffect(() => {
    const id = pan.addListener(value => {
      panCurrent.current = value;
    });
    return () => pan.removeListener(id);
  }, [pan]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        // Hanya mulai drag jika pergeseran > 6px agar tap tetap responsif
        return Math.abs(gestureState.dx) > 6 || Math.abs(gestureState.dy) > 6;
      },
      onPanResponderGrant: () => {
        pan.setOffset({
          x: panCurrent.current.x,
          y: panCurrent.current.y,
        });
        pan.setValue({ x: 0, y: 0 });
      },
      onPanResponderMove: RNAnimated.event([null, { dx: pan.x, dy: pan.y }], {
        useNativeDriver: false,
      }),
      onPanResponderRelease: () => {
        pan.flattenOffset();
        const currentX = panCurrent.current.x;
        const currentY = panCurrent.current.y;

        // Auto-dock ke tepi layar terdekat
        const midX = windowWidth / 2;
        const targetX = currentX < midX ? 16 : windowWidth - MASCOT_SIZE - 16;
        setDockSide(currentX < midX ? 'left' : 'right');

        const minY = (insets.top || 20) + 12;
        const maxY = windowHeight - MASCOT_SIZE - Math.max(insets.bottom, 16) - 78;
        const targetY = Math.min(Math.max(currentY, minY), maxY);

        RNAnimated.spring(pan, {
          toValue: { x: targetX, y: targetY },
          friction: 6,
          tension: 40,
          useNativeDriver: false,
        }).start();
      },
    })
  ).current;

  // Sheet drag down to dismiss
  const sheetTranslateY = useRef(new RNAnimated.Value(0)).current;

  const sheetPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        return gestureState.dy > 6 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx);
      },
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dy > 0) {
          sheetTranslateY.setValue(gestureState.dy);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dy > 70 || gestureState.vy > 0.4) {
          RNAnimated.timing(sheetTranslateY, {
            toValue: SCREEN_HEIGHT,
            duration: 180,
            useNativeDriver: true,
          }).start(() => {
            setModalVisible(false);
            sheetTranslateY.setValue(0);
          });
        } else {
          RNAnimated.spring(sheetTranslateY, {
            toValue: 0,
            friction: 7,
            tension: 45,
            useNativeDriver: true,
          }).start();
        }
      },
    })
  ).current;

  // Animasi mood mascot
  const moodScale = useSharedValue(1);
  const moodRotate = useSharedValue(0);

  // Mood animations play a short burst, then rest. An infinite withRepeat keeps the UI
  // thread producing frames forever, so Android re-composites the whole screen on every
  // vsync and the app feels heavy even while the user is doing nothing.
  useEffect(() => {
    if (companion.mood === 'HAPPY') {
      moodScale.value = withRepeat(
        withSequence(
          withTiming(1.08, { duration: 900, easing: Easing.inOut(Easing.quad) }),
          withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) })
        ),
        3,
        true
      );
      moodRotate.value = 0;
    } else if (companion.mood === 'PANIC' && !panicStopped) {
      moodRotate.value = withRepeat(
        withSequence(
          withTiming(-4, { duration: 100 }),
          withTiming(4, { duration: 100 }),
          withTiming(0, { duration: 100 })
        ),
        6,
        true
      );
      moodScale.value = withRepeat(
        withSequence(withTiming(1.06, { duration: 300 }), withTiming(1, { duration: 300 })),
        4,
        true
      );
    } else if (companion.mood === 'WARNING' && !panicStopped) {
      moodRotate.value = withRepeat(
        withSequence(
          withTiming(-2, { duration: 400 }),
          withTiming(2, { duration: 400 }),
          withTiming(0, { duration: 400 })
        ),
        3,
        true
      );
      moodScale.value = 1;
    } else {
      moodRotate.value = withTiming(0, { duration: 200 });
      moodScale.value = withRepeat(
        withSequence(
          withTiming(1.03, { duration: 1500, easing: Easing.inOut(Easing.quad) }),
          withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) })
        ),
        2,
        true
      );
    }

    return () => {
      cancelAnimation(moodScale);
      cancelAnimation(moodRotate);
    };
  }, [companion.mood, panicStopped]);

  const animatedMoodStyle = useAnimatedStyle(() => ({
    transform: [{ scale: moodScale.value }, { rotate: `${moodRotate.value}deg` }],
  }));

  const walletTransactions = useMemo(
    () => transactions.filter(tx => !activeWorkspace || tx.workspace_id === activeWorkspace.id),
    [transactions, activeWorkspace],
  );
  const knownCategories = useMemo(
    () => [...new Set([...categoriesFor('expense'), ...categoriesFor('income'), ...walletTransactions.map(tx => tx.category)])],
    [walletTransactions],
  );
  const memberNames = useMemo(
    () => [...new Set(walletTransactions.map(tx => memberLabel(tx, language)))],
    [walletTransactions, language],
  );
  const vocabulary = useMemo(() => descriptionVocabulary(walletTransactions), [walletTransactions]);

  /** Everything Otter needs for one question; older periods are read from Supabase on demand. */
  const loadOtterData = async (plan: OtterPlan, now: Date): Promise<OtterData> => {
    const range = neededRange(plan, now);
    let rows: OtterTx[] = walletTransactions;
    let complete = true;
    if (activeWorkspace && !coversRange(walletTransactions, hasMoreTx, range.start)) {
      try {
        const fetched = await fetchTransactionsInRange(activeWorkspace.id, range.start, range.end);
        rows = fetched.rows;
        complete = fetched.complete;
      } catch {
        complete = false;
      }
    }
    let extras = extrasRef.current;
    if (activeWorkspace && (!extras || extras.wsId !== activeWorkspace.id || Date.now() - extras.at > 60000)) {
      try {
        extras = { wsId: activeWorkspace.id, at: Date.now(), data: await fetchOtterExtras(activeWorkspace.id, now) };
        extrasRef.current = extras;
      } catch {
        // Bills/goals are optional context; answer with what is loaded.
      }
    }
    const walletBalance = !hasMoreTx
      ? summary.balance
      : complete && range.start <= ALL_TIME_START
        ? balanceOf(rows)
        : undefined;
    return {
      transactions: rows,
      budgets: extras?.data.budgets.length ? extras.data.budgets : budgets,
      bills: extras?.data.bills ?? [],
      goals: extras?.data.goals ?? [],
      walletBalance,
      now,
      complete,
    };
  };

  // AI Chat & Quick Chips Handler
  const triggerAi = async (promptText: string, chipId?: string) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (isMountedRef.current) {
      setLoading(true);
      setLastUserPrompt(promptText);
      setParsedTx(null);
    }

    let facts: OtterFacts | null = null;
    let reply = '';
    try {
      const now = new Date();
      const plan = parseQuestion(promptText, now, {
        language,
        categories: knownCategories,
        members: memberNames,
        previous: lastPlanRef.current,
        vocabulary,
      });
      lastPlanRef.current = plan;
      facts = buildFacts(plan, await loadOtterData(plan, now));
      if (isMountedRef.current) setFollowUps(suggestFollowUps(plan));

      // Offline: answer at once from the computed facts instead of waiting on a dead endpoint.
      if (aiOnline === false) throw new Error('ai offline');
      reply = await askOtter(
        promptText,
        buildOtterSystemPrompt(formatFactsForPrompt(facts), language, facts.today),
        chatHistory.slice(-6),
      );
      if (isMountedRef.current) setAiOnline(true);
    } catch (e: any) {
      if (isMountedRef.current && aiOnline !== false && facts && e?.message !== 'ai offline') setAiOnline(false);
      try {
        reply = facts && chipId !== 'roast'
          ? answerFromFacts(facts)
          : isTemplateChip(chipId)
            ? getFallbackChipResponse(chipId, snap, companion.mood, language)
            : getFallbackFreeResponse(promptText, snap, companion.mood, language);
      } catch {
        reply = getFallbackFreeResponse(promptText, snap, companion.mood, language);
      }
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) setLoading(false);
    }

    if (isMountedRef.current && reply) {
      setSpeech(reply);
      setChatHistory(prev => [
        ...prev.slice(-6), // keep the last turns only
        { role: 'user', content: promptText },
        { role: 'assistant', content: reply },
      ]);
    }
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || loading || inFlightRef.current) return;
    setInput('');

    // Looks like a transaction to log ("kopi 25rb") → parse it; questions go to Otter.
    if (classifyMessage(text) === 'record') {
      setLoading(true);
      try {
        const parsed = await parseTransaction(text);
        if (isMountedRef.current) {
          setParsedTx(parsed);
          setSpeech(
            `${t('mascotTxDetected')}\n${parsed.type === 'expense' ? t('expense') : t('income')} ${formatRupiah(parsed.amount)} untuk ${parsed.category}.\n\n${t('mascotPressToSave')}`
          );
          setLastUserPrompt(text);
          setFollowUps([]);
          setLoading(false);
        }
        return;
      } catch {
        // Not a transaction after all → ask Otter.
        if (isMountedRef.current) setLoading(false);
      }
    }

    await triggerAi(text);
  };

  const handleApplyParsed = () => {
    if (!parsedTx) return;
    setModalVisible(false);
    router.push({
      pathname: '/modal',
      params: {
        type: parsedTx.type,
        amount: parsedTx.amount.toString(),
        category: parsedTx.category,
        description: parsedTx.description,
      },
    });
    setParsedTx(null);
  };

  if (!activeWorkspace) return null;

  const mascotSource = MASCOT_IMAGES[companion.mood] || MASCOT_IMAGES.NEUTRAL;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">

      {/* Floating Draggable Mascot via native PanResponder */}
      <RNAnimated.View
        style={[
          s.mascotAnchor,
          { transform: pan.getTranslateTransform() },
        ]}
        {...panResponder.panHandlers}
      >
        {/* Tooltip bubble: phones only. On a wide layout the 200px bubble beside a
            corner FAB sat on top of the cards (budget empty state, insight text), so the
            desktop dashboard keeps the same message in the Otter sheet instead. */}
        {tooltipText && !modalVisible && !wideLayout && (
          <Animated.View
            entering={FadeIn.duration(200)}
            exiting={FadeOut.duration(200)}
            style={[
              s.tooltipBubble,
              Shadows.card,
              dockSide === 'left'
                ? { left: MASCOT_SIZE + 8 }   // dock kiri → bubble ke kanan
                : { right: MASCOT_SIZE + 8 },  // dock kanan → bubble ke kiri
              { top: MASCOT_SIZE / 2 - 20 },
            ]}
            pointerEvents="none"
          >
            <Text style={s.tooltipText} numberOfLines={3}>
              {tooltipText}
            </Text>
          </Animated.View>
        )}

        <TouchableOpacity
          activeOpacity={0.85}
          accessible={true}
          accessibilityRole="button"
          accessibilityLabel={t('mascotAccessLabel')}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => {
            setTooltipText(null);
            setSpeech(companion.greeting);
            resetConversation();
            setPanicStopped(true);
            setModalVisible(true);
          }}
          style={s.mascotTouch}
        >
          <Animated.View
            style={[
              s.mascotHalo,
              animatedMoodStyle,
              {
                borderColor: companion.color,
                backgroundColor: companion.softColor,
              },
            ]}
          >
            <Image source={mascotSource} style={s.mascotImage} resizeMode="contain" />
          </Animated.View>
        </TouchableOpacity>
      </RNAnimated.View>

      {/* ── Bottom Sheet Interactive Companion Modal ── */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View
          style={s.modalOverlay}
          onLayout={e => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && Math.abs(h - overlayHeight) > 1) setOverlayHeight(h);
          }}
        >
          <TouchableOpacity
            style={s.modalBackdrop}
            activeOpacity={1}
            onPress={() => setModalVisible(false)}
          />

          <RNAnimated.View
            style={[
              s.bottomSheet,
              {
                paddingBottom: keyboardLift > 0 ? 12 : Math.max(insets.bottom, 16),
                marginBottom: keyboardLift,
                maxHeight: keyboardLift > 0
                  ? Math.max(260, keyboard.screenY - insets.top - 12)
                  : SCREEN_HEIGHT * 0.75,
                transform: [{ translateY: sheetTranslateY }],
              },
            ]}
          >
            <View {...sheetPanResponder.panHandlers} style={s.dragHandleArea}>
              <View style={s.dragHandle} />
            </View>

            {/* Header: Otter Lucu + Status Finansial */}
            <View style={s.sheetHeader}>
              <View style={s.mascotHeaderLeft}>
                <Image source={mascotSource} style={s.sheetMascotImg} resizeMode="contain" />
                <View>
                  <Text style={s.sheetTitle}>Otter Finansial</Text>
                  <Text style={[s.sheetMood, { color: companion.color }]}>
                    {companion.moodLabel} • {companion.statusLabel}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                style={s.closeBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel="Tutup"
              >
                <Ionicons name="close" size={18} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Offline / Checking Banner */}

            {/* Scroll Content: Bubble + Chips + Action Card */}
            <ScrollView
              style={[
                s.sheetScroll,
                keyboardLift > 0 && { maxHeight: Math.max(120, keyboard.screenY - insets.top - 230) },
              ]}
              contentContainerStyle={s.sheetScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Animated.View
                key={speech}
                entering={FadeInDown.duration(250)}
                style={[s.speechBubble, Shadows.card]}
              >
                {loading ? (
                  <View style={s.loadingRow}>
                    <ActivityIndicator size="small" color={companion.color} />
                    <Text style={s.loadingText}>{t('mascotLoading')}</Text>
                  </View>
                ) : (
                  <Text style={s.speechText} selectable>{speech}</Text>
                )}

                {!lastUserPrompt && !loading && (
                  <Text style={s.askHint}>{t('mascotAskHint')}</Text>
                )}

                {lastUserPrompt && (
                  <View style={s.lastPromptRow}>
                    <Text style={s.lastPromptLabel}>{t('mascotLastPrompt')}</Text>
                    <Text style={s.lastPromptText} numberOfLines={1}>
                      "{lastUserPrompt}"
                    </Text>
                  </View>
                )}
              </Animated.View>

              {parsedTx && (
                <Animated.View entering={FadeInUp.duration(250)} style={s.actionCard}>
                  <View style={s.actionCardHeader}>
                    <Text style={s.actionCardTitle}>{t('mascotQuickNote')}</Text>
                    <TouchableOpacity onPress={() => setParsedTx(null)}>
                      <Ionicons name="close" size={16} color={Colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                  <View style={s.actionDetailRow}>
                    <Text style={s.actionDetailLabel}>{t('mascotCategoryAmount')}</Text>
                    <Text style={s.actionDetailValueBold}>
                      {parsedTx.category} • {formatRupiah(parsedTx.amount)}
                    </Text>
                  </View>
                  <TouchableOpacity style={s.actionCardBtn} onPress={handleApplyParsed}>
                    <Text style={s.actionCardBtnText}>{t('mascotAddToForm')}</Text>
                  </TouchableOpacity>
                </Animated.View>
              )}

              {followUps.length > 0 && !loading && (
                <View style={s.chipsWrap}>
                  <Text style={s.chipsHeader}>{t('mascotFollowUp')}</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={s.chipsRow}
                  >
                    {followUps.map(chip => (
                      <TouchableOpacity
                        key={chip.id}
                        style={[s.chipBtn, s.chipBtnFollowUp]}
                        onPress={() => triggerAi(chip.prompt, chip.id)}
                        disabled={loading}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                      >
                        <Ionicons name={chip.icon as keyof typeof Ionicons.glyphMap} size={14} color={Colors.primaryDark} />
                        <Text style={[s.chipText, s.chipTextFollowUp]}>{chip.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              <View style={s.chipsWrap}>
                <Text style={s.chipsHeader}>{t('mascotQuickAsk')}</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={s.chipsRow}
                >
                  {getQuickChips(language).map(chip => (
                    <TouchableOpacity
                      key={chip.id}
                      style={s.chipBtn}
                      onPress={() => triggerAi(chip.prompt, chip.id)}
                      disabled={loading}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                    >
                      <Ionicons name={chip.icon as keyof typeof Ionicons.glyphMap} size={14} color={Colors.primary} />
                      <Text style={s.chipText}>{chip.label}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* AI Status — di bawah TANYA CEPAT */}
              {aiOnline === null && (
                <View style={s.aiBanner}>
                  <ActivityIndicator size="small" color={Colors.textMuted} />
                  <Text style={s.aiBannerText}>{t('mascotAiChecking')}</Text>
                </View>
              )}
              {aiOnline === false && (
                <View style={[s.aiBanner, s.aiBannerOffline]}>
                  <Ionicons name="construct-outline" size={18} color={Colors.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.aiBannerText, s.aiBannerTextOffline]}>{t('mascotAiOffline')}</Text>
                    <Text style={s.aiBannerSub}>{t('mascotAiOfflineSub')}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={checkAiStatus}
                    disabled={checkingAi}
                    style={s.retryBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    {checkingAi ? (
                      <ActivityIndicator size="small" color={Colors.warningText} />
                    ) : (
                      <Text style={s.retryBtnText}>{t('mascotRetryCheck')}</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>

            {/* Input Dock */}
            <View style={s.inputDock}>
              <TextInput
                style={s.inputField}
                placeholder={t('mascotInputPlaceholder')}
                placeholderTextColor={Colors.textMuted}
                value={input}
                onChangeText={setInput}
                onSubmitEditing={handleSend}
                returnKeyType="send"
                editable={!loading}
              />
              <TouchableOpacity
                style={[s.sendBtn, (!input.trim() || loading) && s.sendBtnDisabled]}
                onPress={handleSend}
                disabled={!input.trim() || loading}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="arrow-up" size={18} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </View>
          </RNAnimated.View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  mascotAnchor: {
    position: 'absolute',
    width: MASCOT_SIZE,
    height: MASCOT_SIZE,
    zIndex: 9999,
  },
  mascotTouch: {
    width: MASCOT_SIZE,
    height: MASCOT_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mascotHalo: {
    width: MASCOT_SIZE,
    height: MASCOT_SIZE,
    borderRadius: MASCOT_SIZE / 2,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    ...Shadows.float,
  },
  mascotImage: {
    width: MASCOT_SIZE - 6,
    height: MASCOT_SIZE - 6,
  },
  statusBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadgeEmoji: {
    fontSize: 10,
  },

  tooltipBubble: {
    position: 'absolute',
    width: 200,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    zIndex: 9998,
    ...Shadows.cardSm,
  },
  tooltipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textDark,
    lineHeight: 17,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    // The whole window, not only the strip above the panel: on a wide window the panel is
    // narrower than the screen, and a click beside it has to close it too.
    ...StyleSheet.absoluteFill,
  },
  bottomSheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    maxHeight: SCREEN_HEIGHT * 0.75,
    paddingHorizontal: 18,
    paddingTop: 10,
    ...Shadows.clayFloat,
    ...CompactWidth.sheet,
  },
  dragHandleArea: {
    width: '100%',
    paddingTop: 8,
    paddingBottom: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dragHandle: {
    width: 36,
    height: 4,
    backgroundColor: Colors.borderDark,
    borderRadius: 2,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  mascotHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sheetMascotImg: {
    width: 48,
    height: 48,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.textDark,
  },
  sheetMood: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.cardSm,
  },
  closeBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textSecondary,
  },

  sheetScroll: {
    maxHeight: 320,
    marginVertical: 12,
  },
  sheetScrollContent: {
    gap: 12,
    paddingBottom: 8,
  },

  speechBubble: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderTopLeftRadius: 8,
    padding: 16,
    ...Shadows.cardSm,
  },
  speechText: {
    fontSize: 14,
    lineHeight: 21,
    color: Colors.textDark,
    fontWeight: '500',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontStyle: 'italic',
  },
  lastPromptRow: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  lastPromptLabel: {
    fontSize: 11,
    color: Colors.textMuted,
  },
  lastPromptText: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontStyle: 'italic',
  },

  actionCard: {
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.lg,
    padding: 14,
    borderWidth: 2,
    borderColor: Colors.primaryLight,
    gap: 8,
    ...Shadows.cardSm,
  },
  actionCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  actionCardTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  actionCardClose: {
    fontSize: 13,
    color: Colors.textMuted,
  },
  actionDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  actionDetailLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  actionDetailValueBold: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  actionCardBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 14,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
    ...Shadows.clayButton,
  },
  actionCardBtnText: {
    color: Colors.textOnPrimary,
    fontWeight: '800',
    fontSize: 12.5,
  },

  chipsWrap: {
    gap: 6,
  },
  chipsHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.textMuted,
    letterSpacing: 0.5,
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    // Room for the chip shadows: a horizontal ScrollView clips its content box.
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  chipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.surface,
    borderRadius: Radius.full,
    paddingHorizontal: 13,
    paddingVertical: 8,
    ...Shadows.cardSm,
  },
  chipBtnFollowUp: {
    backgroundColor: Colors.primarySoft,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textDark,
  },
  chipTextFollowUp: {
    color: Colors.primaryDark,
  },
  askHint: {
    marginTop: 10,
    fontSize: 12,
    lineHeight: 18,
    color: Colors.textSecondary,
  },

  inputDock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
  },
  inputField: {
    flex: 1,
    height: 46,
    borderRadius: Radius.full,
    backgroundColor: Colors.surfaceInset,
    paddingHorizontal: 16,
    fontSize: 13.5,
    color: Colors.textDark,
    ...Shadows.inset,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.clayButton,
  },
  sendBtnDisabled: {
    backgroundColor: Colors.borderDark,
    ...Shadows.none,
  },
  sendBtnText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    marginTop: -2,
  },

  // AI Status Banner
  aiBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: Colors.surfaceInset,
    borderRadius: Radius.md,
    marginBottom: 4,
  },
  aiBannerOffline: {
    backgroundColor: Colors.warningSoft,
  },
  aiBannerIcon: {
    fontSize: 18,
  },
  aiBannerText: {
    fontSize: 12,
    color: Colors.textMuted,
    fontWeight: '600',
  },
  aiBannerTextOffline: {
    color: Colors.warningText,
    fontWeight: '800',
  },
  aiBannerSub: {
    fontSize: 11,
    color: Colors.warningText,
    marginTop: 1,
  },
  inputFieldDisabled: {
    backgroundColor: Colors.cardAlt,
    opacity: 0.6,
  },
  retryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  retryBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.warningText,
  },
});
