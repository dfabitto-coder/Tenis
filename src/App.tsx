import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { fireCelebration } from './utils/confetti';
import {
  TennisMatch,
  ModelWeights,
  FeedbackLogEntry,
  PushNotificationSettings,
  FinishedMatchResult,
  PlayerInjuryAlert,
  ShadowBet,
  getMatchCircuit,
} from './types/tennis';
import { computeBetProfit, mergeShadowBets } from './utils/betProfit';
import {
  loadModelWeights,
  saveModelWeights,
  loadFeedbackLogs,
  saveFeedbackLogs,
  updateWeightsWithFeedback,
  computeMatchPrediction,
  sortMatchesByProbability,
  stabilizeModelWeights,
  DEFAULT_MODEL_WEIGHTS,
} from './utils/supervisedEngine';
import { exportCalibrationJSON } from './utils/calibrationBackup';
import { getMatchScheduleInfo } from './utils/dateFormatter';
import { fetchUpcomingMatchesFromEspnDirect, fetchUpcomingAndFinishedFromEspnDirect } from './services/espnLiveService';
import { INITIAL_REAL_MATCHES } from './data/realTennisData';
import { Header } from './components/Header';
import { SupervisedCalibrationBanner } from './components/SupervisedCalibrationBanner';
import { MatchCard } from './components/MatchCard';
import { PushNotificationModal } from './components/PushNotificationModal';
import { H2HSimulatorModal } from './components/H2HSimulatorModal';
import { LearningHistoryModal } from './components/LearningHistoryModal';
import { CloudSyncModal } from './components/CloudSyncModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { RecommendedBetsSection, OddsFilterType } from './components/RecommendedBetsSection';
import { RiskProfileManager } from './components/RiskProfileManager';
import { ShadowDashboard } from './components/ShadowDashboard';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  getOddsForMatches,
  MatchOddsComparison,
  getSavedOddsApiKey,
  saveOddsApiKey, // <-- Importado para guardar la key desde la UI
  getSavedBankroll,
  saveBankroll,
  getOrCreateMatchOdds,
  loadRiskProfileSettings,
  saveRiskProfileSettings,
  loadSemaphoreThresholds,
  saveSemaphoreThresholds,
  RiskProfileSettings,
  SemaphoreThresholds,
} from './services/oddsService';
import { playSuccessChime, playMissChime } from './utils/audioChime';
import { getSavedSyncKey, getLastSyncedTime, saveToCloud, loadFromCloud } from './services/cloudSyncService';
import { subscribeToNotificationBanners, AppNotificationPayload, triggerNotification, registerServiceWorker } from './utils/notifications';
import { Clock, ShieldCheck, Trophy, Sparkles, X, CheckCircle2, Bot, Trash2, RefreshCw, Target, Key } from 'lucide-react';

const STORAGE_KEY_MATCHES = 'acepredict_upcoming_matches_v2';
const STORAGE_KEY_TOP10_VALIDATION = 'acepredict_top10_validation_v2';
const STORAGE_KEY_THEME = 'acepredict_theme';
const STORAGE_KEY_PUSH_SETTINGS = 'acepredict_push_settings_v3';
const STORAGE_KEY_PUSH_FALLBACK = 'acepredict_push_settings';
const STORAGE_KEY_TRACKED_PENDING = 'acepredict_tracked_pending_v2';

// Strictly purges phantom matches and deduplicates fixtures & players
function cleanAndDeduplicateMatches(matchesList: TennisMatch[]): TennisMatch[] {
  const seenMatchups = new Set<string>();
  const seenPlayers = new Set<string>();
  const result: TennisMatch[] = [];

  for (const m of matchesList) {
    if (!m || !m.player1 || !m.player2) continue;
    const n1 = (m.player1.name || '').trim();
    const n2 = (m.player2.name || '').trim();
    if (!n1 || !n2) continue;

    const norm1 = n1.toLowerCase().replace(/[^a-z0-9]/g, '');
    const norm2 = n2.toLowerCase().replace(/[^a-z0-9]/g, '');

    // Remove non-existent/phantom or already finished matches
    if (
      (norm1.includes('goffin') && norm2.includes('zverev')) ||
      (norm2.includes('goffin') && norm1.includes('zverev')) ||
      (norm1.includes('shelton') && (norm2.includes('baena') || norm2.includes('carball'))) ||
      (norm2.includes('shelton') && (norm1.includes('baena') || norm1.includes('carball'))) ||
      (norm1.includes('shelton') && norm2.includes('altmaier')) ||
      (norm2.includes('shelton') && norm1.includes('altmaier')) ||
      (norm1.includes('shelton') && norm2.includes('gea')) ||
      (norm2.includes('shelton') && norm1.includes('gea')) ||
      (norm1.includes('bublik') && norm2.includes('zverev')) ||
      (norm2.includes('bublik') && norm1.includes('zverev')) ||
      m.id === 'match-atp-04' ||
      m.id === 'match-atp-08' ||
      m.id === 'espn-184920' ||
      m.id === 'espn-184943' ||
      m.id === 'espn-184959'
    ) {
      continue;
    }

    // Deduplicate pair: active matches deduplicate by matchup; historical matches preserve distinct games
    const isCompleted = m.userFeedback && m.userFeedback !== 'pending';
    const matchupKey = isCompleted
      ? `${m.id}_${m.isoDate || m.scheduledTime || ''}`
      : [norm1, norm2].sort().join('_vs_');

    if (seenMatchups.has(matchupKey)) {
      continue;
    }

    // For active/pending matches, each player has only 1 match in the immediate queue
    if (!isCompleted) {
      if (seenPlayers.has(norm1) || seenPlayers.has(norm2)) {
        continue;
      }
      seenPlayers.add(norm1);
      seenPlayers.add(norm2);
    }

    seenMatchups.add(matchupKey);
    result.push(m);
  }

  return result;
}

const FINISHED_ACTIVE_FEED_MAX_AGE_MS = 48 * 60 * 60 * 1000;
const STALE_PENDING_MAX_AGE_MS = 36 * 60 * 60 * 1000;

function isMatchExpiredFromActiveFeed(m: TennisMatch, nowMs: number = Date.now(), liveEspnIds?: Set<string>): boolean {
  if (!m.isoDate) return false;
  const matchTs = Date.parse(m.isoDate);
  if (isNaN(matchTs)) return false;

  const isDone = m.status === 'finished' || (Boolean(m.userFeedback) && m.userFeedback !== 'pending');
  if (isDone) {
    return nowMs - matchTs > FINISHED_ACTIVE_FEED_MAX_AGE_MS;
  }

  if (m.isPostponed || m.scheduledTime?.includes('Pospuesto') || m.scheduledTime?.includes('Lluvia')) {
    return false;
  }

  if (liveEspnIds && liveEspnIds.has(m.id)) {
    return false;
  }

  return nowMs - matchTs > STALE_PENDING_MAX_AGE_MS;
}

function pruneActiveMatches(matchesList: TennisMatch[], liveEspnIds?: Set<string>): TennisMatch[] {
  const nowMs = Date.now();
  return cleanAndDeduplicateMatches(
    matchesList.filter((m) => !isMatchExpiredFromActiveFeed(m, nowMs, liveEspnIds))
  );
}

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY_THEME);
      return saved !== null ? saved === 'dark' : true;
    }
    return true;
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      localStorage.setItem(STORAGE_KEY_THEME, 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem(STORAGE_KEY_THEME, 'light');
    }
  }, [isDark]);

  // Model Weights & Feedback Logs
  const [weights, setWeights] = useState<ModelWeights>(() => loadModelWeights());
  const [feedbackLogs, setFeedbackLogs] = useState<FeedbackLogEntry[]>(() => loadFeedbackLogs());

  // Shadow Mode State
  const [shadowBets, setShadowBets] = useState<ShadowBet[]>([]);
  const shadowBetsRef = useRef<ShadowBet[]>([]);
  shadowBetsRef.current = shadowBets;

  // Matches State with instant fallback so it never appears empty
  const [matches, setMatches] = useState<TennisMatch[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(STORAGE_KEY_MATCHES);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const cleaned = pruneActiveMatches(parsed);
            if (cleaned.length > 0) return cleaned;
          }
        }
      } catch (e) { }
    }
    return []; // <-- [FIX] Empezar vacío, sin datos históricos falsos
  });

  // Top 5 persistent validation queue (strictly Top 5 matches saved for user feedback and outcome verification)
  const [validationTop10, setValidationTop10] = useState<TennisMatch[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(STORAGE_KEY_TOP10_VALIDATION);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const nowMs = Date.now();
            const pending = parsed.filter(
              (m: TennisMatch) =>
                (!m.userFeedback || m.userFeedback === 'pending') &&
                !isMatchExpiredFromActiveFeed(m, nowMs)
            );
            const completed = parsed
              .filter((m: TennisMatch) => m.userFeedback && m.userFeedback !== 'pending')
              .map((m: TennisMatch) => ({
                ...m,
                status: 'finished' as const,
                scheduledTime: m.finalScore ? `Finalizado (${m.finalScore})` : 'Finalizado',
              }));
            return [...cleanAndDeduplicateMatches(pending).slice(0, 5), ...completed];
          }
        }
      } catch (e) { }
    }
    return []; // <-- [FIX] Arrancar vacío, sin datos históricos falsos
  });
  // Purge phantom/stale matches automatically while preserving all validated historical records
  useEffect(() => {
    setMatches((prev) => {
      const cleaned = pruneActiveMatches(prev);
      try {
        localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(cleaned));
      } catch (e) { }
      return cleaned;
    });
    setValidationTop10((prev) => {
      const nowMs = Date.now();
      const pending = prev.filter(
        (m) =>
          (!m.userFeedback || m.userFeedback === 'pending') &&
          !isMatchExpiredFromActiveFeed(m, nowMs)
      );
      const completed = prev
        .filter((m) => m.userFeedback && m.userFeedback !== 'pending')
        .map((m) => ({
          ...m,
          status: 'finished' as const,
          scheduledTime: m.finalScore ? `Finalizado (${m.finalScore})` : 'Finalizado',
        }));
      const cleanedPending = cleanAndDeduplicateMatches(pending).slice(0, 5);
      const combined = [...cleanedPending, ...completed];
      try {
        localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(combined));
      } catch (e) { }
      return combined;
    });
  }, []);
  const [circuitFilter, setCircuitFilter] = useState<'all' | 'atp' | 'wta'>('all');
  const [filterCategory, setFilterCategory] = useState<'top5' | 'all' | 'live' | 'pending'>('top5');
  const [validationSubFilter, setValidationSubFilter] = useState<'all' | 'pending' | 'completed'>('pending');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPushOpen, setIsPushOpen] = useState(false);
  const [isSimulatorOpen, setIsSimulatorOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isCloudSyncOpen, setIsCloudSyncOpen] = useState(false);
  const [isShadowOpen, setIsShadowOpen] = useState(false);
  const [activeSyncEmail, setActiveSyncEmail] = useState<string>(() => getSavedSyncKey());
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => getLastSyncedTime());
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [pushBanner, setPushBanner] = useState<AppNotificationPayload | null>(null);

  useEffect(() => {
    const onSyncUpdated = (e: Event) => {
      const custom = e as CustomEvent<{ syncedAt?: string }>;
      setLastSyncedAt(custom.detail?.syncedAt || getLastSyncedTime());
    };
    const onEmailUpdated = (e: Event) => {
      const custom = e as CustomEvent<{ email?: string }>;
      setActiveSyncEmail(custom.detail?.email || getSavedSyncKey());
    };
    window.addEventListener('upstash-sync-updated', onSyncUpdated);
    window.addEventListener('upstash-email-updated', onEmailUpdated);
    return () => {
      window.removeEventListener('upstash-sync-updated', onSyncUpdated);
      window.removeEventListener('upstash-email-updated', onEmailUpdated);
    };
  }, []);

  // Market Odds, Risk Profiles & 1/4 Kelly Value Betting Layer
  const [riskSettings, setRiskSettings] = useState<RiskProfileSettings>(() => loadRiskProfileSettings());
  const [semaphoreThresholds, setSemaphoreThresholds] = useState<SemaphoreThresholds>(() => loadSemaphoreThresholds());

  const handleUpdateRiskSettings = useCallback((newSettings: RiskProfileSettings) => {
    setRiskSettings(newSettings);
    saveRiskProfileSettings(newSettings);
    const email = getSavedSyncKey() || 'd.fabitto@gmail.com';
    (saveToCloud as any)(email, weightsRef.current, feedbackLogsRef.current, undefined, pushSettingsRef.current, shadowBetsRef.current).catch(() => { });
  }, []);

  const handleUpdateSemaphoreThresholds = useCallback((newThresholds: SemaphoreThresholds) => {
    setSemaphoreThresholds(newThresholds);
    saveSemaphoreThresholds(newThresholds);
    const email = getSavedSyncKey() || 'd.fabitto@gmail.com';
    (saveToCloud as any)(email, weightsRef.current, feedbackLogsRef.current, undefined, pushSettingsRef.current, shadowBetsRef.current).catch(() => { });
  }, []);

  const [oddsMap, setOddsMap] = useState<Map<string, MatchOddsComparison>>(new Map());
  const [bankroll, setBankroll] = useState<number>(() => getSavedBankroll());
  const [oddsApiKey, setOddsApiKey] = useState<string>(() => getSavedOddsApiKey());
  const oddsApiKeyRef = useRef<string>(oddsApiKey);
  oddsApiKeyRef.current = oddsApiKey;
  const apiKeySyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isLoadingOdds, setIsLoadingOdds] = useState<boolean>(false);
  const [oddsStatusFilter, setOddsStatusFilter] = useState<OddsFilterType>('all');

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const handleOddsApiKeyChange = useCallback((rawKey: string, immediateCloudSync: boolean = false) => {
    const cleanVal = rawKey.trim();
    setOddsApiKey(rawKey);
    saveOddsApiKey(cleanVal);

    if (apiKeySyncTimerRef.current) {
      clearTimeout(apiKeySyncTimerRef.current);
      apiKeySyncTimerRef.current = null;
    }

    const syncKeyToCloud = () => {
      const email = getSavedSyncKey();
      if (email) {
        (saveToCloud as any)(email, weightsRef.current, feedbackLogsRef.current, undefined, pushSettingsRef.current, shadowBetsRef.current).catch(() => { });
      }
    };

    if (immediateCloudSync) {
      syncKeyToCloud();
    } else {
      apiKeySyncTimerRef.current = setTimeout(syncKeyToCloud, 900);
    }
  }, []);

  const activeOddsSignature = useMemo(() => {
    const activeIds = Array.from(
      new Set([
        ...validationTop10.filter((m) => m.status !== 'finished').map((m) => m.id),
        ...matches.filter((m) => m.status !== 'finished').map((m) => m.id),
      ])
    ).sort();
    return JSON.stringify({
      ids: activeIds,
      bankroll,
      riskSettings,
      semaphoreThresholds,
      apiKey: oddsApiKey.trim(),
    });
  }, [validationTop10, matches, bankroll, riskSettings, semaphoreThresholds, oddsApiKey]);

  const fetchOddsForCurrentMatches = useCallback(async (force: boolean = false) => {
    const allMatchesMap = new Map<string, TennisMatch>();
    validationTop10Ref.current.forEach((m) => {
      if (m.status !== 'finished') allMatchesMap.set(m.id, m);
    });
    matchesRef.current.forEach((m) => {
      if (m.status !== 'finished') allMatchesMap.set(m.id, m);
    });
    const finalPool = Array.from(allMatchesMap.values());

    if (finalPool.length === 0) {
      if (force) showToast('No hay partidos activos cargados para obtener cuotas.');
      return;
    }

    const currentApiKey = oddsApiKeyRef.current;

    setIsLoadingOdds(true);
    try {
      const results = await getOddsForMatches(
        finalPool,
        bankrollRef.current,
        force,
        riskSettingsRef.current,
        semaphoreThresholdsRef.current
      );

      const values = Array.from(results.values());
      const firstEntry = values[0];
      const hasRealOdds = values.some((odd) => odd.isLiveApi);
      const hasExternalFallback = values.some(
        (odd) => odd.oddsSource === 'fallback_1' || odd.oddsSource === 'fallback_2'
      );

      if (force) {
        if (!currentApiKey || currentApiKey.trim() === '') {
          showToast(
            hasExternalFallback
              ? 'ℹ️ Sin API Key de The Odds API: usando respaldo externo + cuota estimada.'
              : 'ℹ️ Sin API Key de The Odds API: mostrando cuota estimada del modelo.'
          );
        } else if (hasRealOdds) {
          showToast('✅ Cuotas reales actualizadas correctamente!');
        } else if (firstEntry?.blockedReason) {
          showToast(`⚠️ ${firstEntry.blockedReason} Usando respaldo.`);
        } else if (hasExternalFallback) {
          showToast('ℹ️ The Odds API sin partidos activos: usando respaldo externo + cuota estimada.');
        } else {
          showToast('ℹ️ The Odds API sin cuotas activas: mostrando cuota estimada del modelo.');
        }
      }

      setOddsMap(results);
    } catch (e) {
      console.error('❌ Error al obtener cuotas:', e);
      if (force) {
        showToast(`Error al conectar con la API: ${e instanceof Error ? e.message : 'Desconocido'}`);
      }
      setOddsMap(new Map());
    } finally {
      setIsLoadingOdds(false);
    }
  }, [showToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchOddsForCurrentMatches(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [activeOddsSignature, fetchOddsForCurrentMatches]);

  useEffect(() => {
    const interval = setInterval(() => {
      fetchOddsForCurrentMatches(false);
    }, 25 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchOddsForCurrentMatches]);

  useEffect(() => {
    const unsubscribe = subscribeToNotificationBanners((payload) => {
      setPushBanner(payload);
      setTimeout(() => {
        setPushBanner((curr) => (curr === payload ? null : curr));
      }, 6000);
    });
    return unsubscribe;
  }, []);

  const [pushSettings, setPushSettings] = useState<PushNotificationSettings>(() => {
    const defaults: PushNotificationSettings = {
      enabled: true,
      advanceMinutes: 15,
      matchStart: true,
      notifyOnLiveStart: true,
      notifyOnFinish: true,
      notifyOnCancellation: true,
      notifyOnInjuryAlert: true,
      highConfidenceOnly: true,
      confidenceThreshold: 70,
      liveScoreChanges: true,
      requestFeedbackOnFinish: true,
      soundEnabled: true,
      autoValidationEnabled: true,
      checkFrequency: 3,
      checkHours: ['10:00', '16:00', '22:00'],
    };

    if (typeof window !== 'undefined') {
      try {
        const saved =
          localStorage.getItem(STORAGE_KEY_PUSH_SETTINGS) ||
          localStorage.getItem(STORAGE_KEY_PUSH_FALLBACK) ||
          localStorage.getItem('acepredict_push_settings_v2');
        if (saved) {
          const parsed = JSON.parse(saved);
          return {
            ...defaults,
            ...parsed,
            enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : true,
          };
        }
      } catch (e) { }
    }
    return defaults;
  });

  const matchesRef = useRef<TennisMatch[]>(matches);
  matchesRef.current = matches;
  const validationTop10Ref = useRef<TennisMatch[]>(validationTop10);
  validationTop10Ref.current = validationTop10;
  const weightsRef = useRef<ModelWeights>(weights);
  weightsRef.current = weights;
  const feedbackLogsRef = useRef<FeedbackLogEntry[]>(feedbackLogs);
  feedbackLogsRef.current = feedbackLogs;
  const pushSettingsRef = useRef<PushNotificationSettings>(pushSettings);
  pushSettingsRef.current = pushSettings;
  const riskSettingsRef = useRef<RiskProfileSettings>(riskSettings);
  riskSettingsRef.current = riskSettings;
  const semaphoreThresholdsRef = useRef<SemaphoreThresholds>(semaphoreThresholds);
  semaphoreThresholdsRef.current = semaphoreThresholds;
  const bankrollRef = useRef<number>(bankroll);
  bankrollRef.current = bankroll;

  const trackedPendingMatchesRef = useRef<Map<string, TennisMatch>>((() => {
    const map = new Map<string, TennisMatch>();
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(STORAGE_KEY_TRACKED_PENDING);
        if (saved) {
          const list: TennisMatch[] = JSON.parse(saved);
          if (Array.isArray(list)) {
            list.forEach((m) => {
              if (m && m.id && (!m.userFeedback || m.userFeedback === 'pending')) {
                map.set(m.id, m);
              }
            });
          }
        }
      } catch (e) { }
    }
    return map;
  })());

  const registerPendingMatches = useCallback((list: TennisMatch[]) => {
    let changed = false;
    list.forEach((m) => {
      if (m && m.id && m.id !== 'espn-184959' && (!m.userFeedback || m.userFeedback === 'pending')) {
        if (!trackedPendingMatchesRef.current.has(m.id)) {
          trackedPendingMatchesRef.current.set(m.id, m);
          changed = true;
        }
      }
    });
    if (changed && typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          STORAGE_KEY_TRACKED_PENDING,
          JSON.stringify(Array.from(trackedPendingMatchesRef.current.values()))
        );
      } catch (e) { }
    }
  }, []);

  useEffect(() => {
    registerPendingMatches(matches);
  }, [matches, registerPendingMatches]);

  useEffect(() => {
    registerPendingMatches(validationTop10);
  }, [validationTop10, registerPendingMatches]);

  useEffect(() => {
    registerServiceWorker();
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        setPushSettings((prev) => {
          const updated = { ...prev, enabled: true };
          try {
            localStorage.setItem(STORAGE_KEY_PUSH_SETTINGS, JSON.stringify(updated));
            localStorage.setItem(STORAGE_KEY_PUSH_FALLBACK, JSON.stringify(updated));
          } catch (e) { }
          return updated;
        });
      }
    }
  }, []);

  const isCloudLoadedRef = useRef<boolean>(false);

  // Background Cloud Sync Check for Connected User on startup (never wipe data)
  useEffect(() => {
    const email = getSavedSyncKey() || 'd.fabitto@gmail.com';
    if (email && email.includes('@')) {
      loadFromCloud(email)
        .then((res) => {
          if (res.success) {
            const effectiveWeights = res.weights ? stabilizeModelWeights(res.weights) : weightsRef.current;
            if (res.weights) {
              setWeights(effectiveWeights);
              saveModelWeights(effectiveWeights);
            }

            const restoredLogMap = new Map<string, FeedbackLogEntry>();
            if (res.feedbackLogs && res.feedbackLogs.length > 0) {
              setFeedbackLogs(res.feedbackLogs);
              saveFeedbackLogs(res.feedbackLogs);
              res.feedbackLogs.forEach((l) => {
                if (l.matchId) restoredLogMap.set(l.matchId, l);
              });
            }

            if (res.weights || restoredLogMap.size > 0) {
              setMatches((prev) => {
                const updated = prev.map((m) => {
                  const log = restoredLogMap.get(m.id);
                  const nextFb = log ? log.outcome : m.userFeedback;
                  const isDone = nextFb && nextFb !== 'pending';
                  return {
                    ...m,
                    userFeedback: nextFb,
                    status: isDone ? ('finished' as const) : m.status,
                    actualWinnerName: log?.actualWinner || m.actualWinnerName,
                    aiPrediction: computeMatchPrediction(m, effectiveWeights),
                  };
                });
                const cleaned = pruneActiveMatches(updated);
                try {
                  localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(cleaned));
                } catch (e) { }
                return cleaned;
              });

              setValidationTop10((prev) => {
                const nowMs = Date.now();
                const updated = prev.map((m) => {
                  const log = restoredLogMap.get(m.id);
                  const nextFb = log ? log.outcome : m.userFeedback;
                  const isDone = nextFb && nextFb !== 'pending';
                  return {
                    ...m,
                    userFeedback: nextFb,
                    status: isDone ? ('finished' as const) : m.status,
                    actualWinnerName: log?.actualWinner || m.actualWinnerName,
                    aiPrediction: computeMatchPrediction(m, effectiveWeights),
                  };
                });
                const pending = updated.filter(
                  (m) =>
                    (!m.userFeedback || m.userFeedback === 'pending') &&
                    !isMatchExpiredFromActiveFeed(m, nowMs)
                );
                const completed = updated.filter((m) => m.userFeedback && m.userFeedback !== 'pending');
                const cleanedPending = cleanAndDeduplicateMatches(pending).slice(0, 5);
                const combined = [...cleanedPending, ...completed];
                try {
                  localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(combined));
                } catch (e) { }
                return combined;
              });
            }
            if (res.pushSettings) {
              setPushSettings((prev) => {
                const localClientMs = Number(prev.clientUpdatedAtMs || 0);
                const cloudClientMs = Number(res.pushSettings?.clientUpdatedAtMs || 0);
                const localTs = prev.scheduleUpdatedAt ? Date.parse(prev.scheduleUpdatedAt) : 0;
                const cloudTs = res.pushSettings?.scheduleUpdatedAt
                  ? Date.parse(res.pushSettings.scheduleUpdatedAt)
                  : 0;
                const keepLocal =
                  localClientMs > 0 || cloudClientMs > 0
                    ? localClientMs > cloudClientMs
                    : localTs > cloudTs;
                const merged = keepLocal
                  ? prev
                  : {
                    ...prev,
                    ...res.pushSettings,
                    enabled: res.pushSettings?.enabled !== undefined ? Boolean(res.pushSettings.enabled) : true,
                  };
                try {
                  localStorage.setItem(STORAGE_KEY_PUSH_SETTINGS, JSON.stringify(merged));
                  localStorage.setItem(STORAGE_KEY_PUSH_FALLBACK, JSON.stringify(merged));
                } catch (e) { }
                return merged;
              });
            }
            if (res.syncedAt) {
              setLastSyncedAt(res.syncedAt);
            }
            if (res.shadowBets) {
              setShadowBets((prev) => {
                const merged = mergeShadowBets(prev, res.shadowBets);
                shadowBetsRef.current = merged;
                return merged;
              });
            }
            if (typeof res.bankroll === 'number' && res.bankroll > 0) {
              setBankroll(res.bankroll);
              saveBankroll(res.bankroll);
            }
            if (res.riskSettings) {
              setRiskSettings(res.riskSettings);
              saveRiskProfileSettings(res.riskSettings);
            }
            if (res.semaphoreThresholds) {
              setSemaphoreThresholds(res.semaphoreThresholds);
              saveSemaphoreThresholds(res.semaphoreThresholds);
            }
            if (typeof res.oddsApiKey === 'string' && res.oddsApiKey.trim()) {
              const cleanKey = res.oddsApiKey.trim();
              setOddsApiKey(cleanKey);
              saveOddsApiKey(cleanKey);
            }
          }
        })
        .catch(() => { })
        .finally(() => {
          isCloudLoadedRef.current = true;
        });
    } else {
      isCloudLoadedRef.current = true;
    }
  }, []);


  const handleUpdatePushSettings = useCallback((newSettings: PushNotificationSettings) => {
    const nowMs = newSettings.clientUpdatedAtMs || Date.now();
    const stampedSettings: PushNotificationSettings = {
      ...newSettings,
      clientUpdatedAtMs: nowMs,
      scheduleUpdatedAt: newSettings.scheduleUpdatedAt || new Date(nowMs).toISOString(),
      lastExecutedSlots: newSettings.lastExecutedSlots ?? {},
    };
    pushSettingsRef.current = stampedSettings;
    setPushSettings(stampedSettings);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY_PUSH_SETTINGS, JSON.stringify(stampedSettings));
        localStorage.setItem(STORAGE_KEY_PUSH_FALLBACK, JSON.stringify(stampedSettings));
      } catch (e) { }
    }
    const email = getSavedSyncKey() || 'd.fabitto@gmail.com';
    (saveToCloud as any)(email, weights, feedbackLogs, undefined, stampedSettings, shadowBetsRef.current)
      .then(() => {
        const activeHrs = (stampedSettings.checkHours || []).slice(0, stampedSettings.checkFrequency || 3).join(', ');
        showToast(`✅ Horario (${activeHrs}) guardado en Upstash para alertas en Telegram`);
      })
      .catch(() => { });
    if (email !== 'd.fabitto@gmail.com') {
      (saveToCloud as any)('d.fabitto@gmail.com', weights, feedbackLogs, undefined, stampedSettings, shadowBetsRef.current).catch(() => { });
    }
  }, [weights, feedbackLogs, showToast]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY_PUSH_SETTINGS, JSON.stringify(pushSettings));
        localStorage.setItem(STORAGE_KEY_PUSH_FALLBACK, JSON.stringify(pushSettings));
      } catch (e) { }
    }
  }, [pushSettings]);

  const isRunningScheduledCheckRef = useRef<boolean>(false);

  // Precision schedule watcher while app is open
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const checkScheduledMinute = async () => {
      if (isRunningScheduledCheckRef.current) return;
      const curPush = pushSettingsRef.current;
      if (curPush.enabled === false) return;

      const freq = Number(curPush.checkFrequency || 3);
      const activeHours = (curPush.checkHours || ['10:00', '16:00', '22:00']).slice(0, freq);
      const now = new Date();
      const curMinutes = now.getHours() * 60 + now.getMinutes();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const scheduleVer = String(curPush.clientUpdatedAtMs || curPush.scheduleUpdatedAt || 'v1');

      for (const slot of activeHours) {
        const [hStr, mStr] = String(slot || '').trim().split(':');
        const h = parseInt(hStr, 10);
        const m = parseInt(mStr || '0', 10);
        if (isNaN(h)) continue;
        const slotMins = h * 60 + (isNaN(m) ? 0 : m);
        const diff = curMinutes - slotMins;

        if (diff >= 0 && diff <= 30) {
          const clientSlotKey = `acepredict_slot_exec_${todayStr}_${slot}_${scheduleVer}`;
          if (!localStorage.getItem(clientSlotKey)) {
            isRunningScheduledCheckRef.current = true;
            try {
              const res = await fetch('/api/cron/check-odds?automated=1', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  automated: true,
                  clientNowMs: Date.now(),
                  pushSettings: curPush,
                  riskSettings: riskSettingsRef.current,
                  semaphoreThresholds: semaphoreThresholdsRef.current,
                  weights: weightsRef.current,
                  bankroll: bankrollRef.current,
                }),
              });
              if (res.ok) {
                const data = await res.json().catch(() => null);
                if (data && data.success && !data.skippedBySchedule) {
                  localStorage.setItem(clientSlotKey, '1');
                  if (data.notificationsSent > 0) {
                    showToast(
                      ` Alerta programada (${slot}) enviada a Telegram (${data.notificationsSent} partido(s) 🟢 APOSTAR)`
                    );
                  }
                }
              }
            } catch {
            } finally {
              isRunningScheduledCheckRef.current = false;
            }
          }
          break;
        }
      }
    };

    checkScheduledMinute();
    const timer = setInterval(checkScheduledMinute, 10 * 1000);
    return () => clearInterval(timer);
  }, [showToast]);

  // Automatic Machine-Learning Validation from finished official results across ALL predicted matches
  const autoValidateWithResults = useCallback(
    (finishedList: FinishedMatchResult[]) => {
      if (!finishedList || finishedList.length === 0) return 0;

      const norm = (s: string) =>
        s
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]/g, '');

      const getLastNameNorm = (fullName: string) => {
        const parts = fullName.trim().split(/\s+/);
        return norm(parts[parts.length - 1] || '');
      };

      let count = 0;
      let top5Count = 0;
      let curWeights = weightsRef.current;
      let curLogs = feedbackLogsRef.current;
      let curShadowBets = shadowBetsRef.current;

      const allCandidatesMap = new Map<string, TennisMatch>();
      trackedPendingMatchesRef.current.forEach((m) => allCandidatesMap.set(m.id, m));
      matchesRef.current.forEach((m) => allCandidatesMap.set(m.id, m));
      validationTop10Ref.current.forEach((m) => allCandidatesMap.set(m.id, m));
      const allCandidates = Array.from(allCandidatesMap.values());

      const matchUpdateMap = new Map<
        string,
        { outcome: 'hit' | 'miss' | 'void'; winnerName: string; score: string; actualWinnerId?: string }
      >();

      for (const match of allCandidates) {
        if (match.userFeedback && match.userFeedback !== 'pending') continue;
        if (match.id === 'espn-184959') continue;
        if (curLogs.some((l) => l.matchId === match.id)) {
          trackedPendingMatchesRef.current.delete(match.id);
          continue;
        }

        const p1Norm = norm(match.player1.name);
        const p2Norm = norm(match.player2.name);
        const p1Short = norm(match.player1.shortName || '');
        const p2Short = norm(match.player2.shortName || '');
        const p1Last = getLastNameNorm(match.player1.name);
        const p2Last = getLastNameNorm(match.player2.name);

        const found = finishedList.find((f) => {
          if (f.matchId && f.matchId === match.id) return true;

          const fp1 = norm(f.p1Name);
          const fp2 = norm(f.p2Name);
          const fp1Last = getLastNameNorm(f.p1Name);
          const fp2Last = getLastNameNorm(f.p2Name);

          const forwardMatch =
            (fp1.includes(p1Norm) || p1Norm.includes(fp1) || (p1Short && fp1.includes(p1Short))) &&
            (fp2.includes(p2Norm) || p2Norm.includes(fp2) || (p2Short && fp2.includes(p2Short)));
          const reverseMatch =
            (fp1.includes(p2Norm) || p2Norm.includes(fp1) || (p2Short && fp1.includes(p2Short))) &&
            (fp2.includes(p1Norm) || p1Norm.includes(fp2) || (p1Short && fp2.includes(p1Short)));

          if (forwardMatch || reverseMatch) return true;

          if (p1Last.length >= 3 && p2Last.length >= 3) {
            if (
              (p1Last === fp1Last || fp1.includes(p1Last)) &&
              (p2Last === fp2Last || fp2.includes(p2Last))
            ) {
              return true;
            }
            if (
              (p1Last === fp2Last || fp2.includes(p1Last)) &&
              (p2Last === fp1Last || fp1.includes(p2Last))
            ) {
              return true;
            }
          }

          return false;
        });

        if (found) {
          let outcome: 'hit' | 'miss' | 'void' = 'hit';
          let actualWinnerId: string | undefined = undefined;

          if (found.isRetired) {
            outcome = 'void';
          } else {
            const winNorm = norm(found.winnerName);
            const winLast = getLastNameNorm(found.winnerName);

            const p1Won =
              winNorm.includes(p1Norm) ||
              p1Norm.includes(winNorm) ||
              (p1Short && (winNorm.includes(p1Short) || p1Short.includes(winNorm))) ||
              (p1Last.length >= 3 && (winLast === p1Last || winNorm.includes(p1Last)));

            const p2Won =
              winNorm.includes(p2Norm) ||
              p2Norm.includes(winNorm) ||
              (p2Short && (winNorm.includes(p2Short) || p2Short.includes(winNorm))) ||
              (p2Last.length >= 3 && (winLast === p2Last || winNorm.includes(p2Last)));

            if (p1Won && !p2Won) {
              actualWinnerId = match.player1.id;
            } else if (p2Won && !p1Won) {
              actualWinnerId = match.player2.id;
            } else {
              continue;
            }

            const predWinnerId = match.aiPrediction.predictedWinnerId;
            const wasPredicted = actualWinnerId === predWinnerId;
            outcome = wasPredicted ? 'hit' : 'miss';
          }

          count++;
          trackedPendingMatchesRef.current.delete(match.id);

          const isTop5 = validationTop10Ref.current.some((v) => v.id === match.id);
          if (isTop5) top5Count++;

          // --- MODO SOMBRA: Actualizar estado y ganancias ---
          curShadowBets = curShadowBets.map((bet: ShadowBet): ShadowBet => {
            if (bet.matchId === match.id && bet.status === 'pending') {
              const profit = computeBetProfit(bet, outcome);
              const status: ShadowBet['status'] = outcome === 'hit' ? 'won' : outcome === 'miss' ? 'lost' : 'void';
              return { ...bet, status, profit };
            }
            return bet;
          });

          const { updatedWeights, logEntry } = updateWeightsWithFeedback(
            curWeights,
            match,
            outcome,
            actualWinnerId
          );

          logEntry.autoValidated = true;
          logEntry.isTop5 = isTop5;
          logEntry.circuit = match.tour || (match.tournament?.toLowerCase().includes('wta') ? 'WTA' : 'ATP');
          logEntry.notes = `[${isTop5 ? 'Top 5' : 'Circuito'} • ESPN Oficial] Marcador: ${found.score}. Ganó: ${found.winnerName}. ${logEntry.notes || ''}`;

          curWeights = updatedWeights;
          curLogs = [logEntry, ...curLogs.filter((l) => l.matchId !== match.id)];

          matchUpdateMap.set(match.id, {
            outcome,
            winnerName: found.winnerName,
            score: found.score,
            actualWinnerId,
          });

          if (pushSettings.soundEnabled) {
            if (outcome === 'hit') {
              playSuccessChime();
              fireCelebration();
            } else if (outcome === 'miss') {
              playMissChime();
            }
          }

          if (pushSettings.notifyOnFinish) {
            triggerNotification(
              {
                title:
                  outcome === 'hit'
                    ? (isTop5 ? '🏆 ¡Top 5 ACERTADO y Auto-Validado!' : '✅ ¡Pronóstico Acertado y Calibrado!')
                    : outcome === 'void'
                      ? '⚖️ Partido Retirado / Anulado'
                      : '❌ Pronóstico Ajustado por Descenso de Gradiente',
                body: `${match.player1.name} vs ${match.player2.name}: ${found.score}. Ganó ${found.winnerName}. Modelo recalibrado (Iteración #${updatedWeights.iterationsCount}).`,
                icon: '/pwa-192x192.png',
              },
              { soundEnabled: pushSettings.soundEnabled }
            );
          }
        }
      }

      if (count > 0) {
        setWeights(curWeights);
        setFeedbackLogs(curLogs);
        setShadowBets(curShadowBets);
        shadowBetsRef.current = curShadowBets;

        saveModelWeights(curWeights);
        saveFeedbackLogs(curLogs);

        try {
          localStorage.setItem(
            STORAGE_KEY_TRACKED_PENDING,
            JSON.stringify(Array.from(trackedPendingMatchesRef.current.values()))
          );
        } catch (e) { }

        setMatches((prev) => {
          const updated = prev.map((item) => {
            const update = matchUpdateMap.get(item.id);
            if (update) {
              return {
                ...item,
                userFeedback: update.outcome,
                autoValidated: true,
                actualWinnerName: update.winnerName,
                finalScore: update.score,
                status: 'finished' as const,
                scheduledTime: update.score ? `Finalizado (${update.score})` : 'Finalizado',
                aiPrediction: computeMatchPrediction(item, curWeights),
              };
            }
            return {
              ...item,
              aiPrediction: computeMatchPrediction(item, curWeights),
            };
          });
          const sorted = sortMatchesByProbability(cleanAndDeduplicateMatches(updated));
          try {
            localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(sorted));
          } catch (e) { }
          return sorted;
        });

        setValidationTop10((prev) => {
          const updated = prev.map((item) => {
            const update = matchUpdateMap.get(item.id);
            if (update) {
              return {
                ...item,
                userFeedback: update.outcome,
                autoValidated: true,
                actualWinnerName: update.winnerName,
                finalScore: update.score,
                status: 'finished' as const,
                scheduledTime: update.score ? `Finalizado (${update.score})` : 'Finalizado',
                aiPrediction: computeMatchPrediction(item, curWeights),
              };
            }
            return {
              ...item,
              aiPrediction: computeMatchPrediction(item, curWeights),
            };
          });
          try {
            localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(updated));
          } catch (e) { }
          return updated;
        });

        const email = getSavedSyncKey();
        if (email) {
          (saveToCloud as any)(email, curWeights, curLogs, undefined, pushSettingsRef.current, curShadowBets).catch((e: unknown) =>
            console.warn('Auto cloud sync err', e)
          );
        }

        showToast(
          top5Count > 0
            ? `🤖 [Auto-Validación]: ${count} partido(s) validados (${top5Count} en Top 5). Modelo calibrado a Iteración #${curWeights.iterationsCount}.`
            : ` [Aprendizaje Global]: ${count} partido(s) del circuito validados. Modelo recalibrado a Iteración #${curWeights.iterationsCount}.`
        );
      }

      return count;
    },
    [pushSettings.soundEnabled, pushSettings.notifyOnFinish, showToast]
  );

  const lastEspnFetchMsRef = useRef<number>(0);

  const fetchLiveMatches = useCallback(
    async (force = false) => {
      setIsRefreshing(true);
      lastEspnFetchMsRef.current = Date.now();
      const activeWeights = weightsRef.current;
      let incomingMatches: TennisMatch[] = [];
      let incomingFinished: FinishedMatchResult[] = [];

      try {
        const res = await fetch(
          `/api/tennis/matches?forceRefresh=${force}&weights=${encodeURIComponent(
            JSON.stringify(activeWeights)
          )}`
        );
        if (res.ok) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const data = await res.json();
            if (data.matches && Array.isArray(data.matches) && data.matches.length > 0) {
              incomingMatches = data.matches;
            }
            if (data.finishedResults && Array.isArray(data.finishedResults)) {
              incomingFinished = data.finishedResults;
            }
          }
        }
      } catch (apiErr) {
        console.warn('Backend API unavailable, using direct client-side ESPN API:', apiErr);
      }

      if (incomingMatches.length === 0 || incomingFinished.length === 0) {
        try {
          const direct = await fetchUpcomingAndFinishedFromEspnDirect(activeWeights);
          if (incomingMatches.length === 0 && direct.matches && direct.matches.length > 0) {
            incomingMatches = direct.matches;
          }
          if (direct.finishedResults && direct.finishedResults.length > 0) {
            const seen = new Set(incomingFinished.map((f) => f.matchId || `${f.p1Name}_${f.p2Name}`));
            for (const f of direct.finishedResults) {
              const k = f.matchId || `${f.p1Name}_${f.p2Name}`;
              if (!seen.has(k)) {
                seen.add(k);
                incomingFinished.push(f);
              }
            }
          }
        } catch (directErr) {
          console.warn('Client-side ESPN fetch failed, falling back to local dataset:', directErr);
        }
      }

      if (incomingMatches.length === 0) {
        console.warn('No se encontraron partidos reales en ESPN. Limpiando expirados.');
        incomingMatches = [];
      }

      const cleanedIncoming = cleanAndDeduplicateMatches(incomingMatches);
      const sortedIncoming = sortMatchesByProbability(cleanedIncoming);
      const liveEspnIds = new Set(sortedIncoming.map((m) => m.id));
      const nowMs = Date.now();

      // Prune stale pending records from trackedPendingMatchesRef automatically
      let trackedChanged = false;
      trackedPendingMatchesRef.current.forEach((m, id) => {
        if (isMatchExpiredFromActiveFeed(m, nowMs, liveEspnIds)) {
          trackedPendingMatchesRef.current.delete(id);
          trackedChanged = true;
        }
      });
      if (trackedChanged && typeof window !== 'undefined') {
        try {
          localStorage.setItem(
            STORAGE_KEY_TRACKED_PENDING,
            JSON.stringify(Array.from(trackedPendingMatchesRef.current.values()))
          );
        } catch (e) { }
      }

      setMatches((current) => {
        const feedbackMap = new Map(current.map((c) => [c.id, c.userFeedback]));
        const currentMap = new Map(current.map((c) => [c.id, c]));

        const merged = sortedIncoming.map((m: TennisMatch) => {
          const prev = currentMap.get(m.id);
          return {
            ...m,
            userFeedback: feedbackMap.get(m.id) || m.userFeedback || 'pending',
            status: prev?.status === 'finished' ? ('finished' as const) : m.status,
            actualWinnerName: prev?.actualWinnerName || m.actualWinnerName,
            finalScore: prev?.finalScore || m.finalScore,
            aiPrediction: computeMatchPrediction(m, activeWeights),
          };
        });

        const recentlyFinished = current.filter(
          (c) =>
            (c.status === 'finished' || (c.userFeedback && c.userFeedback !== 'pending')) &&
            !merged.some((m) => m.id === c.id) &&
            !isMatchExpiredFromActiveFeed(c, nowMs, liveEspnIds)
        );

        const cleaned = pruneActiveMatches([...merged, ...recentlyFinished], liveEspnIds);
        const sorted = sortMatchesByProbability(cleaned);
        if (typeof window !== 'undefined') {
          localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(sorted));
        }
        return sorted;
      });

      setValidationTop10((prev) => {
        const completed = prev.filter(
          (m) => m.userFeedback && m.userFeedback !== 'pending' && m.id !== 'espn-184959'
        );

        const existingPending = prev.filter(
          (m) =>
            (!m.userFeedback || m.userFeedback === 'pending') &&
            m.id !== 'espn-184959' &&
            !isMatchExpiredFromActiveFeed(m, nowMs, liveEspnIds)
        );

        const updatedExistingPending = existingPending
          .map((p) => {
            const incoming = sortedIncoming.find((s) => s.id === p.id);
            if (incoming) {
              return {
                ...incoming,
                userFeedback: 'pending' as const,
                aiPrediction: computeMatchPrediction(incoming, activeWeights),
              };
            }
            return p;
          })
          .filter((p) => {
            if (sortedIncoming.length === 0) return !isMatchExpiredFromActiveFeed(p, nowMs);
            if (liveEspnIds.has(p.id) || p.isPostponed) return true;
            // Drop orphan pending items absent from ESPN whose scheduled time already passed
            const pTs = p.isoDate ? Date.parse(p.isoDate) : NaN;
            return isNaN(pTs) || pTs > nowMs - 2 * 60 * 60 * 1000;
          });

        const needed = Math.max(0, 5 - updatedExistingPending.length);
        const newCandidates = sortedIncoming
          .filter(
            (m) =>
              m.status !== 'finished' &&
              m.id !== 'espn-184959' &&
              !updatedExistingPending.some((e) => e.id === m.id) &&
              !completed.some((c) => c.id === m.id)
          )
          .slice(0, needed)
          .map((m) => ({
            ...m,
            userFeedback: 'pending' as const,
            aiPrediction: computeMatchPrediction(m, activeWeights),
          }));

        const combinedPending = [...updatedExistingPending, ...newCandidates].slice(0, 5);
        const combined = [...combinedPending, ...completed];
        if (typeof window !== 'undefined') {
          localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(combined));
        }
        return combined;
      });

      if (force && incomingMatches.length > 0) {
        showToast('Partidos actualizados con éxito desde ESPN.');
      }

      if (incomingFinished.length > 0 && pushSettingsRef.current.autoValidationEnabled !== false) {
        autoValidateWithResults(incomingFinished);
      }

      setIsRefreshing(false);
      return incomingFinished;
    },
    [autoValidateWithResults, showToast]
  );

  useEffect(() => {
    fetchLiveMatches(true);
  }, []);

  useEffect(() => {
    saveModelWeights(weights);
  }, [weights]);

  useEffect(() => {
    saveFeedbackLogs(feedbackLogs);
  }, [feedbackLogs]);

  useEffect(() => {
    if (matches.length > 0) {
      setValidationTop10((prev) => {
        const hasRealEspnMatches = matches.some((m) => m.id.startsWith('espn-'));
        const top5Source = sortMatchesByProbability(
          hasRealEspnMatches ? matches.filter((m) => m.id.startsWith('espn-')) : matches
        ).slice(0, 5);

        const map = new Map<string, TennisMatch>();

        prev.forEach((old) => {
          if (old.userFeedback && old.userFeedback !== 'pending') {
            map.set(old.id, {
              ...old,
              status: 'finished' as const,
              scheduledTime: old.finalScore ? `Finalizado (${old.finalScore})` : 'Finalizado',
            });
            return;
          }

          if (hasRealEspnMatches && old.id.startsWith('match-')) {
            return;
          }

          const n1 = (old.player1?.name || '').toLowerCase();
          const n2 = (old.player2?.name || '').toLowerCase();
          if (
            old.id === 'match-atp-04' ||
            old.id === 'match-atp-08' ||
            old.id === 'espn-184920' ||
            old.id === 'espn-184943' ||
            (n1.includes('goffin') && n2.includes('zverev')) ||
            (n2.includes('goffin') && n1.includes('zverev')) ||
            (n1.includes('shelton') && (n2.includes('baena') || n2.includes('carball'))) ||
            (n2.includes('shelton') && (n1.includes('baena') || n1.includes('carball'))) ||
            (n1.includes('shelton') && n2.includes('altmaier')) ||
            (n2.includes('shelton') && n1.includes('altmaier')) ||
            (n1.includes('shelton') && n2.includes('gea')) ||
            (n2.includes('shelton') && n1.includes('gea'))
          ) {
            return;
          }
          map.set(old.id, {
            ...old,
            aiPrediction: computeMatchPrediction(old, weights),
          });
        });

        top5Source.forEach((m) => {
          const n1 = (m.player1?.name || '').toLowerCase();
          const n2 = (m.player2?.name || '').toLowerCase();
          if (
            m.id === 'match-atp-04' ||
            m.id === 'match-atp-08' ||
            m.id === 'espn-184920' ||
            m.id === 'espn-184943' ||
            (n1.includes('goffin') && n2.includes('zverev')) ||
            (n2.includes('goffin') && n1.includes('zverev')) ||
            (n1.includes('shelton') && (n2.includes('baena') || n2.includes('carball'))) ||
            (n2.includes('shelton') && (n1.includes('baena') || n1.includes('carball'))) ||
            (n1.includes('shelton') && n2.includes('altmaier')) ||
            (n2.includes('shelton') && n1.includes('altmaier')) ||
            (n1.includes('shelton') && n2.includes('gea')) ||
            (n2.includes('shelton') && n1.includes('gea'))
          ) {
            return;
          }
          const existing = map.get(m.id);
          const fb = existing?.userFeedback || m.userFeedback || 'pending';
          const isDone = fb !== 'pending' || existing?.status === 'finished' || m.status === 'finished';
          map.set(m.id, {
            ...m,
            ...existing,
            userFeedback: fb,
            status: isDone ? ('finished' as const) : m.status,
            scheduledTime: isDone ? (existing?.finalScore ? `Finalizado (${existing.finalScore})` : 'Finalizado') : m.scheduledTime,
            actualWinnerName: existing?.actualWinnerName || m.actualWinnerName,
            finalScore: existing?.finalScore || m.finalScore,
            aiPrediction: computeMatchPrediction(m, weights),
          });
        });

        const dedupedAccumulated = cleanAndDeduplicateMatches(Array.from(map.values())).sort((a, b) => {
          if (a.userFeedback === 'pending' && b.userFeedback !== 'pending') return -1;
          if (a.userFeedback !== 'pending' && b.userFeedback === 'pending') return 1;
          return b.aiPrediction.winProbability - a.aiPrediction.winProbability;
        });

        const pendingOnes = dedupedAccumulated.filter((m) => m.userFeedback === 'pending').slice(0, 5);
        const completedOnes = dedupedAccumulated.filter((m) => m.userFeedback !== 'pending');
        const combined = [...pendingOnes, ...completedOnes];

        if (typeof window !== 'undefined') {
          localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(combined));
        }
        return combined;
      });
    }
  }, [matches, weights]);

  // Deprecated manual repair helper kept unnecessary by automatic pruning; removed from UI.

  const [isValidatingNow, setIsValidatingNow] = useState(false);

  const handleRunAutoValidationNow = useCallback(async () => {
    setIsValidatingNow(true);
    try {
      const prevLogCount = feedbackLogsRef.current.length;
      const finished = await fetchLiveMatches(true);
      const newLogCount = feedbackLogsRef.current.length;
      if (newLogCount === prevLogCount) {
        showToast('ESPN sincronizado. No hay nuevos partidos finalizados pendientes de registrar.');
      }
    } catch (e) {
      showToast('Error sincronizando resultados oficiales de ESPN.');
    } finally {
      setIsValidatingNow(false);
    }
  }, [fetchLiveMatches, showToast]);

  const handleClearCompletedValidation = useCallback(() => {
    setMatches((prev) => {
      const remaining = prev.filter((m) => !m.userFeedback || m.userFeedback === 'pending');
      try {
        localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(remaining));
      } catch (e) { }
      return remaining;
    });
    setValidationTop10((prev) => {
      const remaining = prev.filter((m) => !m.userFeedback || m.userFeedback === 'pending');
      try {
        localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(remaining));
      } catch (e) { }
      return remaining;
    });
    showToast('Partidos ya validados eliminados de la lista. Todos los pendientes se conservan.');
  }, [showToast]);

  const isScanningInjuriesRef = useRef<boolean>(false);
  const lastScanTimestampRef = useRef<number>(0);

  const [isScanningInjuries, setIsScanningInjuries] = useState(false);
  const [lastInjuryScanTime, setLastInjuryScanTime] = useState<string | null>(null);

  const scanInjuryNews = useCallback(
    async (force = false, currentMatchesList?: TennisMatch[]) => {
      const now = Date.now();
      if (!force && now - lastScanTimestampRef.current < 4 * 60 * 1000) {
        return;
      }
      if (isScanningInjuriesRef.current) return;

      const list = currentMatchesList || matchesRef.current;
      if (!list || list.length === 0) return;

      isScanningInjuriesRef.current = true;
      setIsScanningInjuries(true);
      const playerNames: string[] = [];
      list.slice(0, 10).forEach((m) => {
        playerNames.push(m.player1.name);
        playerNames.push(m.player2.name);
      });

      try {
        const res = await fetch('/api/tennis/scan-injury-news', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            players: Array.from(new Set(playerNames)),
            force,
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
          const text = await res.text().catch(() => '');
          throw new Error(`Escaneo médico no disponible en producción (HTTP ${res.status}): ${text.slice(0, 120)}`);
        }
        if (res.ok) {
          const data = await res.json();
          lastScanTimestampRef.current = Date.now();
          setLastInjuryScanTime(new Date().toLocaleTimeString());
          if (data.alerts && Array.isArray(data.alerts) && data.alerts.length > 0) {
            const map: Record<string, PlayerInjuryAlert> = {};
            data.alerts.forEach((alert: PlayerInjuryAlert) => {
              const key = alert.playerName.toLowerCase().replace(/[^a-z0-9]/g, '');
              map[key] = alert;
            });

            const currentWeights = weightsRef.current;
            setMatches((prev) =>
              prev.map((m) => {
                const p1Key = m.player1.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                const p2Key = m.player2.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                const matchedAlert = map[p1Key] || map[p2Key];
                if (matchedAlert) {
                  const updatedMatch = { ...m, injuryAlert: matchedAlert };
                  return {
                    ...updatedMatch,
                    aiPrediction: computeMatchPrediction(updatedMatch, currentWeights),
                  };
                }
                return m;
              })
            );

            if (force) {
              showToast(
                ` Búsqueda en Internet: ${data.alerts.length} reporte(s) médico(s) detectados y ponderados.`
              );
            }

            const currentPush = pushSettingsRef.current;
            if (currentPush.notifyOnInjuryAlert !== false && currentPush.enabled) {
              data.alerts.slice(0, 2).forEach((al: PlayerInjuryAlert) => {
                const key = `injury_${al.playerName}_${al.headline}`;
                if (!notifiedEventsRef.current.has(key)) {
                  notifiedEventsRef.current.add(key);
                  triggerNotification(
                    {
                      title: `🚨 Alerta Médica Detectada en Internet`,
                      body: `${al.playerName}: ${al.headline} (${al.details}). Probabilidad reducida -${al.impactPercentage}%.`,
                      icon: '/pwa-192x192.png',
                    },
                    { soundEnabled: currentPush.soundEnabled }
                  );
                }
              });
            }
          }
        } else {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData?.error || `Error en escaneo médico (HTTP ${res.status})`);
        }
      } catch (e) {
        console.warn('Could not scan injury news', e);
        if (force) {
          showToast(e instanceof Error ? e.message : 'No se pudo completar el escaneo médico.');
        }
      } finally {
        isScanningInjuriesRef.current = false;
        setIsScanningInjuries(false);
      }
    },
    [showToast]
  );

  const notifiedEventsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      const saved = localStorage.getItem('acepredict_notified_events_v2');
      if (saved) {
        notifiedEventsRef.current = new Set(JSON.parse(saved));
      }
    } catch (e) { }
  }, []);

  const evaluateAutomatedPushNotifications = useCallback(
    (matchesToCheck: TennisMatch[]) => {
      if (!pushSettings.enabled) return;
      const now = Date.now();
      const advanceMs = (pushSettings.advanceMinutes ?? 15) * 60 * 1000;

      matchesToCheck.forEach((m) => {
        const predWinner =
          m.aiPrediction.predictedWinnerId === m.player1.id
            ? m.player1.name
            : m.player2.name;

        const meetsConfidence =
          !pushSettings.highConfidenceOnly ||
          m.aiPrediction.winProbability >= (pushSettings.confidenceThreshold ?? 70);

        if (meetsConfidence) {
          const key = `pred_${m.id}_${m.aiPrediction.winProbability}`;
          if (!notifiedEventsRef.current.has(key)) {
            notifiedEventsRef.current.add(key);
            triggerNotification(
              {
                title: `🔥 Pronóstico Tenis (${m.aiPrediction.winProbability}%) • ${m.tournament}`,
                body: `${m.player1.shortName} vs ${m.player2.shortName}: Proyección para ${predWinner}. Pista ${m.surface}.`,
                icon: '/pwa-192x192.png',
              },
              { soundEnabled: pushSettings.soundEnabled }
            );
          }
        }

        if (pushSettings.matchStart && m.isoDate && m.status === 'scheduled') {
          const matchTime = new Date(m.isoDate).getTime();
          const diffMs = matchTime - now;
          if (diffMs > 0 && diffMs <= Math.max(advanceMs, 5 * 60 * 1000)) {
            const key = `start_${m.id}_${pushSettings.advanceMinutes}`;
            if (!notifiedEventsRef.current.has(key)) {
              notifiedEventsRef.current.add(key);
              triggerNotification(
                {
                  title: ` Partido Iniciando • ${m.tournament}`,
                  body: `${m.player1.name} vs ${m.player2.name} comienza ${(pushSettings.advanceMinutes ?? 15) === 0
                    ? 'ahora mismo'
                    : `en menos de ${pushSettings.advanceMinutes || 15} min`
                    } en ${m.court}.`,
                  icon: '/pwa-192x192.png',
                },
                { soundEnabled: pushSettings.soundEnabled }
              );
            }
          }
        }

        if (pushSettings.notifyOnLiveStart && m.status === 'live') {
          const key = `live_${m.id}`;
          if (!notifiedEventsRef.current.has(key)) {
            notifiedEventsRef.current.add(key);
            triggerNotification(
              {
                title: `🔴 ¡En Directo! • ${m.tournament}`,
                body: `${m.player1.shortName} vs ${m.player2.shortName}: Primer juego en marcha en ${m.court}.`,
                icon: '/pwa-192x192.png',
              },
              { soundEnabled: pushSettings.soundEnabled }
            );
          }
        }

        if (pushSettings.notifyOnCancellation && m.userFeedback === 'void') {
          const key = `cancel_${m.id}`;
          if (!notifiedEventsRef.current.has(key)) {
            notifiedEventsRef.current.add(key);
            triggerNotification(
              {
                title: `⚠️ Partido Anulado / Retiro por Lesión`,
                body: `${m.player1.name} vs ${m.player2.name}: Retiro registrado. Calificación como empate sin penalización.`,
                icon: '/pwa-192x192.png',
              },
              { soundEnabled: pushSettings.soundEnabled }
            );
          }
        }
      });

      try {
        localStorage.setItem(
          'acepredict_notified_events_v2',
          JSON.stringify(Array.from(notifiedEventsRef.current).slice(-200))
        );
      } catch (e) { }
    },
    [pushSettings]
  );

  const [countdownSeconds, setCountdownSeconds] = useState<number>(60);

  useEffect(() => {
    const timerInterval = setInterval(() => {
      setCountdownSeconds((prev) => (prev <= 0 ? 60 : prev - 1));
    }, 1000);

    return () => clearInterval(timerInterval);
  }, []);

  useEffect(() => {
    if (countdownSeconds === 0) {
      fetchLiveMatches(false);
    }
  }, [countdownSeconds, fetchLiveMatches]);

  // Automatic background resume sync when returning to the tab or regaining connection
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const triggerResumeSync = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (Date.now() - lastEspnFetchMsRef.current >= 55 * 1000) {
        fetchLiveMatches(false);
        fetchOddsForCurrentMatches(false);
      }
    };
    document.addEventListener('visibilitychange', triggerResumeSync);
    window.addEventListener('online', triggerResumeSync);
    return () => {
      document.removeEventListener('visibilitychange', triggerResumeSync);
      window.removeEventListener('online', triggerResumeSync);
    };
  }, [fetchLiveMatches, fetchOddsForCurrentMatches]);

  useEffect(() => {
    const initialTimer = setTimeout(() => {
      scanInjuryNews(false);
    }, 3000);

    const injuryInterval = setInterval(() => {
      scanInjuryNews(false);
    }, 1000 * 60 * 4);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(injuryInterval);
    };
  }, [scanInjuryNews]);

  useEffect(() => {
    if (matches.length > 0) {
      evaluateAutomatedPushNotifications(matches);
    }
  }, [matches, evaluateAutomatedPushNotifications]);

  const handleFeedback = useCallback(
    (targetMatch: TennisMatch, feedback: 'hit' | 'miss' | 'void') => {
      if (pushSettings.soundEnabled) {
        if (feedback === 'hit') {
          playSuccessChime();
          fireCelebration();
        } else if (feedback === 'miss') {
          playMissChime();
        }
      }

      const { updatedWeights, logEntry } = updateWeightsWithFeedback(
        weights,
        targetMatch,
        feedback
      );

      const isTop5 = validationTop10Ref.current.some((v) => v.id === targetMatch.id);
      logEntry.isTop5 = isTop5;
      logEntry.circuit = targetMatch.tour || (targetMatch.tournament?.toLowerCase().includes('wta') ? 'WTA' : 'ATP');
      logEntry.notes = `[${isTop5 ? 'Top 5' : 'Circuito'} • Validación Manual] ${logEntry.notes || ''}`;

      const nextLogs = [logEntry, ...feedbackLogs.filter((l) => l.matchId !== targetMatch.id)];
      setWeights(updatedWeights);
      setFeedbackLogs(nextLogs);
      saveFeedbackLogs(nextLogs);

      // Actualizar Modo Sombra manualmente
      const curShadowBets: ShadowBet[] = shadowBetsRef.current.map((bet: ShadowBet): ShadowBet => {
        if (bet.matchId === targetMatch.id && bet.status === 'pending') {
          const profit = computeBetProfit(bet, feedback);
          const status: ShadowBet['status'] = feedback === 'hit' ? 'won' : feedback === 'miss' ? 'lost' : 'void';
          return { ...bet, status, profit };
        }
        return bet;
      });
      setShadowBets(curShadowBets);
      shadowBetsRef.current = curShadowBets;

      let nextMatches: TennisMatch[] = [];
      setMatches((prev) => {
        const updated = prev.map((m) => {
          const isThis = m.id === targetMatch.id;
          const status = isThis ? feedback : m.userFeedback;
          const isDone = status && status !== 'pending';
          return {
            ...m,
            userFeedback: status,
            status: isDone ? ('finished' as const) : m.status,
            scheduledTime: isDone ? 'Finalizado' : m.scheduledTime,
            aiPrediction: computeMatchPrediction(m, updatedWeights),
          };
        });
        nextMatches = sortMatchesByProbability(updated);
        localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(nextMatches));
        return nextMatches;
      });

      setValidationTop10((prev) => {
        const updated = prev.map((m) => {
          const isThis = m.id === targetMatch.id;
          const status = isThis ? feedback : m.userFeedback;
          const isDone = status && status !== 'pending';
          return {
            ...m,
            userFeedback: status,
            status: isDone ? ('finished' as const) : m.status,
            scheduledTime: isDone ? 'Finalizado' : m.scheduledTime,
            aiPrediction: computeMatchPrediction(m, updatedWeights),
          };
        });
        localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(updated));
        return updated;
      });

      const email = getSavedSyncKey();
      if (email) {
        const feedbacksMap: Record<string, 'hit' | 'miss' | 'void' | 'pending'> = {};
        nextMatches.forEach((m) => {
          if (m.userFeedback && m.userFeedback !== 'pending') {
            feedbacksMap[m.id] = m.userFeedback;
          }
        });
        validationTop10.forEach((m) => {
          if (m.userFeedback && m.userFeedback !== 'pending') {
            feedbacksMap[m.id] = m.userFeedback;
          }
        });
        feedbacksMap[targetMatch.id] = feedback;
        (saveToCloud as any)(email, updatedWeights, nextLogs, feedbacksMap, pushSettingsRef.current, curShadowBets)
          .then(() => {
          })
          .catch((err: unknown) => {
            console.warn('Auto-save to cloud error:', err);
          });
      }

      showToast(
        feedback === 'hit'
          ? (email ? `✅ Acierto guardado en la nube (${email})` : 'Validación: Acierto registrado. Factores reforzados.')
          : feedback === 'void'
            ? (email ? `⚖️ Empate/Retiro guardado en la nube (${email})` : 'Validación: Empate / Retiro registrado (sin penalizar modelo).')
            : (email ? `✅ Fallo guardado en la nube (${email})` : 'Validación: Fallo registrado y pesos reajustados.')
      );
    },
    [weights, feedbackLogs, pushSettings.soundEnabled, showToast]
  );

  const handleResetFeedback = useCallback((targetMatch: TennisMatch) => {
    const nextLogs = feedbackLogsRef.current.filter((l) => l.matchId !== targetMatch.id);
    setFeedbackLogs(nextLogs);
    saveFeedbackLogs(nextLogs);

    const nextShadowBets = shadowBetsRef.current.map((bet: ShadowBet) =>
      bet.matchId === targetMatch.id ? { ...bet, status: 'pending' as const, profit: 0 } : bet
    );
    setShadowBets(nextShadowBets);
    shadowBetsRef.current = nextShadowBets;

    const restoreMatch = (m: TennisMatch): TennisMatch => {
      const restoredStatus: TennisMatch['status'] = m.liveScore
        ? 'live'
        : m.status === 'finished'
          ? 'scheduled'
          : m.status;
      return {
        ...m,
        userFeedback: 'pending' as const,
        status: restoredStatus,
        autoValidated: false,
        actualWinnerName: undefined,
        finalScore: undefined,
      };
    };

    let nextMatches: TennisMatch[] = [];
    setMatches((prev) => {
      const updated = prev.map((m) => (m.id === targetMatch.id ? restoreMatch(m) : m));
      nextMatches = updated;
      localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(updated));
      return updated;
    });
    setValidationTop10((prev) => {
      const updated = prev.map((m) => (m.id === targetMatch.id ? restoreMatch(m) : m));
      localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(updated));
      return updated;
    });
    const email = getSavedSyncKey();
    if (email) {
      const feedbacksMap: Record<string, 'hit' | 'miss' | 'void' | 'pending'> = {};
      nextMatches.forEach((m) => {
        if (m.userFeedback && m.userFeedback !== 'pending') {
          feedbacksMap[m.id] = m.userFeedback;
        }
      });
      feedbacksMap[targetMatch.id] = 'pending';
      (saveToCloud as any)(email, weightsRef.current, nextLogs, feedbacksMap, pushSettingsRef.current, nextShadowBets).catch(() => { });
    }
  }, []);

  const handleResetWeights = useCallback(() => {
    setWeights(DEFAULT_MODEL_WEIGHTS);
    saveModelWeights(DEFAULT_MODEL_WEIGHTS);
    setMatches((prev) => {
      const recomputed = prev.map((m) => ({
        ...m,
        aiPrediction: computeMatchPrediction(m, DEFAULT_MODEL_WEIGHTS),
      }));
      return sortMatchesByProbability(recomputed);
    });
    setValidationTop10((prev) => {
      const recomputed = prev.map((m) => ({
        ...m,
        aiPrediction: computeMatchPrediction(m, DEFAULT_MODEL_WEIGHTS),
      }));
      return sortMatchesByProbability(recomputed);
    });
    const email = getSavedSyncKey();
    if (email) {
      (saveToCloud as any)(email, DEFAULT_MODEL_WEIGHTS, feedbackLogsRef.current, undefined, pushSettingsRef.current, shadowBetsRef.current).catch(() => { });
    }
    showToast('Pesos restablecidos y guardados en Upstash.');
  }, [showToast]);

  const handleClearHistory = useCallback(() => {
    setFeedbackLogs([]);
    setWeights(DEFAULT_MODEL_WEIGHTS);
    saveFeedbackLogs([]);
    saveModelWeights(DEFAULT_MODEL_WEIGHTS);
    setMatches((prev) =>
      prev.map((m) => ({
        ...m,
        userFeedback: 'pending' as const,
        aiPrediction: computeMatchPrediction(m, DEFAULT_MODEL_WEIGHTS),
      }))
    );
    setValidationTop10((prev) =>
      prev.map((m) => ({
        ...m,
        userFeedback: 'pending' as const,
        aiPrediction: computeMatchPrediction(m, DEFAULT_MODEL_WEIGHTS),
      }))
    );
    const email = getSavedSyncKey();
    if (email) {
      (saveToCloud as any)(email, DEFAULT_MODEL_WEIGHTS, [], {}, pushSettingsRef.current, shadowBetsRef.current).catch(() => { });
    }
    showToast('Historial reiniciado y actualizado en Upstash.');
  }, [showToast]);

  const handleImportCalibration = useCallback(
    (data: { weights: ModelWeights; logs: FeedbackLogEntry[] }) => {
      setWeights(data.weights);
      setFeedbackLogs(data.logs);
      saveModelWeights(data.weights);
      saveFeedbackLogs(data.logs);

      setMatches((prev) => {
        const recomputed = prev.map((m) => ({
          ...m,
          aiPrediction: computeMatchPrediction(m, data.weights),
        }));
        const sorted = sortMatchesByProbability(recomputed);
        localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(sorted));
        return sorted;
      });

      setValidationTop10((prev) => {
        const recomputed = prev.map((m) => ({
          ...m,
          aiPrediction: computeMatchPrediction(m, data.weights),
        }));
        return sortMatchesByProbability(recomputed);
      });

      const email = getSavedSyncKey();
      if (email) {
        (saveToCloud as any)(email, data.weights, data.logs, undefined, pushSettingsRef.current, shadowBetsRef.current).catch(() => { });
      }

      showToast(`Calibración importada y respaldada en Upstash (${data.logs.length} pronósticos).`);
    },
    [showToast]
  );

  const handleRestoreFromCloud = useCallback(
    (
      restoredWeights: ModelWeights,
      restoredLogs: FeedbackLogEntry[],
      restoredMatchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>,
      restoredPushSettings?: PushNotificationSettings,
      restoredShadowBets?: ShadowBet[],
      restoredSettings?: {
        bankroll?: number;
        riskSettings?: RiskProfileSettings;
        semaphoreThresholds?: SemaphoreThresholds;
        oddsApiKey?: string;
        shadowBets?: ShadowBet[];
      }
    ) => {
      const safeRestored = stabilizeModelWeights(restoredWeights);
      setWeights(safeRestored);
      setFeedbackLogs(restoredLogs);
      saveModelWeights(safeRestored);
      saveFeedbackLogs(restoredLogs);

      if (restoredPushSettings) {
        setPushSettings((prev) => {
          const merged = { ...prev, ...restoredPushSettings };
          try {
            localStorage.setItem(STORAGE_KEY_PUSH_SETTINGS, JSON.stringify(merged));
            localStorage.setItem(STORAGE_KEY_PUSH_FALLBACK, JSON.stringify(merged));
          } catch (e) { }
          return merged;
        });
      }

      const incomingShadowBets = restoredSettings?.shadowBets ?? restoredShadowBets;
      if (incomingShadowBets) {
        const mergedShadow = mergeShadowBets(shadowBetsRef.current, incomingShadowBets);
        setShadowBets(mergedShadow);
        shadowBetsRef.current = mergedShadow;
      }

      if (typeof restoredSettings?.bankroll === 'number' && restoredSettings.bankroll > 0) {
        setBankroll(restoredSettings.bankroll);
        saveBankroll(restoredSettings.bankroll);
      }
      if (restoredSettings?.riskSettings) {
        setRiskSettings(restoredSettings.riskSettings);
        saveRiskProfileSettings(restoredSettings.riskSettings);
      }
      if (restoredSettings?.semaphoreThresholds) {
        setSemaphoreThresholds(restoredSettings.semaphoreThresholds);
        saveSemaphoreThresholds(restoredSettings.semaphoreThresholds);
      }
      if (typeof restoredSettings?.oddsApiKey === 'string' && restoredSettings.oddsApiKey.trim()) {
        const cleanKey = restoredSettings.oddsApiKey.trim();
        setOddsApiKey(cleanKey);
        saveOddsApiKey(cleanKey);
      }

      setMatches((current) => {
        const recomputed = current.map((m) => {
          const feedback = restoredMatchFeedbacks?.[m.id] || m.userFeedback;
          return {
            ...m,
            userFeedback: feedback,
            aiPrediction: computeMatchPrediction(m, safeRestored),
          };
        });
        const cleaned = pruneActiveMatches(recomputed);
        const sorted = sortMatchesByProbability(cleaned);
        if (typeof window !== 'undefined') {
          localStorage.setItem(STORAGE_KEY_MATCHES, JSON.stringify(sorted));
        }
        return sorted;
      });

      setValidationTop10((current) => {
        const recomputed = current.map((m) => {
          const feedback = restoredMatchFeedbacks?.[m.id] || m.userFeedback;
          return {
            ...m,
            userFeedback: feedback,
            aiPrediction: computeMatchPrediction(m, safeRestored),
          };
        });
        const pending = recomputed.filter((m) => m.userFeedback === 'pending');
        const completed = recomputed.filter((m) => m.userFeedback !== 'pending');
        const sortedPending = sortMatchesByProbability(cleanAndDeduplicateMatches(pending)).slice(0, 5);
        const combined = [...sortedPending, ...completed];
        if (typeof window !== 'undefined') {
          localStorage.setItem(STORAGE_KEY_TOP10_VALIDATION, JSON.stringify(combined));
        }
        return combined;
      });

      showToast(`¡Modelo calibrado (#${restoredWeights.iterationsCount || 0}) y ${restoredLogs.length} diagnósticos aplicados!`);
    },
    [showToast]
  );

  const handleUpdateLearningRate = useCallback((lr: number) => {
    setWeights((prev) => {
      const updated = { ...prev, learningRate: lr };
      saveModelWeights(updated);
      const email = getSavedSyncKey();
      if (email) {
        (saveToCloud as any)(email, updated, feedbackLogsRef.current, undefined, pushSettingsRef.current, shadowBetsRef.current).catch(() => { });
      }
      return updated;
    });
  }, []);

  const totalFeedbackCount = feedbackLogs.length;
  const totalHits = feedbackLogs.filter((l) => l.outcome === 'hit').length;
  const totalMisses = feedbackLogs.filter((l) => l.outcome === 'miss').length;
  const accuracyRate =
    totalFeedbackCount > 0
      ? Math.round((totalHits / totalFeedbackCount) * 100)
      : 0;

  const atpCount = useMemo(
    () => matches.filter((m) => getMatchCircuit(m) === 'ATP').length,
    [matches]
  );
  const wtaCount = useMemo(
    () => matches.filter((m) => getMatchCircuit(m) === 'WTA').length,
    [matches]
  );

  const matchFeedbacks = useMemo(() => {
    const map: Record<string, 'hit' | 'miss' | 'void' | 'pending'> = {};
    matches.forEach((m) => {
      if (m.userFeedback) map[m.id] = m.userFeedback;
    });
    validationTop10.forEach((m) => {
      if (m.userFeedback) map[m.id] = m.userFeedback;
    });
    return map;
  }, [matches, validationTop10]);

  const circuitFilteredMatches = useMemo(() => {
    return matches.filter((m) => {
      const circuit = getMatchCircuit(m);
      if (circuitFilter === 'atp' && circuit !== 'ATP') return false;
      if (circuitFilter === 'wta' && circuit !== 'WTA') return false;
      return true;
    });
  }, [matches, circuitFilter]);

  const allEvaluatedSortedMatches = useMemo(() => {
    const evaluated = circuitFilteredMatches.map((m) => {
      const feedback = matchFeedbacks[m.id] || m.userFeedback;
      const prediction = m.aiPrediction || computeMatchPrediction(m, weights);
      return {
        ...m,
        userFeedback: feedback,
        aiPrediction: prediction,
      };
    });
    return sortMatchesByProbability(evaluated);
  }, [circuitFilteredMatches, matchFeedbacks, weights]);

  const top5EvaluatedMatches = useMemo(() => {
    const actionable = allEvaluatedSortedMatches.filter((m) => m.status !== 'finished');
    return actionable.slice(0, 5);
  }, [allEvaluatedSortedMatches]);

  const completedMatchesCount = useMemo(() => {
    return matches.filter(
      (m) => (matchFeedbacks[m.id] || m.userFeedback) && (matchFeedbacks[m.id] || m.userFeedback) !== 'pending'
    ).length;
  }, [matches, matchFeedbacks]);

  const filteredMatches = useMemo(() => {
    if (filterCategory === 'top5') {
      return top5EvaluatedMatches;
    }

    if (filterCategory === 'pending') {
      if (validationSubFilter === 'completed') {
        const completed = matches.filter(
          (m) => (matchFeedbacks[m.id] || m.userFeedback) && (matchFeedbacks[m.id] || m.userFeedback) !== 'pending'
        );
        return sortMatchesByProbability(completed);
      }
      return top5EvaluatedMatches;
    }

    if (filterCategory === 'live') {
      const live = allEvaluatedSortedMatches.filter((m) => m.status === 'live');
      return sortMatchesByProbability(live);
    }

    return allEvaluatedSortedMatches;
  }, [allEvaluatedSortedMatches, top5EvaluatedMatches, filterCategory, validationSubFilter, matches, matchFeedbacks]);

  const activeGreenPicksSnapshot = useMemo(() => {
    const picks: any[] = [];
    top5EvaluatedMatches.forEach((m) => {
      if (m.status === 'finished') return;
      const odds = oddsMap.get(m.id) || getOrCreateMatchOdds(m, oddsMap, bankroll, riskSettings, semaphoreThresholds);
      const sched = getMatchScheduleInfo(m.isoDate, m.scheduledTime || 'Hoy');
      const baseTime = `${sched.day} • ${sched.localTime} (Tu hora local)`;
      const matchTime =
        m.status === 'live'
          ? `🔴 EN DIRECTO • ${baseTime}`
          : sched.countdown
            ? `${baseTime} • ${sched.countdown}`
            : baseTime;
      const riskLabel = riskSettings.activeMode === 'favoritos_seguros' ? 'Favoritos Seguros' : 'Value Puro';

      [odds.bestOptionP1, odds.bestOptionP2].forEach((opt) => {
        if (opt && opt.status === 'APOSTAR') {
          picks.push({
            matchId: m.id,
            tournament: m.tournament,
            matchTime,
            playerName: opt.playerName,
            opponentName: opt.opponentName,
            bookmaker: opt.bookmaker,
            odd: opt.odd,
            appProb: opt.appProb,
            edge: opt.edge,
            kellyUnits: opt.kellyStakeUnits,
            kellyPercent: opt.kellyStakePercent,
            isDoubleSignal: opt.isDoubleSignal,
            riskMode: riskLabel,
          });
        }
      });
    });
    return picks.sort((a, b) => b.edge - a.edge);
  }, [top5EvaluatedMatches, oddsMap, bankroll, riskSettings, semaphoreThresholds]);

  const qualifyingBetsCount = activeGreenPicksSnapshot.length;

  const lastSyncedGreenSignatureRef = useRef<string>('');
  useEffect(() => {
    if (!isCloudLoadedRef.current) return;
    if (top5EvaluatedMatches.length === 0) return;
    const actionableCount = top5EvaluatedMatches.filter((m) => m.status !== 'finished').length;
    const sig = JSON.stringify({
      picks: activeGreenPicksSnapshot.map((p) => `${p.matchId}_${p.playerName}_${p.odd}_${p.edge}_${p.riskMode}`),
      count: actionableCount,
      mode: riskSettings.activeMode,
      greenEdge: semaphoreThresholds.greenEdge,
      bankroll,
    });
    if (sig === lastSyncedGreenSignatureRef.current) return;
    lastSyncedGreenSignatureRef.current = sig;

    const email = getSavedSyncKey() || 'd.fabitto@gmail.com';
    saveToCloud(
      email,
      weightsRef.current,
      feedbackLogsRef.current,
      undefined,
      pushSettingsRef.current,
      shadowBetsRef.current,
      activeGreenPicksSnapshot,
      actionableCount
    ).catch(() => { });
  }, [activeGreenPicksSnapshot, top5EvaluatedMatches, riskSettings, semaphoreThresholds, bankroll]);

  const displayedMatches = useMemo(() => {
    if (oddsStatusFilter === 'all') return filteredMatches;

    return filteredMatches.filter((match) => {
      const odds = oddsMap.get(match.id) || getOrCreateMatchOdds(match, oddsMap, bankroll, riskSettings, semaphoreThresholds);
      if (!odds) return false;

      if (oddsStatusFilter === 'double_signal') {
        return odds.bestOptionP1.isDoubleSignal || odds.bestOptionP2.isDoubleSignal;
      }
      if (oddsStatusFilter === 'apostar') {
        return odds.bestOptionP1.status === 'APOSTAR' || odds.bestOptionP2.status === 'APOSTAR';
      }
      if (oddsStatusFilter === 'dudoso') {
        return odds.bestOptionP1.status === 'DUDOSO' || odds.bestOptionP2.status === 'DUDOSO';
      }
      if (oddsStatusFilter === 'no_apostar') {
        return odds.bestOptionP1.status === 'NO_APOSTAR' && odds.bestOptionP2.status === 'NO_APOSTAR';
      }
      return true;
    });
  }, [filteredMatches, oddsStatusFilter, oddsMap, bankroll, riskSettings, semaphoreThresholds]);

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors antialiased">
        {pushBanner && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[94%] max-w-md bg-slate-900/95 dark:bg-slate-900/95 text-white p-3.5 rounded-2xl shadow-2xl border border-emerald-500/40 backdrop-blur-md animate-in slide-in-from-top duration-300 flex items-start space-x-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500 flex items-center justify-center text-white shrink-0 shadow-xs font-bold text-base">

            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-xs text-emerald-400 truncate">
                  {pushBanner.title}
                </span>
                <span className="text-[10px] text-slate-400">Ahora</span>
              </div>
              <p className="text-xs text-slate-200 mt-0.5 line-clamp-2">
                {pushBanner.body}
              </p>
            </div>
            <button
              onClick={() => setPushBanner(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {toastMessage && (
          <div className="fixed bottom-4 right-4 z-50 bg-slate-900 dark:bg-[#111827] text-white px-3.5 py-2.5 rounded-lg shadow-xl border border-slate-700 text-xs font-medium flex items-center space-x-2 animate-fade-in max-w-sm">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}

        <OfflineIndicator />

        <Header
          isDark={isDark}
          onToggleTheme={() => setIsDark(!isDark)}
          onOpenNotifications={() => setIsPushOpen(true)}
          onOpenSimulator={() => setIsSimulatorOpen(true)}
          onOpenHistory={() => setIsHistoryOpen(true)}
          onOpenCloudSync={() => setIsCloudSyncOpen(true)}
          onRefreshData={() => fetchLiveMatches(true)}
          isRefreshing={isRefreshing}
          accuracyRate={accuracyRate}
          totalCalibrations={totalFeedbackCount}
          activeSyncEmail={activeSyncEmail}
          lastSyncedAt={lastSyncedAt}
        />
        {/* CONTADOR DÍAS HASTA REINICIO API (solo cuando la cuota está agotada) */}
        {typeof window !== 'undefined' &&
          (() => {
            const firstEntry = oddsMap.values().next().value;
            const isQuotaExhausted =
              firstEntry?.requestsRemaining === 0 ||
              Boolean(
                firstEntry?.blockedReason &&
                  /agotad|cuota|429|402|sin cr[eé]ditos/i.test(firstEntry.blockedReason)
              );
            if (!isQuotaExhausted) return null;
            return (
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-500/30 rounded-xl p-2.5 mb-3 flex items-center justify-between text-xs text-slate-800 dark:text-blue-200 mx-auto max-w-5xl px-3 sm:px-6 shadow-sm">
                <div className="flex items-center space-x-2">
                  <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="font-bold">Reinicio The Odds API:</span>
                  <span className="text-slate-900 dark:text-white font-mono bg-blue-100 dark:bg-blue-950/50 px-2 py-0.5 rounded border border-blue-200 dark:border-blue-500/30">
                    {(() => {
                      const now = new Date();
                      const currentDay = now.getDate();

                      let diffDays;
                      if (currentDay === 1) {
                        diffDays = 0; // Hoy es día 1
                      } else {
                        const nextFirstDay = new Date(now.getFullYear(), now.getMonth() + 1, 1);
                        const diffTime = nextFirstDay.getTime() - now.getTime();
                        diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                      }

                      return diffDays === 0 ? 'Hoy' : `${diffDays} días`;
                    })()}
                  </span>
                </div>
                <span className="text-[10px] text-blue-600 dark:text-blue-400 hidden sm:inline opacity-80">
                  Las cuotas reales volverán automáticamente
                </span>
              </div>
            );
          })()}
        <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4">
          <SupervisedCalibrationBanner
            weights={weights}
            onResetWeights={handleResetWeights}
            accuracyRate={accuracyRate}
            totalHits={totalHits}
            totalMisses={totalMisses}
            onUpdateLearningRate={handleUpdateLearningRate}
            onExportJSON={() => exportCalibrationJSON(weights, feedbackLogs, accuracyRate)}
            onOpenHistory={() => setIsHistoryOpen(true)}
            onOpenCloudSync={() => setIsCloudSyncOpen(true)}
            lastSyncedAt={lastSyncedAt}
          />

          <div className="bg-slate-900 text-white rounded-xl p-2.5 mb-3 flex flex-wrap items-center justify-between text-xs border border-emerald-500/30 shadow-xs gap-2">
            <div className="flex items-center space-x-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
              <span className="font-bold text-white">
                Actualización en Vivo (Cada 1 Min):
              </span>
              <span className="text-emerald-400 font-mono text-[11px] bg-slate-800 px-2 py-0.5 rounded border border-emerald-500/30">
                Próxima en {countdownSeconds}s
              </span>
              <span className="hidden sm:inline text-slate-400 text-[11px]">
                • ESPN Oficial + Monitor Médico y Físico Oficial ATP/WTA
              </span>
            </div>

            <div className="flex items-center space-x-2">
              <span className="hidden sm:inline-flex items-center space-x-1 text-[10px] text-emerald-400 bg-emerald-950/60 border border-emerald-500/30 px-2 py-0.5 rounded-md font-mono">
                <Sparkles className="w-2.5 h-2.5 text-emerald-400" />
                <span>Rastreo Automático del Circuito Activo (Sin IA)</span>
              </span>

              <button
                onClick={() => scanInjuryNews(true)}
                disabled={isScanningInjuries}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-emerald-400 border border-emerald-500/30 flex items-center space-x-1.5 transition active:scale-95 disabled:opacity-50"
                title="El sistema rastrea automáticamente los reportes médicos oficiales del circuito. Pulsa aquí si deseas forzar la verificación en este momento."
              >
                <Sparkles className={`w-3 h-3 ${isScanningInjuries ? 'animate-spin' : ''}`} />
                <span>{isScanningInjuries ? 'Verificando circuito...' : 'Verificar Físico Ahora'}</span>
              </button>

              {lastInjuryScanTime && (
                <span className="text-[10px] text-slate-400 hidden md:inline font-mono">
                  Auto: {lastInjuryScanTime}
                </span>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 mb-3 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center space-x-1.5 overflow-x-auto pb-0.5 sm:pb-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mr-1 hidden xs:inline">
                  Circuito:
                </span>
                <button
                  onClick={() => setCircuitFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shrink-0 flex items-center space-x-1.5 ${circuitFilter === 'all'
                    ? 'bg-slate-900 text-white dark:bg-emerald-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  <span>Todos los Partidos</span>
                </button>

                <button
                  onClick={() => setCircuitFilter('atp')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shrink-0 flex items-center space-x-1.5 ${circuitFilter === 'atp'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                >
                  <span className="w-2 h-2 rounded-full bg-blue-400" />
                  <span>ATP Masculino ({atpCount})</span>
                </button>

                <button
                  onClick={() => setCircuitFilter('wta')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shrink-0 flex items-center space-x-1.5 ${circuitFilter === 'wta'
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                >
                  <span className="w-2 h-2 rounded-full bg-purple-400" />
                  <span>WTA Femenino ({wtaCount})</span>
                </button>
              </div>

              <div className="flex items-center space-x-1 text-[11px] font-semibold overflow-x-auto self-start sm:self-auto">
                <button
                  onClick={() => {
                    setFilterCategory('top5');
                    setOddsStatusFilter('all');
                  }}
                  className={`px-2.5 py-1 rounded-md transition shrink-0 flex items-center space-x-1 ${filterCategory === 'top5'
                    ? 'bg-indigo-600 text-white shadow-xs font-bold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  title="Los 5 mejores pronósticos con mayor probabilidad y fiabilidad de la jornada"
                >
                  <span>Top 5 (Mejores)</span>
                </button>
                <button
                  onClick={() => {
                    setFilterCategory('all');
                    setOddsStatusFilter('all');
                  }}
                  className={`px-2.5 py-1 rounded-md transition shrink-0 ${filterCategory === 'all'
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white font-bold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  title="Todos los partidos que predice el modelo en el circuito (el modelo aprende de cada uno)"
                >
                  Todos ({circuitFilteredMatches.length})
                </button>
                <button
                  onClick={() => {
                    setFilterCategory('live');
                    setOddsStatusFilter('all');
                  }}
                  className={`px-2.5 py-1 rounded-md transition shrink-0 ${filterCategory === 'live'
                    ? 'bg-rose-500 text-white font-bold'
                    : 'text-slate-500 hover:text-rose-500'
                    }`}
                  title="Partidos en directo ordenados por mayor probabilidad"
                >
                  En Directo ({circuitFilteredMatches.filter((m) => m.status === 'live').length})
                </button>
                <button
                  onClick={() => {
                    setFilterCategory('pending');
                    setOddsStatusFilter('all');
                  }}
                  className={`px-2.5 py-1 rounded-md transition shrink-0 flex items-center space-x-1.5 ${filterCategory === 'pending'
                    ? 'bg-emerald-600 text-white shadow-xs font-bold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  title="Top 5 mejores partidos evaluados automáticamente para apuestas recomendadas y validación"
                >
                  <span>Por Validar (Top 5)</span>
                  {top5EvaluatedMatches.filter((m) => !m.userFeedback || m.userFeedback === 'pending').length > 0 && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
                  )}
                </button>

                <button
                  onClick={() => setIsShadowOpen(true)}
                  className="px-2.5 py-1 rounded-md transition shrink-0 flex items-center space-x-1 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 font-bold border border-indigo-200 dark:border-indigo-800"
                  title="Abrir Modo Sombra (Simulación de Banca y Rentabilidad)"
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Modo Sombra</span>
                </button>

              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-3 px-1">
            <div className="flex items-center space-x-1">
              <Clock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>
                {filterCategory === 'pending'
                  ? '⭐ Top 5 Oficial: Los 5 mejores partidos evaluados automáticamente para apuestas y validación'
                  : filterCategory === 'top5'
                    ? '⭐ Top 5: Los 5 pronósticos de mayor probabilidad y confianza analítica'
                    : filterCategory === 'live'
                      ? '🔴 En Directo: Partidos actualmente en juego ordenados de mejor a peor probabilidad'
                      : `📋 Todos los Partidos (${circuitFilteredMatches.length}): Mostrando todos los partidos del circuito ordenados de mejor a peor (mayor a menor probabilidad)`}
              </span>
            </div>
            <span className="hidden sm:inline text-slate-400 font-mono">
              {circuitFilter === 'all'
                ? 'Circuito Mixto (ATP + WTA)'
                : circuitFilter === 'atp'
                  ? 'Circuito ATP Masculino'
                  : 'Circuito WTA Femenino'}
            </span>
          </div>

          {filterCategory === 'pending' && (
            <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 rounded-xl p-3 sm:p-4 mb-3 text-xs text-emerald-900 dark:text-emerald-200 flex flex-col gap-3 shadow-xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      <strong>{validationSubFilter === 'completed' ? 'Historial Completo de Validados:' : 'Top 5 Evaluado para Validación:'}</strong>{' '}
                      {validationSubFilter === 'completed'
                        ? 'Registro permanente de todos los pronósticos concluidos con indicación de acierto o fallo.'
                        : 'Los 5 mejores partidos del circuito evaluados automáticamente por el algoritmo.'}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {validationSubFilter === 'completed'
                      ? 'Cada partido validado actualiza las ponderaciones matemáticas mediante regresión supervisada y se respalda en tu cuenta.'
                      : 'Al concluir en ESPN, el algoritmo evalúa los resultados y calibra los pesos en tiempo real.'}
                  </p>
                </div>

                <div className="flex items-center space-x-1.5 shrink-0 flex-wrap gap-y-1">
                  <button
                    onClick={() => setValidationSubFilter('pending')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${validationSubFilter === 'pending'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50'
                      }`}
                  >
                    Top 5 Evaluados ({top5EvaluatedMatches.length})
                  </button>
                  <button
                    onClick={() => setValidationSubFilter('completed')}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${validationSubFilter === 'completed'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50'
                      }`}
                  >
                    Historial Validados ({completedMatchesCount})
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-200/60 dark:border-emerald-800/60">
                <div className="flex items-center space-x-2 flex-wrap gap-y-1 text-[11px]">
                  {validationSubFilter === 'completed' ? (
                    <div className="flex items-center space-x-2 flex-wrap font-mono">
                      <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-bold">
                        Aciertos: {matches.filter((m) => (matchFeedbacks[m.id] || m.userFeedback) === 'hit').length}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-300 font-bold">
                        Fallos: {matches.filter((m) => (matchFeedbacks[m.id] || m.userFeedback) === 'miss').length}
                      </span>
                      {matches.filter((m) => (matchFeedbacks[m.id] || m.userFeedback) === 'void').length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                          Retiros: {matches.filter((m) => (matchFeedbacks[m.id] || m.userFeedback) === 'void').length}
                        </span>
                      )}
                      <span className="text-slate-600 dark:text-slate-400">
                        Total histórico: <strong>{completedMatchesCount}</strong> partidos
                      </span>
                    </div>
                  ) : (
                    <span className="text-emerald-800 dark:text-emerald-300 font-medium">
                      Mostrando estrictamente los 5 mejores partidos evaluados automáticamente por el modelo
                    </span>
                  )}
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    onClick={handleRunAutoValidationNow}
                    disabled={isValidatingNow}
                    className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs transition flex items-center space-x-1 disabled:opacity-50"
                    title="Auto-validación activa cada 60s; pulsa si deseas verificar resultados ahora mismo"
                  >
                    <Bot className={`w-3.5 h-3.5 ${isValidatingNow ? 'animate-spin' : ''}`} />
                    <span>{isValidatingNow ? 'Verificando...' : 'Auto-Validar ESPN'}</span>
                  </button>

                  {validationSubFilter === 'completed' && completedMatchesCount > 0 && (
                    <button
                      onClick={handleClearCompletedValidation}
                      className="px-2 py-1 rounded-md text-[11px] font-bold bg-slate-200 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950 text-slate-700 dark:text-slate-300 hover:text-rose-600 transition flex items-center space-x-1"
                      title="Reiniciar el historial de partidos validados"
                    >
                      <Trash2 className="w-3 h-3 text-rose-500" />
                      <span className="hidden sm:inline">Reiniciar Historial</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {(filterCategory === 'pending' || filterCategory === 'all' || filterCategory === 'top5') && (
            <RiskProfileManager
              riskSettings={riskSettings}
              semaphoreThresholds={semaphoreThresholds}
              onUpdateRiskSettings={handleUpdateRiskSettings}
              onUpdateSemaphoreThresholds={handleUpdateSemaphoreThresholds}
              qualifyingBetsCount={qualifyingBetsCount}
            />
          )}

          {/* CONFIGURACIÓN DE API KEY Y CRÉDITOS - SIEMPRE VISIBLE */}
          <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl p-3 mb-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex-1 w-full">
              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1 flex items-center gap-1">
                <Key className="w-3 h-3" /> The Odds API Key
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={oddsApiKey}
                  onChange={(e) => handleOddsApiKeyChange(e.target.value, false)}
                  placeholder="Pega tu API Key aquí..."
                  className="flex-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-emerald-500 outline-none transition"
                />
                <button
                  onClick={() => fetchOddsForCurrentMatches(true)}
                  disabled={isLoadingOdds}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition disabled:opacity-50 flex items-center gap-1"
                >
                  {isLoadingOdds ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  <span>Actualizar</span>
                </button>
              </div>
            </div>

            {/* MOSTRAR CRÉDITOS DISPONIBLES */}
            {oddsMap.size > 0 && (
              <div className="flex flex-col items-end min-w-[100px]">
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase">Créditos API</span>
                <div className={`text-sm font-mono font-bold ${(oddsMap.values().next().value?.requestsRemaining ?? 0) < 100
                  ? 'text-red-500'
                  : 'text-emerald-500'
                  }`}>
                  {oddsMap.values().next().value?.requestsRemaining ?? '---'}
                </div>
                <span className="text-[9px] text-slate-400">
                  {oddsMap.values().next().value?.requestsRemaining === null ? 'Sin conexión' : 'restantes'}
                </span>
              </div>
            )}
          </div>

          {(filterCategory === 'pending' || filterCategory === 'all' || filterCategory === 'top5') && (
            (() => {
              const values = Array.from(oddsMap.values());
              const hasRealOdds = values.some((odd) => odd.isLiveApi);
              const hasExternalFallback = values.some(
                (odd) => odd.oddsSource === 'fallback_1' || odd.oddsSource === 'fallback_2'
              );
              const firstEntry = values[0];
              const rem = firstEntry?.requestsRemaining;
              const bannerMessage = firstEntry?.blockedReason
                ? firstEntry.blockedReason
                : rem === 0
                  ? 'The Odds API agotada hasta el día 1 del próximo mes.'
                  : 'The Odds API sin cuotas activas para estos partidos en este momento.';

              return (
                <>
                  {!hasRealOdds && oddsMap.size > 0 && (
                    <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-3 mb-3 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 text-left">
                        <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                        <p className="text-xs text-amber-800 dark:text-amber-200">
                          <strong>Modo Respaldo Activo:</strong> {bannerMessage}{' '}
                          {hasExternalFallback
                            ? 'Mostrando cuotas de respaldo externas y cuotas estimadas del modelo.'
                            : 'Mostrando cuotas estimadas del modelo (1 / probabilidad).'}
                        </p>
                      </div>
                    </div>
                  )}

                  <RecommendedBetsSection
                    oddsMap={oddsMap}
                    bankroll={bankroll}
                    apiKey={oddsApiKey}
                    onUpdateBankroll={(newBank) => {
                      setBankroll(newBank);
                      const email = getSavedSyncKey();
                      if (email) {
                        (saveToCloud as any)(email, weightsRef.current, feedbackLogsRef.current, undefined, pushSettingsRef.current, shadowBetsRef.current)
                          .then(() => showToast(`✅ Banca ($${newBank}) guardada en Upstash`))
                          .catch(() => { });
                      }
                    }}
                    onUpdateApiKey={(newKey) => handleOddsApiKeyChange(newKey, true)}
                    onRefreshOdds={() => fetchOddsForCurrentMatches(true)}
                    isLoading={isLoadingOdds}
                    topMatches={top5EvaluatedMatches}
                    statusFilter={oddsStatusFilter}
                    onStatusFilterChange={(f) => setOddsStatusFilter(f)}
                    riskSettings={riskSettings}
                    semaphoreThresholds={semaphoreThresholds}
                    title="🎯 Apuestas Recomendadas (Top 5)"
                  />
                </>
              );
            })()
          )}
          {oddsStatusFilter !== 'all' && (
            <div className="flex items-center justify-between p-2.5 mb-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200 shadow-xs">
              <div className="flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-indigo-500 shrink-0" />
                <span>
                  Filtrando partidos de la lista:{' '}
                  <strong>
                    {oddsStatusFilter === 'double_signal'
                      ? '⭐ Doble Señal (Modelo + Pinnacle)'
                      : oddsStatusFilter === 'apostar'
                        ? ' Solo APOSTAR (+4.2%)'
                        : oddsStatusFilter === 'dudoso'
                          ? '🟡 Solo DUDOSO'
                          : ' Solo NO APOSTAR'}
                  </strong>{' '}
                  ({displayedMatches.length} partidos encontrados)
                </span>
              </div>
              <button
                onClick={() => setOddsStatusFilter('all')}
                className="px-2.5 py-1 rounded bg-indigo-100 hover:bg-indigo-200 dark:bg-indigo-900 dark:hover:bg-indigo-800 font-bold transition text-[11px]"
              >
                Mostrar todos
              </button>
            </div>
          )}

          {displayedMatches.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs">
              <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500 mb-3 opacity-60" />
              <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {oddsStatusFilter !== 'all'
                  ? `No hay partidos con el filtro de ${oddsStatusFilter === 'double_signal'
                    ? 'Doble Señal'
                    : oddsStatusFilter === 'apostar'
                      ? 'APOSTAR'
                      : oddsStatusFilter === 'dudoso'
                        ? 'DUDOSO'
                        : 'NO APOSTAR'
                  } en este circuito.`
                  : filterCategory === 'pending'
                    ? validationSubFilter === 'pending'
                      ? '¡No tienes partidos pendientes de validar en este momento!'
                      : 'No hay partidos en esta lista'
                    : 'No se encontraron partidos'}
              </h4>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {oddsStatusFilter !== 'all'
                  ? 'Puedes pulsar el botón a continuación para ver todos los partidos del circuito.'
                  : filterCategory === 'pending'
                    ? 'Los Top 10 recomendados de hoy, de mañana y de cada jornada se conservan aquí para que no pierdas ningún partido y puedas calibrar el modelo al terminar.'
                    : 'Verifica los filtros seleccionados o refresca para sincronizar con ESPN.'}
              </p>
              {oddsStatusFilter !== 'all' && (
                <button
                  onClick={() => setOddsStatusFilter('all')}
                  className="mt-3 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition shadow-xs"
                >
                  Ver todos los partidos
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {displayedMatches.map((match, idx) => (
                <MatchCard
                  key={match.id}
                  match={match}
                  rankIndex={idx + 1}
                  onFeedback={handleFeedback}
                  onResetFeedback={handleResetFeedback}
                  oddsComparison={oddsMap.get(match.id)}
                  riskSettings={riskSettings}
                  semaphoreThresholds={semaphoreThresholds}
                />
              ))}
            </div>
          )}
        </main>

        <LearningHistoryModal
          isOpen={isHistoryOpen}
          onClose={() => setIsHistoryOpen(false)}
          feedbackLogs={feedbackLogs}
          weights={weights}
          onClearHistory={handleClearHistory}
          onImportCalibration={handleImportCalibration}
          onOpenCloudSync={() => setIsCloudSyncOpen(true)}
        />

        <PushNotificationModal
          isOpen={isPushOpen}
          onClose={() => setIsPushOpen(false)}
          settings={pushSettings}
          onUpdateSettings={handleUpdatePushSettings}
          showToast={showToast}
        />

        <H2HSimulatorModal
          isOpen={isSimulatorOpen}
          onClose={() => setIsSimulatorOpen(false)}
          weights={weights}
        />

        <CloudSyncModal
          isOpen={isCloudSyncOpen}
          onClose={() => {
            setIsCloudSyncOpen(false);
            setActiveSyncEmail(getSavedSyncKey());
          }}
          weights={weights}
          feedbackLogs={feedbackLogs}
          matchFeedbacks={matchFeedbacks}
          pushSettings={pushSettings}
          shadowBets={shadowBets}
          onRestoreFromCloud={(w, logs, feedbacks, push, restoredSettings) => {
            const mergedShadow = mergeShadowBets(shadowBetsRef.current, restoredSettings?.shadowBets);
            handleRestoreFromCloud(w, logs, feedbacks, push, mergedShadow, restoredSettings);
            setActiveSyncEmail(getSavedSyncKey());
          }}
          showToast={showToast}
        />

        <ShadowDashboard
          isOpen={isShadowOpen}
          onClose={() => setIsShadowOpen(false)}
          shadowBets={shadowBets}
        />
      </div>
    </ErrorBoundary>
  );
}