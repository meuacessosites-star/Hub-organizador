import { safeUrl, nextPurchaseStatus, localCalendarDate, formatCalendarDateBR, calendarDateKey, formatMoneyBR } from "../lib/utils";
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { Platform, Purchase, PurchaseStatus, Category, Tag as TagType, Status } from '../types';
import {
  Search,
  SlidersHorizontal,
  Calendar,
  ExternalLink,
  ChevronRight,
  ShoppingBag,
  DollarSign,
  Package,
  CheckCircle,
  Truck,
  ArrowUpDown,
  RotateCcw,
  Tag,
  Eye,
  Plus,
  CreditCard,
  Receipt,
  Square,
  CheckSquare,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { FullScreenCarousel } from './FullScreenCarousel';
import { getPlatformColor, getInitials, getDomainFromInput, getLogoUrl } from '../utils/logoHelper';
import { SmartImage, preloadImages } from './SmartImage';
import { CategoryChartPanel } from './CategoryChartPanel';
import { useToast } from '../context/ToastContext';
import { PaymentMethodIcon, getPaymentMethodLabel } from './PaymentMethodIcon';
import { ProfileAvatarDisplay } from './ProfileAvatarDisplay';
import { BundleItemStatusPicker } from './BundleItemStatusPicker';

interface PurchasesViewProps {
  platforms: Platform[];
  categories: Category[];
  statuses: Status[];
  tags: TagType[]; // Enhanced tags
  onViewPurchase: (platformId: string, purchase: Purchase) => void;
  onEditPurchase: (platformId: string, purchase: Purchase) => void;
  onAddPurchase: (platformId: string) => void;
  highlightedPurchaseId?: string | null;
  onClearHighlight?: () => void;
  initialSearchQuery?: string;
  onClearInitialSearch?: () => void;
  globalSearchQuery?: string;
  onGlobalSearchChange?: (value: string) => void;
  onDeletePurchase: (platformId: string, purchaseId: string) => void;
}

const formatImageUrl = (url: string) => {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  if (trimmed.startsWith('/api/proxy-image?url=')) {
    return trimmed;
  }

  if (trimmed.startsWith('https://corsproxy.io/?')) {
    const extracted = decodeURIComponent(trimmed.replace('https://corsproxy.io/?', ''));
    if (extracted && (extracted.includes('amazon') || extracted.includes('media-amazon') || extracted.includes('ssl-images-amazon') || extracted.includes('unsplash'))) {
      return extracted;
    }
    return trimmed;
  }

  let rawUrl = trimmed;
  if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
    if (rawUrl.startsWith('//')) {
      rawUrl = `https:${rawUrl}`;
    } else {
      const cleanHash = rawUrl.replace(/^\/?(file\/)?/, '');
      rawUrl = `https://down-br.img.susercontent.com/file/${cleanHash}`;
    }
  }

  // Direct URLs for Amazon, Unsplash, and standard images
  if (
    rawUrl.includes('amazon') ||
    rawUrl.includes('media-amazon') ||
    rawUrl.includes('ssl-images-amazon') ||
    rawUrl.includes('unsplash.com')
  ) {
    return rawUrl;
  }

  // Proxy for Shopee CDN images
  if (rawUrl.includes('susercontent.com') || rawUrl.includes('shopee')) {
    return `/api/proxy-image?url=${encodeURIComponent(rawUrl)}`;
  }

  return rawUrl;
};

const handleImgError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
  const target = e.currentTarget;
  const currentSrc = target.src || '';

  if (currentSrc.includes('/api/proxy-image?url=')) {
    const raw = decodeURIComponent(currentSrc.split('/api/proxy-image?url=')[1] || '');
    if (raw) {
      target.src = `https://corsproxy.io/?${encodeURIComponent(raw)}`;
      return;
    }
  } else if (currentSrc.includes('corsproxy.io/?')) {
    const raw = decodeURIComponent(currentSrc.split('corsproxy.io/?')[1] || '');
    if (raw) {
      target.src = `https://wsrv.nl/?url=${encodeURIComponent(raw)}`;
      return;
    }
  } else if (currentSrc.includes('wsrv.nl/?url=')) {
    const raw = decodeURIComponent(currentSrc.split('wsrv.nl/?url=')[1] || '');
    if (raw) {
      target.src = raw;
      return;
    }
  } else if (currentSrc.startsWith('http') && !currentSrc.startsWith('data:')) {
    target.src = `/api/proxy-image?url=${encodeURIComponent(currentSrc)}`;
    return;
  }

  target.style.opacity = '0.3';
};

const CardCarousel = ({ images, productName, onOpenFullScreen }: { images: string[]; productName: string, onOpenFullScreen: (index: number) => void }) => {
  const [currentIndex, setCurrentIndex] = useState(0);

  const next = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setCurrentIndex((prev) => (prev + 1) % images.length);
  };

  const prev = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  return (
    <div className="w-full flex flex-col bg-neutral-100 dark:bg-black">
      <div className="w-full h-52 relative group/carousel overflow-hidden flex items-center justify-center bg-neutral-100 dark:bg-black/40">
        {/* Blurred Background */}
        <div 
          className="absolute inset-0 bg-cover bg-center blur-2xl opacity-20 transition-all duration-500"
          style={{ backgroundImage: `url(${formatImageUrl(images[currentIndex])})` }}
        />
        {/* Image Container */}
        <motion.div 
          className="relative w-full h-full flex items-center justify-center p-4 z-10 cursor-pointer" 
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.2}
          onDragEnd={(_, info) => {
            if (info.offset.x > 50) prev(null as any);
            else if (info.offset.x < -50) next(null as any);
          }}
          onClick={() => onOpenFullScreen(currentIndex)}
          initial={false}
          animate={{ x: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
        >
          <SmartImage
            key={currentIndex}
            src={images[currentIndex]}
            alt={`${productName} - Foto ${currentIndex + 1}`}
            objectFit="contain"
            className="max-w-full max-h-full select-none shadow-2xl rounded-sm"
          />
        </motion.div>
      </div>

      {/* Thumbnail Strip */}
      {images.length > 1 && (
        <div className="h-14 flex items-center gap-2 px-3 overflow-x-auto scrollbar-hide border-t border-neutral-200 dark:border-[#2a2d40]/40">
          {images.map((img, i) => (
            <button
              key={`thumb-${i}`}
              onClick={(e) => {
                e.stopPropagation();
                setCurrentIndex(i);
              }}
              className={`w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 cursor-pointer transition-all border-2 ${
                currentIndex === i 
                  ? 'border-indigo-500 shadow-[0_0_8px_rgba(79,70,229,0.5)] scale-105' 
                  : 'border-transparent opacity-60 hover:opacity-100'
              }`}
            >
              <SmartImage src={img} alt="Foto do produto" className="w-full h-full object-cover"/>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const SearchableFilterSelect = ({
  label,
  value,
  onChange,
  options,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  options: { value: string; label: string; icon?: string }[];
  placeholder: string;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');

  const filteredOptions = useMemo(() => {
    return options.filter((opt) =>
      opt.label.toLowerCase().includes(filterQuery.toLowerCase())
    );
  }, [options, filterQuery]);

  const selectedOption = options.find((opt) => opt.value === value);

  return (
    <div className={`flex flex-col gap-1 relative select-none ${isOpen ? 'z-[70]' : 'z-10'}`}>
      <label className="text-[10px] font-bold text-neutral-400 uppercase">{label}</label>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="h-10 px-3 rounded-lg border border-neutral-200 text-xs bg-neutral-50 text-neutral-700 dark:bg-[#0a0a0a] dark:border-white/[0.08] dark:text-neutral-300 focus:outline-none flex items-center justify-between cursor-pointer w-full"
      >
        <span className="truncate flex items-center gap-1.5">
          {selectedOption?.icon && <span className="shrink-0">{selectedOption.icon}</span>}
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="text-[10px] text-neutral-400 shrink-0">▼</span>
      </button>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => { setIsOpen(false); setFilterQuery(''); }} />
          <div className="absolute top-[54px] left-0 right-0 max-h-60 overflow-y-auto bg-white dark:bg-[#050505] border border-neutral-200 dark:border-white/[0.08] rounded-lg shadow-xl z-50 p-2 flex flex-col gap-1.5 animate-in fade-in zoom-in-95 duration-150">
            <div className="relative shrink-0">
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Pesquisar..."
                className="w-full h-8 pl-7 pr-3.5 rounded-md text-[11px] bg-neutral-50 border border-neutral-100 text-neutral-800 placeholder-neutral-400 focus:outline-none focus:border-indigo-500 dark:bg-[#0a0a0a] dark:border-white/[0.08] dark:text-neutral-200"
              />
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            </div>

            <div className="flex flex-col gap-0.5 max-h-40 overflow-y-auto pr-0.5 scrollbar-thin">
              {filteredOptions.length === 0 ? (
                <span className="text-[10px] text-neutral-400 text-center py-2 italic">Nenhuma opção</span>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSel = opt.value === value;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      onClick={() => {
                        onChange(opt.value);
                        setIsOpen(false);
                        setFilterQuery('');
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isSel
                          ? 'bg-indigo-500 text-white font-semibold'
                          : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-[#111219]/80'
                      }`}
                    >
                      {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const STATUS_LIST = [
  { value: 'todos', label: 'Todos os Status' },
];

export const PurchasesView: React.FC<PurchasesViewProps> = ({
  platforms,
  categories,
  statuses,
  tags,
  onViewPurchase,
  onEditPurchase,
  onAddPurchase,
  highlightedPurchaseId,
  onClearHighlight,
  globalSearchQuery = '',
  onGlobalSearchChange,
  onDeletePurchase,
}) => {
  const { addToast } = useToast();

  // Bulk purchase select states
  const [showPurchaseBulkSelect, setShowPurchaseBulkSelect] = useState(false);
  const [selectedPurchaseKeys, setSelectedPurchaseKeys] = useState<Set<string>>(new Set());
  const [showPurchaseBulkDeleteConfirm, setShowPurchaseBulkDeleteConfirm] = useState(false);

  const handleToggleSelectPurchase = (platformId: string, purchaseId: string) => {
    const key = `${platformId}:${purchaseId}`;
    setSelectedPurchaseKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleBulkDeletePurchases = () => {
    if (selectedPurchaseKeys.size === 0) return;
    
    selectedPurchaseKeys.forEach((key) => {
      const [platformId, purchaseId] = key.split(':');
      onDeletePurchase(platformId, purchaseId);
    });

    addToast(`${selectedPurchaseKeys.size} compra(s) excluída(s) com sucesso! 🗑️`, 'info');
    setSelectedPurchaseKeys(new Set());
    setShowPurchaseBulkSelect(false);
    setShowPurchaseBulkDeleteConfirm(false);
  };

  // Filters State
  const [search, setSearch] = useState(globalSearchQuery);

  React.useEffect(() => {
    setSearch(globalSearchQuery);
  }, [globalSearchQuery]);

  // Scroll to highlighted purchase
  React.useEffect(() => {
    if (highlightedPurchaseId) {
      // Small delay to ensure the view has rendered
      const timer = setTimeout(() => {
        const element = document.getElementById(`purchase-card-${highlightedPurchaseId}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          
          // Clear highlight after 3 seconds
          const clearTimer = setTimeout(() => {
            if (onClearHighlight) onClearHighlight();
          }, 3000);
          
          return () => clearTimeout(clearTimer);
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [highlightedPurchaseId, onClearHighlight]);

  const cycleStatus = (e: React.MouseEvent, platformId: string, purchase: Purchase) => {
    e.stopPropagation();
    const nextStatus = nextPurchaseStatus(statuses, purchase.status);
    if (!nextStatus) return; // Resultados finais só são modificados na edição da compra.
    const updatedPurchase = {
      ...purchase,
      status: nextStatus,
      deliveryDate: nextStatus === 'entregue' && !purchase.deliveryDate
        ? localCalendarDate()
        : purchase.deliveryDate
    };
    
    onEditPurchase(platformId, updatedPurchase);
  };

  const changeBundleItemStatus = (platformId: string, purchase: Purchase, itemIndex: number, nextStatus: string) => {
    if (!purchase.bundleItems?.[itemIndex]) return;
    const updatedBundleItems = purchase.bundleItems.map((item, index) =>
      index === itemIndex ? { ...item, status: nextStatus } : item
    );
    onEditPurchase(platformId, { ...purchase, bundleItems: updatedBundleItems });
  };
  const [platformFilter, setPlatformFilter] = useState('todos');
  const [profileFilter, setProfileFilter] = useState('todos');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [tagFilter, setTagFilter] = useState('todos');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortOrder, setSortOrder] = useState<'date_desc' | 'date_asc' | 'price_desc' | 'price_asc'>('date_desc');
  const [showFilters, setShowFilters] = useState(false);

  // Limpa a busca, todos os filtros, a ordenação e qualquer seleção em massa.
  // Nenhuma compra é modificada ou excluída por esta ação.
  const clearAllFilters = () => {
    setSearch('');
    onGlobalSearchChange?.('');
    setPlatformFilter('todos');
    setProfileFilter('todos');
    setStatusFilter('todos');
    setTagFilter('todos');
    setStartDate('');
    setEndDate('');
    setSortOrder('date_desc');
    setShowFilters(false);
    setSelectedPurchaseKeys(new Set());
    setShowPurchaseBulkSelect(false);
    setShowPurchaseBulkDeleteConfirm(false);
  };

  const [fullScreenCarousel, setFullScreenCarousel] = useState<{images: string[]; initialIndex: number; purchaseId?: string; platformId?: string} | null>(null);

  const openFullScreen = (images: string[], index: number) => {
    setFullScreenCarousel({ images, initialIndex: index });
  };

  // Flat list of all purchases across all platforms
  const allPurchases = useMemo(() => {
    const list: Array<Purchase & { platformId: string; platformName: string; platformLogo: string; platformUrl: string }> = [];
    platforms.forEach((plat) => {
      plat.purchases.forEach((pur) => {
        list.push({
          ...pur,
          platformId: plat.id,
          platformName: plat.name,
          platformLogo: plat.logoUrl || '',
          platformUrl: plat.url,
        });
      });
    });
    return list;
  }, [platforms]);

  // Preload purchase images into browser/memory cache for instant rendering
  React.useEffect(() => {
    const imgs: string[] = [];
    allPurchases.forEach((p) => {
      if (p.image) imgs.push(p.image);
      if (p.images && Array.isArray(p.images)) {
        p.images.forEach((img) => {
          if (img) imgs.push(img);
        });
      }
      if (p.platformLogo) imgs.push(p.platformLogo);
    });
    preloadImages(imgs);
  }, [allPurchases]);

  // Unique Tags
  const allTags = useMemo(() => {
    const tagsSet = new Set<string>();
    allPurchases.forEach(p => p.tags?.forEach(t => tagsSet.add(t)));
    return Array.from(tagsSet).sort();
  }, [allPurchases]);

  // List of all unique profiles across platforms for the buyer filter
  const allProfiles = useMemo(() => {
    const profilesMap = new Map<string, { id: string; name: string; avatar: any }>();
    platforms.forEach((p) => {
      p.profiles.forEach((prof) => {
        profilesMap.set(prof.id, {
          id: prof.id,
          name: prof.name,
          avatar: prof.avatar,
        });
      });
    });
    return Array.from(profilesMap.values());
  }, [platforms]);

  // Filtered Purchases
  const filteredPurchases = useMemo(() => {
    let result = [...allPurchases];

    // Pesquisa também pelo e-mail do perfil associado à compra específica,
    // identificado pelo ID para não misturar contas com o mesmo nome.
    if (search.trim()) {
      const q = search.toLocaleLowerCase('pt-BR').trim();
      const profileEmails = new Map<string, string>();
      platforms.forEach(platform => {
        platform.profiles.forEach(profile => {
          profileEmails.set(`${platform.id}:${profile.id}`, profile.email || '');
        });
      });
      result = result.filter(p =>
        p.productName.toLocaleLowerCase('pt-BR').includes(q) ||
        // Busca também por qualquer produto cadastrado em "Itens do conjunto".
        !!p.bundleItems?.some(item => (item.name || '').toLocaleLowerCase('pt-BR').includes(q)) ||
        p.platformName.toLocaleLowerCase('pt-BR').includes(q) ||
        (p.notes || '').toLocaleLowerCase('pt-BR').includes(q) ||
        (profileEmails.get(`${p.platformId}:${p.profileId}`) || '').toLocaleLowerCase('pt-BR').includes(q) ||
        !!p.tags?.some(tId => tags.find(tag => tag.id === tId)?.name.toLocaleLowerCase('pt-BR').includes(q))
      );
    }

    // Platform Filter
    if (platformFilter !== 'todos') {
      result = result.filter((p) => p.platformId === platformFilter);
    }

    // Buyer Profile Filter
    if (profileFilter !== 'todos') {
      result = result.filter((p) => p.profileId === profileFilter);
    }

    // Status Filter
    if (statusFilter !== 'todos') {
      result = result.filter((p) => p.status === statusFilter);
    }

    // Tag Filter
    if (tagFilter !== 'todos') {
      result = result.filter((p) => p.tags?.includes(tagFilter));
    }

    // Date Range Filter
    if (startDate || endDate) {
      result = result.filter(p => {
        const day = calendarDateKey(p.date);
        return !!day && (!startDate || day >= startDate) && (!endDate || day <= endDate);
      });
    }

    // Sorting
    result.sort((a, b) => {
      if (sortOrder === 'date_desc') {
        return calendarDateKey(b.date).localeCompare(calendarDateKey(a.date));
      }
      if (sortOrder === 'date_asc') {
        return calendarDateKey(a.date).localeCompare(calendarDateKey(b.date));
      }
      if (sortOrder === 'price_desc') {
        return b.finalPrice - a.finalPrice;
      }
      if (sortOrder === 'price_asc') {
        return a.finalPrice - b.finalPrice;
      }
      return 0;
    });

    return result;
  }, [allPurchases, platforms, search, platformFilter, profileFilter, statusFilter, tagFilter, tags, sortOrder, startDate, endDate]);

  // Dynamic Bento stats calculation
  const stats = useMemo(() => {
    const totalSpent = filteredPurchases.reduce((acc, p) => acc + p.finalPrice, 0);
    const deliveredStatus = statuses.find(s => s.label.toLowerCase() === 'entregue' || s.id === 'entregue');
    const deliveredCount = filteredPurchases.filter((p) => p.status === (deliveredStatus?.id || 'entregue')).length;
    const pendingCount = filteredPurchases.length - deliveredCount;

    return {
      totalCount: filteredPurchases.length,
      totalSpent,
      pendingCount,
      deliveredCount,
    };
  }, [filteredPurchases, statuses]);

  const getStatusLabel = (statusId: string) => {
    return statuses.find(s => s.id === statusId)?.label || statusId;
  };

  const getStatusColor = (statusId: string) => {
    return statuses.find(s => s.id === statusId)?.color || '#94a3b8';
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Dynamic Stats Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Spent */}
        <div className="bg-white dark:bg-[#0d0d0d] p-5 rounded-2xl border border-neutral-200/80 dark:border-white/[0.06] shadow-sm flex items-center justify-between transition-all duration-300 hover:border-neutral-300 dark:hover:border-white/[0.12] group/stat">
          <div>
            <span className="text-[10px] uppercase tracking-wider font-bold text-neutral-400 dark:text-neutral-500 group-hover/stat:text-indigo-500 transition-colors">Total Investido</span>
            <h3 className="text-xl font-bold text-neutral-800 dark:text-white mt-1 font-mono">
              R$ {stats.totalSpent.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shadow-inner">
            <CreditCard className="w-5 h-5" />
          </div>
        </div>

        {/* Total Items */}
        <div className="bg-white dark:bg-[#0d0d0d] p-5 rounded-2xl border border-neutral-200/80 dark:border-white/[0.06] shadow-sm flex items-center justify-between transition-all duration-300 hover:border-neutral-300 dark:hover:border-white/[0.12] group/stat">
          <div>
            <span className="text-[10px] uppercase tracking-wider font-bold text-neutral-400 dark:text-neutral-500 group-hover/stat:text-indigo-500 transition-colors">Compras Registradas</span>
            <h3 className="text-xl font-bold text-neutral-800 dark:text-white mt-1 font-mono">
              {stats.totalCount} {stats.totalCount === 1 ? 'item' : 'itens'}
            </h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-inner">
            <ShoppingBag className="w-5 h-5" />
          </div>
        </div>

        {/* Pending Delivery */}
        <div className="bg-white dark:bg-[#0d0d0d] p-5 rounded-2xl border border-neutral-200/80 dark:border-white/[0.06] shadow-sm flex items-center justify-between transition-all duration-300 hover:border-neutral-300 dark:hover:border-white/[0.12] group/stat">
          <div>
            <span className="text-[10px] uppercase tracking-wider font-bold text-neutral-400 dark:text-neutral-500 group-hover/stat:text-indigo-500 transition-colors">A Caminho</span>
            <h3 className="text-xl font-bold text-neutral-800 dark:text-white mt-1 font-mono">
              {stats.pendingCount} pendentes
            </h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400 shadow-inner">
            <Truck className="w-5 h-5" />
          </div>
        </div>

        {/* Delivered count */}
        <div className="bg-white dark:bg-[#0d0d0d] p-5 rounded-2xl border border-neutral-200/80 dark:border-white/[0.06] shadow-sm flex items-center justify-between transition-all duration-300 hover:border-neutral-300 dark:hover:border-white/[0.12] group/stat">
          <div>
            <span className="text-[10px] uppercase tracking-wider font-bold text-neutral-400 dark:text-neutral-500 group-hover/stat:text-indigo-500 transition-colors">Entregues</span>
            <h3 className="text-xl font-bold text-neutral-800 dark:text-white mt-1 font-mono">
              {stats.deliveredCount} concluídas
            </h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-inner">
            <CheckCircle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Expense Chart Dashboard */}
      <CategoryChartPanel
        filteredPurchases={filteredPurchases}
        categories={categories}
        platforms={platforms}
      />

      {/* Control Panel: Search & Filters Toggle */}
      <div className="bg-white dark:bg-[#0d0d0d] p-4 rounded-2xl border border-neutral-200/80 dark:border-white/[0.06] shadow-sm flex flex-col gap-4 overflow-visible relative z-[40]">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search bar */}
          <div className="relative flex-1 min-w-0">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 dark:text-neutral-500">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); onGlobalSearchChange?.(e.target.value); }}
              placeholder="Buscar produto, plataforma, e-mail ou observações..."
              className="w-full h-11 pl-10 pr-4 rounded-xl text-xs sm:text-sm bg-neutral-50 border border-neutral-200 text-neutral-800 placeholder-neutral-400 focus:outline-none focus:border-indigo-500 dark:bg-[#141414] dark:border-white/[0.06] dark:text-neutral-100 dark:placeholder-neutral-600 transition-all focus:ring-1 focus:ring-indigo-500/30"
            />
          </div>

          <div className="flex items-center gap-2.5 flex-wrap w-full md:w-auto min-w-0">
            {/* Bulk Select Trigger / Actions */}
            {showPurchaseBulkSelect ? (
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full min-w-0">
                {showPurchaseBulkDeleteConfirm ? (
                  <div className="col-span-2 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 w-full min-w-0 bg-rose-500/5 dark:bg-rose-500/10 border border-rose-500/20 p-2 rounded-xl text-xs">
                    <span className="col-span-2 sm:col-span-1 font-bold text-rose-600 dark:text-rose-400 text-[11px] text-center sm:text-left">Excluir {selectedPurchaseKeys.size} compras?</span>
                    <button
                      type="button"
                      onClick={handleBulkDeletePurchases}
                      className="min-h-9 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px] uppercase tracking-wider transition-all cursor-pointer"
                    >
                      Sim
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPurchaseBulkDeleteConfirm(false)}
                      className="min-h-9 px-2.5 py-1 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-semibold text-[10px] uppercase tracking-wider hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all cursor-pointer"
                    >
                      Não
                    </button>
                  </div>
                ) : (
                  <>
                    {selectedPurchaseKeys.size === filteredPurchases.length ? (
                      <button
                        type="button"
                        onClick={() => setSelectedPurchaseKeys(new Set())}
                        className="min-w-0 min-h-11 px-2 sm:px-4 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 active:scale-95 text-neutral-700 dark:text-neutral-200 rounded-xl text-[11px] sm:text-xs leading-tight font-bold uppercase tracking-wider transition-all cursor-pointer shadow-sm border border-neutral-200 dark:border-neutral-700"
                      >
                        Manualmente
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedPurchaseKeys(new Set(filteredPurchases.map(p => `${p.platformId}:${p.id}`)))}
                        className="min-w-0 min-h-11 px-2 sm:px-4 py-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:hover:bg-indigo-500/20 active:scale-95 text-indigo-600 dark:text-indigo-400 rounded-xl text-[11px] sm:text-xs leading-tight font-bold uppercase tracking-wider transition-all cursor-pointer shadow-sm border border-indigo-100 dark:border-indigo-500/15"
                      >
                        Selecionar tudo
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (selectedPurchaseKeys.size > 0) {
                          setShowPurchaseBulkDeleteConfirm(true);
                        } else {
                          addToast('Nenhuma compra selecionada', 'warning');
                        }
                      }}
                      className="min-w-0 min-h-11 px-2 sm:px-4 py-2 bg-rose-600 hover:bg-rose-500 active:scale-95 text-white rounded-xl text-[11px] sm:text-xs leading-tight font-bold uppercase tracking-wider transition-all cursor-pointer shadow-sm flex items-center justify-center text-center gap-1.5"
                    >
                      Excluir Selecionadas ({selectedPurchaseKeys.size})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPurchaseBulkSelect(false);
                        setSelectedPurchaseKeys(new Set());
                        setShowPurchaseBulkDeleteConfirm(false);
                      }}
                      className="col-span-2 sm:col-span-1 min-w-0 min-h-11 px-2 sm:px-4 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 active:scale-95 text-neutral-700 dark:text-neutral-200 rounded-xl text-[11px] sm:text-xs leading-tight font-bold uppercase tracking-wider transition-all cursor-pointer shadow-sm border border-neutral-200 dark:border-neutral-700"
                    >
                      Cancelar
                    </button>
                  </>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowPurchaseBulkSelect(true)}
                className="h-11 px-4 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:hover:bg-indigo-500/20 active:scale-95 text-indigo-600 dark:text-indigo-400 rounded-xl text-xs font-extrabold uppercase tracking-wider transition-all cursor-pointer shadow-sm border border-indigo-100 dark:border-indigo-500/15"
              >
                Selecionar várias
              </button>
            )}

            {/* Filter Toggle Button */}
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={`h-11 px-4 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all ${
                showFilters || platformFilter !== 'todos' || profileFilter !== 'todos' || statusFilter !== 'todos' || tagFilter !== 'todos' || startDate !== '' || endDate !== ''
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-600 dark:bg-indigo-500/10 dark:border-indigo-500/30 dark:text-indigo-400'
                  : 'bg-white border-neutral-200 text-neutral-600 hover:bg-neutral-50 dark:bg-[#050505] dark:border-white/[0.08] dark:text-neutral-400 dark:hover:bg-white/[0.02]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Filtros</span>
              {(platformFilter !== 'todos' || profileFilter !== 'todos' || statusFilter !== 'todos' || tagFilter !== 'todos' || startDate !== '' || endDate !== '') && (
                <span className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse" />
              )}
            </button>

            {/* Ordenação e limpar filtros ficam lado a lado, inclusive no celular. */}
            <div className="flex w-full min-w-0 items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as any)}
                  aria-label="Ordenar compras"
                  className="w-full min-w-0 h-11 px-2.5 pr-7 rounded-xl border border-neutral-200 text-[11px] sm:text-xs font-semibold bg-white text-neutral-600 hover:bg-neutral-50 focus:outline-none focus:border-indigo-500 dark:bg-[#050505] dark:border-white/[0.08] dark:text-neutral-400 dark:hover:bg-white/[0.02] cursor-pointer appearance-none"
                >
                  <option value="date_desc">Mais Recentes</option>
                  <option value="date_asc">Mais Antigas</option>
                  <option value="price_desc">Preço: Maior primeiro</option>
                  <option value="price_asc">Preço: Menor primeiro</option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-neutral-400">
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </div>
              </div>

              <button
                type="button"
                onClick={clearAllFilters}
                aria-label="Limpar pesquisa e todos os filtros"
                className="h-11 shrink-0 px-2 sm:px-3 rounded-xl border border-neutral-200 text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all bg-white text-neutral-600 hover:bg-neutral-50 dark:bg-[#050505] dark:border-white/[0.08] dark:text-neutral-400 dark:hover:bg-white/[0.02]"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">Limpar filtros</span>
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible advanced filters tray */}
        <AnimatePresence>
          {showFilters && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="relative z-[60] overflow-visible"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-3.5 border-t border-neutral-100 dark:border-neutral-800/50">
                {/* Platform Filter */}
                <SearchableFilterSelect
                  label="Filtrar por Loja/Plataforma"
                  value={platformFilter === 'todas' ? 'filter-all-platforms' : platformFilter}
                  onChange={(val) => setPlatformFilter(val === 'filter-all-platforms' ? 'todas' : val)}
                  options={[
                    { value: 'filter-all-platforms', label: 'Todas as Plataformas' },
                    ...platforms.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                  placeholder="Selecione uma loja..."
                />

                {/* Profile Filter */}
                <SearchableFilterSelect
                  label="Filtrar por Comprador"
                  value={profileFilter === 'todos' ? 'filter-all-profiles' : profileFilter}
                  onChange={(val) => setProfileFilter(val === 'filter-all-profiles' ? 'todos' : val)}
                  options={[
                    { value: 'filter-all-profiles', label: 'Todos os Perfis' },
                    ...allProfiles.map((p) => ({ 
                      value: p.id, 
                      label: p.name, 
                      icon: p.avatar?.type === 'emoji' ? p.avatar.value : undefined 
                    })),
                  ]}
                  placeholder="Selecione um perfil..."
                />

                {/* Status Filter */}
                <SearchableFilterSelect
                  label="Filtrar por Status"
                  value={statusFilter === 'todos' ? 'filter-all-statuses' : statusFilter}
                  onChange={(val) => setStatusFilter(val === 'filter-all-statuses' ? 'todos' : val)}
                  options={[
                    { value: 'filter-all-statuses', label: 'Todos os Status' },
                    ...statuses.map((s) => ({ value: s.id, label: s.label })),
                  ]}
                  placeholder="Selecione um status..."
                />

                {/* Tag Filter */}
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase">Filtrar por Tag</label>
                  <SearchableFilterSelect
                    label=""
                    value={tagFilter === 'todos' ? 'filter-all-tags' : tagFilter}
                    onChange={(val) => setTagFilter(val === 'filter-all-tags' ? 'todos' : val)}
                    options={[
                      { value: 'filter-all-tags', label: 'Todas as Tags' },
                      ...tags.map((t) => ({ value: t.id, label: t.name, icon: t.emoji })),
                    ]}
                    placeholder="Selecione uma tag..."
                  />
                </div>

                {/* Date Filters */}
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase">De (Data Inicial)</label>
                  <div className="relative">
                    <input
                      type="date" lang="pt-BR"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-neutral-200 text-xs bg-neutral-50 text-neutral-700 dark:bg-[#000000] dark:border-white/[0.08] dark:text-neutral-300 focus:outline-none focus:border-indigo-500 cursor-pointer appearance-none"
                    />
                    <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400 pointer-events-none" />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold text-neutral-400 uppercase">Até (Data Final)</label>
                  <div className="relative">
                    <input
                      type="date" lang="pt-BR"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-neutral-200 text-xs bg-neutral-50 text-neutral-700 dark:bg-[#000000] dark:border-white/[0.08] dark:text-neutral-300 focus:outline-none focus:border-indigo-500 cursor-pointer appearance-none"
                    />
                    <Calendar className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400 pointer-events-none" />
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Main Grid List */}
      <AnimatePresence mode="popLayout">
        {filteredPurchases.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex flex-col items-center justify-center py-24 bg-neutral-100 dark:bg-neutral-900/20 rounded-2xl border border-dashed border-neutral-300 dark:border-neutral-800 text-center"
          >
            <Package className="w-12 h-12 text-neutral-400 dark:text-neutral-600 mb-3" />
            <h3 className="font-semibold text-neutral-700 dark:text-neutral-300 text-sm">
              Nenhuma compra encontrada
            </h3>
            <p className="text-neutral-500 text-xs mt-1 max-w-xs">
              Ajuste seus filtros ou adicione compras clicando na aba compras de qualquer plataforma.
            </p>
          </motion.div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredPurchases.map((purchase, pIdx) => {
              const platform = platforms.find((p) => p.id === purchase.platformId);
              const buyerProfile = platform?.profiles.find((pr) => pr.id === purchase.profileId);
              const domain = platform ? getDomainFromInput(platform.name, platform.url) : '';

              return (
                <motion.div
                  key={`pur-card-${purchase.platformId}-${purchase.id}-${pIdx}`}
                  id={`purchase-card-${purchase.id}`}
                  layoutId={`purchase-card-${purchase.id}`}
                  className={`bg-white dark:bg-[#0d0d0d] border rounded-2xl overflow-hidden transition-all duration-300 shadow-sm dark:shadow-[0_15px_40px_rgba(0,0,0,0.5)] hover:shadow-lg dark:hover:shadow-[0_25px_60px_rgba(0,0,0,0.6)] hover:border-neutral-300 dark:hover:border-white/[0.1] flex flex-col group ${
                    highlightedPurchaseId === purchase.id
                      ? 'border-indigo-500 ring-2 ring-indigo-500/50 shadow-[0_0_20px_rgba(79,70,229,0.3)]'
                      : showPurchaseBulkSelect && selectedPurchaseKeys.has(`${purchase.platformId}:${purchase.id}`)
                        ? 'border-indigo-500 ring-2 ring-indigo-500/45 shadow-[0_0_15px_rgba(79,70,229,0.25)]'
                        : 'border-neutral-200 dark:border-white/[0.05]'
                  }`}
                >
                  {/* Card Header (Date & Tags) */}
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-neutral-200/70 dark:border-white/[0.03] bg-neutral-50/80 dark:bg-white/[0.01]">
                    <div className="flex items-center gap-2">
                      {showPurchaseBulkSelect && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleToggleSelectPurchase(purchase.platformId, purchase.id);
                          }}
                          className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-white/[0.08] text-neutral-500 dark:text-neutral-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer shrink-0"
                          title="Selecionar compra"
                        >
                          {selectedPurchaseKeys.has(`${purchase.platformId}:${purchase.id}`) ? (
                            <CheckSquare className="w-4 h-4 text-indigo-400" />
                          ) : (
                            <Square className="w-4 h-4 text-neutral-400 dark:text-neutral-600" />
                          )}
                        </button>
                      )}
                      <span className="font-mono text-[10px] text-neutral-500 font-bold uppercase tracking-tighter">
                        {formatCalendarDateBR(purchase.date)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide max-w-[70%]">
                      {purchase.tags && purchase.tags.length > 0 ? (
                        purchase.tags.map((tId, idx) => {
                          const tag = tags.find((tg) => tg.id === tId);
                          if (!tag) return null;
                          return (
                            <span 
                                key={`pur-tag-${purchase.id}-${tId}-${idx}`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-tight shadow-sm shrink-0 border"
                              style={{ backgroundColor: `${tag.color}15`, borderColor: `${tag.color}30`, color: tag.color }}
                            >
                              <span>{tag.emoji}</span>
                              <span className="truncate max-w-[50px]">{tag.name}</span>
                            </span>
                          );
                        })
                      ) : (
                        <div className="w-7 h-7 rounded-lg bg-neutral-100 dark:bg-neutral-800/50 flex items-center justify-center border border-neutral-200/50 dark:border-neutral-700/50">
                          <Tag className="w-3.5 h-3.5 text-neutral-400" />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Main Product Image Carousel */}
                  {purchase.productImages && purchase.productImages.length > 0 && (
                    <CardCarousel 
                      images={purchase.productImages} 
                      productName={purchase.productName} 
                      onOpenFullScreen={(index) => setFullScreenCarousel({ images: purchase.productImages!, initialIndex: index, purchaseId: purchase.id, platformId: purchase.platformId })} 
                    />
                  )}

                  {/* FullScreen Modal Helper (This is usually better outside the map, but we'll keep it as a trigger) */}

                  {/* Info Content */}
                  <div className="p-4 sm:p-5 flex flex-col gap-4">
                    {/* Platform Row */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        {/* Logo container - Standardized App Icon Style */}
                        <div className="w-8 h-8 rounded-lg bg-white dark:bg-[#141414] flex items-center justify-center overflow-hidden shrink-0 shadow-[0_6px_12px_-4px_rgba(0,0,0,0.5),inset_0_1px_1px_rgba(255,255,255,0.1)] border border-neutral-200 dark:border-white/10 transition-transform hover:scale-105 active:scale-95 group">
                          <SmartImage
                            src={getLogoUrl(purchase.platformName, purchase.platformUrl)}
                            alt={purchase.platformName}
                            className="w-full h-full object-contain p-1 pointer-events-none transition-transform duration-500 group-hover:scale-110"
                            fallbackIcon={
                              <div className="w-full h-full flex items-center justify-center bg-neutral-100 dark:bg-neutral-800/80 text-neutral-800 dark:text-neutral-100 font-extrabold text-[10px] uppercase tracking-tight">
                                {getInitials(purchase.platformName)}
                              </div>
                            }
                          />
                        </div>
                        <div className="flex flex-col">
                          <span className="text-sm font-bold text-neutral-900 dark:text-white tracking-tight group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            {purchase.platformName}
                          </span>
                          <span className="text-[10px] font-semibold text-neutral-500 uppercase tracking-widest mt-0.5">
                            {purchase.category || 'Geral'}
                          </span>
                        </div>
                      </div>

                      <button 
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          cycleStatus(e, purchase.platformId, purchase);
                        }}
                        className="text-[9px] px-3 py-1.5 rounded-lg font-extrabold uppercase tracking-widest shadow-lg transition-all active:scale-90 cursor-pointer hover:brightness-110 relative z-30 border"
                        style={{
                          backgroundColor: `${getStatusColor(purchase.status)}15`,
                          borderColor: `${getStatusColor(purchase.status)}40`,
                          color: getStatusColor(purchase.status)
                        }}
                        title="Clique para mudar o status"
                      >
                        {getStatusLabel(purchase.status)}
                      </button>
                    </div>

                    {/* Product Title & Link */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex flex-col gap-1.5 min-w-0">
                        {purchase.purchaseType === 'subscription' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-widest bg-purple-100 text-purple-700 border border-purple-200/50 dark:bg-purple-900/30 dark:text-purple-400 dark:border-purple-500/20 w-fit">
                            <CreditCard className="w-2.5 h-2.5" />
                            Assinatura
                          </span>
                        )}
                        {purchase.purchaseType === 'single' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-widest bg-indigo-100 text-indigo-700 border border-indigo-200/50 dark:bg-indigo-900/30 dark:text-indigo-400 dark:border-indigo-500/20 w-fit">
                            <ShoppingBag className="w-2.5 h-2.5" />
                            Compra
                          </span>
                        )}
                        <h4 className="font-sans font-bold text-base text-neutral-800 dark:text-neutral-50 leading-tight">
                          {purchase.productName}
                        </h4>
                      </div>
                      {purchase.productLink && (
                        <a
                          href={safeUrl(purchase.productLink)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-500 hover:text-indigo-600 dark:text-neutral-400 dark:hover:text-indigo-400 transition-all shrink-0 cursor-pointer shadow-sm border border-neutral-200 dark:border-neutral-700"
                          title="Ver produto"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>

                    {/* Observação / rascunho com destaque suave, sem mudar o conteúdo. */}
                    {purchase.notes && (
                      <div className="bg-amber-50 dark:bg-amber-400/10 rounded-xl p-2.5 border border-amber-200 dark:border-amber-400/30">
                        <p className="text-[11px] text-amber-900 dark:text-amber-100 italic leading-relaxed">
                          {purchase.notes}
                        </p>
                      </div>
                    )}

                    {/* Bundle Items Box */}
                    {purchase.isBundle && purchase.bundleItems && purchase.bundleItems.length > 0 && (
                      <div className="bg-indigo-50/50 dark:bg-indigo-900/10 rounded-xl p-3 border border-indigo-100 dark:border-indigo-500/20">
                        <div className="flex items-center gap-2 mb-2">
                          <ShoppingBag className="w-3.5 h-3.5 text-indigo-500" />
                          <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-widest">
                            Itens do Conjunto
                          </span>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {purchase.bundleItems.map((item, idx) => {
                            const itemStatus = item.status || 'pedido_feito';
                            const hasPrice = item.price !== undefined && item.price !== null && item.price > 0;
                            return (
                              <div key={item.id ? `${item.id}-${idx}` : `bi-${purchase.id}-${idx}`} className="flex justify-between items-center text-[11px] py-1 border-b border-indigo-500/10 last:border-0">
                                <div className="flex items-center gap-2 max-w-[200px]">
                                  <BundleItemStatusPicker
                                    itemName={item.name || `Item ${idx + 1}`}
                                    currentStatus={itemStatus}
                                    statuses={statuses}
                                    onChange={(nextStatus) => changeBundleItemStatus(purchase.platformId, purchase, idx, nextStatus)}
                                  />
                                  {item.image && (
                                    <div 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const itemImages = item.images && item.images.length > 0 ? item.images : [item.image!];
                                        openFullScreen(itemImages, 0);
                                      }}
                                      className="w-5 h-5 rounded overflow-hidden shrink-0 bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700/60 shadow-sm cursor-pointer hover:opacity-85 transition-opacity relative group"
                                      title="Ver em tela cheia"
                                    >
                                      <SmartImage src={item.image} alt={item.name || "Item"} className="w-full h-full object-cover pointer-events-none"/>
                                      {item.images && item.images.length > 1 && (
                                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-[8px] font-extrabold text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                          +{item.images.length}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  <span className="text-neutral-700 dark:text-neutral-300 font-medium truncate">
                                    {item.name || `Item ${idx + 1}`}
                                  </span>
                                  {item.link && (
                                    <a
                                      href={safeUrl(item.link)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-indigo-500 hover:text-indigo-600 transition-colors shrink-0"
                                      title="Ver produto"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                                <div className="flex items-center gap-3">
                                  {hasPrice && (
                                    <span className="text-indigo-600 dark:text-indigo-400 font-bold font-mono">
                                      R$ {formatMoneyBR(item.price || 0)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Comprado Date Line */}
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-neutral-500 dark:text-neutral-400">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-indigo-500/80" />
                        <span>Comprado: <span className="font-bold text-neutral-700 dark:text-neutral-200">{formatCalendarDateBR(purchase.date)}</span></span>
                      </div>
                      {purchase.deliveryDate && (
                        <div className="flex items-center gap-1.5">
                          <ShoppingBag className="w-3.5 h-3.5 text-emerald-500" />
                          <span>Entregue: <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatCalendarDateBR(purchase.deliveryDate)}</span></span>
                        </div>
                      )}
                    </div>

                    {/* Payment Info Pill */}
                    {purchase.paymentMethod && (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-neutral-100/50 dark:bg-neutral-800/40 border border-neutral-200/50 dark:border-neutral-700/30 w-fit">
                        <PaymentMethodIcon method={purchase.paymentMethod} className="w-3.5 h-3.5 text-neutral-400" />
                        <div className="flex items-center gap-1.5 text-[10px]">
                          <span className="font-bold text-neutral-600 dark:text-neutral-300">
                            {getPaymentMethodLabel(purchase.paymentMethod)}
                          </span>
                          {purchase.cardName && <span className="text-indigo-500 font-black">[{purchase.cardName}]</span>}
                          {purchase.bankName && <span className="text-neutral-400 font-medium">({purchase.bankName})</span>}
                          {purchase.installments && purchase.installments > 1 && (
                            <span className="bg-indigo-500 text-white px-1.5 py-0.5 rounded text-[8px] font-black">{purchase.installments}x</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Footer: Buyer & Pricing */}
                    <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800/60 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 flex items-center gap-2.5">
                        {buyerProfile && <ProfileAvatarDisplay profile={buyerProfile} size={40} />}
                        <div className="min-w-0 flex-1 text-xs font-bold text-neutral-600 dark:text-neutral-200">
                          <span className="block break-words">{buyerProfile ? buyerProfile.name : 'Conta não encontrada'}</span>
                          {buyerProfile?.email?.trim() ? (
                            <span className="block text-[10px] leading-relaxed font-normal text-neutral-500 break-all">{buyerProfile.email}</span>
                          ) : buyerProfile?.username?.trim() ? (
                            <span className="block text-[10px] leading-relaxed font-normal text-neutral-500 break-all">Usuário: {buyerProfile.username}</span>
                          ) : (
                            <span className="block text-[10px] leading-relaxed font-normal text-neutral-500">
                              {buyerProfile ? 'E-mail ou usuário não cadastrado' : 'Perfil associado não encontrado'}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 flex flex-col items-end">
                        {purchase.discount > 0 && (
                          <span className="text-[10px] text-rose-500 font-bold line-through font-mono opacity-80 mb-0.5">
                            R$ {formatMoneyBR(purchase.originalPrice)}
                          </span>
                        )}
                        <span className="text-lg font-black text-indigo-600 dark:text-blue-400 font-mono tracking-tighter">
                          R$ {formatMoneyBR(purchase.finalPrice)}
                        </span>
                      </div>
                    </div>

                    {/* Action button */}
                    <div className="pt-0.5 flex items-center justify-end">
                      <button
                        onClick={() => onViewPurchase(purchase.platformId, purchase)}
                        className="px-4 py-2 bg-neutral-100 dark:bg-neutral-800/80 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl text-[10px] font-bold uppercase tracking-widest text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5 border border-neutral-200/50 dark:border-neutral-700/50 transition-all cursor-pointer shadow-sm hover:shadow-md active:scale-95"
                      >
                        <Eye className="w-4 h-4" />
                        <span>Detalhes / Editar</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {fullScreenCarousel && (
          <FullScreenCarousel
            images={fullScreenCarousel.purchaseId ? (allPurchases.find(p => p.id === fullScreenCarousel.purchaseId && p.platformId === fullScreenCarousel.platformId)?.productImages || []) : fullScreenCarousel.images}
            initialIndex={fullScreenCarousel.initialIndex}
            onClose={() => setFullScreenCarousel(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
