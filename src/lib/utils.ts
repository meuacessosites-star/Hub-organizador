export const safeParse = <T,>(value: string | null, defaultValue: T): T => {
  if (!value || value === 'undefined' || value === 'null' || value === '[object Object]') return defaultValue;
  try {
    const parsed = JSON.parse(value);
    if (parsed === null || parsed === undefined) return defaultValue;
    return parsed as T;
  } catch (e) {
    console.error("Error parsing JSON from localStorage:", e);
    return defaultValue;
  }
};

export const safeGetItem = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    console.error("Error getting localStorage:", e);
    return null;
  }
};

export const safeRemoveItem = (key: string): boolean => {
  try {
    localStorage.removeItem(key);
    return true;
  } catch (e) {
    console.error("Error removing from localStorage:", e);
    return false;
  }
};

export const safeSetItem = (key: string, value: string): boolean => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    console.error("Error setting localStorage:", e);
    return false;
  }
};

/**
 * Sanitizes and normalizes URLs to prevent XSS and ensure external links are absolute.
 */
export const safeUrl = (url: string | undefined): string | undefined => {
  if (!url) return undefined;
  const trimmedUrl = url.trim();
  const lowercaseUrl = trimmedUrl.toLowerCase();
  
  // Block dangerous protocols
  if (lowercaseUrl.startsWith('javascript:') || lowercaseUrl.startsWith('vbscript:') || lowercaseUrl.startsWith('data:')) {
    return undefined;
  }
  
  // Allow safe non-http protocols
  if (lowercaseUrl.startsWith('mailto:') || lowercaseUrl.startsWith('tel:')) {
    return trimmedUrl;
  }
  
  // If it has a protocol, verify it's http or https
  if (lowercaseUrl.includes('://')) {
    if (lowercaseUrl.startsWith('http://') || lowercaseUrl.startsWith('https://')) {
      return trimmedUrl;
    }
    return undefined; // Block other protocols
  }
  
  // If it doesn't have a protocol, assume it's an external link and add https://
  // This prevents relative URL issues (e.g. "google.com" becoming "[origin]/google.com")
  return `https://${trimmedUrl}`;
};


/** Ordem lógica do envio, independentemente da ordem em que o Firestore devolve os documentos.
 * Resultados finais são alternativas, não etapas consecutivas.
 * Status personalizados ficam entre o envio e o resultado, mantendo a ordem relativa.
 */
import type { Purchase, Status } from '../types';

const PURCHASE_STAGES = ['pedido_feito', 'enviado', 'saiu_entrega'] as const;
const PURCHASE_OUTCOMES = ['entregue', 'cancelado', 'devolvido'] as const;

export function isPurchaseFinalStatus(id: string): boolean {
  return (PURCHASE_OUTCOMES as readonly string[]).includes(id);
}

export function orderPurchaseStatuses(statuses: Status[]): Status[] {
  const group = (id: string): number => {
    const normalIndex = PURCHASE_STAGES.indexOf(id as typeof PURCHASE_STAGES[number]);
    if (normalIndex >= 0) return normalIndex;
    const resultIndex = PURCHASE_OUTCOMES.indexOf(id as typeof PURCHASE_OUTCOMES[number]);
    if (resultIndex >= 0) return 100 + resultIndex;
    return 50; // etapas personalizadas, preservadas na ordem existente
  };
  return statuses.map((status, index) => ({status, index}))
    .sort((a, b) => group(a.status.id) - group(b.status.id) || a.index - b.index)
    .map(item => item.status);
}

/** Avança normalmente até Entregue. Cancelado e Devolvido só são escolhidos manualmente. */
export function nextPurchaseStatus(statuses: Status[], currentId: string): string | null {
  if (isPurchaseFinalStatus(currentId)) return null;
  const normalFlow = orderPurchaseStatuses(statuses)
    .filter(status => !isPurchaseFinalStatus(status.id) || status.id === 'entregue');
  const currentIndex = normalFlow.findIndex(status => status.id === currentId);
  return normalFlow[currentIndex + 1]?.id ?? null;
}


/**
 * Datas de calendário (YYYY-MM-DD) representam um dia escolhido pelo usuário,
 * não um instante em UTC. Evita que 25/11 apareça como 24/11 no Brasil.
 */
export function localCalendarDate(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Recife', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const part = (type: string) => parts.find(value => value.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * Mantém o resultado do conjunto coerente com os status dos seus itens.
 * Só conclui automaticamente depois que TODOS os itens (pelo menos dois)
 * estão entregues. Não altera compras avulsas nem etapas intermediárias.
 *
 * Se um item já concluído for corrigido para uma etapa anterior, desfaz
 * a conclusão automática para não exibir uma entrega que não aconteceu.
 * A edição manual do status principal continua disponível.
 */
export function syncBundledPurchaseDelivery<
  T extends Pick<Purchase, 'isBundle' | 'bundleItems' | 'status' | 'deliveryDate'>
>(purchase: T, previous?: Pick<Purchase, 'isBundle' | 'bundleItems' | 'status' | 'deliveryDate'>): T {
  const items = purchase.bundleItems || [];
  if (!purchase.isBundle || items.length < 2) return purchase;

  const allDelivered = items.every(item => item.status === 'entregue');
  if (allDelivered) {
    if (purchase.status === 'entregue') return purchase;
    return {
      ...purchase,
      status: 'entregue',
      deliveryDate: purchase.deliveryDate || localCalendarDate()
    };
  }

  const previouslyAllDelivered = previous?.isBundle &&
    (previous.bundleItems?.length || 0) >= 2 &&
    previous.bundleItems!.every(item => item.status === 'entregue');
  if (previouslyAllDelivered && purchase.status === 'entregue') {
    // Reflete a etapa menos avançada ainda pendente, sem inventar
    // que o pedido inteiro chegou. Cancelado/devolvido continuam editáveis.
    const progress = ['pedido_feito', 'enviado', 'saiu_entrega'];
    const pendingStages = items.filter(item => item.status !== 'entregue')
      .map(item => progress.indexOf(item.status || 'pedido_feito'))
      .filter(index => index >= 0);
    const stage = pendingStages.length ? progress[Math.min(...pendingStages)] : 'pedido_feito';
    return { ...purchase, status: stage, deliveryDate: undefined };
  }

  return purchase;
}

/** Dates entered in the editor are civil days, not instants.
 * Preserve legacy ISO date prefixes exactly as the editor did. */
export function calendarDateKey(value?: string): string {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value);
  if (!match) return '';
  const key = match[1] + '-' + match[2] + '-' + match[3];
  const check = new Date(key + 'T00:00:00.000Z');
  return Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== key ? '' : key;
}

export function formatCalendarDateBR(value: string, short = false): string {
  const key = calendarDateKey(value);
  if (!key) return value;
  const [year, month, day] = key.split('-');
  return short ? `${day}/${month}` : `${day}/${month}/${year}`;
}

export function formatMoneyBR(value: number): string {
  return (Number.isFinite(value) ? value : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
}
