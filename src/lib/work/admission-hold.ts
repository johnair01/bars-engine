/** A no-fit ticket is a move frame, but not executable work until its alignment is verified. */
export const ADMISSION_PENDING = 'needs_alignment' as const

export function admissionPending(basis: unknown): boolean {
  if (!basis || typeof basis !== 'object' || Array.isArray(basis)) return false
  const admission = (basis as { admission?: unknown }).admission
  return !!admission && typeof admission === 'object' && !Array.isArray(admission)
    && (admission as { status?: unknown }).status === ADMISSION_PENDING
}
