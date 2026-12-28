import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/core/auth/SessionProvider'
import { chatApi, type SendMention, type UploadedAttachment } from './chatApi'
import { draftKeys, draftsApi, type DraftAttachment, type DraftAttachmentInput, type MessageDraft } from './draftsApi'
import { DraftSession, type Adopted } from './draftSession'
import { baseMime } from './voiceNote'

/** How long a picked photo waits in the box before it is also kept in the draft; a recording is kept at once. */
export const FILE_UPLOAD_WAIT_MS = 3000
export const VOICE_UPLOAD_WAIT_MS = 0

/** A recording that is finished but not sent (from the voice recorder's review step). */
export interface DraftVoice {
  blob: Blob
  durationMs: number
}

interface Upload {
  up?: UploadedAttachment
  /** The server's id for it, once a save came back. */
  id?: string
  failed?: boolean
}

/** Drafts of one chat: mine and (for staff) colleagues'. The server decided who may see which. */
export function useConversationDrafts(conversationId: string, enabled = true) {
  return useQuery({
    queryKey: draftKeys.conversation(conversationId),
    queryFn: () => draftsApi.list(conversationId),
    enabled,
    staleTime: 15_000,
    retry: false,
  })
}

/**
 * The composer's draft: keeps the box, the reply, the photos and a finished recording on the server and on this device
 * (see DraftSession). The box stays the owner of its text; `onAdopt` is how a server or device copy gets into it.
 */
export function useDraftSync(args: {
  conversationId: string
  body: string
  replyToMessageId: string | null
  visibility: 'customer' | 'internal'
  mentions: SendMention[]
  files: File[]
  /** A server or device copy goes into the box (null = the draft is gone: empty the box). */
  onAdopt: (a: Adopted | null) => void
  /** Editing a sent message, or nothing to save: the draft is left alone. */
  paused?: boolean
}) {
  const { staff } = useSession()
  const accountId = staff?.id ?? null
  const { conversationId, paused = false } = args
  const active = !!accountId && !paused
  const drafts = useConversationDrafts(conversationId, !!accountId)

  const [held, setHeld] = useState<DraftAttachment[]>([])
  const [voice, setVoiceState] = useState<DraftVoice | null>(null)
  const [tick, setTick] = useState(0)
  // Bumped when the connection returns: uploads that failed offline are tried again.
  const [nonce, setNonce] = useState(0)
  const uploads = useRef(new WeakMap<object, Upload>())
  const filesRef = useRef<File[]>([])
  const voiceRef = useRef<DraftVoice | null>(null)
  const heldRef = useRef<DraftAttachment[]>([])
  heldRef.current = held
  const argsRef = useRef(args)
  argsRef.current = args
  const session = useRef<DraftSession | null>(null)

  // ---- the session for this chat -------------------------------------------------------------------------------
  useEffect(() => {
    if (!accountId) return
    const s = new DraftSession({
      accountId,
      conversationId,
      api: draftsApi,
      onAdopt: (a) => {
        if (a) setHeld(a.server ?? heldRef.current)
        else setHeld([])
        // A server copy that holds the attachments we uploaded: they are held by the server now.
        argsRef.current.onAdopt(a)
      },
      onSaved: (d) => reconcile(d),
      onHeld: (atts) => setHeld(atts),
    })
    session.current = s
    const first = s.load()
    if (first) argsRef.current.onAdopt(first)
    const hide = () => {
      if (document.visibilityState === 'hidden') void s.flush()
    }
    const leave = () => void s.flush()
    const online = () => {
      setNonce((n) => n + 1)
      void s.flush()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    window.addEventListener('blur', leave)
    window.addEventListener('online', online)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('blur', leave)
      window.removeEventListener('online', online)
      void s.dispose()
      session.current = null
    }
    // reconcile reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, conversationId])

  // The server's copy (opening, a realtime signal, focus, reconnect).
  useEffect(() => {
    if (drafts.data) session.current?.receive(drafts.data)
  }, [drafts.data])

  /** After a save: learn the ids of what we uploaded, and what else the server holds (merged in from elsewhere). */
  function reconcile(d: MessageDraft) {
    const taken = new Set<string>()
    for (const h of heldRef.current) taken.add(h.id)
    const mine: Array<[object, Upload]> = []
    for (const f of filesRef.current) {
      const u = uploads.current.get(f)
      if (u) mine.push([f, u])
    }
    if (voiceRef.current) {
      const u = uploads.current.get(voiceRef.current.blob)
      if (u) mine.push([voiceRef.current.blob, u])
    }
    for (const [, u] of mine) if (u.id) taken.add(u.id)
    for (const [, u] of mine) {
      if (u.id || !u.up) continue
      const hit = d.attachments.find((a) => !taken.has(a.id) && a.mimeType === u.up!.mimeType && a.byteSize === u.up!.byteSize)
      if (hit) {
        u.id = hit.id
        taken.add(hit.id)
      }
    }
    const ours = new Set(mine.map(([, u]) => u.id).filter(Boolean) as string[])
    setHeld(d.attachments.filter((a) => !ours.has(a.id)))
    setTick((n) => n + 1)
  }

  // ---- uploads of picked photos and the finished recording ------------------------------------------------------
  filesRef.current = args.files
  voiceRef.current = voice
  useEffect(() => {
    if (!active) return
    const wait = voice ? VOICE_UPLOAD_WAIT_MS : FILE_UPLOAD_WAIT_MS
    // A picked file is sent as itself when the person presses Send; it goes to the draft only if it stays in the box
    // a few seconds, so a quick send never uploads it twice.
    const timer = setTimeout(() => {
      const todo: Array<{ key: object; file: File; durationMs?: number }> = []
      for (const f of args.files) if (!uploads.current.has(f)) todo.push({ key: f, file: f })
      if (voice && !uploads.current.has(voice.blob)) {
        const type = baseMime(voice.blob.type || 'audio/webm')
        todo.push({ key: voice.blob, file: new File([voice.blob], 'voice', { type }), durationMs: voice.durationMs })
      }
      for (const t of todo) {
        const entry: Upload = {}
        uploads.current.set(t.key, entry)
        void chatApi
          .upload(conversationId, t.file, args.visibility)
          .then((up) => {
            entry.up = t.durationMs ? { ...up, durationMs: Math.round(t.durationMs) } : up
          })
          .catch(() => {
            // Offline or refused: tried again the next time the connection returns.
            uploads.current.delete(t.key)
            entry.failed = true
          })
          .finally(() => setTick((n) => n + 1))
      }
    }, wait)
    return () => clearTimeout(timer)
  }, [active, args.files, voice, conversationId, args.visibility, nonce])

  // ---- the box changed: tell the session -----------------------------------------------------------------------
  useEffect(() => {
    if (!active) return
    const atts: DraftAttachmentInput[] = held.map((h) => ({ id: h.id }))
    const own: object[] = [...args.files, ...(voice ? [voice.blob] : [])]
    for (const k of own) {
      const u = uploads.current.get(k)
      if (u?.id) atts.push({ id: u.id })
      else if (u?.up) atts.push(u.up)
    }
    // The same attachment never twice (a kept one listed beside its own upload).
    const seen = new Set<string>()
    const unique = atts.filter((a) => {
      if (!('id' in a)) return true
      if (seen.has(a.id)) return false
      seen.add(a.id)
      return true
    })
    session.current?.update({
      text: args.body,
      replyToMessageId: args.replyToMessageId,
      visibility: args.visibility,
      mentions: args.mentions,
      attachments: unique,
    })
  }, [active, args.body, args.replyToMessageId, args.visibility, args.mentions, args.files, held, voice, tick])

  // ---- what the composer calls ---------------------------------------------------------------------------------
  const removeHeld = useCallback((id: string) => setHeld((all) => all.filter((h) => h.id !== id)), [])
  const setVoice = useCallback((v: DraftVoice | null) => setVoiceState(v), [])
  /** A message was sent from the box: its draft is gone everywhere. */
  const discard = useCallback(() => {
    setHeld([])
    setVoiceState(null)
    return session.current?.discard() ?? Promise.resolve()
  }, [])
  /** Send the saved draft itself (the box cannot send what only the server holds). */
  const sendDraft = useCallback(async () => {
    const s = session.current
    if (!s) throw new Error('no draft')
    const res = await s.sendDraft()
    setHeld([])
    setVoiceState(null)
    return res
  }, [])
  const flush = useCallback(() => session.current?.flush() ?? Promise.resolve(), [])
  /** True while a picked file or recording is still on its way to the server. */
  const uploading = args.files.some((f) => !uploads.current.get(f)?.up && !uploads.current.get(f)?.id) || (!!voice && !uploads.current.get(voice.blob)?.up && !uploads.current.get(voice.blob)?.id)

  return {
    /** Photos / recordings the server holds for my draft that are not in this tab's own pickers. */
    held,
    removeHeld,
    setVoice,
    voice,
    discard,
    sendDraft,
    flush,
    uploading,
    /** Colleagues' drafts in this chat (staff only; the server decides). */
    others: (drafts.data ?? []).filter((d) => !d.mine),
  }
}
