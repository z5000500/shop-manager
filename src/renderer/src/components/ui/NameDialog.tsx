import { useEffect, useState } from 'react'
import { useI18n } from '@/lib/i18n'
import type { Bilingual } from '@/data/types'
import { Button } from './Button'
import { Dialog } from './Dialog'
import { Field, TextInput } from './Input'

/**
 * Small "name this" window (categories, sub-categories …). Replaces
 * window.prompt, which Electron does not support.
 */
export function NameDialog({
  open,
  title,
  description,
  initial,
  arLabel,
  enLabel,
  onSubmit,
  onClose
}: {
  open: boolean
  title: string
  description?: string
  initial?: Bilingual
  arLabel: string
  enLabel: string
  onSubmit: (name: Bilingual) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [ar, setAr] = useState('')
  const [en, setEn] = useState('')
  useEffect(() => {
    if (!open) return
    setAr(initial?.ar ?? '')
    setEn(initial && initial.en !== initial.ar ? initial.en : '')
  }, [open, initial])

  const submit = () => {
    if (!ar.trim()) return
    onSubmit({ ar: ar.trim(), en: en.trim() || ar.trim() })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={description}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" onClick={submit} disabled={!ar.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={arLabel} htmlFor="nd-ar">
          <TextInput id="nd-ar" autoFocus value={ar} onChange={(e) => setAr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} maxLength={40} />
        </Field>
        <Field label={enLabel} htmlFor="nd-en">
          <TextInput id="nd-en" dir="ltr" value={en} onChange={(e) => setEn(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} maxLength={40} />
        </Field>
      </div>
    </Dialog>
  )
}
