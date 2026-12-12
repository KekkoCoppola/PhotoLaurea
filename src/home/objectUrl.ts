import { useEffect, useState } from 'react'

// A temporary URL to show a local Blob (a photo not uploaded yet), revoked when it changes.
export function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return
    const next = URL.createObjectURL(blob)
    // oxlint-disable-next-line react/set-state-in-effect -- mirrors an external object URL
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return blob ? url : ''
}
