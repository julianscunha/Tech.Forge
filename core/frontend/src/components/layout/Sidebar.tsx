/**
 * Sidebar — Phase 4 / §7.1
 * =========================
 * Renders the complete navigation hierarchy automatically from the backend
 * navigation tree (GET /api/v1/registry/navigation).
 *
 * Barra de ícones fixa + menus em cascata estilo Windows:
 *   ── Core (Dashboard, Módulos, Developer Center)
 *   ── Aplicações: clique abre as categorias; hover na categoria abre os módulos
 *   ── Serviços: único ponto de acesso aos módulos module_type=service
 *   ── Plataforma (Marketplace, Diagnostics, Configurações)
 * Tirar o mouse do menu fecha tudo sozinho.
 *
 * The module never configures its own nav — it only provides manifest metadata.
 * The Core owns all navigation composition (§7.1 restriction).
 */
import { useEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard, Store, Settings, Puzzle, Boxes, BookOpen,
  ChevronRight, LayoutGrid, Plug, PanelLeftClose, PanelLeftOpen, type LucideIcon,

  // Module icon palette — all kebab-case names mapped to components
  ShieldCheck, Database, Cloud, Server, HardDrive, Activity,
  BarChart, Box, Cpu, Globe, Layers, Lock, Monitor,
  Network, Package, Zap, FileText, Folder, Search,
  Terminal, Wrench, AlertCircle, Archive, Blocks,
} from 'lucide-react'
import { useNavStore } from '@/store/nav'
import { useAppStore } from '@/store/app'
import { cn } from '@/lib/utils'
import { systemApi } from '@/lib/api'
import type { NavModuleNode, UpdateCheck } from '@/types'

// ── Icon registry — all lucide names a module may declare ─────────────────────
const ICON_MAP: Record<string, LucideIcon> = {
  // Core nav
  'layout-dashboard': LayoutDashboard,
  'boxes':            Boxes,
  'store':            Store,
  'settings':         Settings,
  'puzzle':           Puzzle,
  // Module icons
  'shield-check':     ShieldCheck,
  'database':         Database,
  'cloud':            Cloud,
  'server':           Server,
  'hard-drive':       HardDrive,
  'activity':         Activity,
  'bar-chart':        BarChart,
  'box':              Box,
  'cpu':              Cpu,
  'globe':            Globe,
  'layers':           Layers,
  'lock':             Lock,
  'monitor':          Monitor,
  'network':          Network,
  'package':          Package,
  'zap':              Zap,
  'file-text':        FileText,
  'folder':           Folder,
  'search':           Search,
  'terminal':         Terminal,
  'wrench':           Wrench,
  'alert-circle':     AlertCircle,
  'archive':          Archive,
  'blocks':           Blocks,
}

// Color map — manifest color → CSS accent class
const COLOR_DOT: Record<string, string> = {
  blue:   'bg-blue-400',
  green:  'bg-green-400',
  red:    'bg-red-400',
  yellow: 'bg-yellow-400',
  orange: 'bg-orange-400',
  purple: 'bg-purple-400',
  pink:   'bg-pink-400',
  cyan:   'bg-cyan-400',
  teal:   'bg-teal-400',
  indigo: 'bg-indigo-400',
  gray:   'bg-gray-400',
}

function ModuleIcon({ name, size = 14 }: { name: string; size?: number }) {
  const Icon = ICON_MAP[name] ?? Puzzle
  return <Icon size={size} />
}

// ── Item fixo da barra ───────────────────────────────────────────────────────
interface StaticItem {
  id:    string
  label: string
  icon:  LucideIcon
  path:  string
}

// Geometria igual retraída e expandida: com nav px-2 e item px-2.5, o ícone de 16px fica
// centralizado nos 52px da barra e não se move; só a largura anima e o rótulo esmaece,
// cortado pelo overflow do item (trocar layout no meio da transição dava o "pulo").
const RAIL_ITEM = 'flex items-center w-full h-9 gap-2.5 px-2.5 rounded-md overflow-hidden transition-colors select-none'

const fade = (visible: boolean) =>
  cn('transition-opacity duration-150', visible ? 'opacity-100' : 'opacity-0')

function RailLabel({ text, visible }: { text: string; visible: boolean }) {
  return <span aria-hidden className={cn('truncate text-sm whitespace-nowrap', fade(visible))}>{text}</span>
}

function RailLink({ item, expanded }: { item: StaticItem; expanded: boolean }) {
  const Icon = item.icon
  return (
    <NavLink
      to={item.path}
      end={item.path === '/'}
      title={expanded ? undefined : item.label}
      aria-label={item.label}
      className={({ isActive }) => cn(
        RAIL_ITEM,
        isActive
          ? 'bg-[hsl(var(--accent-muted))] text-[hsl(var(--accent-text))]'
          : 'text-[hsl(var(--text-muted))] hover:text-[hsl(var(--text))] hover:bg-[hsl(var(--bg-subtle))]',
      )}
    >
      <Icon size={16} className="flex-shrink-0" />
      <RailLabel text={item.label} visible={expanded} />
    </NavLink>
  )
}

// ── Itens dos menus em cascata ──────────────────────────────────────────────
// shortcut: sem max-height/overflow (cortaria o submenu aninhado); com dezenas de módulos numa categoria, virar portal posicionado
const FLYOUT = cn(
  'absolute left-full top-0 ml-1 z-50 min-w-[220px] py-1 rounded-lg animate-fade-in',
  'bg-[hsl(var(--bg-elevated))] border border-[hsl(var(--border))] shadow-xl',
)

function ModuleLink({ mod, onPick }: { mod: NavModuleNode; onPick: () => void }) {
  const dot = mod.color ? (COLOR_DOT[mod.color] ?? 'bg-[hsl(var(--accent))]') : 'bg-[hsl(var(--accent))]'
  return (
    <NavLink
      to={mod.path}
      role="menuitem"
      onClick={onPick}
      className={({ isActive }) => cn(
        'flex items-center gap-2.5 mx-1 px-2.5 py-1.5 rounded text-sm transition-colors',
        isActive
          ? 'bg-[hsl(var(--accent-muted))] text-[hsl(var(--accent-text))]'
          : 'text-[hsl(var(--text-muted))] hover:text-[hsl(var(--text))] hover:bg-[hsl(var(--bg-subtle))]',
      )}
    >
      <span className="text-[hsl(var(--text-subtle))]"><ModuleIcon name={mod.icon} size={14} /></span>
      <span className="truncate flex-1">{mod.name}</span>
      <span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0', dot)} />
    </NavLink>
  )
}

function EmptyRow({ text }: { text: string }) {
  return <p className="px-3 py-2 text-xs text-[hsl(var(--text-subtle))] italic">{text}</p>
}

type MenuId = 'apps' | 'services'

// ── Main Sidebar ──────────────────────────────────────────────────────────────
export function Sidebar() {
  const { tree, refresh } = useNavStore()
  const [version, setVersion] = useState<string | null>(null)
  const [update, setUpdate] = useState<UpdateCheck | null>(null)
  const [menu, setMenu] = useState<MenuId | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [hovered, setHovered] = useState(false)
  const pinned = useAppStore(st => st.sidebarPinned)
  const togglePinned = useAppStore(st => st.toggleSidebarPinned)
  const expanded = pinned || hovered
  const closeTimer = useRef<number | undefined>(undefined)

  // Fetch navigation tree on mount — `refresh` (zustand action) é estável entre renders
  useEffect(() => { refresh() }, [refresh])

  // Versão + checagem de update: uma vez por sessão de app, sem polling —
  // falha de rede (offline) é silenciosa, o footer só mostra a versão.
  useEffect(() => {
    systemApi.getVersion().then(v => setVersion(v.platform_version)).catch(() => {})
    systemApi.checkUpdate().then(setUpdate).catch(() => {})
  }, [])

  const closeAll = () => { setMenu(null); setCategory(null); setHovered(false) }
  // Atraso curto: cruzar o vão entre barra e menu não pode fechar tudo
  const scheduleClose = () => { closeTimer.current = window.setTimeout(closeAll, 300) }
  const cancelClose = () => window.clearTimeout(closeTimer.current)
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  // Aplicações por categoria (fabricante é detalhe, não nível de menu); serviços numa lista única
  const all = (tree?.categories ?? []).flatMap(c => c.vendors.flatMap(v => v.modules))
  const services = all.filter(m => m.module_type === 'service')
  const appCategories = (tree?.categories ?? [])
    .map(c => ({
      category: c.category,
      modules: c.vendors.flatMap(v => v.modules).filter(m => m.module_type !== 'service'),
    }))
    .filter(c => c.modules.length > 0)

  const CORE_ITEMS: StaticItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, path: '/' },
    { id: 'modules',   label: 'Módulos',   icon: Boxes,           path: '/modules' },
    { id: 'dev-center', label: 'Developer Center', icon: BookOpen,   path: '/developer-center' },
  ]

  const PLATFORM_ITEMS: StaticItem[] = [
    { id: 'marketplace',  label: 'Marketplace',   icon: Store,    path: '/marketplace' },
    { id: 'diagnostics',  label: 'Diagnostics',   icon: Activity, path: '/diagnostics' },
    { id: 'settings',     label: 'Configurações', icon: Settings, path: '/settings'   },
  ]

  // Função de render, não componente: componente declarado aqui dentro remontaria o menu a cada hover
  function menuButton(id: MenuId, label: string, Icon: LucideIcon, children: React.ReactNode) {
    const open = menu === id
    return (
      <div className="relative">
        <button
          type="button"
          title={expanded ? undefined : label}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => { setCategory(null); setMenu(open ? null : id) }}
          // Como no Windows: com um menu já aberto, passar o mouse troca de menu
          onPointerEnter={() => { if (menu && menu !== id) { setCategory(null); setMenu(id) } }}
          className={cn(
            RAIL_ITEM,
            open
              ? 'bg-[hsl(var(--bg-subtle))] text-[hsl(var(--text))]'
              : 'text-[hsl(var(--text-muted))] hover:text-[hsl(var(--text))] hover:bg-[hsl(var(--bg-subtle))]',
          )}
        >
          <Icon size={16} className="flex-shrink-0" />
          <RailLabel text={label} visible={expanded} />
          <ChevronRight size={12} className={cn('ml-auto flex-shrink-0 text-[hsl(var(--text-subtle))]', fade(expanded))} />
        </button>
        {open && (
          <div role="menu" aria-label={label} className={FLYOUT}>
            <p className="px-3 pt-1.5 pb-1 text-xs font-medium text-[hsl(var(--text-subtle))]">{label}</p>
            {children}
          </div>
        )}
      </div>
    )
  }

  return (
    // Wrapper reserva só a largura da barra; o painel expande por cima do conteúdo
    // Fixado: o wrapper ocupa a largura toda e empurra o conteúdo; senão o painel abre por cima
    <div className={cn(
      'relative h-full flex-shrink-0 z-40 transition-[width] duration-200 ease-out sidebar-transition',
      pinned ? 'w-[var(--sidebar-width)]' : 'w-[var(--sidebar-collapsed-width)]',
    )}>
    <aside
      onPointerEnter={() => { cancelClose(); setHovered(true) }}
      onPointerLeave={scheduleClose}
      onFocus={() => { cancelClose(); setHovered(true) }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) closeAll() }}
      onKeyDown={(e) => { if (e.key === 'Escape') closeAll() }}
      className={cn(
        'absolute inset-y-0 left-0 flex flex-col transition-[width,box-shadow] duration-200 ease-out',
        'bg-[hsl(var(--bg-elevated))] border-r border-[hsl(var(--border-subtle))]',
        expanded ? 'w-[var(--sidebar-width)]' : 'w-[var(--sidebar-collapsed-width)]',
        hovered && !pinned && 'shadow-xl',
      )}
    >
      {/* Logo */}
      <div className={cn(
        'flex items-center gap-2.5 px-3.5 h-[var(--header-height)] w-full flex-shrink-0 overflow-hidden',
        'border-b border-[hsl(var(--border-subtle))]',
      )}>
        <div className="w-6 h-6 rounded-md bg-[hsl(var(--accent))] flex items-center justify-center flex-shrink-0" title="TechForge">
          <ChevronRight size={12} className="text-white" strokeWidth={2.5} />
        </div>
        <span aria-hidden className={cn('font-semibold text-sm tracking-tight text-[hsl(var(--text))] whitespace-nowrap', fade(expanded))}>TechForge</span>
        <button
          type="button"
          onClick={togglePinned}
          aria-pressed={pinned}
          aria-label={pinned ? 'Recolher menu' : 'Fixar menu aberto'}
          title={pinned ? 'Recolher menu' : 'Fixar menu aberto'}
          tabIndex={expanded ? 0 : -1}
          className={cn(
            'ml-auto p-1 rounded flex-shrink-0 text-[hsl(var(--text-subtle))] hover:text-[hsl(var(--text))] hover:bg-[hsl(var(--bg-subtle))] transition-colors',
            fade(expanded),
          )}
        >
          {pinned ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
        </button>
      </div>

      <nav className="flex-1 flex flex-col gap-1 px-2 py-2">
        {CORE_ITEMS.map(item => <RailLink key={item.id} item={item} expanded={expanded} />)}

        <div className="my-1 mx-1.5 border-t border-[hsl(var(--border-subtle))]" />

        {menuButton('apps', 'Aplicações', LayoutGrid, <>
          {appCategories.length === 0 && <EmptyRow text="Nenhuma aplicação ativa" />}
          {appCategories.map(c => (
            <div key={c.category} className="relative" onPointerEnter={() => setCategory(c.category)}>
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={category === c.category}
                onClick={() => setCategory(category === c.category ? null : c.category)}
                className={cn(
                  'flex items-center gap-2 w-[calc(100%-0.5rem)] mx-1 px-2.5 py-1.5 rounded text-sm text-left transition-colors',
                  category === c.category
                    ? 'bg-[hsl(var(--bg-subtle))] text-[hsl(var(--text))]'
                    : 'text-[hsl(var(--text-muted))] hover:text-[hsl(var(--text))]',
                )}
              >
                <span className="flex-1 truncate">{c.category}</span>
                <span className="text-[11px] font-mono text-[hsl(var(--text-subtle))]">{c.modules.length}</span>
                <ChevronRight size={12} className="text-[hsl(var(--text-subtle))]" />
              </button>
              {category === c.category && (
                <div role="menu" aria-label={c.category} className={cn(FLYOUT, '-top-1')}>
                  {c.modules.map(m => <ModuleLink key={m.module_id} mod={m} onPick={closeAll} />)}
                </div>
              )}
            </div>
          ))}
        </>)}

        {menuButton('services', 'Serviços', Plug, <>
          {services.length === 0 && <EmptyRow text="Nenhum serviço ativo" />}
          {services.map(m => <ModuleLink key={m.module_id} mod={m} onPick={closeAll} />)}
        </>)}

        <div className="my-1 mx-1.5 border-t border-[hsl(var(--border-subtle))]" />

        {PLATFORM_ITEMS.map(item => <RailLink key={item.id} item={item} expanded={expanded} />)}
      </nav>

      {/* Footer */}
      <div className="py-2 flex flex-col items-center gap-1">
        {update?.update_available && (
          <a
            href={update.release_url ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            title={`Nova versão disponível: v${update.latest_version}`}
            aria-label="Update disponível"
            className="w-2 h-2 rounded-full bg-[hsl(var(--accent))]"
          />
        )}
        <p className="text-[11px] font-mono text-[hsl(var(--text-subtle))]">v{version ?? '…'}</p>
      </div>
    </aside>
    </div>
  )
}
