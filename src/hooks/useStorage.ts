import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Tag, Category, Platform, Status, Profile, Purchase, ProfilePreset } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { db, auth } from '../firebase';
import { collection, doc, onSnapshot, setDoc, deleteDoc, getDocsFromServer, enableNetwork, waitForPendingWrites } from 'firebase/firestore';
import { safeParse, safeSetItem, safeGetItem, safeRemoveItem, orderPurchaseStatuses, syncBundledPurchaseDelivery, localCalendarDate, calendarDateKey } from '../lib/utils';
import { handleFirestoreError, OperationType } from '../utils/firebaseErrors';
import { applyPlatformMutation, changedFields, type PlatformMutation } from '../lib/platformMutations';
import { collectPlatformMedia, hydratePlatformMedia, replaceKnownMedia, isMediaDocument, estimateFirestoreBytes, mapMediaStrings } from '../lib/platformMedia';
import { externalizePlatformImages, resolveCloudMediaReference, commitPlatformMutation } from '../lib/platformRepair';

const DEFAULT_TAGS: Tag[] = [
  { id: 'tag-1', name: 'Importante', emoji: '⭐', color: '#f59e0b' },
  { id: 'tag-2', name: 'Assinatura', emoji: '🔄', color: '#3b82f6' },
  { id: 'tag-3', name: 'Físico', emoji: '📦', color: '#10b981' },
  { id: 'tag-4', name: 'Digital', emoji: '💻', color: '#8b5cf6' },
];

const DEFAULT_CATEGORIES: Category[] = [
  { id: 'compras', name: 'Compras', icon: '🛒', color: '#3b82f6' },
  { id: 'assinaturas', name: 'Assinaturas', icon: '💳', color: '#8b5cf6' },
  { id: 'estudos', name: 'Estudos', icon: '📚', color: '#10b981' },
  { id: 'trabalho', name: 'Trabalho', icon: '💼', color: '#f59e0b' },
  { id: 'entretenimento', name: 'Entretenimento', icon: '🎮', color: '#ec4899' },
  { id: 'outros', name: 'Outros', icon: '📁', color: '#6b7280' },
];

const DEFAULT_STATUSES: Status[] = [
  { id: 'pedido_feito', label: 'Pedido Feito', color: '#f59e0b' },
  { id: 'enviado', label: 'Enviado', color: '#3b82f6' },
  { id: 'saiu_entrega', label: 'Saiu para Entrega', color: '#8b5cf6' },
  { id: 'entregue', label: 'Entregue', color: '#10b981' },
  { id: 'cancelado', label: 'Cancelado', color: '#f43f5e' },
  { id: 'devolvido', label: 'Devolvido', color: '#737373' },
];

const DEFAULT_PLATFORMS: Platform[] = [];

const DEFAULT_PROFILE_PRESETS: ProfilePreset[] = [
  { id: 'preset-pessoal', name: 'Pessoal', avatar: { type: 'color', value: 'PE', bgColor: '#6366f1' } },
  { id: 'preset-trabalho', name: 'Trabalho', avatar: { type: 'color', value: 'TR', bgColor: '#f59e0b' } },
  { id: 'preset-familia', name: 'Família', avatar: { type: 'color', value: 'FA', bgColor: '#10b981' } },
  { id: 'preset-estudos', name: 'Estudos', avatar: { type: 'color', value: 'ES', bgColor: '#8b5cf6' } },
  { id: 'preset-freelance', name: 'Freelance', avatar: { type: 'color', value: 'FR', bgColor: '#ec4899' } },
  { id: 'preset-empresa', name: 'Empresa', avatar: { type: 'color', value: 'EM', bgColor: '#06b6d4' } },
];

const DEMO_TAGS: Tag[] = [
  { id: 'tag-1', name: 'Importante', emoji: '⭐', color: '#f59e0b' },
  { id: 'tag-2', name: 'Assinatura', emoji: '🔄', color: '#3b82f6' },
  { id: 'tag-3', name: 'Físico', emoji: '📦', color: '#10b981' },
  { id: 'tag-4', name: 'Digital', emoji: '💻', color: '#8b5cf6' },
];

const DEMO_CATEGORIES: Category[] = [
  { id: 'compras', name: 'Compras', icon: '🛒', color: '#3b82f6' },
  { id: 'assinaturas', name: 'Assinaturas', icon: '💳', color: '#8b5cf6' },
  { id: 'estudos', name: 'Estudos', icon: '📚', color: '#10b981' },
  { id: 'trabalho', name: 'Trabalho', icon: '💼', color: '#f59e0b' },
  { id: 'entretenimento', name: 'Entretenimento', icon: '🎮', color: '#ec4899' },
  { id: 'outros', name: 'Outros', icon: '📁', color: '#6b7280' },
];

const DEMO_STATUSES: Status[] = [
  { id: 'pedido_feito', label: 'Pedido Feito', color: '#f59e0b' },
  { id: 'enviado', label: 'Enviado', color: '#3b82f6' },
  { id: 'saiu_entrega', label: 'Saiu para Entrega', color: '#8b5cf6' },
  { id: 'entregue', label: 'Entregue', color: '#10b981' },
  { id: 'cancelado', label: 'Cancelado', color: '#f43f5e' },
  { id: 'devolvido', label: 'Devolvido', color: '#737373' },
];

const getDemoPlatforms = (userId: string): Platform[] => [
  {
    id: 'demo-plat-netflix',
    name: 'Netflix',
    url: 'https://netflix.com',
    logoUrl: 'https://cdn4.iconfinder.com/data/icons/logos-and-brands/512/227_Netflix_logo-512.png',
    categoryId: 'assinaturas',
    ownerId: userId,
    profiles: [
      {
        id: 'demo-prof-net1',
        name: 'Pessoal',
        username: 'Teste',
        email: 'teste@gmailm.com',
        password: 'SenhaSecretaNetflix123',
        accessLink: 'Netflix.com',
        description: 'Tutorial de Uso',
        avatar: { type: 'color', value: 'PE', bgColor: '#6366f1' }
      }
    ],
    purchases: [
      {
        id: 'demo-pur-net1',
        profileId: 'demo-prof-net1',
        productName: 'Plano Premium Ultra HD (Mensal)',
        productLink: 'https://netflix.com/changeplan',
        status: 'entregue',
        originalPrice: 55.90,
        discount: 0,
        finalPrice: 55.90,
        notes: 'Renovação automática todo dia 15 no cartão de crédito.',
        date: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString(),
        paymentDate: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString().split('T')[0],
        paymentMethod: 'Cartão de Crédito',
        bankName: 'Nubank',
        cardName: 'Roxinho Principal',
        installments: 1,
        tags: ['tag-2'],
        purchaseType: 'subscription'
      },
      {
        id: 'demo-pur-net2',
        profileId: 'demo-prof-net1',
        productName: 'Adicional de Telas Extra',
        productLink: 'https://netflix.com/changeplan',
        status: 'pedido_feito',
        originalPrice: 12.90,
        discount: 0,
        finalPrice: 12.90,
        notes: 'Adicionado para a casa dos pais.',
        date: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(),
        paymentDate: new Date(Date.now() + 25 * 24 * 3600 * 1000).toISOString().split('T')[0],
        paymentMethod: 'Cartão de Crédito',
        bankName: 'Nubank',
        cardName: 'Roxinho Principal',
        installments: 1,
        tags: ['tag-2'],
        purchaseType: 'single'
      }
    ]
  }
];

export function deduplicatePresets(presets: ProfilePreset[]): ProfilePreset[] {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const result: ProfilePreset[] = [];

  (presets || []).forEach((p, idx) => {
    if (!p || !p.name) return;
    const nameKey = p.name.trim().toLowerCase();
    if (seenNames.has(nameKey)) return;
    seenNames.add(nameKey);

    let uniqueId = p.id;
    if (!uniqueId || seenIds.has(uniqueId)) {
      uniqueId = `preset-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`;
    }
    seenIds.add(uniqueId);
    result.push({ ...p, id: uniqueId });
  });

  return result;
}

export function useStorage() {
  const { user, loading: authLoading, isGuest } = useAuth();
  const { addToast } = useToast();
  
  const [tags, setTags] = useState<Tag[]>(DEFAULT_TAGS);
  
  const [categories, setCategories] = useState<Category[]>(DEFAULT_CATEGORIES);
  
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'checking' | 'online' | 'cache' | 'error'>('checking');
  const [cloudPendingWrites, setCloudPendingWrites] = useState(false);
  const [queuedMutationCount, setQueuedMutationCount] = useState(0);
  const [firebasePendingWrites, setFirebasePendingWrites] = useState(false);
  const [missingCloudMediaCount, setMissingCloudMediaCount] = useState(0);
  // Only descriptive metadata. Never expose credentials or images in logs.
  const [pendingPlatformDetails, setPendingPlatformDetails] = useState<Array<{
    name: string; approximateKiB: number; unusuallyLarge: boolean;
  }>>([]);
  const [cloudLastConfirmed, setCloudLastConfirmed] = useState<string | null>(null);
  const [cloudProfileCount, setCloudProfileCount] = useState<number | null>(null);
  const [cloudPlatformCount, setCloudPlatformCount] = useState<number | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [cloudChecking, setCloudChecking] = useState(false);
  const [cloudRetrying, setCloudRetrying] = useState(false);
  const [cloudRetryMessage, setCloudRetryMessage] = useState<string | null>(null);
  const cloudRetryRunningRef = useRef(false);
  
  const [statuses, setStatuses] = useState<Status[]>(DEFAULT_STATUSES);

  const [profilePresets, setProfilePresets] = useState<ProfilePreset[]>(DEFAULT_PROFILE_PRESETS);

  const [isDemoActive, setIsDemoActive] = useState(false);
  const isDemoActiveRef = useRef(isDemoActive);
  useEffect(() => { isDemoActiveRef.current = isDemoActive; }, [isDemoActive]);

  const realDataRef = useRef<{
    platforms: Platform[];
    categories: Category[];
    statuses: Status[];
    tags: Tag[];
    profilePresets: ProfilePreset[];
  } | null>(null);

  const setDemoActive = useCallback((active: boolean) => {
    if (active === isDemoActiveRef.current) return;
    
    if (active) {
      realDataRef.current = {
        platforms: [...platformsRef.current],
        categories: [...categoriesRef.current],
        statuses: [...statusesRef.current],
        tags: [...tagsRef.current],
        profilePresets: [...profilePresetsRef.current]
      };
      setTags(DEMO_TAGS);
      setCategories(DEMO_CATEGORIES);
      setStatuses(DEMO_STATUSES);
      const demoPlats = getDemoPlatforms(user?.uid || 'demo-user-id');
      setPlatforms(demoPlats);
      platformsRef.current = demoPlats;
      setIsDemoActive(true);
    } else {
      if (realDataRef.current) {
        setTags(realDataRef.current.tags);
        setCategories(realDataRef.current.categories);
        setStatuses(realDataRef.current.statuses);
        setPlatforms(realDataRef.current.platforms);
        setProfilePresets(realDataRef.current.profilePresets);
        platformsRef.current = realDataRef.current.platforms;
      } else {
        setTags(DEFAULT_TAGS);
        setCategories(DEFAULT_CATEGORIES);
        setStatuses(DEFAULT_STATUSES);
        setPlatforms([]);
        setProfilePresets(DEFAULT_PROFILE_PRESETS);
        platformsRef.current = [];
      }
      setIsDemoActive(false);
      realDataRef.current = null;
    }
  }, [user?.uid]);

  // Flag to prevent re-upload during bulk deletion
  const isClearingRef = useRef(false);

  // Track local writes & initial snapshot state to notify user on real-time updates from other devices
  const recentLocalWritesRef = useRef<Set<string>>(new Set());
  const isInitialLoadedRef = useRef<Record<string, boolean>>({});
  const listenerStartTimeRef = useRef<number>(0);
  const remoteSyncToastTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const notifyRemoteSync = useCallback((_collectionLabel: string) => {
    if (remoteSyncToastTimeoutRef.current) {
      clearTimeout(remoteSyncToastTimeoutRef.current);
    }
    remoteSyncToastTimeoutRef.current = setTimeout(() => {
      addToast('Dados sincronizados em tempo real de outro dispositivo', 'info', 4000);
    }, 400);
  }, [addToast]);

  // Refs to track the latest state for async persistence without stale closures
  const tagsRef = useRef<Tag[]>(DEFAULT_TAGS);
  const categoriesRef = useRef<Category[]>(DEFAULT_CATEGORIES);
  const platformsRef = useRef<Platform[]>([]);
  const pendingPlatformCreatesRef = useRef(new Map<string, Promise<void>>());
  const hydratedMediaRef = useRef(new Map<string, string>());
  const resolvedCloudMediaRef = useRef(new Map<string, string>());
  const fetchingCloudMediaRef = useRef(new Set<string>());
  const mediaFetchFailuresRef = useRef(new Map<string, number>());
  // Changes made offline are retained as small operations rather than
  // overwriting an entire platform when the connection comes back.
  const mutationFlushRunningRef = useRef(false);
  const firebasePendingRef = useRef(false);
  const mutationsUserRef = useRef('');
  const pendingMutationsRef = useRef<Array<{ operationId: string; platformId: string; mutation: PlatformMutation }>>([]);

  const getPendingMutations = (uid: string) => {
    if (mutationsUserRef.current !== uid) {
      mutationsUserRef.current = uid;
      pendingMutationsRef.current = safeParse(
        safeGetItem(`hub_user_${uid}_pending_platform_mutations`), []
      );
    }
    return pendingMutationsRef.current;
  };
  const persistPendingMutations = (uid: string) => {
    const saved = safeSetItem(`hub_user_${uid}_pending_platform_mutations`, JSON.stringify(pendingMutationsRef.current));
    const count = pendingMutationsRef.current.length;
    setQueuedMutationCount(count);
    setCloudPendingWrites(firebasePendingRef.current || count > 0);
    if (!saved) {
      setCloudSyncStatus('error');
      setCloudSyncError('O navegador não conseguiu armazenar a fila de alterações. Faça um backup antes de fechar a página.');
      addToast('Não foi possível guardar uma alteração pendente. Confira o espaço de armazenamento.', 'error', 7000);
    }
  };
  const statusesRef = useRef<Status[]>(DEFAULT_STATUSES);
  const profilePresetsRef = useRef<ProfilePreset[]>(DEFAULT_PROFILE_PRESETS);

  useEffect(() => { tagsRef.current = tags; }, [tags]);
  useEffect(() => { categoriesRef.current = categories; }, [categories]);
  useEffect(() => { platformsRef.current = platforms; }, [platforms]);
  useEffect(() => { statusesRef.current = statuses; }, [statuses]);
  useEffect(() => { profilePresetsRef.current = profilePresets; }, [profilePresets]);

  const isStorageInitializedRef = useRef<boolean>(false);

  // Sync from Firebase & Cleanup on logout
  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      console.log('useStorage: Logged out, resetting states to avoid data leakage');
      isStorageInitializedRef.current = false;
      setCloudSyncStatus('checking');
      setQueuedMutationCount(0);
      setFirebasePendingWrites(false);
      setMissingCloudMediaCount(0);
      setPendingPlatformDetails([]);
      hydratedMediaRef.current = new Map();
      resolvedCloudMediaRef.current = new Map();
      fetchingCloudMediaRef.current = new Set();
      mediaFetchFailuresRef.current = new Map();
      firebasePendingRef.current = false;
      setCloudPendingWrites(false);
      setCloudLastConfirmed(null);
      setCloudRetryMessage(null);
      setCloudRetrying(false);
      cloudRetryRunningRef.current = false;
      setCloudProfileCount(null);
      setCloudPlatformCount(null);
      setCloudSyncError(null);
      setIsDemoActive(false);
      realDataRef.current = null;
      setTags(DEFAULT_TAGS);
      setCategories(DEFAULT_CATEGORIES);
      setPlatforms([]);
      setStatuses(DEFAULT_STATUSES);
      setProfilePresets(DEFAULT_PROFILE_PRESETS);
      lastTagsRef.current = null;
      lastCategoriesRef.current = null;
      lastPlatformsRef.current = null;
      lastStatusesRef.current = null;
      return;
    }

    console.log('useStorage: Logged in mode');
    // 2. LOGGED IN MODE
    if (isDemoActive) {
      console.log('useStorage: Demo mode is active, bypassing firestore/local sync to protect demo data');
      return;
    }
    
    // MIGRATION: If guest and unique ID keys don't exist or are empty, try to load from old 'hub_tags' or other guest keys
    if (isGuest) {
      const uniqueKeys = [
        `hub_user_${user.uid}_tags`, 
        `hub_user_${user.uid}_categories`, 
        `hub_user_${user.uid}_platforms`, 
        `hub_user_${user.uid}_statuses`,
        `hub_user_${user.uid}_profile_presets`
      ];
      const legacyKeys = ['hub_tags', 'hub_categories', 'hub_platforms', 'hub_statuses', 'hub_profile_presets'];
      
      legacyKeys.forEach((oldKey, idx) => {
        const newKey = uniqueKeys[idx];
        const currentVal = safeGetItem(newKey);
        const oldVal = safeGetItem(oldKey);
        if (currentVal === null && oldVal && oldVal !== '[]') {
          console.log(`Migrating legacy guest data from ${oldKey} to ${newKey}`);
          safeSetItem(newKey, oldVal);
        }
      });
    }

    // Load user-specific local storage cache for instant offline rendering
    const savedTags = safeGetItem(`hub_user_${user.uid}_tags`);
    const savedCats = safeGetItem(`hub_user_${user.uid}_categories`);
    const savedPlats = safeGetItem(`hub_user_${user.uid}_platforms`);
    const savedStatuses = safeGetItem(`hub_user_${user.uid}_statuses`);
    const savedPresets = safeGetItem(`hub_user_${user.uid}_profile_presets`);

    const localTags = safeParse(savedTags, DEFAULT_TAGS);
    const localCats = safeParse(savedCats, DEFAULT_CATEGORIES);
    const localPlats = safeParse(savedPlats, DEFAULT_PLATFORMS).map((p: Platform) => ({
      ...p,
      ownerId: user.uid
    }));
    const localStatuses = safeParse(savedStatuses, DEFAULT_STATUSES);
    const localPresets = safeParse(savedPresets, DEFAULT_PROFILE_PRESETS);

    // Initial merge of defaults with local storage to avoid flickering
    setTags(() => {
      const merged = [...DEFAULT_TAGS];
      localTags.forEach(lt => {
        const idx = merged.findIndex(m => m.id === lt.id);
        if (idx !== -1) merged[idx] = lt;
        else merged.push(lt);
      });
      return merged;
    });

    setCategories(() => {
      const merged = [...DEFAULT_CATEGORIES];
      localCats.forEach(lc => {
        const idx = merged.findIndex(m => m.id === lc.id);
        if (idx !== -1) merged[idx] = lc;
        else merged.push(lc);
      });
      return merged;
    });

    setStatuses(() => {
      const merged = [...DEFAULT_STATUSES];
      localStatuses.forEach(ls => {
        const idx = merged.findIndex(m => m.id === ls.id);
        if (idx !== -1) merged[idx] = ls;
        else merged.push(ls);
      });
      return orderPurchaseStatuses(merged);
    });

    setProfilePresets(() => {
      const savedPresets = safeGetItem(`hub_user_${user.uid}_profile_presets`);
      let basePresets: ProfilePreset[] = DEFAULT_PROFILE_PRESETS;
      if (savedPresets) {
        const parsed = safeParse(savedPresets, null);
        if (Array.isArray(parsed) && parsed.length > 0) {
          basePresets = parsed;
        }
      }

      // Merge any custom profiles existing across user platforms
      const merged = [...basePresets];
      localPlats.forEach((plat: Platform) => {
        (plat.profiles || []).forEach((prof: Profile) => {
          if (prof.name) {
            merged.push({
              id: `preset-plat-${prof.id || Math.random().toString(36).substring(2, 7)}`,
              name: prof.name,
              avatar: prof.avatar || { type: 'color', value: prof.name.slice(0, 2).toUpperCase(), bgColor: '#6366f1' },
            });
          }
        });
      });
      return deduplicatePresets(merged);
    });

    setPlatforms(localPlats);
    platformsRef.current = localPlats;

    // Update refs to reflect initial load
    lastTagsRef.current = JSON.stringify(localTags);
    lastCategoriesRef.current = JSON.stringify(localCats);
    lastPlatformsRef.current = JSON.stringify(localPlats);
    lastStatusesRef.current = JSON.stringify(localStatuses);
    lastPresetsRef.current = JSON.stringify(localPresets);

    // Mark storage as initialized so sync effects don't overwrite with default state
    isStorageInitializedRef.current = true;

    const unsubs: (() => void)[] = [];

    if (!isGuest && user.uid) {
      listenerStartTimeRef.current = Date.now();
      isInitialLoadedRef.current = {};

      const checkRemoteChangesAndNotify = (colName: string, snap: any) => {
        const isFirstLoad = !isInitialLoadedRef.current[colName];
        isInitialLoadedRef.current[colName] = true;

        const timeSinceStart = Date.now() - listenerStartTimeRef.current;

        if (!isFirstLoad && timeSinceStart > 2500 && !snap.metadata.hasPendingWrites) {
          let hasRemoteChanges = false;
          snap.docChanges().forEach((change: any) => {
            const docKey = `${colName}/${change.doc.id}`;
            if (recentLocalWritesRef.current.has(docKey)) {
              recentLocalWritesRef.current.delete(docKey);
            } else {
              hasRemoteChanges = true;
            }
          });

          if (hasRemoteChanges) {
            console.log(`[Realtime Sync] Remote changes detected in collection '${colName}' from another device`);
            notifyRemoteSync(colName);
          }
        }
      };

      // Sync tags with Firestore
      const tagsRef = collection(db, 'users', user.uid, 'tags');
      unsubs.push(onSnapshot(tagsRef, { includeMetadataChanges: true }, (snap) => {
        if (isClearingRef.current || isDemoActive) return;
        
        checkRemoteChangesAndNotify('tags', snap);

        console.log('useStorage: tags snapshot received', snap.size);
        if (!snap.empty) {
          const cloudTags = snap.docs.map(d => ({ ...d.data() as Tag, id: d.id }));
          const unique: Tag[] = [];
          const seen = new Set<string>();
          cloudTags.forEach(t => {
            if (t.id && !seen.has(t.id)) {
              seen.add(t.id);
              unique.push(t);
            }
          });
          setTags(unique);
          safeSetItem(`hub_user_${user.uid}_tags`, JSON.stringify(unique));
        } else if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
          // Cache can be empty while the server is still loading.
          // Never enqueue default writes automatically from a listener.
          setTags(DEFAULT_TAGS);
        }
      }, (err) => {
        console.error('useStorage: tags snapshot error', err);
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}/tags`);
      }));

      // Sync categories with Firestore
      const catRef = collection(db, 'users', user.uid, 'categories');
      unsubs.push(onSnapshot(catRef, { includeMetadataChanges: true }, (snap) => {
        if (isClearingRef.current || isDemoActive) return;
        
        checkRemoteChangesAndNotify('categories', snap);

        if (!snap.empty) {
          const cloudCats = snap.docs.map(d => ({ ...d.data() as Category, id: d.id }));
          const unique: Category[] = [];
          const seen = new Set<string>();
          cloudCats.forEach(c => {
            if (c.id && !seen.has(c.id)) {
              seen.add(c.id);
              unique.push(c);
            }
          });
          setCategories(unique);
          safeSetItem(`hub_user_${user.uid}_categories`, JSON.stringify(unique));
        } else if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
          setCategories(DEFAULT_CATEGORIES);
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}/categories`);
      }));

      // Sync platforms with Firestore
      const platRef = collection(db, 'users', user.uid, 'platforms');
      unsubs.push(onSnapshot(platRef, { includeMetadataChanges: true }, (snap) => {
        if (isClearingRef.current || isDemoActive) return;

        checkRemoteChangesAndNotify('platforms', snap);

        // Include locally queued transactions (Firestore metadata covers only
        // native pending writes, not transactions awaiting connectivity).
        const pendingOperations = getPendingMutations(user.uid);
        firebasePendingRef.current = snap.metadata.hasPendingWrites;
        setFirebasePendingWrites(snap.metadata.hasPendingWrites);
        // Media are stored in separate small documents in the same
        // collection and must never be counted as platforms.
        const visibleDocuments = snap.docs.filter(entry => !isMediaDocument(entry.data()));
        setPendingPlatformDetails(visibleDocuments
          .filter(document => document.metadata.hasPendingWrites)
          .map(document => {
            const data = document.data() as Platform;
            const approximateBytes = estimateFirestoreBytes(data);
            return {
              id: document.id,
              name: data.name || 'Plataforma sem nome',
              approximateKiB: Math.round(approximateBytes / 1024),
              unusuallyLarge: approximateBytes >= 800 * 1024
            };
          })
        );
        setQueuedMutationCount(pendingOperations.length);
        setCloudPendingWrites(snap.metadata.hasPendingWrites || pendingOperations.length > 0);
        setCloudSyncStatus(snap.metadata.fromCache ? 'cache' : 'online');
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
          setCloudLastConfirmed(new Date().toISOString());
          if (pendingOperations.length === 0) setCloudSyncError(null);
          setCloudPlatformCount(visibleDocuments.length);
          setCloudProfileCount(visibleDocuments.reduce((total, entry) => total + ((entry.data() as Platform).profiles || []).length, 0));
        }

        // Firestore may first deliver an incomplete/offline IndexedDB cache.
        // Do not erase a more complete local copy before a server response.
        if (snap.metadata.fromCache && localPlats.length > 0) return;

        const { media, platforms: platformEntries } = collectPlatformMedia(
          snap.docs.map(d => ({ id: d.id, data: d.data() as Record<string, unknown> }))
        );
        // Merge media already resolved on this device with the latest
        // snapshot. The platform document can arrive before its image parts.
        for (const [ref, data] of media) resolvedCloudMediaRef.current.set(ref, data);
        const availableMedia = new Map(resolvedCloudMediaRef.current);
        const serverPlats = platformEntries.map(entry => hydratePlatformMedia(
          { ...(entry.data as unknown as Platform), id: entry.id, ownerId: user.uid },
          availableMedia,
          hydratedMediaRef.current
        ));
        // Keep unconfirmed local edits visible when a server snapshot arrives.
        // They will be replayed individually against the newest server version.
        const cloudPlats = serverPlats.map(platform =>
          pendingOperations
            .filter(op => op.platformId === platform.id)
            .reduce((current, op) => applyPlatformMutation(current, op.mutation), platform)
        );
        for (const local of platformsRef.current) {
          if (!cloudPlats.some(remote => remote.id === local.id)
              && pendingOperations.some(op => op.platformId === local.id)) {
            cloudPlats.push(local);
          }
        }

        // Safeguard: if locally cached profiles/purchases are absent from the
        // confirmed server snapshot, preserve the local copy for recovery.
        // Never push them back automatically (could resurrect deletions or
        // overwrite changes made on a second device).
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
          const current = platformsRef.current;
          const locallyMissing = current.some(local => {
            const remote = cloudPlats.find(p => p.id === local.id);
            return !remote ||
              (local.profiles || []).some(profile => !(remote.profiles || []).some(p => p.id === profile.id)) ||
              (local.purchases || []).some(purchase => {
                 const match = (remote.purchases || []).find(p => p.id === purchase.id);
                 return !match || (purchase.productImages || []).length > (match.productImages || []).length;
               });
          });
          if (locallyMissing && current.length > 0) {
            const key = `hub_user_${user.uid}_platforms_recovery`;
            const existing = safeParse<{ savedAt: string; platforms: Platform[] } | null>(safeGetItem(key), null);
            if (!existing) {
              const saved = safeSetItem(key, JSON.stringify({ savedAt: new Date().toISOString(), platforms: current }));
              if (saved) addToast('Alguns dados deste dispositivo não estavam na nuvem. Uma cópia local foi preservada para recuperação.', 'warning', 7000);
            }
          }
        }

        setPlatforms(cloudPlats);
        platformsRef.current = cloudPlats;
        safeSetItem(`hub_user_${user.uid}_platforms`, JSON.stringify(cloudPlats));

        // A snapshot may contain a platform before all of its separate
        // image-part documents are available. Fetch missing references by
        // their known IDs, then update only those image fields. This never
        // writes anything back to the server or overwrites purchases.
        const unresolvedRefs = new Set<string>();
        for (const platform of cloudPlats) {
          mapMediaStrings(platform, value => {
            if (value.startsWith('hubimg:') && !resolvedCloudMediaRef.current.has(value)) {
              unresolvedRefs.add(value);
            }
            return value;
          });
        }
        setMissingCloudMediaCount(unresolvedRefs.size);
        for (const mediaRef of unresolvedRefs) {
          if (fetchingCloudMediaRef.current.has(mediaRef)) continue;
          const lastFailure = mediaFetchFailuresRef.current.get(mediaRef) || 0;
          if (Date.now() - lastFailure < 30000) continue;
          fetchingCloudMediaRef.current.add(mediaRef);
          const uid = user.uid;
          void (async () => {
            try {
              const currentUser = auth.currentUser;
              if (!currentUser || currentUser.uid !== uid) return;
              const image = await resolveCloudMediaReference(uid, await currentUser.getIdToken(), mediaRef);
              if (!auth.currentUser || auth.currentUser.uid !== uid) return;
              resolvedCloudMediaRef.current.set(mediaRef, image);
              setMissingCloudMediaCount(count => Math.max(0, count - 1));
              setCloudSyncError(previous => previous === 'Algumas imagens ainda não foram carregadas neste dispositivo.' ? null : previous);
              hydratedMediaRef.current.set(image, mediaRef);
              setPlatforms(previous => {
                const next = previous.map(platform => hydratePlatformMedia(
                  platform, new Map([[mediaRef, image]]), hydratedMediaRef.current
                ));
                platformsRef.current = next;
                safeSetItem(`hub_user_${uid}_platforms`, JSON.stringify(next));
                return next;
              });
            } catch (error) {
              mediaFetchFailuresRef.current.set(mediaRef, Date.now());
              // Do not mark a missing photo as synchronized or discard it.
              console.warn('[Media Sync] Falha ao recuperar uma foto na nuvem:', (error as Error).message);
              setCloudSyncError('Algumas imagens ainda não foram carregadas neste dispositivo.');
            } finally {
              fetchingCloudMediaRef.current.delete(mediaRef);
            }
          })();
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}/platforms`);
        setCloudSyncStatus('error');
        setCloudSyncError('Não foi possível acompanhar os dados da nuvem.');
      }));

      // Sync statuses with Firestore
      const statusRef = collection(db, 'users', user.uid, 'statuses');
      unsubs.push(onSnapshot(statusRef, { includeMetadataChanges: true }, (snap) => {
        if (isClearingRef.current || isDemoActive) return;
        
        checkRemoteChangesAndNotify('statuses', snap);

        if (!snap.empty) {
          const cloudStatuses = snap.docs.map(d => ({ ...d.data() as Status, id: d.id }));
          const unique: Status[] = [];
          const seen = new Set<string>();
          cloudStatuses.forEach(s => {
            if (s.id && !seen.has(s.id)) {
              seen.add(s.id);
              unique.push(s);
            }
          });
          const ordered = orderPurchaseStatuses(unique);
          setStatuses(ordered);
          safeSetItem(`hub_user_${user.uid}_statuses`, JSON.stringify(ordered));
        } else if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
          setStatuses(DEFAULT_STATUSES);
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}/statuses`);
      }));

      // Sync profile presets with Firestore
      const presetRef = collection(db, 'users', user.uid, 'profilePresets');
      unsubs.push(onSnapshot(presetRef, { includeMetadataChanges: true }, (snap) => {
        if (isClearingRef.current || isDemoActive) return;
        
        checkRemoteChangesAndNotify('profilePresets', snap);

        if (!snap.empty) {
          const cloudPresets = snap.docs.map(d => ({ ...d.data() as ProfilePreset, id: d.id }));
          const unique = deduplicatePresets(cloudPresets);

          setProfilePresets(unique);
          profilePresetsRef.current = unique;
          safeSetItem(`hub_user_${user.uid}_profile_presets`, JSON.stringify(unique));
        } else if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
          // Keep cached presets available for recovery, but never republish
          // the entire cache on sign-in or before a server response.
          const saved = safeParse<ProfilePreset[]>(safeGetItem(`hub_user_${user.uid}_profile_presets`), []);
          const preserved = Array.isArray(saved) && saved.length ? saved : DEFAULT_PROFILE_PRESETS;
          const safePresets = deduplicatePresets(preserved);
          setProfilePresets(safePresets);
          profilePresetsRef.current = safePresets;
        }
      }, (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}/profilePresets`);
      }));
    }

    return () => unsubs.forEach(unsub => unsub());
  }, [user, authLoading, isDemoActive]);

  // IMPORTANT: Do not automatically reupload locally cached platforms at startup.
  // That old migration could overwrite a newer server version from another device.
  // The server snapshot is authoritative; missing local records are archived below
  // so they can be recovered explicitly without silent, destructive merging.

  // Sync to local storage for offline / instant render when state updates
  const lastTagsRef = useRef<string | null>(null);
  useEffect(() => {
    if (authLoading || !user || isDemoActive || !isStorageInitializedRef.current) return;
    const key = `hub_user_${user.uid}_tags`;
    const value = JSON.stringify(tags);
    if (lastTagsRef.current !== value) {
      if (safeSetItem(key, value)) {
        lastTagsRef.current = value;
      }
    }
  }, [tags, user, authLoading, isDemoActive]);

  const lastCategoriesRef = useRef<string | null>(null);
  useEffect(() => {
    if (authLoading || !user || isDemoActive || !isStorageInitializedRef.current) return;
    const key = `hub_user_${user.uid}_categories`;
    const value = JSON.stringify(categories);
    if (lastCategoriesRef.current !== value) {
      if (safeSetItem(key, value)) {
        lastCategoriesRef.current = value;
      }
    }
  }, [categories, user, authLoading, isDemoActive]);

  const lastPlatformsRef = useRef<string | null>(null);
  useEffect(() => {
    if (authLoading || !user || isDemoActive || !isStorageInitializedRef.current) return;
    const key = `hub_user_${user.uid}_platforms`;
    const value = JSON.stringify(platforms);
    if (lastPlatformsRef.current !== value) {
      if (safeSetItem(key, value)) {
        lastPlatformsRef.current = value;
      }
    }
  }, [platforms, user, authLoading, isDemoActive]);

  const lastStatusesRef = useRef<string | null>(null);
  useEffect(() => {
    if (authLoading || !user || isDemoActive || !isStorageInitializedRef.current) return;
    const key = `hub_user_${user.uid}_statuses`;
    const value = JSON.stringify(statuses);
    if (lastStatusesRef.current !== value) {
      if (safeSetItem(key, value)) {
        lastStatusesRef.current = value;
      }
    }
  }, [statuses, user, authLoading, isDemoActive]);

  const lastPresetsRef = useRef<string | null>(null);
  useEffect(() => {
    if (authLoading || !user || isDemoActive || !isStorageInitializedRef.current) return;
    const key = `hub_user_${user.uid}_profile_presets`;
    const value = JSON.stringify(profilePresets);
    if (lastPresetsRef.current !== value) {
      if (safeSetItem(key, value)) {
        lastPresetsRef.current = value;
      }
    }
  }, [profilePresets, user, authLoading, isDemoActive]);

  // Sanitize data before sending to Firestore to strip out any `undefined` fields that cause setDoc to fail
  const sanitizeForFirestore = useCallback((obj: any): any => {
    if (obj === null || obj === undefined) return null;
    if (Array.isArray(obj)) return obj.map(sanitizeForFirestore).filter(x => x !== undefined && x !== null);
    if (typeof obj === 'object' && !(obj instanceof Date)) {
      const clean: any = {};
      for (const key of Object.keys(obj)) {
        const val = obj[key];
        if (val !== undefined) {
          clean[key] = sanitizeForFirestore(val);
        }
      }
      return clean;
    }
    return obj;
  }, []);

  // Firestore DB Helpers
  const fbSet = useCallback(async (collectionName: string, id: string, data: any) => {
    if (isDemoActive) {
      console.log(`[Demo Mode] Skip fbSet: collection='${collectionName}', docId='${id}'`);
      return;
    }
    if (user && !isGuest) {
      recentLocalWritesRef.current.add(`${collectionName}/${id}`);
      try {
        const prepared = await externalizePlatformImages(
          user.uid, await auth.currentUser!.getIdToken(),
          data, hydratedMediaRef.current
        );
        const cleanData = sanitizeForFirestore(prepared);
        if (estimateFirestoreBytes(cleanData) >= 800 * 1024) {
          throw new Error('Registro maior do que o limite seguro do Firestore. Nenhum dado foi apagado.');
        }
        console.log(`[Firestore Write Start] Sincronizando com Firestore: coleção='${collectionName}', docId='${id}'`);
        await setDoc(doc(db, 'users', user.uid, collectionName, id), cleanData);
        console.log(`[Firestore Write Success] Sucesso ao persistir no Firestore: coleção='${collectionName}', docId='${id}'`);
      } catch (err) {
        console.error(`[Firestore Write Error] Falha ao persistir no Firestore: coleção='${collectionName}', docId='${id}'`, err);
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/${collectionName}/${id}`);
        addToast('Falha ao salvar na nuvem. Verifique a conexão; a alteração pode estar apenas neste dispositivo.', 'error', 7000);
      }
    } else {
      console.log(`[Firestore Write Ignored] Ignorado (usuário visitante/não autenticado): coleção='${collectionName}', docId='${id}'`);
    }
  }, [isDemoActive, user, isGuest, sanitizeForFirestore]);

  const fbDelete = useCallback(async (collectionName: string, id: string) => {
    if (isDemoActive) {
      console.log(`[Demo Mode] Skip fbDelete: collection='${collectionName}', docId='${id}'`);
      return;
    }
    if (user && !isGuest) {
      recentLocalWritesRef.current.add(`${collectionName}/${id}`);
      try {
        console.log(`[Firestore Delete Start] Deletando do Firestore: coleção='${collectionName}', docId='${id}'`);
        await deleteDoc(doc(db, 'users', user.uid, collectionName, id));
        console.log(`[Firestore Delete Success] Sucesso ao deletar do Firestore: coleção='${collectionName}', docId='${id}'`);
      } catch (err) {
        console.error(`[Firestore Delete Error] Falha ao deletar do Firestore: coleção='${collectionName}', docId='${id}'`, err);
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/${collectionName}/${id}`);
        addToast('Falha ao sincronizar a exclusão na nuvem. Confira a conexão.', 'error', 7000);
      }
    } else {
      console.log(`[Firestore Delete Ignored] Ignorado (usuário visitante/não autenticado): coleção='${collectionName}', docId='${id}'`);
    }
  }, [isDemoActive, user, isGuest]);

  // Firestore transactions use the newest server document, so edits to
  // separate accounts/purchases from different devices do not overwrite
  // each other. Offline operations remain in a local retry queue.
  const flushPendingPlatformMutations = useCallback(async () => {
    if (!user || isGuest || isDemoActive || mutationFlushRunningRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const uid = user.uid;
    getPendingMutations(uid);
    mutationFlushRunningRef.current = true;
    try {
      while (pendingMutationsRef.current.length && mutationsUserRef.current === uid) {
        const op = pendingMutationsRef.current[0];
        try {
          const initialWrite = pendingPlatformCreatesRef.current.get(op.platformId);
          if (initialWrite) await initialWrite;
          const currentUser = auth.currentUser;
          if (!currentUser || currentUser.uid !== uid) break;
          const token = await currentUser.getIdToken();
          const preparedMutation = await externalizePlatformImages(
            uid, token, op.mutation, hydratedMediaRef.current
          );
          if (auth.currentUser?.uid !== uid || mutationsUserRef.current !== uid) break;
          await commitPlatformMutation(uid, token, op.platformId, preparedMutation,
            merged => sanitizeForFirestore(replaceKnownMedia(merged, hydratedMediaRef.current)));
          if (auth.currentUser?.uid !== uid || mutationsUserRef.current !== uid ||
              pendingMutationsRef.current[0]?.operationId !== op.operationId) break;
          pendingMutationsRef.current.shift();
          persistPendingMutations(uid);
          if (!pendingMutationsRef.current.length) setCloudSyncError(null);
        } catch (error) {
          console.error('[Synchronizer] Operation remains in local queue:', error);
          setCloudSyncStatus('error');
          const code = (error as { code?: string })?.code || '';
          const reason = code.includes('permission-denied')
            ? 'O servidor recusou a permissão para salvar.'
            : code.includes('resource-exhausted')
              ? 'O limite de armazenamento ou de gravações foi atingido.'
              : code.includes('unavailable') || code.includes('deadline-exceeded')
                ? 'O servidor ou a conexão está indisponível.'
                : 'O servidor não confirmou uma alteração: ' + (error instanceof Error ? error.message : 'falha desconhecida');
          setCloudSyncError(`${reason} A alteração continua guardada neste dispositivo (${pendingMutationsRef.current.length} pendente(s)).`);
          addToast('Há uma alteração não salva na nuvem. Ela foi preservada para nova tentativa.', 'warning', 6500);
          break;
        }
      }
    } finally {
      mutationFlushRunningRef.current = false;
      const remaining = pendingMutationsRef.current.length;
      setQueuedMutationCount(remaining);
      setCloudPendingWrites(firebasePendingRef.current || remaining > 0);
      if (remaining === 0 && !firebasePendingRef.current) {
        setCloudSyncStatus('online');
      }
    }
  }, [user?.uid, isGuest, isDemoActive, sanitizeForFirestore, addToast]);

  useEffect(() => {
    if (!user || isGuest || isDemoActive) return;
    getPendingMutations(user.uid);
    setQueuedMutationCount(pendingMutationsRef.current.length);
    setCloudPendingWrites(firebasePendingRef.current || pendingMutationsRef.current.length > 0);
    void flushPendingPlatformMutations();
    const retryIfQueued = () => {
      if (getPendingMutations(user.uid).length > 0) void flushPendingPlatformMutations();
    };
    const onVisibility = () => { if (document.visibilityState === 'visible') retryIfQueued(); };
    window.addEventListener('online', retryIfQueued);
    window.addEventListener('focus', retryIfQueued);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(retryIfQueued, 30000);
    return () => {
      window.removeEventListener('online', retryIfQueued);
      window.removeEventListener('focus', retryIfQueued);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, [user?.uid, isGuest, isDemoActive, flushPendingPlatformMutations]);

  const fbMutatePlatform = useCallback((
    platformId: string, mutation: PlatformMutation, _offlineCopy: Platform
  ) => {
    if (isDemoActive || !user || isGuest) return;
    const uid = user.uid;
    recentLocalWritesRef.current.add(`platforms/${platformId}`);
    const operationId = `mutation-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    getPendingMutations(uid).push({ operationId, platformId, mutation });
    persistPendingMutations(uid);
    void flushPendingPlatformMutations();
    return operationId;
  }, [user?.uid, isGuest, isDemoActive, flushPendingPlatformMutations]);

  // Tag CRUD (Optimistic local updates + async Firestore backup)
  const addTag = useCallback((tag: Omit<Tag, 'id'>) => {
    const randomSuffix = Math.random().toString(36).substring(2, 9);
    const newTag: Tag = { ...tag, id: `tag-${Date.now()}-${randomSuffix}` };
    setTags((prev) => [...prev, newTag]);
    fbSet('tags', newTag.id, newTag);
    return newTag;
  }, [fbSet]);

  const updateTag = useCallback((id: string, updated: Partial<Tag>) => {
    const currentTags = tagsRef.current;
    const tag = currentTags.find(t => t.id === id);
    if (!tag) return;
    
    const newTag = { ...tag, ...updated };
    setTags((prev) => prev.map((t) => (t.id === id ? newTag : t)));
    fbSet('tags', id, newTag);
  }, [fbSet]);

  const deleteTag = useCallback((id: string) => {
    setTags((prev) => prev.filter((tag) => tag.id !== id));
    fbDelete('tags', id);
  }, [fbDelete]);

  // Category CRUD
  const addCategory = useCallback((category: Omit<Category, 'id' | 'isCustom'>) => {
    const randomSuffix = Math.random().toString(36).substring(2, 9);
    const newCat: Category = { ...category, id: `cat-${Date.now()}-${randomSuffix}`, isCustom: true };
    setCategories((prev) => [...prev, newCat]);
    fbSet('categories', newCat.id, newCat);
    return newCat;
  }, [fbSet]);

  const updateCategory = useCallback((id: string, updated: Partial<Category>) => {
    const currentCats = categoriesRef.current;
    const cat = currentCats.find(c => c.id === id);
    if (!cat) return;

    const newCat = { ...cat, ...updated };
    setCategories((prev) => prev.map((c) => (c.id === id ? newCat : c)));
    fbSet('categories', id, newCat);
  }, [fbSet]);

  const deleteCategory = useCallback((id: string) => {
    setCategories((prev) => prev.filter((cat) => cat.id !== id));
    fbDelete('categories', id);
  }, [fbDelete]);

  // Platform CRUD
  const addPlatform = useCallback((platform: Omit<Platform, 'id' | 'profiles' | 'purchases'>) => {
    const randomSuffix = Math.random().toString(36).substring(2, 9);
    const newPlat: Platform = { 
      ...platform, 
      id: `plat-${Date.now()}-${randomSuffix}`, 
      profiles: [], 
      purchases: [],
      ownerId: user?.uid || ''
    };
    setPlatforms((prev) => {
      const next = [...prev, newPlat];
      platformsRef.current = next;
      return next;
    });
    const initialWrite = fbSet('platforms', newPlat.id, newPlat);
    pendingPlatformCreatesRef.current.set(newPlat.id, initialWrite);
    void initialWrite.finally(() => {
      if (pendingPlatformCreatesRef.current.get(newPlat.id) === initialWrite) {
        pendingPlatformCreatesRef.current.delete(newPlat.id);
      }
    });

    // Sync any custom profiles in the new platform into profilePresets
    if (newPlat.profiles && newPlat.profiles.length > 0) {
      let updatedPresets = [...profilePresetsRef.current];
      let changed = false;
      newPlat.profiles.forEach(prof => {
        if (prof.name && !updatedPresets.some(p => p.name.trim().toLowerCase() === prof.name.trim().toLowerCase())) {
          const newPreset: ProfilePreset = {
            id: `preset-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            name: prof.name,
            avatar: prof.avatar || { type: 'color', value: prof.name.slice(0, 2).toUpperCase(), bgColor: '#6366f1' },
          };
          updatedPresets.push(newPreset);
          fbSet('profilePresets', newPreset.id, newPreset);
          changed = true;
        }
      });
      if (changed) {
        setProfilePresets(updatedPresets);
        profilePresetsRef.current = updatedPresets;
      }
    }

    return newPlat;
  }, [fbSet, user?.uid]);

  const updatePlatform = useCallback((id: string, updated: Partial<Platform>) => {
    setPlatforms((prev) => {
      const plat = prev.find(p => p.id === id);
      if (!plat) return prev;

      const newPlat = { ...plat, ...updated };
      const next = prev.map((p) => (p.id === id ? newPlat : p));
      platformsRef.current = next;
      const changes = changedFields(plat, updated);
      if (Object.keys(changes).length) void fbMutatePlatform(id, { type: 'platform.update', changes }, newPlat);
      return next;
    });
  }, [fbMutatePlatform]);

  const deletePlatform = useCallback((id: string) => {
    setPlatforms((prev) => {
      const next = prev.filter((plat) => plat.id !== id);
      platformsRef.current = next;
      return next;
    });
    fbDelete('platforms', id);
  }, [fbDelete]);

  // Profile CRUD within platform
  const addProfile = useCallback((platformId: string, profile: Omit<Profile, 'id'>) => {
    const randomSuffix = Math.random().toString(36).substring(2, 9);
    const newProfile: Profile = { ...profile, id: `prof-${Date.now()}-${randomSuffix}` };
    const plat = platformsRef.current.find(p => p.id === platformId);
    if (!plat) return newProfile;

    const newPlat = { ...plat, profiles: [...(plat.profiles || []), newProfile] };
    const next = platformsRef.current.map(p => p.id === platformId ? newPlat : p);
    platformsRef.current = next;
    setPlatforms(next);
    void fbMutatePlatform(platformId, { type: 'profile.add', profile: newProfile }, newPlat);

    if (profile.name && !profilePresetsRef.current.some(p => p.name.trim().toLowerCase() === profile.name.trim().toLowerCase())) {
      const newPreset: ProfilePreset = {
        id: `preset-${Date.now()}-${randomSuffix}`,
        name: profile.name,
        avatar: profile.avatar || { type: 'color', value: profile.name.slice(0, 2).toUpperCase(), bgColor: '#6366f1' },
      };
      const updatedPresets = [...profilePresetsRef.current, newPreset];
      setProfilePresets(updatedPresets);
      profilePresetsRef.current = updatedPresets;
      void fbSet('profilePresets', newPreset.id, newPreset);
    }
    return newProfile;
  }, [fbMutatePlatform, fbSet]);

  const updateProfile = useCallback((platformId: string, profileId: string, updated: Partial<Profile>) => {
    const plat = platformsRef.current.find(p => p.id === platformId);
    const oldProfile = (plat?.profiles || []).find(p => p.id === profileId);
    if (!plat || !oldProfile) return;
    const changes = changedFields(oldProfile, updated);
    if (!Object.keys(changes).length) return;
    const newProfiles = plat.profiles.map(p => p.id === profileId ? { ...p, ...changes } : p);
    const newPlat = { ...plat, profiles: newProfiles };
    const next = platformsRef.current.map(p => p.id === platformId ? newPlat : p);
    platformsRef.current = next;
    setPlatforms(next);
    void fbMutatePlatform(platformId, { type: 'profile.update', id: profileId, changes }, newPlat);

    if (updated.name && !profilePresetsRef.current.some(p => p.name.trim().toLowerCase() === updated.name!.trim().toLowerCase())) {
      const newPreset: ProfilePreset = {
        id: `preset-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        name: updated.name,
        avatar: updated.avatar || { type: 'color', value: updated.name.slice(0, 2).toUpperCase(), bgColor: '#6366f1' },
      };
      const updatedPresets = [...profilePresetsRef.current, newPreset];
      setProfilePresets(updatedPresets);
      profilePresetsRef.current = updatedPresets;
      void fbSet('profilePresets', newPreset.id, newPreset);
    }
  }, [fbSet, fbMutatePlatform]);

  const deleteProfile = useCallback((platformId: string, profileId: string) => {
    const plat = platformsRef.current.find(p => p.id === platformId);
    if (!plat) return;
    const deleted = (plat.profiles || []).find(p => p.id === profileId);
    const newPlat = {
      ...plat,
      profiles: (plat.profiles || []).filter(p => p.id !== profileId),
      purchases: (plat.purchases || []).filter(p => p.profileId !== profileId)
    };
    const next = platformsRef.current.map(p => p.id === platformId ? newPlat : p);
    platformsRef.current = next;
    setPlatforms(next);
    void fbMutatePlatform(platformId, { type: 'profile.delete', id: profileId }, newPlat);

    if (deleted?.name) {
      const name = deleted.name.trim().toLowerCase();
      const stillPresent = next.some(p => (p.profiles || []).some(pr => pr.name.trim().toLowerCase() === name));
      if (!stillPresent) {
        const nextPresets = profilePresetsRef.current.filter(p => p.name.trim().toLowerCase() !== name && p.id !== profileId && p.id !== `preset-plat-${profileId}`);
        setProfilePresets(nextPresets);
        profilePresetsRef.current = nextPresets;
        void fbDelete('profilePresets', profileId);
        void fbDelete('profilePresets', `preset-plat-${profileId}`);
      }
    }
  }, [fbMutatePlatform, fbDelete]);

  // Purchase CRUD

  const validatePurchaseData = useCallback((productName: string, originalPrice: number, finalPrice: number) => {
    const trimmedName = (productName || '').trim();
    if (!trimmedName) {
      throw new Error('O nome do produto/serviço não pode ser vazio.');
    }
    if (trimmedName.length < 3) {
      throw new Error('O nome do produto deve conter pelo menos 3 caracteres.');
    }
    if (originalPrice <= 0) {
      throw new Error('O preço original deve ser maior que zero (positivo).');
    }
    if (!Number.isFinite(finalPrice) || finalPrice < 0) {
      throw new Error('O preço final não pode ser negativo ou inválido.');
    }
  }, []);

  const addPurchase = useCallback((platformId: string, purchase: Omit<Purchase, 'id'> & { date?: string }) => {
    validatePurchaseData(purchase.productName, purchase.originalPrice, purchase.finalPrice);
    const newPurchase: Purchase = syncBundledPurchaseDelivery({
      ...purchase, id: `pur-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      date: calendarDateKey(purchase.date) || localCalendarDate()
    });
    const plat = platformsRef.current.find(p => p.id === platformId);
    if (!plat) return newPurchase;
    const newPlat = { ...plat, purchases: [...(plat.purchases || []), newPurchase] };
    const next = platformsRef.current.map(p => p.id === platformId ? newPlat : p);
    platformsRef.current = next;
    setPlatforms(next);
    void fbMutatePlatform(platformId, { type: 'purchase.add', purchase: newPurchase }, newPlat);
    return newPurchase;
  }, [fbMutatePlatform, validatePurchaseData]);

  const updatePurchase = useCallback(async (platformId: string, purchaseId: string, updated: Partial<Purchase>, confirmCloud = false): Promise<boolean> => {
    const plat = platformsRef.current.find(p => p.id === platformId);
    const currentPurchase = (plat?.purchases || []).find(p => p.id === purchaseId);
    if (!plat || !currentPurchase) return false;

    const mergedName = updated.productName !== undefined ? updated.productName : currentPurchase.productName;
    const mergedOriginal = updated.originalPrice !== undefined ? updated.originalPrice : currentPurchase.originalPrice;
    const mergedFinal = updated.finalPrice !== undefined ? updated.finalPrice : currentPurchase.finalPrice;
    validatePurchaseData(mergedName, mergedOriginal, mergedFinal);

    // Keep the parent purchase in sync with all bundle items.
    // This same centralized path handles the platform card, the purchases
    // page and edits made in the purchase modal.
    const normalized = syncBundledPurchaseDelivery(
      { ...currentPurchase, ...updated },
      currentPurchase
    );
    const changes = changedFields(currentPurchase, normalized);
    if (Object.keys(changes).length) {
      const newPlat = {
        ...plat,
        purchases: plat.purchases.map(p => p.id === purchaseId ? normalized : p)
      };
      const next = platformsRef.current.map(p => p.id === platformId ? newPlat : p);
      platformsRef.current = next;
      setPlatforms(next);
      fbMutatePlatform(platformId, { type: 'purchase.update', id: purchaseId, changes }, newPlat);
    }
    if (!confirmCloud || !user || isGuest || isDemoActive) return true;
    const uid = user.uid;
    const hasPendingPurchase = () => getPendingMutations(uid).some(op =>
      op.platformId === platformId && op.mutation.type === 'purchase.update' && op.mutation.id === purchaseId);
    void flushPendingPlatformMutations();
    const deadline = Date.now() + 30000;
    while (auth.currentUser?.uid === uid && hasPendingPurchase() && Date.now() < deadline) {
      if (!mutationFlushRunningRef.current) return false;
      await new Promise<void>(resolve => window.setTimeout(resolve, 250));
    }
    return auth.currentUser?.uid === uid && !hasPendingPurchase();
  }, [fbMutatePlatform, validatePurchaseData, user?.uid, isGuest, isDemoActive, flushPendingPlatformMutations]);

  const deletePurchase = useCallback((platformId: string, purchaseId: string) => {
    const plat = platformsRef.current.find(p => p.id === platformId);
    if (!plat) return;
    const newPlat = { ...plat, purchases: (plat.purchases || []).filter(p => p.id !== purchaseId) };
    const next = platformsRef.current.map(p => p.id === platformId ? newPlat : p);
    platformsRef.current = next;
    setPlatforms(next);
    void fbMutatePlatform(platformId, { type: 'purchase.delete', id: purchaseId }, newPlat);
  }, [fbMutatePlatform]);

  // Status CRUD

  const addStatus = useCallback((status: Omit<Status, 'id' | 'isCustom'>) => {
    const randomSuffix = Math.random().toString(36).substring(2, 9);
    const newStatus: Status = { ...status, id: `status-${Date.now()}-${randomSuffix}`, isCustom: true };
    setStatuses((prev) => [...prev, newStatus]);
    fbSet('statuses', newStatus.id, newStatus);
    return newStatus;
  }, [fbSet]);

  const updateStatus = useCallback((id: string, updated: Partial<Status>) => {
    const currentStatuses = statusesRef.current;
    const status = currentStatuses.find(s => s.id === id);
    if (!status) return;

    const newStatus = { ...status, ...updated };
    setStatuses((prev) => prev.map((s) => (s.id === id ? newStatus : s)));
    fbSet('statuses', id, newStatus);
  }, [fbSet]);

  const deleteStatus = useCallback((id: string) => {
    setStatuses((prev) => prev.filter((s) => s.id !== id));
    fbDelete('statuses', id);
  }, [fbDelete]);

  // Profile Presets CRUD
  const addProfilePreset = useCallback((preset: Omit<ProfilePreset, 'id'>) => {
    const randomSuffix = Math.random().toString(36).substring(2, 9);
    const newPreset: ProfilePreset = { ...preset, id: `preset-${Date.now()}-${randomSuffix}`, ownerId: user?.uid };
    setProfilePresets((prev) => [...prev, newPreset]);
    fbSet('profilePresets', newPreset.id, newPreset);
    return newPreset;
  }, [fbSet, user?.uid]);

  const updateProfilePreset = useCallback((id: string, updated: Partial<ProfilePreset>) => {
    let oldName = '';
    setProfilePresets((prev) => {
      const preset = prev.find(p => p.id === id);
      if (!preset) return prev;
      oldName = preset.name;
      const newPreset = { ...preset, ...updated };
      const next = prev.map((p) => (p.id === id ? newPreset : p));
      profilePresetsRef.current = next;
      fbSet('profilePresets', id, newPreset);
      return next;
    });

    // Also update any platform profiles that match this preset (by name or id)
    setPlatforms((prev) => {
      let changed = false;
      const next = prev.map((plat) => {
        let platChanged = false;
        const newProfiles = (plat.profiles || []).map((prof) => {
          if ((oldName && prof.name.trim().toLowerCase() === oldName.trim().toLowerCase()) || prof.id === id) {
            platChanged = true;
            changed = true;
            return {
              ...prof,
              name: updated.name !== undefined ? updated.name : prof.name,
              email: updated.email !== undefined ? updated.email : prof.email,
              username: updated.username !== undefined ? updated.username : prof.username,
              password: updated.password !== undefined ? updated.password : prof.password,
              accessLink: updated.accessLink !== undefined ? updated.accessLink : prof.accessLink,
              description: updated.description !== undefined ? updated.description : prof.description,
              avatar: updated.avatar !== undefined ? updated.avatar : prof.avatar,
            };
          }
          return prof;
        });

        if (platChanged) {
          const updatedPlat = { ...plat, profiles: newProfiles };
          fbSet('platforms', plat.id, updatedPlat);
          return updatedPlat;
        }
        return plat;
      });

      if (changed) {
        platformsRef.current = next;
        return next;
      }
      return prev;
    });
  }, [fbSet]);

  const deleteProfilePreset = useCallback((id: string) => {
    let deletedPreset = profilePresetsRef.current.find(p => p.id === id);
    const nextPresets = profilePresetsRef.current.filter((p) => p.id !== id);
    setProfilePresets(nextPresets);
    profilePresetsRef.current = nextPresets;
    fbDelete('profilePresets', id);

    if (deletedPreset) {
      const deletedName = deletedPreset.name.trim().toLowerCase();
      setPlatforms((prev) => {
        let changed = false;
        const next = prev.map((plat) => {
          const filteredProfiles = (plat.profiles || []).filter((prof) => {
            const matchesName = prof.name && prof.name.trim().toLowerCase() === deletedName;
            const matchesId = prof.id === id || `preset-plat-${prof.id}` === id;
            if (matchesName || matchesId) {
              changed = true;
              return false;
            }
            return true;
          });
          if (filteredProfiles.length !== (plat.profiles || []).length) {
            const updatedPlat = { ...plat, profiles: filteredProfiles };
            fbSet('platforms', plat.id, updatedPlat);
            return updatedPlat;
          }
          return plat;
        });
        if (changed) {
          platformsRef.current = next;
          return next;
        }
        return prev;
      });
    }
  }, [fbDelete, fbSet]);

  const reorderProfilePresets = useCallback((newPresets: ProfilePreset[]) => {
    setProfilePresets(newPresets);
    profilePresetsRef.current = newPresets;
    newPresets.forEach((p) => {
      fbSet('profilePresets', p.id, p);
    });
  }, [fbSet]);

  const saveStatuses = useCallback(async (newStatuses: Status[]) => {
    const orderedStatuses = orderPurchaseStatuses(newStatuses);
    const currentStatuses = statusesRef.current;
    const deleted = currentStatuses.filter(cs => !orderedStatuses.some(ns => ns.id === cs.id));

    setStatuses(orderedStatuses);
    statusesRef.current = orderedStatuses;
    
    for (const s of newStatuses) {
      await fbSet('statuses', s.id, s);
    }
    for (const s of deleted) {
      await fbDelete('statuses', s.id);
    }
  }, [fbSet, fbDelete]);

  const saveCategories = useCallback(async (newCategories: Category[]) => {
    const currentCategories = categoriesRef.current;
    const deleted = currentCategories.filter(cc => !newCategories.some(nc => nc.id === cc.id));
    
    setCategories(newCategories);
    categoriesRef.current = newCategories;
    
    for (const c of newCategories) {
      await fbSet('categories', c.id, c);
    }
    for (const c of deleted) {
      await fbDelete('categories', c.id);
    }
  }, [fbSet, fbDelete]);

  const saveProfilePresets = useCallback(async (newPresets: ProfilePreset[]) => {
    const currentPresets = profilePresetsRef.current;
    const deleted = currentPresets.filter(cp => !newPresets.some(np => np.id === cp.id));
    
    setProfilePresets(newPresets);
    profilePresetsRef.current = newPresets;

    if (user?.uid) {
      safeSetItem(`hub_user_${user.uid}_profile_presets`, JSON.stringify(newPresets));
    } else {
      safeSetItem('hub_profile_presets', JSON.stringify(newPresets));
    }
    
    for (const p of newPresets) {
      await fbSet('profilePresets', p.id, p);
    }
    for (const p of deleted) {
      await fbDelete('profilePresets', p.id);
    }

    if (deleted.length > 0) {
      const deletedNames = new Set(deleted.map(p => p.name.trim().toLowerCase()));
      setPlatforms((prev) => {
        let changed = false;
        const next = prev.map((plat) => {
          const filteredProfiles = (plat.profiles || []).filter((prof) => {
            const matchesName = prof.name && deletedNames.has(prof.name.trim().toLowerCase());
            const matchesId = deleted.some(d => d.id === prof.id || d.id === `preset-plat-${prof.id}`);
            if (matchesName || matchesId) {
              changed = true;
              return false;
            }
            return true;
          });
          if (filteredProfiles.length !== (plat.profiles || []).length) {
            const updatedPlat = { ...plat, profiles: filteredProfiles };
            fbSet('platforms', plat.id, updatedPlat);
            return updatedPlat;
          }
          return plat;
        });
        if (changed) {
          platformsRef.current = next;
          return next;
        }
        return prev;
      });
    }
  }, [fbSet, fbDelete, user]);

  const importData = useCallback(async (data: any) => {
    if (!user) return;
    isClearingRef.current = true;

    try {
      if (data.platforms) {
        for (const p of data.platforms) {
          const newP = { ...p, ownerId: user.uid };
          await fbSet('platforms', p.id, newP);
        }
      }
      if (data.profilePresets) {
        for (const pr of data.profilePresets) {
          const newPr = { ...pr, ownerId: user.uid };
          await fbSet('profilePresets', pr.id, newPr);
        }
      }
      if (data.categories) {
        for (const c of data.categories) {
          if (c.isCustom) await fbSet('categories', c.id, { ...c, ownerId: user.uid });
        }
      }
      addToast('Dados importados com sucesso! Sincronizando...', 'success');
    } catch (err) {
      console.error('Import failed:', err);
      addToast('Erro ao importar dados.', 'error');
    } finally {
      setTimeout(() => {
        isClearingRef.current = false;
      }, 3000);
    }
  }, [user, fbSet, addToast]);

  const clearAllData = useCallback(async () => {
    if (!user) return;

    isClearingRef.current = true;
    
    // 1. Reset local states IMMEDIATELY for instant UI feedback
    const userTags = tagsRef.current;
    const userCats = categoriesRef.current;
    const userPlats = platformsRef.current;
    const userStatuses = statusesRef.current;
    const userPresets = profilePresetsRef.current;

    setTags(DEFAULT_TAGS);
    setCategories(DEFAULT_CATEGORIES);
    setPlatforms([]);
    setStatuses(DEFAULT_STATUSES);
    setProfilePresets(DEFAULT_PROFILE_PRESETS);

    // Update refs immediately to avoid stale data backup
    tagsRef.current = DEFAULT_TAGS;
    categoriesRef.current = DEFAULT_CATEGORIES;
    platformsRef.current = [];
    statusesRef.current = DEFAULT_STATUSES;
    profilePresetsRef.current = DEFAULT_PROFILE_PRESETS;

    // 2. Clear localStorage IMMEDIATELY
    const keys = [
      'hub_tags', 'hub_categories', 'hub_platforms', 'hub_statuses',
      `hub_user_${user.uid}_tags`, `hub_user_${user.uid}_categories`,
      `hub_user_${user.uid}_platforms`, `hub_user_${user.uid}_statuses`,
      `hub_user_${user.uid}_profile_presets`
    ];
    keys.forEach(k => safeRemoveItem(k));
    
    // Clear refs to avoid immediate re-save
    lastTagsRef.current = null;
    lastCategoriesRef.current = null;
    lastPlatformsRef.current = null;
    lastStatusesRef.current = null;
    lastPresetsRef.current = null;

    try {
      // 3. Delete everything from Firestore
      if (!isGuest) {
        const deletePromises: Promise<void>[] = [];
        
        userTags.forEach(t => deletePromises.push(fbDelete('tags', t.id)));
        userCats.filter(c => c.isCustom).forEach(c => deletePromises.push(fbDelete('categories', c.id)));
        userPlats.forEach(p => deletePromises.push(fbDelete('platforms', p.id)));
        userStatuses.filter(s => s.isCustom).forEach(s => deletePromises.push(fbDelete('statuses', s.id)));
        userPresets.forEach(p => deletePromises.push(fbDelete('profilePresets', p.id)));
        
        await Promise.all(deletePromises);
      }
    } finally {
      // Reset the flag after a delay to allow snapshots to settle
      setTimeout(() => {
        isClearingRef.current = false;
      }, 5000);
    }
  }, [user, isGuest, fbDelete]);

  // Diagnose server reachability independently of pending Firebase writes.
  // Previously waitForPendingWrites blocked the server check and produced a
  // generic timeout even when the exact problem was an unacknowledged write.
  const retryCloudSync = useCallback(async () => {
    if (!user || isGuest || isDemoActive || cloudRetryRunningRef.current) return;
    cloudRetryRunningRef.current = true;
    setCloudRetrying(true);
    setCloudRetryMessage('Iniciando diagnóstico de conexão…');
    const withDeadline = <T,>(task: Promise<T>, milliseconds: number): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('timeout')), milliseconds);
        task.then(
          value => { window.clearTimeout(timer); resolve(value); },
          error => { window.clearTimeout(timer); reject(error); }
        );
      });
    const describeError = (error: unknown, stage: string): string => {
      const code = (error as { code?: string })?.code || '';
      if ((error as Error)?.message === 'timeout') return `${stage}: não houve resposta do Firebase dentro do prazo.`;
      if (code.includes('permission-denied')) return `${stage}: o servidor negou permissão para esta conta.`;
      if (code.includes('unauthenticated')) return `${stage}: a autenticação não foi aceita pelo servidor.`;
      if (code.includes('unavailable') || code.includes('deadline-exceeded')) return `${stage}: conexão com o serviço indisponível.`;
      return `${stage}: a confirmação falhou (${code || 'erro não identificado'}).`;
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setCloudSyncStatus('cache');
        setCloudRetryMessage('O aparelho informa estar sem internet. Seus dados locais foram preservados.');
        return;
      }
      let networkError: string | null = null;
      let serverError: string | null = null;
      let writeError: string | null = null;
      let serverResponded = false;

      setCloudRetryMessage('1/3 — Verificando a conexão do Firebase…');
      try {
        await withDeadline(enableNetwork(db), 8000);
      } catch (error) {
        networkError = describeError(error, 'Conexão');
      }

      // Query the server BEFORE waiting on the write queue. This tells us
      // whether the user's session/database can be reached at all.
      setCloudRetryMessage('2/3 — Consultando as contas no servidor…');
      try {
        const snapshot = await withDeadline(
          getDocsFromServer(collection(db, 'users', user.uid, 'platforms')), 12000
        );
        serverResponded = true;
        const realDocs = snapshot.docs.filter(entry => !isMediaDocument(entry.data()));
        setCloudPlatformCount(realDocs.length);
        setCloudProfileCount(realDocs.reduce((sum, entry) =>
          sum + ((entry.data() as Platform).profiles || []).length, 0));
        setCloudLastConfirmed(new Date().toISOString());
      } catch (error) {
        serverError = describeError(error, 'Consulta ao servidor');
      }

      // SDK writes can be held by other collections (tags, statuses, etc.)
      // and aren't necessarily related to the platforms shown on screen.
      if (firebasePendingRef.current) {
        setCloudRetryMessage('3/3 — Aguardando gravações pendentes do Firebase…');
        try {
          await withDeadline(waitForPendingWrites(db), 12000);
          firebasePendingRef.current = false;
          setFirebasePendingWrites(false);
        } catch (error) {
          writeError = describeError(error, 'Gravações pendentes');
        }
      }

      if (!serverError && !networkError) {
        setCloudRetryMessage('3/3 — Verificando alterações locais…');
        // Firestore transactions remain on their own durable queue.
        // This may continue until connectivity is restored; don't block the
        // diagnostic button awaiting a stalled transaction.
        void flushPendingPlatformMutations();
      }

      const queued = getPendingMutations(user.uid).length;
      setQueuedMutationCount(queued);
      setCloudPendingWrites(firebasePendingRef.current || queued > 0);

      const details = [networkError, serverError, writeError].filter(Boolean);
      if (details.length) {
        const message = details.join(' ') +
          ' Seus dados locais não foram apagados. Não limpe o cache até resolver.';
        setCloudRetryMessage(message);
        setCloudSyncError(message);
        setCloudSyncStatus('error');
      } else if (queued > 0 || firebasePendingRef.current) {
        setCloudRetryMessage(`Servidor respondeu, mas ainda há alterações aguardando confirmação: ${queued} na fila do aplicativo${firebasePendingRef.current ? ' e gravações do Firebase' : ''}.`);
        setCloudSyncStatus('online');
        setCloudSyncError(null);
      } else if (serverResponded) {
        setCloudSyncStatus('online');
        setCloudSyncError(null);
        setCloudRetryMessage('Consulta ao servidor concluída; não há pendências detectadas neste momento. Confira também o outro dispositivo.');
      } else {
        setCloudRetryMessage('Não foi possível confirmar o servidor. Os dados do navegador estão preservados.');
        setCloudSyncStatus('error');
      }
    } catch (error) {
      const message = describeError(error, 'Verificação');
      setCloudRetryMessage(message + ' Não limpe os dados deste dispositivo.');
      setCloudSyncError(message);
      setCloudSyncStatus('error');
    } finally {
      cloudRetryRunningRef.current = false;
      setCloudRetrying(false);
    }
  }, [user?.uid, isGuest, isDemoActive, flushPendingPlatformMutations]);

  // Confirma os dados diretamente no servidor, sem usar cache e sem
  // sobrescrever/mesclar informações de nenhum dispositivo.
  const verifyCloudSync = useCallback(async () => {
    if (!user || isGuest || isDemoActive) return;
    setCloudChecking(true);
    try {
      const snap = await getDocsFromServer(collection(db, 'users', user.uid, 'platforms'));
      const remote = snap.docs.filter(d => !isMediaDocument(d.data()))
        .map(d => ({ ...(d.data() as Platform), id: d.id }));
      const cloudProfiles = remote.reduce((sum, p) => sum + (p.profiles || []).length, 0);
      const local = platformsRef.current;
      setCloudPlatformCount(remote.length);
      setCloudProfileCount(cloudProfiles);
      setCloudLastConfirmed(new Date().toISOString());
      // This is a direct server read; queued local changes may still be awaiting
      // commit. Do not claim that pending writes have been acknowledged here.
      setCloudSyncStatus('online');
      const queued = getPendingMutations(user.uid).length;
      setQueuedMutationCount(queued);
      setCloudPendingWrites(firebasePendingRef.current || queued > 0);
      if (!queued) setCloudSyncError(null);
      const localProfileCount = local.reduce((sum, p) => sum + (p.profiles || []).length, 0);
      if (local.length !== remote.length || localProfileCount !== cloudProfiles) {
        addToast('Contagem local diferente da nuvem. Os dados do servidor foram consultados sem sobrescrever nada.', 'warning', 6500);
      } else {
        addToast('Consulta ao servidor concluída. As contagens coincidem, mas isso não confirma todas as gravações pendentes.', 'success', 4500);
      }
    } catch (error) {
      console.error('Falha ao consultar contagem remota:', error);
      setCloudSyncStatus('error');
      setCloudSyncError('Não foi possível consultar o servidor. Verifique internet e conta conectada.');
    } finally {
      setCloudChecking(false);
    }
  }, [user?.uid, isGuest, isDemoActive, addToast]);

  return useMemo(() => ({
    tags, addTag, updateTag, deleteTag,
    categories, addCategory, updateCategory, deleteCategory, saveCategories,
    platforms, addPlatform, updatePlatform, deletePlatform,
    addProfile, updateProfile, deleteProfile,
    addPurchase, updatePurchase, deletePurchase,
    statuses, addStatus, updateStatus, deleteStatus, saveStatuses,
    profilePresets, addProfilePreset, updateProfilePreset, deleteProfilePreset, reorderProfilePresets, saveProfilePresets,
    importData,
    clearAllData,
    isDemoActive, setDemoActive,
    cloudSyncStatus, cloudPendingWrites, cloudLastConfirmed, cloudProfileCount,
    cloudPlatformCount, cloudSyncError, cloudChecking, verifyCloudSync,
    queuedMutationCount, firebasePendingWrites, missingCloudMediaCount, pendingPlatformDetails, retryCloudSync, cloudRetrying, cloudRetryMessage,
  }), [
    tags, addTag, updateTag, deleteTag,
    categories, addCategory, updateCategory, deleteCategory, saveCategories,
    platforms, addPlatform, updatePlatform, deletePlatform,
    addProfile, updateProfile, deleteProfile,
    addPurchase, updatePurchase, deletePurchase,
    statuses, addStatus, updateStatus, deleteStatus, saveStatuses,
    profilePresets, addProfilePreset, updateProfilePreset, deleteProfilePreset, reorderProfilePresets, saveProfilePresets,
    importData,
    clearAllData,
    isDemoActive, setDemoActive,
    cloudSyncStatus, cloudPendingWrites, cloudLastConfirmed, cloudProfileCount,
    cloudPlatformCount, cloudSyncError, cloudChecking, verifyCloudSync,
    queuedMutationCount, firebasePendingWrites, missingCloudMediaCount, pendingPlatformDetails, retryCloudSync, cloudRetrying, cloudRetryMessage
  ]);
}
