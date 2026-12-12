import { callApi } from '../api/client'
import type { Session } from '../session/session'
import { uploadResumable } from './resumable'

export type UploadKind = 'media' | 'avatar' | 'voice' | 'text'

type SessionRequest = {
  code: string
  name: string
  fileName: string
  mimeType: string
  size: number
  kind: UploadKind
  extra?: Record<string, unknown> // kind-specific fields, e.g. { durationMs } for a voice note
}

// Asks the backend for a Drive resumable session in the guest's folder: the bytes go straight to Drive.
export async function openSession({ code, name, fileName, mimeType, size, kind, extra = {} }: SessionRequest): Promise<string> {
  const { uploadUrl } = await callApi<{ uploadUrl: string }>('startUpload', {
    code, name, fileName, mimeType: mimeType || 'application/octet-stream', size, kind, ...extra,
  })
  return uploadUrl
}

// One file in one go (the profile photo): open a session, then push the bytes.
export async function sendFile(
  session: Session,
  file: Blob,
  fileName: string,
  kind: UploadKind,
  onProgress?: (sent: number) => void,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const uploadUrl = await openSession({ code: session.code, name: session.name, fileName, mimeType: file.type, size: file.size, kind, extra })
  const { id } = await uploadResumable(uploadUrl, file, { onProgress })
  return id
}
