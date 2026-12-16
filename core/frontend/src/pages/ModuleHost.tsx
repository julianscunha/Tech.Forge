/**
 * ModuleHost — Phase 2+/3
 * =======================
 * Host page for dynamically loaded modules. Rendered at
 * /modules/:moduleId/* by the Plugin Loader route in AppRouter.
 *
 * Phase 3 (Fase 3 §11) — dynamic loading contract:
 * The module's `entry_frontend` is a compiled JS module (ESM) served from
 * /api/v1/modules/<id>/assets/<entry_frontend>. It must default-export a
 * function `render(container: HTMLElement)` that draws its own UI into the
 * given DOM node (micro-frontend style). This keeps the module decoupled from
 * the host's React copy — the module may use any framework internally.
 * Failure to load or render falls back to the metadata view — the platform
 * never breaks (spec §15 isolation).
 */
import React, { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { Puzzle, ArrowLeft, AlertTriangle } from 'lucide-react'
import { registryApi, servicesApi } from '@/lib/api'
import { ServiceContractPanel } from '@/components/developer-center/ServiceContractPanel'
import type { ModuleEntry, ServiceDescriptor } from '@/types'

const _loadedModules = new Map<string, { render: (container: HTMLElement) => void }>()

/** Dynamically import a module's entry_frontend (micro-frontend contract: render(container)). */
async function loadModuleComponent(
  moduleId: string,
  entryFrontend?: string | null,
): Promise<{ render: (container: HTMLElement) => void } | null> {
  if (!entryFrontend) return null
  const cacheKey = `${moduleId}:${entryFrontend}`
  if (_loadedModules.has(cacheKey)) return _loadedModules.get(cacheKey)!
  if (!/\.(js|mjs)$/i.test(entryFrontend)) return null // compiled JS only

  const url = `/api/v1/modules/${moduleId}/assets/${entryFrontend.replace(/^\//, '')}`
  const mod = await import(/* @vite-ignore */ /* webpackIgnore: true */ url)
  const api = mod.default as { render?: (container: HTMLElement) => void } | undefined
  if (!api || typeof api.render !== 'function') return null
  const loaded = api as { render: (container: HTMLElement) => void }
  _loadedModules.set(cacheKey, loaded)
  return loaded
}

/** React wrapper that mounts the module into a container DOM node. */
function ModuleMount({ api }: { api: { render: (c: HTMLElement) => void } }) {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (ref.current) api.render(ref.current)
  }, [api])
  return <div ref={ref} />
}

interface ModuleHostProps {
  /** Quando fornecido (uso via ModuleWorkspace), tem prioridade sobre o
   * :moduleId da URL — cada instância fica presa a um módulo pela vida
   * inteira do componente, nunca reseta ao trocar de aba ativa. */
  moduleId?: string
}

export function ModuleHost({ moduleId: moduleIdProp }: ModuleHostProps = {}) {
  const { moduleId: moduleIdParam } = useParams<{ moduleId: string }>()
  const moduleId = moduleIdProp ?? moduleIdParam
  const [entry, setEntry] = useState<ModuleEntry | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ModuleApi, setModuleApi] = useState<{ render: (c: HTMLElement) => void } | null>(null)
  const [moduleLoadError, setModuleLoadError] = useState<string | null>(null)
  const [services, setServices] = useState<ServiceDescriptor[] | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setModuleApi(null)
    setModuleLoadError(null)

    if (!moduleId) {
      setError('Módulo não especificado.')
      setLoading(false)
      return
    }

    registryApi
      .getModule(moduleId)
      .then(async (e) => {
        if (cancelled) return
        setEntry(e)
        // Módulo de serviço: o que ele expõe é a primeira coisa que o desenvolvedor precisa ver
        if (e.module_type === 'service') {
          servicesApi.list()
            .then((all) => { if (!cancelled) setServices(all.filter((s) => s.module_id === moduleId)) })
            .catch(() => { if (!cancelled) setServices([]) })
        }
        try {
          const comp = await loadModuleComponent(moduleId, e.entry_frontend)
          if (!cancelled) setModuleApi(comp)
        } catch (err) {
          if (!cancelled) {
            setModuleLoadError(
              err instanceof Error ? err.message : 'Falha ao carregar interface do módulo.',
            )
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Falha ao carregar módulo.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => { cancelled = true }
  }, [moduleId])

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <p className="text-sm text-[hsl(var(--text-subtle))]">Carregando módulo…</p>
      </div>
    )
  }

  if (error || !entry) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8">
        <Puzzle size={32} className="text-[hsl(var(--text-subtle))]" />
        <p className="text-sm text-[hsl(var(--text-muted))]">
          {error ?? 'Módulo não encontrado.'}
        </p>
        <Link
          to="/modules"
          className="text-xs text-[hsl(var(--accent-text))] hover:underline inline-flex items-center gap-1"
        >
          <ArrowLeft size={12} /> Voltar para Módulos
        </Link>
      </div>
    )
  }

  return (
    <div className="flex-1 h-full overflow-y-auto">
      {services && (
        <section className="p-6 space-y-4 max-w-4xl" aria-label="Serviços expostos">
          <p className="text-xs text-[hsl(var(--text-muted))]">
            Base das rotas: <code className="font-mono text-[hsl(var(--text))]">/api/v1/modules/{entry.module_id}</code>
          </p>
          {services.length === 0 && (
            <p className="text-sm text-[hsl(var(--text-subtle))]">Este módulo não registrou nenhum serviço no Service Registry.</p>
          )}
          {services.map((svc) => svc.contract
            ? <ServiceContractPanel key={svc.service_id} contract={svc.contract} status={svc.status} />
            : <p key={svc.service_id} className="text-sm text-[hsl(var(--text-subtle))]">
                <code className="font-mono">{svc.service_id}</code> não declarou contrato.
              </p>)}
        </section>
      )}

      {/* Module UI — dynamic import of entry_frontend (Fase 3 §11, micro-frontend) */}
      {ModuleApi ? (
        <ErrorBoundary>
          <ModuleMount api={ModuleApi} />
        </ErrorBoundary>
      ) : (
        moduleLoadError && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-2">
            <AlertTriangle size={14} className="text-amber-500 mt-0.5 flex-shrink-0" />
            <div>
              <p className="text-xs font-medium text-amber-500">Interface do módulo indisponível</p>
              <p className="text-[11px] text-[hsl(var(--text-muted))] mt-0.5">{moduleLoadError}</p>
            </div>
          </div>
        )
      )}

    </div>
  )
}

/** Error boundary isolando a UI do módulo: falha no módulo nunca derruba o Core (spec §15). */
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-500 mt-0.5 flex-shrink-0" />
          <p className="text-xs text-amber-500">
            O módulo encontrou um erro de execução. A plataforma continua operacional.
          </p>
        </div>
      )
    }
    return this.props.children
  }
}

