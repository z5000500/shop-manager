import { useState } from 'react'
import { CornerDownLeft, FolderPlus, PencilLine, Plus, Trash2 } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import { useMessages } from '@/lib/i18n/messages'
import type { Category } from '@/data/types'
import { useCatalog } from '@/store/catalog'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { NameDialog } from '@/components/ui/NameDialog'
import { toast } from '@/components/ui/Toast'
import { PM } from './messages'

type Naming = { mode: 'main' } | { mode: 'sub'; parent: Category } | { mode: 'rename'; cat: Category } | null

/** Shared "new / rename category" window, used by the manager and by the product editor. */
export function CategoryNameDialog({ naming, onClose, onDone }: { naming: Naming; onClose: () => void; onDone?: (c: Category) => void }) {
  const { pick } = useI18n()
  const m = useMessages(PM)
  const addCategory = useCatalog((s) => s.addCategory)
  const renameCategory = useCatalog((s) => s.renameCategory)
  return (
    <NameDialog
      open={!!naming}
      title={naming?.mode === 'sub' ? m('cat.newSubTitle', { name: pick(naming.parent.name) }) : naming?.mode === 'rename' ? m('cat.renameTitle') : m('cat.newMainTitle')}
      initial={naming?.mode === 'rename' ? naming.cat.name : undefined}
      arLabel={m('cat.nameAr')}
      enLabel={m('cat.nameEn')}
      onClose={onClose}
      onSubmit={async (name) => {
        if (!naming) return
        try {
          if (naming.mode === 'rename') {
            await renameCategory(naming.cat.id, name)
            onDone?.({ ...naming.cat, name })
          } else {
            const c = await addCategory(name, naming.mode === 'sub' ? naming.parent.id : undefined)
            toast(m('cat.added', { name: pick(name) }))
            onDone?.(c)
          }
          onClose()
        } catch (e) {
          toast(e instanceof Error ? e.message : String(e), 'warn')
        }
      }}
    />
  )
}

/** Each shop builds its own main categories and their sub-categories. */
export function CategoriesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, pick } = useI18n()
  const m = useMessages(PM)
  const categories = useCatalog((s) => s.categories)
  const products = useCatalog((s) => s.products)
  const deleteCategory = useCatalog((s) => s.deleteCategory)
  const [naming, setNaming] = useState<Naming>(null)
  const mains = categories.filter((c) => !c.parentId)
  const count = (id: string) => products.filter((p) => p.categoryId === id || categories.find((c) => c.id === p.categoryId)?.parentId === id).length
  const remove = async (c: Category) => {
    try {
      if (await deleteCategory(c.id)) toast(m('cat.deleted', { name: pick(c.name) }))
      else toast(m('cat.inUse'), 'warn')
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'warn')
    }
  }

  const actions = (c: Category) => (
    <span className="flex shrink-0 items-center gap-1">
      <button type="button" onClick={() => setNaming({ mode: 'rename', cat: c })} className="inline-flex size-8 items-center justify-center rounded-md text-ink-3 hover:bg-paper-2 hover:text-ink" aria-label={m('cat.rename')} title={m('cat.rename')}>
        <PencilLine className="size-4" />
      </button>
      <button type="button" onClick={() => remove(c)} className="inline-flex size-8 items-center justify-center rounded-md text-ink-3 hover:bg-owe-soft hover:text-owe" aria-label={m('cat.delete')} title={m('cat.delete')}>
        <Trash2 className="size-4" />
      </button>
    </span>
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={m('cats.title')}
      description={m('cats.desc')}
      width="max-w-2xl"
      footer={
        <>
          <Button className="me-auto" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button variant="primary" icon={<FolderPlus className="size-4" />} onClick={() => setNaming({ mode: 'main' })}>
            {m('cat.newMainTitle')}
          </Button>
        </>
      }
    >
      {mains.length === 0 && <p className="py-8 text-center text-sm text-ink-3">{m('cats.empty')}</p>}
      <ul className="grid">
        {mains.map((main) => {
          const subs = categories.filter((c) => c.parentId === main.id)
          return (
            <li key={main.id} className="border-b border-rule-soft py-2 last:border-b-0">
              <div className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{pick(main.name)}</span>
                <span className="num text-xs text-ink-3">{count(main.id)}</span>
                <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setNaming({ mode: 'sub', parent: main })}>
                  {m('cat.addSub')}
                </Button>
                {actions(main)}
              </div>
              {subs.length > 0 && (
                <ul className="pb-1">
                  {subs.map((sub) => (
                    <li key={sub.id} className="flex items-center gap-3 py-1.5 ps-6">
                      <CornerDownLeft className="size-3.5 shrink-0 text-ink-3 rtl:-scale-x-100" />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink">{pick(sub.name)}</span>
                      <span className="num text-xs text-ink-3">{count(sub.id)}</span>
                      {actions(sub)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      <CategoryNameDialog naming={naming} onClose={() => setNaming(null)} />
    </Dialog>
  )
}
