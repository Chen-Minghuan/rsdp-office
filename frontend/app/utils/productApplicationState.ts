export function isProductApplying(applying: boolean, applyingId: string | null | undefined, rspuId: string) {
  return applying && !!applyingId && applyingId === rspuId
}
