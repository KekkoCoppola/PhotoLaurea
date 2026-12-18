import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/client', () => {
  class ApiError extends Error {
    code: string
    constructor(code: string) { super(code); this.code = code }
  }
  return { ApiError, callApi: vi.fn() }
})

import { ApiError, callApi } from '../api/client'
import { createReactionStore, viewOf } from './reactions'

const api = vi.mocked(callApi)

describe('viewOf', () => {
  it('counts toasts, marks mine and attaches avatars', () => {
    const people = new Map([['giulia', { name: 'Giulia', avatarId: 'av1', avatarPreset: null }]])
    const v = viewOf({ b: ['Giulia', 'Kekko'], i: [{ n: 'Giulia', x: 0.2, y: 0.3 }] }, 'kekko', undefined, people)
    expect(v.toasts).toBe(2)
    expect(v.mine).toBe(true)
    expect(v.who).toEqual(['Giulia', 'Kekko'])
    expect(v.marks).toEqual([{ name: 'Giulia', x: 0.2, y: 0.3, mine: false, avatarId: 'av1', avatarPreset: null }])
  })

  it('applies optimistic overrides on top of the server value', () => {
    const v = viewOf({ b: ['Kekko'], i: [{ n: 'Kekko', x: 0.1, y: 0.1 }] }, 'Kekko', { b: false, i: { x: 0.5, y: 0.6 } }, new Map())
    expect(v.toasts).toBe(0)
    expect(v.mine).toBe(false)
    expect(v.marks).toEqual([{ name: 'Kekko', x: 0.5, y: 0.6, mine: true, avatarId: null, avatarPreset: null }])
    const off = viewOf(undefined, 'Kekko', { b: true, i: null }, new Map())
    expect(off.toasts).toBe(1)
    expect(off.marks).toEqual([])
  })
})

describe('store', () => {
  beforeEach(() => { api.mockReset(); vi.useRealTimers() })

  it('shows a toast at once and keeps the server answer', async () => {
    api.mockResolvedValue({ id: 'f1', reactions: { b: ['Kekko'], i: [] } })
    const s = createReactionStore()
    s.setSession('C', 'Kekko')
    s.setToast('f1', true)
    expect(s.view('f1').mine).toBe(true)
    await s.idle()
    expect(api).toHaveBeenCalledWith('react', { code: 'C', name: 'Kekko', id: 'f1', tipo: 'brindisi' })
    expect(s.view('f1').toasts).toBe(1)
  })

  it('ignores a feed answer requested before the confirmation', async () => {
    api.mockResolvedValue({ id: 'f1', reactions: { b: ['Kekko'], i: [] } })
    const s = createReactionStore()
    s.setSession('C', 'Kekko')
    const before = Date.now() - 1000
    s.setToast('f1', true)
    await s.idle()
    s.applyServer({}, before)
    expect(s.view('f1').toasts).toBe(1)
    s.applyServer({}, Date.now() + 1)
    expect(s.view('f1').toasts).toBe(0)
  })

  it('rolls back when the server refuses', async () => {
    api.mockRejectedValue(new ApiError('FORBIDDEN'))
    const s = createReactionStore()
    s.setSession('C', 'Kekko')
    s.mark('f1', 0.4, 0.4)
    expect(s.view('f1').marks).toHaveLength(1)
    await s.idle()
    expect(s.view('f1').marks).toHaveLength(0)
  })

  it('retries network errors', async () => {
    vi.useFakeTimers()
    api.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue({ id: 'f1', reactions: { b: ['Kekko'], i: [] } })
    const s = createReactionStore()
    s.setSession('C', 'Kekko')
    s.setToast('f1', true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(api).toHaveBeenCalledTimes(2)
    expect(s.view('f1').toasts).toBe(1)
  })
})
