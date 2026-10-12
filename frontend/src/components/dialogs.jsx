import { useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Native <dialog>: focus trap, Esc to close and a backdrop for free. */
function useDialog(open, onClose) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) {
      if (typeof el.showModal === 'function') el.showModal()
      else el.setAttribute('open', '')
    }
    if (!open && el.open) {
      if (typeof el.close === 'function') el.close()
      else el.removeAttribute('open')
    }
  }, [open])
  const onBackdrop = (e) => { if (e.target === ref.current) onClose() }
  return { ref, props: { onClose, onCancel: (e) => { e.preventDefault(); onClose() }, onClick: onBackdrop } }
}

export function ConfirmDialog({ open, title, children, confirmLabel, onConfirm, onClose, busy }) {
  const { ref, props } = useDialog(open, onClose)
  return (
    <dialog ref={ref} className="sheet w-[min(92vw,30rem)]" aria-labelledby="confirm-title" {...props}>
      <div className="p-6">
        <h2 id="confirm-title" className="text-lg font-semibold tracking-tight">{title}</h2>
        <div className="mt-2 text-sm text-muted-foreground">{children}</div>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={onConfirm} disabled={busy}>{confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  )
}

export function Lightbox({ item, onClose, onPrev, onNext }) {
  const open = Boolean(item)
  const { ref, props } = useDialog(open, onClose)
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') onPrev?.()
      if (e.key === 'ArrowRight') onNext?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onPrev, onNext])
  return (
    <dialog ref={ref} className="sheet w-[min(96vw,1100px)]" aria-label={item?.title || 'Chart preview'} {...props}>
      {item && (
        <div className="p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold">{item.title}</h2>
              <p className="truncate text-[13px] text-muted-foreground">{item.caption}</p>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" onClick={onPrev} aria-label="Previous chart"><ChevronLeft className="size-4" /></Button>
              <Button variant="ghost" size="icon" onClick={onNext} aria-label="Next chart"><ChevronRight className="size-4" /></Button>
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close preview"><X className="size-4" /></Button>
            </div>
          </div>
          <div className="overflow-auto rounded-lg border bg-[#fcfcfb] p-2">
            <img src={item.src} alt={item.title} className="mx-auto max-h-[75vh] w-auto max-w-full" />
          </div>
        </div>
      )}
    </dialog>
  )
}
