import { useEffect, useState } from 'react'
import { LayoutDashboard, RefreshCw, AlertCircle, ShieldAlert } from 'lucide-react'
import { platformApi, servicesApi, diagnosticsApi, dependenciesApi } from '@/lib/api'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { DraggableCard } from '@/components/dashboard/DraggableCard'
import { CardVisibilityMenu } from '@/components/dashboard/CardVisibilityMenu'
import { ModuleFailuresCard } from '@/components/dashboard/ModuleFailuresCard'
import { BlockedDependenciesCard } from '@/components/dashboard/BlockedDependenciesCard'
import { RecentCriticalEventsCard } from '@/components/dashboard/RecentCriticalEventsCard'
import { ResourceUsageCard } from '@/components/dashboard/ResourceUsageCard'
import { HeaviestModuleCard } from '@/components/dashboard/HeaviestModuleCard'
import { useDashboardLayoutStore, getEffectiveOrder, type DashboardCardId } from '@/store/dashboardLayout'
import type { PlatformStatus } from '@/types'
import { cn } from '@/lib/utils'

type LoadState = 'idle' | 'loading' | 'success' | 'error'

export function DashboardPage() {
  const [status, setStatus] = useState<PlatformStatus | null>(null)
  const [loadState, setLoadState] = useState<LoadState>('idle')
  const [error, setError] = useState<string | null>(null)
  const [serviceCounts, setServiceCounts] = useState<{ active: number; unavailable: number } | null>(null)
  const { order, hidden } = useDashboardLayoutStore()

  const fetchStatus = async () => {
    setLoadState('loading')
    setError(null)
    try {
      const data = await platformApi.getStatus()
      setStatus(data)
      setLoadState('success')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro desconhecido')
      setLoadState('error')
    }
    try {
      const services = await servicesApi.list()
      setServiceCounts({
        active: services.filter(s => s.status === 'ACTIVE').length,
        unavailable: services.filter(s => s.status !== 'ACTIVE').length,
      })
    } catch { setServiceCounts(null) }
  }

  useEffect(() => {
    fetchStatus()
  }, [])

  const cardRenderers: Record<DashboardCardId, React.ReactNode> = {
    'module-failures': <ModuleFailuresCard />,
    'blocked-dependencies': <BlockedDependenciesCard />,
    'recent-events': <RecentCriticalEventsCard />,
    'resource-usage': <ResourceUsageCard />,
    'heaviest-module': <HeaviestModuleCard />,
  }

  const visibleOrder = getEffectiveOrder(order).filter((id) => !hidden.includes(id))

  return (
    <div className="px-6 pt-4 pb-6 space-y-6">
      {/* Page header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-lg font-semibold text-[hsl(var(--text))] tracking-tight flex items-center gap-2">
            <LayoutDashboard size={17} className="text-[hsl(var(--accent-text))]" />
            Dashboard
          </h1>
          <p className="text-sm text-[hsl(var(--text-muted))] mt-0.5">
            Estado atual da plataforma
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={fetchStatus}
            disabled={loadState === 'loading'}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium',
              'bg-[hsl(var(--bg-elevated))] border border-[hsl(var(--border))]',
              'text-[hsl(var(--text-muted))] hover:text-[hsl(var(--text))]',
              'hover:bg-[hsl(var(--bg-subtle))] transition-colors',
              'disabled:opacity-50 disabled:cursor-not-allowed'
            )}
          >
            <RefreshCw size={12} className={loadState === 'loading' ? 'animate-spin' : ''} />
            Atualizar
          </button>
          <CardVisibilityMenu />
        </div>
      </div>

      {/* Faixa de saúde: responde "está tudo bem?" de uma vez e carrega os contadores que eram 4 cards */}
      {(loadState === 'success' || loadState === 'loading') && (
        status ? (
          <HealthStrip status={status} services={serviceCounts} />
        ) : (
          <Skeleton className="h-[52px] rounded-lg" />
        )
      )}

      {/* Error state */}
      {loadState === 'error' && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-lg border border-[hsl(var(--danger)/0.3)] bg-[hsl(var(--danger)/0.06)] text-sm text-[hsl(var(--danger))]">
          <AlertCircle size={14} className="flex-shrink-0" />
          <span>Não foi possível conectar ao backend. {error}</span>
        </div>
      )}

      {/* Status row */}
      {(loadState === 'success' || loadState === 'loading') && (
        <>
          {/* Cards personalizáveis — arrastar pra reordenar, engrenagem pra mostrar/ocultar */}
          {visibleOrder.length === 0 ? (
            <p className="text-xs text-[hsl(var(--text-subtle))] text-center py-8">
              Nenhum card visível — use a engrenagem acima pra mostrar algum.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 items-start">
              {visibleOrder.map((id) => (
                <DraggableCard key={id} id={id}>
                  {cardRenderers[id]}
                </DraggableCard>
              ))}
            </div>
          )}
        </>
      )}

      {/* Skeleton on first load */}
      {loadState === 'idle' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[104px] rounded-lg" />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Mini skeleton ─────────────────────────────────────────────────────────────
function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'rounded bg-[hsl(var(--bg-subtle))] animate-pulse',
        className
      )}
    />
  )
}

// ── Faixa de saúde ────────────────────────────────────────────────────────────
function HealthStrip({
  status, services,
}: { status: PlatformStatus; services: { active: number; unavailable: number } | null }) {
  // Mesmas consultas dos cards de falhas/bloqueios; null = não carregou, não conta como problema
  const [failures, setFailures] = useState<number | null>(null)
  const [blocked, setBlocked] = useState<number | null>(null)
  useEffect(() => {
    diagnosticsApi.errors(50).then((e) => setFailures(e.filter((x) => x.source === 'execution').length)).catch(() => {})
    dependenciesApi.validateAll()
      .then((r) => setBlocked(Object.values(r).filter((c) => c.some((x) => x.required && !x.passed)).length))
      .catch(() => {})
  }, [])
  const platformOk = status.backend_status === 'online' && status.database_status === 'connected' && !status.safe_mode
  const healthy = platformOk && !failures && !blocked
  const issues = [
    failures ? `${failures} ${failures === 1 ? 'falha de módulo' : 'falhas de módulos'}` : null,
    blocked ? `${blocked} ${blocked === 1 ? 'dependência bloqueada' : 'dependências bloqueadas'}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <div className={cn(
      'flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 rounded-lg border bg-[hsl(var(--bg-elevated))]',
      healthy ? 'border-[hsl(var(--border-subtle))]' : 'border-[hsl(var(--warning)/0.4)]',
    )}>
      <p className={cn(
        'text-sm font-semibold',
        healthy ? 'text-[hsl(var(--success))]' : 'text-[hsl(var(--warning))]',
      )}>
        {healthy ? 'Tudo operacional' : 'Atenção necessária'}
      </p>
      {issues && <p className="text-xs text-[hsl(var(--warning))]">{issues}</p>}
      <span className="flex items-center gap-1.5 text-xs text-[hsl(var(--text-muted))]">
        Backend <StatusBadge status={status.backend_status} />
      </span>
      <span className="flex items-center gap-1.5 text-xs text-[hsl(var(--text-muted))]">
        Banco <StatusBadge status={status.database_status} />
      </span>
      {status.safe_mode && (
        <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[hsl(var(--warning)/0.12)] text-[hsl(var(--warning))]">
          <ShieldAlert size={13} />
          Safe Mode — nenhum módulo carregado
        </span>
      )}
      <p className="text-xs text-[hsl(var(--text-muted))] sm:ml-auto tabular-nums">
        {status.modules_installed} módulos ({status.modules_enabled} ativos) · {status.categories_registered} categorias
        {services && <> · {services.active} serviços{services.unavailable > 0 && ` (${services.unavailable} indisponível(is))`}</>}
        <span className="font-mono text-[hsl(var(--text-subtle))]"> · v{status.platform_version}</span>
      </p>
    </div>
  )
}
