import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Minimize2 } from 'lucide-react'
import { Header } from './Header'
import { Sidebar } from './Sidebar'
import { ModuleTabStrip } from '@/components/modules/ModuleTabStrip'
import { ModuleWorkspace } from '@/components/modules/ModuleWorkspace'
import { isModuleRoute } from '@/lib/moduleRoute'
import { useFocusModeStore } from '@/store/focusMode'
import { cn } from '@/lib/utils'

// context_id por rota — help contextual (Fase 5 §13); mapping em docs/context-map.yaml
const CONTEXT_BY_PATH: [RegExp, string][] = [
  [/^\/$/, 'dashboard'],
  [/^\/dashboard/, 'dashboard'],
  [/^\/modules\/?$/, 'modules'],
  [/^\/marketplace/, 'marketplace'],
  [/^\/developer-center/, 'developer-center'],
  [/^\/diagnostics/, 'diagnostics'],
  [/^\/settings/, 'settings'],
]

function contextFor(pathname: string): string | undefined {
  for (const [re, id] of CONTEXT_BY_PATH) {
    if (re.test(pathname)) return id
  }
  return undefined
}

export function AppShell() {
  const location = useLocation()
  const contextId = contextFor(location.pathname)
  const { focusMode, setFocusMode } = useFocusModeStore()
  const [expanded, setExpanded] = useState(false)

  // Focus Mode é escopado ao workspace de um módulo — sair da rota limpa o estado.
  useEffect(() => {
    if (!/^\/modules\//.test(location.pathname)) setFocusMode(false)
  }, [location.pathname, setFocusMode])

  return (
    <div className="flex h-full w-full overflow-hidden bg-[hsl(var(--bg))]">
      {/* Barra de ícones sempre visível; expande por cima do conteúdo no hover/foco e recolhe ao sair */}
      {!focusMode && (
        <div className="relative flex-shrink-0 w-[var(--sidebar-collapsed-width)]">
          <div
            onPointerEnter={() => setExpanded(true)}
            onPointerLeave={() => setExpanded(false)}
            onFocus={() => setExpanded(true)}
            onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false) }}
            onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setExpanded(false) }}
            className={cn(
              'absolute inset-y-0 left-0 z-50 overflow-hidden transition-[width,box-shadow] duration-200 ease-out',
              expanded ? 'w-[var(--sidebar-width)] shadow-xl' : 'w-[var(--sidebar-collapsed-width)]',
            )}
          >
            <Sidebar collapsed={!expanded} />
          </div>
        </div>
      )}

      {/* Main column */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {focusMode ? (
          <button
            onClick={() => setFocusMode(false)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 text-xs',
              'text-[hsl(var(--text-muted))] hover:text-[hsl(var(--text))]',
              'border-b border-[hsl(var(--border-subtle))]',
            )}
          >
            <Minimize2 size={12} /> Sair do Focus Mode
          </button>
        ) : (
          <>
            <Header contextId={contextId} />
            <ModuleTabStrip />
          </>
        )}

        {/*
          MODULE RENDER AREA — 95% of usable space
          Rotas normais renderizam via <Outlet/>. Módulos são diferentes:
          ModuleWorkspace mantém cada aba aberta montada permanentemente
          (nunca desmonta por navegação) — só uma delas fica visível por vez.
        */}
        <main
          className={cn(
            'flex-1 overflow-y-auto overflow-x-hidden',
            'bg-[hsl(var(--bg))]'
          )}
        >
          <div
            className="h-full animate-fade-in"
            style={{ display: isModuleRoute(location.pathname) ? 'none' : 'block' }}
          >
            <Outlet />
          </div>
          <ModuleWorkspace />
        </main>
      </div>
    </div>
  )
}
