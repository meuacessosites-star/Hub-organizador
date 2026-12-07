import { useState } from 'react';
import { CheckCircle2, Cloud, CloudOff, RefreshCw, ChevronDown, ChevronUp, AlertTriangle } from 'lucide-react';

interface SyncDiagnosticProps {
  accountEmail: string;
  uid: string;
  isGuest: boolean;
  status: 'checking' | 'online' | 'cache' | 'error';
  pending: boolean;
  queuedChanges: number;
  firebasePending: boolean;
  pendingPlatformDetails: Array<{ name: string; approximateKiB: number; unusuallyLarge: boolean }>;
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

  return (
    <section className="max-w-full min-w-0 -mt-8 rounded-xl border border-neutral-200/70 dark:border-white/10 bg-white/70 dark:bg-white/[0.025] px-3 py-2.5 text-xs">
      <div className="flex items-center justify-between gap-3 min-w-0">
        <div className="min-w-0 flex items-center gap-2">
          <Icon className={`w-4 h-4 shrink-0 ${props.status === 'online' && !props.pending ? 'text-emerald-500' : 'text-amber-500'}`}/>
          <div className="min-w-0">
            <span className="block font-semibold text-neutral-700 dark:text-neutral-200">{label}</span>
            {(mismatch || recoveryExists) && <span className="block text-[10px] text-amber-600 dark:text-amber-400">
              {mismatch ? 'Contagem diferente da nuvem' : 'Cópia local preservada'}
            </span>}
          </div>
        </div>
        <button type="button" onClick={() => setExpanded(x => !x)} aria-expanded={expanded}
          className="shrink-0 flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
          Sincronização {expanded ? <ChevronUp className="w-3.5 h-3.5"/> : <ChevronDown className="w-3.5 h-3.5"/>}
        </button>
      </div>

      {expanded && (
        <div className="mt-3 border-t border-neutral-200 dark:border-white/10 pt-3 space-y-2">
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
                    <p key={index} className="break-words">
                      {platform.name} · aproximadamente {platform.approximateKiB} KB
                      {platform.unusuallyLarge ? ' — tamanho elevado; pode impedir o salvamento' : ''}
                    </p>
                  ))}
                </div>
              )}
              {pendingFromFirebase && props.pendingPlatformDetails.length === 0 && (
                <p>A gravação pendente pode estar em outra coleção, como categorias, status ou perfis padrão, não necessariamente nas plataformas.</p>
              )}
              <p>Ter o mesmo número de contas no servidor não significa que todas as edições foram salvas.</p>
            </div>
          )}
          {props.retryMessage && <p role="status" aria-live="polite" className="rounded-lg bg-indigo-500/5 border border-indigo-500/20 p-2 text-[11px] leading-relaxed text-indigo-600 dark:text-indigo-300">{props.retryMessage}</p>}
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
            <button type="button" onClick={props.onVerify} disabled={props.isGuest || props.checking}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 font-semibold px-3 py-2 disabled:opacity-50">
              <RefreshCw className={`w-3.5 h-3.5 ${props.checking ? 'animate-spin' : ''}`}/>
              {props.checking ? 'Consultando servidor…' : 'Conferir dados da nuvem'}
            </button>
          </div>
          <p className="text-[10px] text-neutral-500">Consultar a nuvem é somente leitura. Tentar sincronizar solicita a confirmação do Firebase e reenvia alterações guardadas pelo aplicativo, sem limpar o cache.</p>
        </div>
      )}
    </section>
  );
}
