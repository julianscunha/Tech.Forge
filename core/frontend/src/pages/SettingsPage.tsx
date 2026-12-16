import { useEffect, useState } from 'react'
import { Settings, Database, GitBranch, Clock, CheckCircle2, XCircle, Code2, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { systemApi, platformConfigApi, registryApi, diagnosticsApi } from '@/lib/api'
import { useTimezoneStore } from '@/store/timezone'
import { useDevModeStore } from '@/store/devmode'
import type { StorageStatus, MigrationsStatus, PlatformConfig, DiagnosticsHealth } from '@/types'

// Fallback pra navegadores sem Intl.supportedValuesOf (Safari < 17) — a
// lista real usa a API nativa quando disponível.
const FALLBACK_TIMEZONES = [
  'UTC', 'America/Sao_Paulo', 'America/New_York', 'America/Los_Angeles',
  'Europe/Lisbon', 'Europe/London', 'Europe/Berlin', 'Asia/Tokyo',
]

function listTimezones(): string[] {
  const supportedValuesOf = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] })
    .supportedValuesOf
  return supportedValuesOf ? supportedValuesOf('timeZone') : FALLBACK_TIMEZONES
}

/** Platform Settings (Fase 12 §31) — página leve, sem painel administrativo
 * grande: Storage Status, Migration Status, configuração efetiva (export). */
export function SettingsPage() {
  const [storage, setStorage] = useState<StorageStatus | null>(null)
  const [migrations, setMigrations] = useState<MigrationsStatus | null>(null)
  const [config, setConfig] = useState<PlatformConfig | null>(null)
  const [health, setHealth] = useState<DiagnosticsHealth | null>(null)
  const [rescanMessage, setRescanMessage] = useState<string | null>(null)
  const [rescanning, setRescanning] = useState(false)
  const { timezone, setTimezone } = useTimezoneStore()
  const { developerMode, toggleDeveloperMode } = useDevModeStore()

  useEffect(() => {
    systemApi.storageStatus().then(setStorage).catch(() => setStorage(null))
    systemApi.migrationsStatus().then(setMigrations).catch(() => setMigrations(null))
    platformConfigApi.get().then(setConfig).catch(() => setConfig(null))
  }, [])

  useEffect(() => {
    if (!developerMode) return
    diagnosticsApi.health().then(setHealth).catch(() => setHealth(null))
  }, [developerMode])

  async function handleRescan() {
    setRescanning(true)
    setRescanMessage(null)
    try {
      const result = await registryApi.rescan()
      setRescanMessage(`${result.installed} módulo(s) instalado(s), ${result.routers_mounted.length} rota(s) montada(s).`)
    } catch (err) {
      setRescanMessage(err instanceof Error ? err.message : 'Falha ao recarregar módulos.')
    } finally {
      setRescanning(false)
    }
  }

  return (
    <div className="max-w-3xl mx-auto px-6 pt-4 pb-6 space-y-6">
      <div className="flex items-center gap-2">
        <Settings size={18} className="text-[hsl(var(--accent-text))]" />
        <h1 className="text-lg font-semibold text-[hsl(var(--text))]">Configurações</h1>
      </div>

      <Card icon={Code2} title="Developer Mode">
        <div className="flex items-center justify-between">
          <p className="text-xs text-[hsl(var(--text-muted))] max-w-[80%]">
            Expõe paths reais da instalação, acesso a diagnósticos técnicos
            e permite forçar o recarregamento de módulos sem reiniciar.
          </p>
          <button
            onClick={toggleDeveloperMode}
            className={cn(
              'flex-shrink-0 px-3 py-1.5 rounded text-xs font-medium transition-colors',
              developerMode
                ? 'bg-[hsl(var(--accent-muted))] text-[hsl(var(--accent-text))]'
                : 'bg-[hsl(var(--bg))] border border-[hsl(var(--border-subtle))] text-[hsl(var(--text-muted))]'
            )}
          >
            {developerMode ? 'Ativado' : 'Desativado'}
          </button>
        </div>

        {developerMode && (
          <div className="pt-2 mt-2 border-t border-[hsl(var(--border-subtle))] space-y-2">
            <Row label="Install dir" value={health?.platform.paths.install_dir ?? '—'} />
            <Row label="User data dir" value={health?.platform.paths.user_data_dir ?? '—'} />
            <div className="flex items-center justify-between pt-1">
              <button
                onClick={handleRescan}
                disabled={rescanning}
                className={cn(
                  'flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded',
                  'bg-[hsl(var(--bg))] border border-[hsl(var(--border-subtle))]',
                  'text-[hsl(var(--text))] disabled:opacity-50'
                )}
              >
                <RefreshCw size={12} className={rescanning ? 'animate-spin' : ''} />
                Recarregar módulos
              </button>
              {rescanMessage && (
                <span className="text-[11px] text-[hsl(var(--text-muted))]">{rescanMessage}</span>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card icon={Clock} title="Fuso horário">
        <p className="text-xs text-[hsl(var(--text-muted))] mb-2">
          Usado para exibir datas e horas em Diagnostics e Notificações. Os
          dados continuam armazenados em UTC. Essa opção altera apenas a exibição.
        </p>
        <select
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          className={cn(
            'w-full text-xs rounded px-2.5 py-1.5',
            'bg-[hsl(var(--bg))] border border-[hsl(var(--border-subtle))]',
            'text-[hsl(var(--text))]'
          )}
        >
          {listTimezones().map((tz) => (
            <option key={tz} value={tz}>{tz}</option>
          ))}
        </select>
      </Card>

      <Card icon={Database} title="Storage Status">
        {storage ? (
          <>
            <StatusRow label="Banco de dados" ok={storage.database} />
            <StatusRow label="Gravável" ok={storage.writable} />
          </>
        ) : (
          <p className="text-xs text-[hsl(var(--text-muted))]">Indisponível.</p>
        )}
      </Card>

      <Card icon={GitBranch} title="Migration Status">
        {migrations ? (
          <>
            <Row label="Head" value={migrations.head ?? '—'} />
            <Row label="Atual" value={migrations.current ?? '(nenhuma aplicada)'} />
            <StatusRow label="Em dia" ok={migrations.up_to_date} />
          </>
        ) : (
          <p className="text-xs text-[hsl(var(--text-muted))]">Indisponível.</p>
        )}
      </Card>

      <Card icon={Settings} title="Configuração efetiva da plataforma">
        {config ? (
          <pre className={cn(
            'text-[11px] font-mono leading-relaxed',
            'bg-[hsl(var(--bg))] border border-[hsl(var(--border-subtle))]',
            'rounded p-3 overflow-x-auto whitespace-pre-wrap',
            'text-[hsl(var(--text-muted))]'
          )}>
            {JSON.stringify(config, null, 2)}
          </pre>
        ) : (
          <p className="text-xs text-[hsl(var(--text-muted))]">Indisponível.</p>
        )}
      </Card>
    </div>
  )
}

function Card({ icon: Icon, title, children }: { icon: typeof Settings; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-[hsl(var(--border-subtle))] bg-[hsl(var(--bg-elevated))] p-4 space-y-2">
      <div className="flex items-center gap-2 mb-1">
        <Icon size={14} className="text-[hsl(var(--text-muted))]" />
        <h2 className="text-xs font-semibold uppercase tracking-wide text-[hsl(var(--text-muted))]">{title}</h2>
      </div>
      {children}
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-[hsl(var(--text-muted))]">{label}</span>
      <span className="font-mono text-[hsl(var(--text))]">{value}</span>
    </div>
  )
}

function StatusRow({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-[hsl(var(--text-muted))]">{label}</span>
      {ok ? (
        <span className="flex items-center gap-1 text-[hsl(var(--success))]">
          <CheckCircle2 size={12} /> ok
        </span>
      ) : (
        <span className="flex items-center gap-1 text-[hsl(var(--danger))]">
          <XCircle size={12} /> erro
        </span>
      )}
    </div>
  )
}
