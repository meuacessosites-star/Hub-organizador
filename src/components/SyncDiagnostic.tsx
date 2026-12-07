import { useState } from 'react';
import { auth } from '../firebase';
import { SAFE_FIRESTORE_RECONNECT_KEY, firestoreUsingSafeMemoryCache } from '../lib/firebase';
import type { Platform } from '../types';
import { makeRecoveryBackup, serverPlatformForBackup, repairOversizedPlatform, inspectCloudRecords } from '../lib/platformRepair';
import { CheckCircle2, Cloud, CloudOff, RefreshCw, ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react';

interface SyncDiagnosticProps {
  accountEmail: string;
  uid: string;
  isGuest: boolean;
  status: 'checking' | 'online' | 'cache' | 'error';
  pending: boolean;
  queuedChanges: number;
  firebasePending: boolean;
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

/** Read-only status. Never automatically imports or overwrites data. */
export function SyncDiagnostic(props: SyncDiagnosticProps) {
  const [expanded, setExpanded] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [repairPlatformId, setRepairPlatformId] = useState<string | null>(null);
  const [recoveryDownloaded, setRecoveryDownloaded] = useState(false);
  const [backupAcknowledged, setBackupAcknowledged] = useState(false);
  const [repairInProgress, setRepairInProgress] = useState(false);
  const [repairMessage, setRepairMessage] = useState<string | null>(null);
  const [independentChecking, setIndependentChecking] = useState(false);
  const [independentReport, setIndependentReport] = useState<string | null>(null);
  const [safeReconnectPrepared, setSafeReconnectPrepared] = useState(false);
  const [safeReconnectConfirmed, setSafeReconnectConfirmed] = useState(false);
  const [safeReconnectBusy, setSafeReconnectBusy] = useState(false);
  const [safeReconnectMessage, setSafeReconnectMessage] = useState<string | null>(null);
  const [safeReconnectBlocked, setSafeReconnectBlocked] = useState(false);

  // Retain the old IndexedDB pending write for later forensic recovery. The
  // new memory-backed Firestore client is strictly opt-in after downloading
  // copies of ALL visible platforms, from the device and from the server.
  const prepareSafeReconnect = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || props.isGuest || currentUser.uid !== props.uid || safeReconnectBusy) return;
    setSafeReconnectBusy(true);
    setSafeReconnectPrepared(false);
    setSafeReconnectConfirmed(false);
    setSafeReconnectBlocked(false);
    setSafeReconnectMessage('Comparando plataformas e preparando backup privado…');
    try {
      const token = await currentUser.getIdToken();
      const server = [];
      const differences: string[] = [];
      for (const local of props.localPlatformData) {
        const remote = (await serverPlatformForBackup(props.uid, token, local.id)).platform;
        server.push(remote);
        const ids = (entries: Array<{ id: string }>) => entries.map(x => x.id).sort().join('|');
        if (ids(local.profiles || []) !== ids(remote.profiles || []) ||
            ids(local.purchases || []) !== ids(remote.purchases || [])) {
          differences.push(local.name);
        }
      }
      const backup = new Blob([JSON.stringify({
        version: 'hub-organizador-full-sync-backup-v1',
        userId: props.uid,
        createdAt: new Date().toISOString(),
        private: 'Contém senhas, contas e fotos. Guarde com segurança.',
        localPlatforms: props.localPlatformData,
        confirmedServerPlatforms: server
      }, null, 2)], { type: 'application/json;charset=utf-8' });
      // A blob backup can be large; never use a base64 URL or remote upload.
      const url = URL.createObjectURL(backup);
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'backup-privado-sincronizacao-' + new Date().toISOString().slice(0,10) + '.json';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      const pendingQueueCount = props.queuedChanges;
      if (differences.length || pendingQueueCount > 0) {
        setSafeReconnectBlocked(true);
        setSafeReconnectMessage(
          'Backup disponibilizado, mas existem ' +
          (differences.length ? 'diferenças nos identificadores de contas/compras em ' + differences.join(', ') + '. ' : '') +
          (pendingQueueCount ? pendingQueueCount + ' operação(ões) locais ainda não enviada(s). ' : '') +
          'A reconexão foi bloqueada para evitar que dados locais sejam esquecidos. Não limpe o navegador.'
        );
      } else {
        setSafeReconnectPrepared(true);
        setSafeReconnectMessage('Backup de ' + props.localPlatformData.length +
          ' plataforma(s) preparado (' + Math.round(backup.size / 1024) + ' KB). ' +
          'Verifique o arquivo na pasta Downloads. A reconexão conserva o cache antigo, mas ' +
          'não transfere alterações antigas pendentes do Firebase para a nova sessão.');
      }
    } catch (error) {
      setSafeReconnectBlocked(true);
      setSafeReconnectMessage('Não foi possível validar ou preparar backup: ' +
        (error as Error).message + '. Nada foi modificado.');
    } finally {
      setSafeReconnectBusy(false);
    }
  };

  const activateSafeReconnect = () => {
    if (!safeReconnectPrepared || !safeReconnectConfirmed || safeReconnectBusy || safeReconnectBlocked) return;
    try {
      localStorage.setItem(SAFE_FIRESTORE_RECONNECT_KEY, '1');
      window.location.reload();
    } catch {
      setSafeReconnectMessage('O navegador impediu ativar a reconexão. Nenhum dado foi apagado.');
    }
  };
  const checkFreshServerData = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser || props.isGuest || currentUser.uid !== props.uid || independentChecking) return;
    setIndependentChecking(true);
    setIndependentReport('Consultando os registros publicados diretamente no servidor…');
    try {
      const result = await inspectCloudRecords(props.uid, await currentUser.getIdToken(), props.localPlatformData.map(platform => platform.id));
      setIndependentReport(
        'Documentos confirmados no servidor: ' + result.platforms + ' plataformas, ' +
        result.profiles + ' contas e ' + result.purchases + ' compras. ' +
        'As plataformas fazem referência a ' + result.mediaParts + ' partes de fotos (esta consulta não verifica cada parte). ' +
        (result.missingPlatforms ? result.missingPlatforms + ' plataforma(s) local(is) não foram encontradas no servidor. ' : '') +
        'A consulta é somente leitura e não confirma gravações pendentes nem altera dados locais.'
      );
    } catch (error) {
      setIndependentReport('Não foi possível consultar os registros da nuvem: ' +
        (error as Error).message + '. Os dados locais não foram modificados.');
    } finally {
      setIndependentChecking(false);
    }
  };
  const oversized = props.pendingPlatformDetails.find(p => p.id === repairPlatformId);
  const currentPlatform = props.localPlatformData.find(p => p.id === repairPlatformId);

  const downloadRecovery = async () => {
    if (!currentPlatform || !auth.currentUser || auth.currentUser.uid !== props.uid) return;
    setRepairInProgress(true);
    setRepairMessage('Preparando backup da versão local e da versão existente na nuvem…');
    try {
      const token = await auth.currentUser.getIdToken();
      const server = await serverPlatformForBackup(props.uid, token, currentPlatform.id);
      const backup = makeRecoveryBackup(currentPlatform, server.platform);
      const url = URL.createObjectURL(backup);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'backup-privado-hub-organizador-' + new Date().toISOString().slice(0,10) + '.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      setRecoveryDownloaded(true);
      setRepairMessage('Backup preparado. CONFIRA que o arquivo JSON foi salvo no dispositivo antes de continuar. Ele contém dados privados, incluindo senhas.');
    } catch (error) {
      setRepairMessage('Não foi possível preparar o backup: ' + (error as Error).message + '. Não tente o reparo ainda.');
    } finally {
      setRepairInProgress(false);
    }
  };

  const startRepair = async () => {
    if (!currentPlatform || !auth.currentUser || auth.currentUser.uid !== props.uid
        || !recoveryDownloaded || !backupAcknowledged) return;
    setRepairInProgress(true);
    try {
      const token = await auth.currentUser.getIdToken(true);
      const result = await repairOversizedPlatform(props.uid, token, currentPlatform, setRepairMessage);
      setRepairMessage('O servidor confirmou ' + result.profiles + ' contas, ' + result.purchases +
        ' compras e ' + result.numberOfMediaParts + ' partes de fotos. Documento reduzido a aproximadamente ' +
        result.platformSizeKiB + ' KB. Não limpe os dados do navegador; confira a sincronização após reabrir o aplicativo.');
    } catch (error) {
      setRepairMessage('Reparo interrompido: ' + (error as Error).message +
        '. Seus dados locais não foram apagados. Guarde o backup e não limpe o navegador.');
    } finally {
      setRepairInProgress(false);
    }
  };
  const mismatch = props.serverProfiles !== null && (
    props.serverProfiles !== props.localProfiles || props.serverPlatforms !== props.localPlatforms
  );
  const recoveryExists = (() => {
    try { return !!localStorage.getItem(`hub_user_${props.uid}_platforms_recovery`); }
    catch { return false; }
  })();
  const pendingCount = props.queuedChanges;
  const pendingFromFirebase = props.firebasePending;
  const isPending = pendingCount > 0 || pendingFromFirebase;
  const label = props.isGuest
    ? 'Apenas neste dispositivo'
    : props.status === 'online' && !isPending ? 'Servidor conectado'
    : props.status === 'online' ? 'Alterações pendentes'
    : props.status === 'checking' ? 'Verificando conexão'
    : props.status === 'cache' ? 'Exibindo dados locais'
    : 'Falha de sincronização';
  const Icon = props.isGuest || props.status === 'error' || props.status === 'cache'
    ? CloudOff : props.status === 'online' && !isPending ? CheckCircle2 : Cloud;

  // Keep the everyday view simple; tools for recovery are available only
  // when the user intentionally opens the advanced section.
  const isSynced = !props.isGuest && props.status === 'online' && !isPending &&
    !!props.lastConfirmed && !mismatch;
  const hasIssue = !props.isGuest && (
    props.status === 'error' || props.status === 'cache' ||
    isPending || mismatch || !!props.error
  );
  const simpleLabel = props.isGuest
    ? 'Dados neste aparelho'
    : isSynced
      ? 'Sincronizado'
      : hasIssue
        ? 'Sincronização pendente'
        : 'Conectando à nuvem';
  const SimpleIcon = isSynced ? CheckCircle2 : hasIssue ? CloudOff : Cloud;

  return (
    <section className="max-w-full min-w-0 -mt-8 rounded-xl border border-neutral-200/70 dark:border-white/10 bg-white/70 dark:bg-white/[0.025] px-3 py-2.5 text-xs">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <SimpleIcon className={`h-4 w-4 shrink-0 ${isSynced ? 'text-emerald-500' : hasIssue ? 'text-amber-500' : 'text-neutral-400'}`} />
          <span className="font-semibold text-neutral-700 dark:text-neutral-200">{simpleLabel}</span>
        </div>
        <button type="button" aria-expanded={expanded}
          className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400"
          onClick={() => setExpanded(value => !value)}>
          {expanded ? 'Fechar' : 'Detalhes'}
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-neutral-200 pt-3 dark:border-white/10">
          <p className="text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-400">
            {isSynced
              ? 'Seus dados estão conectados à nuvem e devem aparecer nos aparelhos que usam esta conta.'
              : props.isGuest
                ? 'Entre em sua conta para sincronizar entre dispositivos.'
                : hasIssue
                  ? 'Algumas alterações ainda precisam de confirmação. Seus dados locais não foram apagados.'
                  : 'Conferindo a conexão com a nuvem…'}
          </p>
          {!props.isGuest && (
            <div className="flex flex-wrap gap-2">
              {hasIssue && (
                <button type="button" onClick={props.onRetry} disabled={props.retrying}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50">
                  <RefreshCw className={`h-3.5 w-3.5 ${props.retrying ? 'animate-spin' : ''}`} />
                  {props.retrying ? 'Sincronizando…' : 'Tentar sincronizar'}
                </button>
              )}
              <button type="button" onClick={checkFreshServerData} disabled={independentChecking}
                className="inline-flex items-center gap-2 rounded-lg border border-indigo-500/30 px-3 py-2 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 disabled:opacity-50">
                <RefreshCw className={`h-3.5 w-3.5 ${independentChecking ? 'animate-spin' : ''}`} />
                {independentChecking ? 'Verificando…' : 'Verificar dados'}
              </button>
            </div>
          )}
          {independentReport && (
            <p role="status" aria-live="polite"
              className="rounded-lg border border-indigo-500/20 p-2 text-[11px] leading-relaxed text-neutral-700 dark:text-neutral-200">
              {independentReport}
            </p>
          )}
          {props.retryMessage && hasIssue && (
            <p role="status" aria-live="polite"
              className="rounded-lg border border-amber-500/20 p-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
              {props.retryMessage}
            </p>
          )}
          <button type="button" aria-expanded={showAdvanced}
            className="text-[11px] font-medium text-neutral-500 underline decoration-dotted underline-offset-4"
            onClick={() => setShowAdvanced(value => !value)}>
            {showAdvanced ? 'Ocultar opções avançadas' : 'Opções avançadas'}
          </button>
          {showAdvanced && (
            <div className="space-y-2 border-t border-neutral-200/70 pt-3 dark:border-white/10">
              
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Confira este painel no computador e no celular para comparar a mesma conta e os dados da nuvem.</p>
          <div className="grid sm:grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
            <div className="min-w-0"><span className="text-neutral-500">Conta conectada: </span><strong className="break-all font-semibold">{props.isGuest ? 'Visitante' : (props.accountEmail || 'Sem e-mail')}</strong></div>
            <div className="min-w-0"><span className="text-neutral-500">Identificador da conta: </span><span className="font-mono break-all">{props.uid ? props.uid.slice(0, 5) + '…' + props.uid.slice(-5) : '—'}</span></div>
            <div><span className="text-neutral-500">Neste dispositivo: </span>{props.localPlatforms} plataformas · {props.localProfiles} contas</div>
            <div><span className="text-neutral-500">No servidor: </span>{props.serverPlatforms ?? '—'} plataformas · {props.serverProfiles ?? '—'} contas</div>
            <div className="sm:col-span-2"><span className="text-neutral-500">Última confirmação: </span>{props.lastConfirmed ? new Date(props.lastConfirmed).toLocaleString('pt-BR') : 'Ainda não confirmada'}</div>
          </div>
          {isPending && (
            <div className="space-y-1 text-amber-600 dark:text-amber-400 text-[11px]">
              {pendingCount > 0 && <p><strong>{pendingCount}</strong> alteração(ões) do aplicativo aguardando envio. Elas ficam guardadas neste navegador.</p>}
              {pendingFromFirebase && <p>O Firebase ainda não confirmou uma gravação feita neste aparelho.</p>}
              {pendingFromFirebase && props.pendingPlatformDetails.length > 0 && (
                <div className="space-y-1 rounded-lg border border-amber-500/20 p-2">
                  <p className="font-semibold">Documentos com gravação pendente:</p>
                  {props.pendingPlatformDetails.map((platform, index) => (
                    <div key={index} className="break-words">
                      <p>{platform.name} · aproximadamente {platform.approximateKiB} KB
                        {platform.unusuallyLarge ? ' — tamanho elevado; pode impedir o salvamento' : ''}
                      </p>
                      {platform.unusuallyLarge && (
                        <button type="button" disabled={repairInProgress}
                          onClick={() => {
                            setRepairPlatformId(platform.id);
                            setRecoveryDownloaded(false);
                            setBackupAcknowledged(false);
                            setRepairMessage(null);
                          }}
                          className="mt-1 underline font-semibold text-indigo-500">
                          Preparar recuperação segura
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {pendingFromFirebase && props.pendingPlatformDetails.length === 0 && (
                <p>A gravação pendente pode estar em outra coleção, como categorias, status ou perfis padrão, não necessariamente nas plataformas.</p>
              )}
              <p>Ter o mesmo número de contas no servidor não significa que todas as edições foram salvas.</p>
            </div>
          )}
          {repairPlatformId && oversized && currentPlatform && (
            <div className="space-y-3 rounded-xl border border-amber-500/30 p-3 text-[11px]">
              <h3 className="font-bold text-neutral-800 dark:text-neutral-100">Recuperação do documento: {oversized.name}</h3>
              <p className="text-neutral-600 dark:text-neutral-300">
                As imagens serão separadas em documentos menores, sem reduzir a resolução. O aplicativo não limpará o cache.
                Faça um backup privado ANTES de permitir alterações na nuvem. Não compartilhe o arquivo: ele contém dados confidenciais.
              </p>
              <button type="button" onClick={downloadRecovery} disabled={repairInProgress}
                className="rounded-lg border border-indigo-500/40 px-3 py-2 font-semibold text-indigo-500 disabled:opacity-60">
                1. Baixar backup das duas versões
              </button>
              {recoveryDownloaded && (
                <label className="flex items-start gap-2 text-neutral-700 dark:text-neutral-200">
                  <input type="checkbox" checked={backupAcknowledged}
                    onChange={event => setBackupAcknowledged(event.target.checked)}
                    className="mt-0.5"/>
                  Confirmei que o arquivo JSON foi salvo e está guardado em segurança.
                </label>
              )}
              <button type="button" onClick={startRepair}
                disabled={!recoveryDownloaded || !backupAcknowledged || repairInProgress}
                className="block rounded-lg bg-amber-600 px-3 py-2 font-bold text-white disabled:opacity-40">
                2. Reparar imagens e sincronização
              </button>
              {repairMessage && <p role="status" aria-live="polite" className="rounded-lg border border-indigo-500/20 p-2 text-indigo-600 dark:text-indigo-300 break-words">{repairMessage}</p>}
              <button type="button" className="text-neutral-500 underline"
                onClick={() => setRepairPlatformId(null)} disabled={repairInProgress}>Fechar recuperação</button>
            </div>
          )}
          {pendingFromFirebase && props.pendingPlatformDetails.some(x => x.unusuallyLarge) && (
            <div className="space-y-2 border border-amber-500/30 rounded-xl p-3 text-[11px]">
              <p className="font-bold text-neutral-800 dark:text-neutral-100">
                {firestoreUsingSafeMemoryCache ? 'Conexão segura em memória ativa' : 'Recuperação de conexão antiga'}
              </p>
              <p className="text-neutral-600 dark:text-neutral-300">
                O servidor já pode ter sido reparado, mas uma gravação acima do limite ainda ficou no cache antigo deste aparelho.
                A opção abaixo cria um backup das duas versões e só permite uma nova conexão se os IDs de contas e compras
                coincidirem. Não apaga o IndexedDB e não desconecta a conta.
              </p>
              {!firestoreUsingSafeMemoryCache && (
                <>
                  <button type="button" onClick={prepareSafeReconnect} disabled={safeReconnectBusy}
                    className="rounded-lg border border-amber-500/40 px-3 py-2 font-semibold text-amber-600 dark:text-amber-400 disabled:opacity-50">
                    {safeReconnectBusy ? 'Preparando e conferindo…' : 'Preparar backup e reconexão segura'}
                  </button>
                  {safeReconnectPrepared && (
                    <>
                      <label className="flex gap-2 items-start">
                        <input type="checkbox" className="mt-0.5" checked={safeReconnectConfirmed}
                          onChange={e => setSafeReconnectConfirmed(e.target.checked)}/>
                        Confirmei que o arquivo de backup foi realmente salvo. Entendo que a gravação antiga continuará
                        preservada neste navegador, mas não será reexecutada na nova conexão.
                      </label>
                      <button type="button" onClick={activateSafeReconnect}
                        disabled={!safeReconnectConfirmed}
                        className="rounded-lg bg-amber-600 px-3 py-2 font-bold text-white disabled:opacity-40">
                        Ativar reconexão segura
                      </button>
                    </>
                  )}
                </>
              )}
              {safeReconnectMessage && <p role="status" className="break-words rounded-lg p-2 border border-amber-500/20">{safeReconnectMessage}</p>}
            </div>
          )}
          {props.retryMessage && <p role="status" aria-live="polite" className="rounded-lg bg-indigo-500/5 border border-indigo-500/20 p-2 text-[11px] leading-relaxed text-indigo-600 dark:text-indigo-300">{props.retryMessage}</p>}
          {independentReport && (
            <p role="status" aria-live="polite" className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2 text-[11px] leading-relaxed text-neutral-700 dark:text-neutral-200">{independentReport}</p>
          )}
          {props.error && !props.retryMessage && <p className="text-rose-600 dark:text-rose-400">{props.error}</p>}
          {recoveryExists && (
            <p className="flex gap-1.5 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0"/>
              Foi preservada uma cópia local de dados divergentes. Não limpe os dados deste navegador até conferir a recuperação.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {isPending && !props.isGuest && (
              <button type="button" onClick={props.onRetry} disabled={props.retrying}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 text-white font-semibold px-3 py-2 disabled:opacity-60 disabled:cursor-wait">
                <RefreshCw className={`w-3.5 h-3.5 ${props.retrying ? 'animate-spin' : ''}`}/>
                {props.retrying ? 'Verificando gravações…' : 'Tentar sincronizar'}
              </button>
            )}
            <button type="button" onClick={checkFreshServerData} disabled={props.isGuest || independentChecking}
              className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-semibold px-3 py-2 disabled:opacity-50">
              <RefreshCw className={`w-3.5 h-3.5 ${independentChecking ? 'animate-spin' : ''}`}/>
              {independentChecking ? 'Consultando dados salvos…' : 'Verificar registros salvos no servidor'}
            </button>
            <button type="button" onClick={props.onVerify} disabled={props.isGuest || props.checking}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 font-semibold px-3 py-2 disabled:opacity-50">
              <RefreshCw className={`w-3.5 h-3.5 ${props.checking ? 'animate-spin' : ''}`}/>
              {props.checking ? 'Consultando servidor…' : 'Conferir dados da nuvem'}
            </button>
          </div>
          <p className="text-[10px] text-neutral-500">Consultar a nuvem é somente leitura. Tentar sincronizar solicita a confirmação do Firebase e reenvia alterações guardadas pelo aplicativo, sem limpar o cache.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
