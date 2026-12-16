import { useEffect, useId, useState } from 'react'
import { useDialog } from '@/hooks/useDialog'
import { X, AlertCircle, AlertTriangle, ShieldAlert, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ModuleStatusBadge } from './ModuleStatusBadge'
import { ModuleTypeBadge } from './ModuleTypeBadge'
import { ModuleConfigSection } from './ModuleConfigSection'
import { TrustBadge } from '@/components/marketplace/TrustBadge'
import { describeTrust } from '@/lib/trust'
import { dependenciesApi, moduleTrustApi } from '@/lib/api'
import type { ModuleEntry, Dependency, ModuleTrust, ModuleConfigField } from '@/types'

interface Props {
  module: ModuleEntry
  developerMode: boolean
  onClose: () => void
}

const DEP_STATUS_STYLE: Record<string, string> = {
  SATISFIED: 'text-[hsl(var(--success))]',
  OPTIONAL_UNAVAILABLE: 'text-[hsl(var(--text-muted))]',
}

export function ModuleDetailPanel({ module, developerMode, onClose }: Props) {
  const [dependencies, setDependencies] = useState<Dependency[]>([])
  const [dependents, setDependents] = useState<string[]>([])
  const [trust, setTrust] = useState<ModuleTrust | null>(null)

  // Fase 12 §10/§31 — Configuração aparece dentro de Module Details, não
  // como uma página própria; só se o manifesto declarar configuration.fields.
  const configuration = module.manifest_raw?.configuration as { fields?: ModuleConfigField[] } | undefined
  const configFields = configuration?.fields ?? []

  useEffect(() => {
    dependenciesApi.dependencies(module.module_id).then(setDependencies).catch(() => setDependencies([]))
    dependenciesApi.dependents(module.module_id).then(setDependents).catch(() => setDependents([]))
    moduleTrustApi.get(module.module_id).then(setTrust).catch(() => setTrust(null))
  }, [module.module_id])

  const dialogRef = useDialog<HTMLDivElement>(onClose)
  const titleId = useId()

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-end" onClick={onClose}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" />

      {/* Panel */}
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={cn(
          'relative z-10 w-full max-w-md flex flex-col',
          'bg-[hsl(var(--bg-elevated))] border-l border-[hsl(var(--border))]',
          'animate-slide-in-right overflow-hidden'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Panel header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[hsl(var(--border-subtle))]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-[hsl(var(--accent-muted))] flex items-center justify-center">
              <span className="text-xs font-bold text-[hsl(var(--accent-text))]">
                {module.category.slice(0, 2).toUpperCase()}
              </span>
            </div>
            <div>
              <p id={titleId} className="text-sm font-semibold text-[hsl(var(--text))]">{module.name}</p>
              <p className="text-xs font-mono text-[hsl(var(--text-muted))]">{module.module_id}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className={cn(
              'w-7 h-7 rounded flex items-center justify-center',
              'text-[hsl(var(--text-muted))] hover:text-[hsl(var(--text))]',
              'hover:bg-[hsl(var(--bg-subtle))] transition-colors'
            )}
          >
            <X size={14} />
          </button>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Status */}
          <div className="flex items-center gap-2">
            <div>
              <Label>Status</Label>
              <ModuleStatusBadge status={module.status} />
            </div>
            <div>
              <Label>Tipo</Label>
              <ModuleTypeBadge moduleType={module.module_type} />
            </div>
          </div>

          {/* Identity */}
          <Section title="Identificação">
            <Field label="Nome"    value={module.name} />
            <Field label="Vendor"  value={module.vendor} />
            <Field label="Autor"   value={module.author} />
            <Field label="Versão"  value={module.version} mono />
            <Field label="Categoria" value={module.category} />
          </Section>

          {/* Compatibility */}
          <Section title="Compatibilidade">
            <Field label="Versão mínima" value={module.platform_min_version} mono />
            <Field label="Versão máxima" value={module.platform_max_version} mono />
          </Section>

          {/* Description */}
          <Section title="Descrição">
            <p className="text-xs text-[hsl(var(--text-muted))] leading-relaxed">
              {module.description}
            </p>
          </Section>

          {/* Trust & Integrity (Fase 10, linguagem clara — Fase 17 §38/§39) */}
          {trust && (() => {
            const { summary, warnings } = describeTrust(trust)
            return (
              <>
                <Section title="Trust & integrity">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs text-[hsl(var(--text-muted))]">Trust level</span>
                    <TrustBadge level={trust.trust_level} />
                  </div>
                  <p className="text-xs text-[hsl(var(--text-muted))] leading-relaxed">
                    {summary}
                  </p>
                  {trust.publisher ? (
                    <>
                      <Field label="Publisher" value={trust.publisher.name} />
                      <Field label="Publisher trust status" value={trust.publisher.trust_status} mono />
                    </>
                  ) : (
                    <Field label="Publisher" value="(não declarado)" />
                  )}
                </Section>

                {warnings.length > 0 && (
                  <Section title="Security warnings">
                    {warnings.map((w, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-[hsl(var(--danger))]">
                        <ShieldAlert size={12} className="flex-shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </Section>
                )}
              </>
            )
          })()}

          {/* Configuration (Fase 12) */}
          {configFields.length > 0 && (
            <Section title="Configuração">
              <ModuleConfigSection moduleId={module.module_id} fields={configFields} />
            </Section>
          )}

          {/* Dependencies (Fase 8.1) */}
          {dependencies.length > 0 && (
            <Section title="Dependências">
              {dependencies.map((dep) => (
                <div key={`${dep.target_type}:${dep.target_id}`}
                     className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[hsl(var(--text))] truncate">
                    {dep.target_id}
                    <span className="text-[hsl(var(--text-subtle))]"> ({dep.target_type}{dep.required ? '' : ', opcional'})</span>
                  </span>
                  <span className={cn('font-mono flex-shrink-0',
                    DEP_STATUS_STYLE[dep.status ?? ''] ?? 'text-[hsl(var(--warning))]')}>
                    {dep.status}
                  </span>
                </div>
              ))}
            </Section>
          )}

          {/* Dependents (Fase 8.1) */}
          {dependents.length > 0 && (
            <Section title="Dependentes">
              {dependents.map((id) => (
                <div key={id} className="text-xs text-[hsl(var(--text))] font-mono">{id}</div>
              ))}
            </Section>
          )}

          {/* Errors */}
          {module.errors.length > 0 && (
            <Section title="Erros">
              {module.errors.map((err, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-[hsl(var(--danger))]">
                  <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
                  <span>{err}</span>
                </div>
              ))}
            </Section>
          )}

          {/* Warnings */}
          {module.warnings.length > 0 && (
            <Section title="Avisos">
              {module.warnings.map((w, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-[hsl(var(--warning))]">
                  <AlertTriangle size={12} className="flex-shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </Section>
          )}

          {/* Developer Mode extras */}
          {developerMode && (
            <>
              <Section title="Entry points (Developer Mode)">
                <Field label="Backend"  value={module.entry_backend ?? '—'} mono />
                <Field label="Frontend" value={module.entry_frontend ?? '—'} mono />
              </Section>

              {module.manifest_raw && (
                <Section title="Manifesto raw (Developer Mode)">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Terminal size={11} className="text-[hsl(var(--accent-text))]" />
                    <span className="text-[11px] font-medium text-[hsl(var(--accent-text))]">manifest.yaml</span>
                  </div>
                  <pre className={cn(
                    'text-[11px] font-mono leading-relaxed',
                    'bg-[hsl(var(--bg))] border border-[hsl(var(--border-subtle))]',
                    'rounded p-3 overflow-x-auto whitespace-pre-wrap',
                    'text-[hsl(var(--text-muted))]'
                  )}>
                    {JSON.stringify(module.manifest_raw, null, 2)}
                  </pre>
                </Section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Small helpers ─────────────────────────────────────────────────────────────

function Label({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[11px] font-medium uppercase tracking-widest text-[hsl(var(--text-subtle))] mb-1.5">
      {children}
    </p>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <Label>{title}</Label>
      <div className="space-y-1.5">{children}</div>
    </div>
  )
}

function Field({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-[hsl(var(--text-muted))] flex-shrink-0">{label}</span>
      <span className={cn(
        'text-xs text-[hsl(var(--text))] truncate text-right',
        mono && 'font-mono text-[hsl(var(--accent-text))]'
      )}>
        {value}
      </span>
    </div>
  )
}
