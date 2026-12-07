import { useState } from 'react';
import { auth } from '../firebase';
import type { Platform } from '../types';
import { inspectCloudRecords, comparePurchasePhotos, recoverMissingPurchasePhotos, type PurchasePhotoDifference } from '../lib/platformRepair';
import { CheckCircle2, Cloud, CloudOff, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';

interface SyncDiagnosticProps {
  accountEmail: string;
  uid: string;
  isGuest: boolean;
  status: 'checking' | 'online' | 'cache' | 'error';
  pending: boolean;
  queuedChanges: number;
  firebasePending: boolean;
  missingCloudMediaCount: number;
  pendingPlatformDetails: Array<{ id: string; name: string; approximateKiB: number; unusuallyLarge: boolean }>;
  localPlatformData: Platform[];
  onRetry: () => void;
  retrying: boolean;
  retryMessage: string | null;
  lastConfirmed: string | null;
  localPlatforms: number;
  localProfiles: number;
  serverPlatforms: number | null;
  serverProfiles: number | null;
  error: string | null;
  checking: boolean;
  onVerify: () => void;
}

/**
 * Compact, everyday synchronization indicator. Recovery and migration actions
 * are intentionally not exposed here. Their data protection stays in place.
 */
export function SyncDiagnostic(props: SyncDiagnosticProps) {
  const [expanded, setExpanded] = useState(false);
  const [checkingServer, setCheckingServer] = useState(false);
  const [serverMessage, setServerMessage] = useState<string | null>(null);

  const [photoDifferences, setPhotoDifferences] = useState<PurchasePhotoDifference[]>([]);
  const [recovering, setRecovering] = useState(false);
  const pending = props.pending || props.queuedChanges > 0 || props.firebasePending || props.missingCloudMediaCount > 0;
  const mismatch = props.serverProfiles !== null && (
    props.serverProfiles !== props.localProfiles ||
    props.serverPlatforms !== props.localPlatforms
  );
  const synced = !props.isGuest && props.status === 'online'
    && !pending && !!props.lastConfirmed && !mismatch && !props.error && photoDifferences.length === 0;
  const needsAttention = !props.isGuest && (
    props.status === 'error' || props.status === 'cache' || pending || mismatch || !!props.error || photoDifferences.length > 0
  );

  const statusText = props.isGuest
    ? 'Dados neste dispositivo'
    : synced
      ? 'Sincronizado'
      : needsAttention
        ? 'Sincronização pendente'
        : 'Conectando à nuvem';

  const StatusIcon = synced ? CheckCircle2 : needsAttention ? CloudOff : Cloud;

  const verifySavedData = async () => {
    const currentUser = auth.currentUser;
    if (props.isGuest || !currentUser || currentUser.uid !== props.uid || checkingServer) return;
    setCheckingServer(true);
    setServerMessage('Verificando seus dados no servidor…');
    try {
      const result = await inspectCloudRecords(
        props.uid,
        await currentUser.getIdToken(),
        props.localPlatformData.map(platform => platform.id)
      );
      const differences = await comparePurchasePhotos(props.uid, await currentUser.getIdToken(), props.localPlatformData);
      setPhotoDifferences(differences);
      const countsMatch = result.platforms === props.localPlatforms &&
        result.profiles === props.localProfiles && result.missingPlatforms === 0;

      setServerMessage(
        result.platforms + ' plataformas, ' + result.profiles + ' contas e ' +
        result.purchases + ' compras encontradas na nuvem. ' +
        (countsMatch
          ? 'As quantidades de contas coincidem. '
          : 'As quantidades diferem das deste aparelho. ') +
        (differences.length ? 'Há diferenças nas galerias de fotos.' : 'As quantidades de fotos por compra coincidem (não é uma comparação de conteúdo).') +
        ' Esta verificação não confirma alterações ainda pendentes.'
      );
    } catch (error) {
      setServerMessage('Não foi possível conferir os registros no servidor: ' +
        (error as Error).message + '. Nenhum dado foi alterado.');
    } finally {
      setCheckingServer(false);
    }
  };

  const recoverPhotos = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.uid !== props.uid || recovering || pending) return;
    if (!window.confirm('Enviar as fotos extras deste aparelho para as compras correspondentes, sem apagar fotos da nuvem?')) return;
    setRecovering(true);
    try {
      const count = await recoverMissingPurchasePhotos(props.uid, await currentUser.getIdToken(), props.localPlatformData);
      setServerMessage(count + ' foto(s) adicional(is) confirmada(s) no servidor. Confira a galeria no outro aparelho.');
      setPhotoDifferences(await comparePurchasePhotos(props.uid, await currentUser.getIdToken(), props.localPlatformData));
    } catch (error) {
      setServerMessage('Não foi possível concluir o envio de todas as fotos: ' + (error as Error).message + '. Nenhuma foto da nuvem foi excluída.');
    } finally { setRecovering(false); }
  };

  return (
    <section className="relative max-w-full min-w-0 shrink-0 rounded-xl border border-neutral-200/70 dark:border-white/10 bg-white/70 dark:bg-white/[0.025] px-3 py-2.5 text-xs">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <StatusIcon className={`h-4 w-4 shrink-0 ${synced ? 'text-emerald-500' : needsAttention ? 'text-amber-500' : 'text-neutral-400'}`} />
          <span className="font-semibold text-neutral-700 dark:text-neutral-200">{statusText}</span>
        </div>
        <button type="button" aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
          className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
          {expanded ? 'Fechar' : 'Detalhes'}
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-neutral-200 pt-3 dark:border-white/10">
          <p className="text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-400">
            {props.isGuest
              ? 'Entre na sua conta para sincronizar os dados entre dispositivos.'
              : synced
                ? 'Seus dados estão conectados à nuvem.'
                : needsAttention
                  ? 'Algumas alterações ainda precisam de confirmação. Seus dados locais não foram apagados.'
                  : 'Verificando a conexão com a nuvem…'}
          </p>
          {props.missingCloudMediaCount > 0 && (
            <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
              {props.missingCloudMediaCount} foto(s) ainda não carregadas neste dispositivo. A sincronização de imagens não está concluída.
            </p>
          )}
          {!props.isGuest && (
            <div className="flex flex-wrap gap-2">
              {needsAttention && (
                <button type="button" onClick={props.onRetry} disabled={props.retrying}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50">
                  <RefreshCw className={`h-3.5 w-3.5 ${props.retrying ? 'animate-spin' : ''}`} />
                  {props.retrying ? 'Sincronizando…' : 'Tentar sincronizar'}
                </button>
              )}
              <button type="button" onClick={verifySavedData} disabled={checkingServer}
                className="inline-flex items-center gap-2 rounded-lg border border-indigo-500/30 px-3 py-2 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 disabled:opacity-50">
                <RefreshCw className={`h-3.5 w-3.5 ${checkingServer ? 'animate-spin' : ''}`} />
                {checkingServer ? 'Verificando…' : 'Verificar dados'}
              </button>
            </div>
          )}
          {serverMessage && (
            <p role="status" aria-live="polite"
              className="rounded-lg border border-indigo-500/20 p-2 text-[11px] leading-relaxed text-neutral-700 dark:text-neutral-200">
              {serverMessage}
            </p>
          )}
          {photoDifferences.length > 0 && (
            <div className="space-y-2 text-[11px] text-amber-700 dark:text-amber-300">
              {photoDifferences.map(diff => (
                <p key={diff.platformId + ':' + diff.purchaseId + ':' + (diff.itemId || 'gallery')}>{diff.name}: {diff.local} neste aparelho · {diff.remote} na nuvem</p>
              ))}
              {!pending && photoDifferences.some(diff => !diff.itemId && diff.local > diff.remote) && (
                <button type="button" disabled={recovering} onClick={recoverPhotos}
                  className="rounded-lg bg-indigo-600 px-3 py-2 font-semibold text-white disabled:opacity-50">
                  {recovering ? 'Enviando fotos…' : 'Sincronizar fotos deste aparelho'}
                </button>
              )}
            </div>
          )}
          {needsAttention && props.error && <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">{props.error}</p>}
          {needsAttention && props.retryMessage && (
            <p role="status" aria-live="polite"
              className="rounded-lg border border-amber-500/20 p-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
              {props.retryMessage}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
